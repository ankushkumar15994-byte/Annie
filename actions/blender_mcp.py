"""
actions/blender_mcp.py — Blender MCP Bridge & Autonomous 3D Orchestrator for Annie & Anatony.

Lets Annie and Anatony control Blender freely over TCP JSON socket (127.0.0.1:9876),
compatible with both `blender_addon/annie_blender_mcp.py` and external `blender-mcp` addons:
  - Auto-detect Blender binaries on Windows / macOS / Linux (Program Files, Steam, Registry, custom path)
  - Auto-install the Blender MCP addon into Blender's addons folder
  - Launch Blender with the MCP socket server auto-started (zero manual clicks)
  - Inspect scenes/objects, create/modify/delete objects, assign PBR materials,
    apply lighting presets, aim cameras, execute arbitrary `bpy` scripts, capture
    viewport screenshots, render images, export GLB/FBX/OBJ/STL, or run headless jobs.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import platform
import shutil
import socket
import subprocess
import tempfile
import time
from typing import Any, Optional

_BASE_DIR = Path(__file__).resolve().parent.parent
_ADDON_SRC = _BASE_DIR / "blender_addon" / "annie_blender_mcp.py"
_CONFIG_PATH = _BASE_DIR / "config" / "api_keys.json"
_RENDERS_DIR = _BASE_DIR / "renders" / "blender"
_DEFAULT_HOST = os.environ.get("BLENDER_HOST", "127.0.0.1")
_DEFAULT_PORT = int(os.environ.get("BLENDER_PORT", "9876"))


def _load_saved_blender_path() -> Optional[str]:
    env_path = os.environ.get("BLENDER_PATH") or os.environ.get("BLENDER_EXECUTABLE")
    if env_path and Path(env_path).exists():
        return str(Path(env_path))
    if _CONFIG_PATH.exists():
        try:
            cfg = json.loads(_CONFIG_PATH.read_text(encoding="utf-8"))
            p = cfg.get("blender_path")
            if p and Path(p).exists():
                return str(Path(p))
        except Exception:
            pass
    return None


def _save_blender_path(path_str: str) -> None:
    _CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    cfg: dict = {}
    if _CONFIG_PATH.exists():
        try:
            cfg = json.loads(_CONFIG_PATH.read_text(encoding="utf-8"))
        except Exception:
            cfg = {}
    cfg["blender_path"] = path_str
    _CONFIG_PATH.write_text(json.dumps(cfg, indent=2), encoding="utf-8")


def find_blender_executables() -> list[str]:
    found: list[str] = []
    seen: set[str] = set()

    def _add(p: Optional[str | Path]) -> None:
        if not p:
            return
        pp = Path(p)
        if pp.is_file():
            key = str(pp).lower()
            if key not in seen:
                seen.add(key)
                found.append(str(pp))

    _add(_load_saved_blender_path())
    which_blender = shutil.which("blender")
    if which_blender:
        _add(which_blender)

    sys_name = platform.system()
    if sys_name == "Windows":
        local_app = Path(os.environ.get("LOCALAPPDATA", ""))
        roots = [
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Blender Foundation",
            Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Steam" / "steamapps" / "common" / "Blender",
            local_app / "Programs" / "Blender Foundation",
            Path(r"D:\Program Files\Blender Foundation"),
            Path(r"D:\Blender Foundation"),
        ]
        for root in roots:
            if root.exists():
                _add(root / "blender.exe")
                for sub in sorted(root.glob("Blender*"), reverse=True):
                    _add(sub / "blender.exe")

        # Microsoft Store App Execution Alias (works without WindowsApps access-denied errors)
        _add(local_app / "Microsoft" / "WindowsApps" / "blender-launcher.exe")
        _add(local_app / "Microsoft" / "WindowsApps" / "blender.exe")
        win_apps_local = local_app / "Microsoft" / "WindowsApps"
        if win_apps_local.exists():
            for pkg in win_apps_local.glob("BlenderFoundation.Blender*"):
                _add(pkg / "blender-launcher.exe")
                _add(pkg / "blender.exe")

        # Windows Registry lookup (skip protected C:\Program Files\WindowsApps\*.exe directly; prefer alias)
        try:
            import winreg
            for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
                for key_path in (
                    r"SOFTWARE\Classes\blendfile\shell\open\command",
                    r"SOFTWARE\Classes\Applications\blender.exe\shell\open\command",
                ):
                    try:
                        with winreg.OpenKey(hive, key_path) as k:
                            val, _ = winreg.QueryValueEx(k, "")
                            if val:
                                exe = str(val).strip().strip('"').split('"')[0]
                                if exe.lower().endswith(".exe") and "program files\\windowsapps" not in exe.lower():
                                    _add(exe)
                    except OSError:
                        pass
        except Exception:
            pass
    elif sys_name == "Darwin":
        _add("/Applications/Blender.app/Contents/MacOS/Blender")
    else:
        for p in ("/usr/bin/blender", "/usr/local/bin/blender", "/snap/bin/blender"):
            _add(p)

    return found


def find_blender_addon_dirs() -> list[Path]:
    dirs: list[Path] = []
    seen: set[str] = set()

    def _collect(base: Path) -> None:
        if base.exists():
            for ver_dir in sorted(base.iterdir(), reverse=True):
                if ver_dir.is_dir() and ver_dir.name[:1].isdigit():
                    addons_dir = ver_dir / "scripts" / "addons"
                    key = str(addons_dir).lower()
                    if key not in seen:
                        seen.add(key)
                        dirs.append(addons_dir)

    if platform.system() == "Windows":
        roaming_base = Path(os.environ.get("APPDATA", "")) / "Blender Foundation" / "Blender"
        _collect(roaming_base)
        # Microsoft Store Blender LocalCache addon paths
        pkgs_dir = Path(os.environ.get("LOCALAPPDATA", "")) / "Packages"
        if pkgs_dir.exists():
            for pkg in pkgs_dir.glob("BlenderFoundation.Blender*"):
                _collect(pkg / "LocalCache" / "Roaming" / "Blender Foundation" / "Blender")
        if not dirs:
            dirs.append(roaming_base / "4.3" / "scripts" / "addons")
    elif platform.system() == "Darwin":
        base = Path.home() / "Library" / "Application Support" / "Blender"
        _collect(base)
        if not dirs:
            dirs.append(base / "4.3" / "scripts" / "addons")
    else:
        base = Path.home() / ".config" / "blender"
        _collect(base)
        if not dirs:
            dirs.append(base / "4.3" / "scripts" / "addons")

    return dirs


def send_blender_command(
    command_type: str,
    params: Optional[dict[str, Any]] = None,
    host: str = _DEFAULT_HOST,
    port: int = _DEFAULT_PORT,
    timeout: float = 90.0,
) -> dict[str, Any]:
    payload = json.dumps({"type": command_type, "params": params or {}}) + "\n"
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.settimeout(timeout)
    try:
        sock.connect((host, port))
        sock.sendall(payload.encode("utf-8"))
        chunks: list[bytes] = []
        while True:
            data = sock.recv(65536)
            if not data:
                break
            chunks.append(data)
            joined = b"".join(chunks).decode("utf-8", errors="replace").strip()
            if joined:
                try:
                    return json.loads(joined)
                except json.JSONDecodeError:
                    continue
        raw = b"".join(chunks).decode("utf-8", errors="replace").strip()
        return json.loads(raw) if raw else {"status": "error", "message": "Empty response from Blender."}
    finally:
        try:
            sock.close()
        except Exception:
            pass


def is_blender_mcp_alive(host: str = _DEFAULT_HOST, port: int = _DEFAULT_PORT) -> tuple[bool, dict]:
    try:
        resp = send_blender_command("ping", {}, host=host, port=port, timeout=1.5)
        if resp.get("status") == "success":
            return True, resp.get("result", {})
        # Fallback for external ahujasid/blender-mcp addons that don't expose `ping`
        resp2 = send_blender_command("get_scene_info", {}, host=host, port=port, timeout=2.0)
        return resp2.get("status") == "success", resp2.get("result", {})
    except Exception:
        return False, {}


def install_addon() -> dict[str, Any]:
    if not _ADDON_SRC.exists():
        return {"ok": False, "error": f"Addon source missing at {_ADDON_SRC}"}
    targets = find_blender_addon_dirs()
    installed: list[str] = []
    for tdir in targets:
        tdir.mkdir(parents=True, exist_ok=True)
        dest = tdir / "annie_blender_mcp.py"
        shutil.copy2(_ADDON_SRC, dest)
        installed.append(str(dest))
    return {"ok": True, "installed": installed, "source": str(_ADDON_SRC)}


def launch_blender(blend_file: Optional[str] = None, wait_seconds: float = 12.0) -> dict[str, Any]:
    exes = find_blender_executables()
    if not exes:
        return {
            "ok": False,
            "error": (
                "Blender executable was not found automatically. "
                "Install Blender from https://www.blender.org/download/ or call "
                "blender_mcp(action='set_blender_path', blender_path='C:\\\\Path\\\\To\\\\blender.exe')."
            ),
        }

    alive, info = is_blender_mcp_alive()
    if alive:
        return {"ok": True, "already_running": True, "info": info, "executable": exes[0]}

    install_addon()
    exe = exes[0]
    env = os.environ.copy()
    env["ANNIE_BLENDER_AUTOSTART"] = "1"
    env["BLENDER_PORT"] = str(_DEFAULT_PORT)

    cmd = [exe]
    if blend_file and Path(blend_file).exists():
        cmd.append(str(blend_file))
    cmd.extend(["--python", str(_ADDON_SRC)])

    kw: dict[str, Any] = {"env": env, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
    if platform.system() == "Windows":
        kw["creationflags"] = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP
    subprocess.Popen(cmd, **kw)

    deadline = time.time() + wait_seconds
    while time.time() < deadline:
        time.sleep(0.6)
        ok, info = is_blender_mcp_alive()
        if ok:
            return {"ok": True, "already_running": False, "executable": exe, "info": info}

    return {
        "ok": True,
        "already_running": False,
        "executable": exe,
        "warning": f"Blender launched, but MCP port {_DEFAULT_PORT} did not answer within {wait_seconds:.0f}s yet. Try status/get_scene_info in a moment.",
    }


def _headless_run(code: str, blend_file: Optional[str] = None) -> str:
    exes = find_blender_executables()
    if not exes:
        return "ERROR: Blender executable not found on this PC. Provide blender_path via action='set_blender_path'."
    if not code.strip():
        return "ERROR: 'code' is required for headless_run."

    done_file = tempfile.NamedTemporaryFile("w", suffix=".done", delete=False, encoding="utf-8")
    done_path = done_file.name
    done_file.close()
    os.remove(done_path)

    log_file = tempfile.NamedTemporaryFile("w", suffix=".log", delete=False, encoding="utf-8")
    log_path = log_file.name
    log_file.close()

    indented = "\n".join("        " + line for line in code.splitlines())
    wrapper = f"""import bpy, math, traceback, contextlib, io
from pathlib import Path
_buf = io.StringIO()
_rc = 0
try:
    with contextlib.redirect_stdout(_buf), contextlib.redirect_stderr(_buf):
{indented}
except Exception:
    _rc = 1
    _buf.write("\\n" + traceback.format_exc())
Path({repr(log_path)}).write_text(_buf.getvalue(), encoding="utf-8", errors="replace")
Path({repr(done_path)}).write_text(str(_rc), encoding="utf-8")
"""

    with tempfile.NamedTemporaryFile("w", suffix=".py", delete=False, encoding="utf-8") as tf:
        tf.write(wrapper)
        script_path = tf.name

    try:
        cmd = [exes[0], "--background"]
        if blend_file and Path(blend_file).exists():
            cmd.append(str(blend_file))
        cmd.extend(["--python", script_path])
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)

        # Microsoft Store blender-launcher.exe detaches quickly; wait cleanly for .done file
        deadline = time.time() + 90.0
        while not os.path.exists(done_path) and time.time() < deadline:
            time.sleep(0.25)

        captured = ""
        if os.path.exists(log_path):
            captured = Path(log_path).read_text(encoding="utf-8", errors="replace").strip()
        exit_code = Path(done_path).read_text(encoding="utf-8").strip() if os.path.exists(done_path) else str(proc.returncode)
        out = captured or (proc.stdout or "").strip()
        err = (proc.stderr or "").strip()
        return f"Blender headless exit={exit_code}\nOUTPUT:\n{out[-2500:]}\nSTDERR:\n{err[-1200:]}"
    finally:
        for p in (script_path, done_path, log_path):
            if p and os.path.exists(p):
                try:
                    os.remove(p)
                except Exception:
                    pass


def blender_mcp(parameters: dict[str, Any], player=None, **_kwargs) -> str:
    action = str(parameters.get("action") or "status").strip().lower()
    if player is not None:
        player.set_active_task("blender_mcp", f"BLENDER MCP // {action.upper()}", str(parameters.get("object_name") or ""))

    try:
        if action in ("status", "detect"):
            exes = find_blender_executables()
            addon_dirs = find_blender_addon_dirs()
            installed_addons = [str(d / "annie_blender_mcp.py") for d in addon_dirs if (d / "annie_blender_mcp.py").exists()]
            alive, info = is_blender_mcp_alive()
            return json.dumps({
                "blender_found": len(exes) > 0,
                "executables": exes,
                "addon_installed": len(installed_addons) > 0,
                "addon_paths": installed_addons,
                "mcp_bridge_online": alive,
                "mcp_endpoint": f"{_DEFAULT_HOST}:{_DEFAULT_PORT}",
                "live_info": info,
            }, indent=2)

        if action == "set_blender_path":
            bpath = str(parameters.get("blender_path") or "").strip().strip('"')
            if not bpath or not Path(bpath).is_file():
                return f"Invalid blender_path: '{bpath}'. Point directly to blender.exe."
            _save_blender_path(bpath)
            return f"Saved Blender path: {bpath}. You can now run action='launch' or action='status'."

        if action == "install_addon":
            res = install_addon()
            return json.dumps(res, indent=2)

        if action in ("launch", "open", "start"):
            res = launch_blender(blend_file=parameters.get("blend_file"))
            return json.dumps(res, indent=2)

        if action == "headless_run":
            return _headless_run(str(parameters.get("code") or ""), blend_file=parameters.get("blend_file"))

        # Ensure live bridge is reachable (or auto-launch if Blender is installed)
        alive, _ = is_blender_mcp_alive()
        if not alive:
            exes = find_blender_executables()
            if exes:
                launch_res = launch_blender(wait_seconds=12.0)
                alive = bool(launch_res.get("info")) or is_blender_mcp_alive()[0]
                if not alive:
                    return json.dumps({
                        "status": "error",
                        "message": f"Launched Blender ({exes[0]}) but MCP socket {_DEFAULT_HOST}:{_DEFAULT_PORT} is still initializing. Retry shortly.",
                    })
            else:
                return (
                    f"Blender MCP bridge is offline on {_DEFAULT_HOST}:{_DEFAULT_PORT} and no Blender installation was detected. "
                    "Install Blender or configure its path with action='set_blender_path'."
                )

        if action in ("get_scene_info", "scene"):
            resp = send_blender_command("get_scene_info")
        elif action in ("get_object_info", "inspect"):
            resp = send_blender_command("get_object_info", {"name": parameters.get("object_name")})
        elif action in ("execute_code", "execute_blender_code", "python", "script"):
            resp = send_blender_command("execute_code", {"code": parameters.get("code", "")})
        elif action == "create_object":
            resp = send_blender_command("create_object", {
                "type": parameters.get("object_type", "CUBE"),
                "name": parameters.get("object_name"),
                "location": parameters.get("location") or [0, 0, 0],
                "rotation": parameters.get("rotation") or [0, 0, 0],
                "scale": parameters.get("scale") or [1, 1, 1],
                "color": parameters.get("color"),
                "text": parameters.get("text"),
            })
        elif action == "modify_object":
            payload: dict[str, Any] = {"name": parameters.get("object_name")}
            for k in ("new_name", "location", "rotation", "scale", "visible", "add_modifier", "levels", "width", "segments", "count"):
                if parameters.get(k) is not None:
                    payload[k] = parameters[k]
            resp = send_blender_command("modify_object", payload)
        elif action == "delete_object":
            resp = send_blender_command("delete_object", {"name": parameters.get("object_name")})
        elif action == "set_material":
            resp = send_blender_command("set_material", {
                "object_name": parameters.get("object_name"),
                "material_name": parameters.get("material_name"),
                "color": parameters.get("color"),
                "metallic": parameters.get("metallic"),
                "roughness": parameters.get("roughness"),
                "emission_color": parameters.get("emission_color"),
                "emission_strength": parameters.get("emission_strength"),
                "transmission": parameters.get("transmission"),
            })
        elif action == "setup_lighting":
            resp = send_blender_command("setup_lighting", {"preset": parameters.get("lighting_preset") or "studio"})
        elif action == "setup_camera":
            resp = send_blender_command("setup_camera", {
                "location": parameters.get("location") or [5.5, -5.5, 3.8],
                "target_object": parameters.get("object_name"),
                "target_location": parameters.get("target_location"),
                "lens": parameters.get("lens", 50.0),
            })
        elif action in ("render", "render_scene"):
            _RENDERS_DIR.mkdir(parents=True, exist_ok=True)
            out_fp = parameters.get("filepath") or str(_RENDERS_DIR / f"render_{int(time.time())}.png")
            resp = send_blender_command("render_scene", {
                "filepath": out_fp,
                "engine": parameters.get("render_engine", "BLENDER_EEVEE"),
                "samples": parameters.get("samples", 32),
                "resolution_x": parameters.get("resolution_x", 1280),
                "resolution_y": parameters.get("resolution_y", 720),
            })
        elif action in ("viewport_screenshot", "screenshot"):
            _RENDERS_DIR.mkdir(parents=True, exist_ok=True)
            out_fp = parameters.get("filepath") or str(_RENDERS_DIR / f"viewport_{int(time.time())}.png")
            resp = send_blender_command("get_viewport_screenshot", {"filepath": out_fp})
        elif action in ("export", "export_scene"):
            _RENDERS_DIR.mkdir(parents=True, exist_ok=True)
            fmt = str(parameters.get("format") or "glb").lower()
            out_fp = parameters.get("filepath") or str(_RENDERS_DIR / f"scene_{int(time.time())}.{fmt}")
            resp = send_blender_command("export_scene", {
                "filepath": out_fp,
                "format": fmt,
                "selected_only": bool(parameters.get("selected_only", False)),
            })
        elif action == "vse_edit":
            _RENDERS_DIR.mkdir(parents=True, exist_ok=True)
            vse_payload = {
                "vse_op": parameters.get("vse_op") or "list_strips",
                "filepath": parameters.get("filepath"),
                "channel": parameters.get("channel", 1),
                "frame_start": parameters.get("frame_start", 1),
                "duration": parameters.get("duration", 120),
                "strip_name": parameters.get("strip_name"),
                "text": parameters.get("text"),
                "font_size": parameters.get("font_size", 64),
            }
            resp = send_blender_command("vse_edit", vse_payload)
        elif action == "send_raw":
            raw_type = str(parameters.get("raw_command") or "get_scene_info")
            raw_params = {}
            if parameters.get("raw_params_json"):
                raw_params = json.loads(str(parameters["raw_params_json"]))
            resp = send_blender_command(raw_type, raw_params)
        else:
            return f"Unknown blender_mcp action: '{action}'."

        return json.dumps(resp, indent=2, default=str)
    except Exception as e:
        return f"Blender MCP Error ({action}): {e}"
    finally:
        if player is not None:
            player.set_active_task(None)


TOOL = {
    "name": "blender_mcp",
    "description": (
        "Live Blender 3D MCP Bridge for Annie & Anatony. Allows AI to work freely inside Blender: "
        "auto-detect/launch Blender with the MCP socket addon (127.0.0.1:9876), inspect scenes & objects, "
        "create 3D meshes/lights/cameras/text, apply transforms & modifiers, configure PBR/emission materials, "
        "set studio/cyberpunk lighting, render scenes, capture viewport screenshots, export GLB/FBX/OBJ/STL, "
        "and run ANY arbitrary `bpy` Python script (`action='execute_code'`). "
        "USE THIS whenever the user asks to model, animate, shade, light, render, script, or inspect anything in Blender."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "action": {
                "type": "STRING",
                "description": (
                    "One of: status | install_addon | set_blender_path | launch | "
                    "get_scene_info | get_object_info | execute_code | create_object | "
                    "modify_object | delete_object | set_material | setup_lighting | "
                    "setup_camera | render | viewport_screenshot | export | vse_edit | headless_run | send_raw"
                ),
            },
            "vse_op": {
                "type": "STRING",
                "description": "For vse_edit: list_strips | add_video | add_audio | add_image | add_text | delete_strip | render_video",
            },
            "strip_name": {
                "type": "STRING",
                "description": "Strip name for vse_edit.",
            },
            "channel": {
                "type": "INTEGER",
                "description": "Timeline channel for vse_edit (default 1).",
            },
            "frame_start": {
                "type": "INTEGER",
                "description": "Start frame for vse_edit strip (default 1).",
            },
            "code": {
                "type": "STRING",
                "description": "Arbitrary Blender Python (`bpy`) code for execute_code or headless_run.",
            },
            "object_name": {
                "type": "STRING",
                "description": "Target object name (or name for newly created object / camera target).",
            },
            "new_name": {
                "type": "STRING",
                "description": "New name when renaming via modify_object.",
            },
            "object_type": {
                "type": "STRING",
                "description": "For create_object: CUBE | SPHERE | ICOSPHERE | CYLINDER | CONE | TORUS | PLANE | MONKEY | CAMERA | LIGHT | SUN | AREA | POINT | SPOT | TEXT | EMPTY.",
            },
            "location": {
                "type": "ARRAY",
                "items": {"type": "NUMBER"},
                "description": "[x, y, z] coordinates.",
            },
            "rotation": {
                "type": "ARRAY",
                "items": {"type": "NUMBER"},
                "description": "[rx, ry, rz] Euler rotation in degrees.",
            },
            "scale": {
                "type": "ARRAY",
                "items": {"type": "NUMBER"},
                "description": "[sx, sy, sz] scale factors.",
            },
            "color": {
                "type": "ARRAY",
                "items": {"type": "NUMBER"},
                "description": "[r, g, b] or [r, g, b, a] base color (0..1 or 0..255).",
            },
            "metallic": {
                "type": "NUMBER",
                "description": "Material metallic factor (0.0 - 1.0).",
            },
            "roughness": {
                "type": "NUMBER",
                "description": "Material roughness factor (0.0 - 1.0).",
            },
            "emission_color": {
                "type": "ARRAY",
                "items": {"type": "NUMBER"},
                "description": "[r, g, b] emission color.",
            },
            "emission_strength": {
                "type": "NUMBER",
                "description": "Material emission glow strength.",
            },
            "add_modifier": {
                "type": "STRING",
                "description": "Modifier to add via modify_object: SUBSURF | BEVEL | ARRAY | SOLIDIFY | MIRROR | BOOLEAN.",
            },
            "lighting_preset": {
                "type": "STRING",
                "description": "For setup_lighting: studio | ultron_crimson | cyberpunk | daylight.",
            },
            "filepath": {
                "type": "STRING",
                "description": "Output file path for render / export / screenshot.",
            },
            "format": {
                "type": "STRING",
                "description": "Export format: glb | gltf | fbx | obj | stl | blend.",
            },
            "render_engine": {
                "type": "STRING",
                "description": "CYCLES | EEVEE.",
            },
            "samples": {
                "type": "INTEGER",
                "description": "Render sample count for Cycles.",
            },
            "blender_path": {
                "type": "STRING",
                "description": "Full path to blender.exe for set_blender_path.",
            },
            "blend_file": {
                "type": "STRING",
                "description": "Optional .blend file path for launch or headless_run.",
            },
            "text": {
                "type": "STRING",
                "description": "3D text content when object_type is TEXT.",
            },
        },
        "required": ["action"],
    },
    "handler": blender_mcp,
}
