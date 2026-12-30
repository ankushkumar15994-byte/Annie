"""
Annie & Ultron Blender MCP Add-on (TCP JSON Socket Bridge on 127.0.0.1:9876).

Compatible with:
  - Annie / Ultron `actions/blender_mcp.py`
  - Standard MCP stdio server `mcp_servers/blender_mcp_server.py`
  - External `blender-mcp` / `mcp-for-blender` JSON socket clients

Install in Blender:
  Edit -> Preferences -> Add-ons -> Install... -> select this file, OR
  let Annie auto-install / auto-launch Blender with the bridge enabled!
"""

bl_info = {
    "name": "Annie & Ultron Blender MCP Bridge",
    "author": "Annie + Ultron AI",
    "version": (1, 0, 0),
    "blender": (3, 0, 0),
    "location": "View3D > Sidebar (N) > Annie MCP",
    "description": "Live TCP JSON MCP bridge allowing Annie, Ultron, and MCP clients to model, light, animate, and render freely inside Blender.",
    "category": "Interface",
}

import contextlib
import io
import json
import math
import os
from pathlib import Path
import queue
import socket
import tempfile
import threading
import traceback

import bpy
from mathutils import Euler


class _BlenderMCPServer:
    def __init__(self, host: str = "127.0.0.1", port: int = 9876):
        self.host = host
        self.port = port
        self.running = False
        self.sock: socket.socket | None = None
        self.thread: threading.Thread | None = None
        self._cmd_queue: queue.Queue = queue.Queue()
        self._timer_registered = False

    def start(self) -> tuple[bool, str]:
        if self.running:
            return True, f"Blender MCP Server already listening on {self.host}:{self.port}"

        try:
            srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            srv.bind((self.host, self.port))
            srv.listen(8)
            srv.settimeout(1.0)
            self.sock = srv
        except Exception as e:
            return False, f"Failed to bind {self.host}:{self.port}: {e}"

        self.running = True
        if not self._timer_registered:
            bpy.app.timers.register(self._process_main_thread_queue, persistent=True)
            self._timer_registered = True

        self.thread = threading.Thread(target=self._accept_loop, daemon=True, name="AnnieBlenderMCP")
        self.thread.start()
        return True, f"Blender MCP Server listening on {self.host}:{self.port}"

    def stop(self) -> None:
        self.running = False
        if self.sock is not None:
            try:
                self.sock.close()
            except Exception:
                pass
            self.sock = None

    def _accept_loop(self) -> None:
        while self.running and self.sock is not None:
            try:
                conn, _addr = self.sock.accept()
                threading.Thread(
                    target=self._handle_client,
                    args=(conn,),
                    daemon=True,
                ).start()
            except socket.timeout:
                continue
            except OSError:
                break
            except Exception:
                continue

    def _handle_client(self, conn: socket.socket) -> None:
        try:
            conn.settimeout(60.0)
            buf = b""
            while self.running:
                chunk = conn.recv(65536)
                if not chunk:
                    break
                buf += chunk
                # Support both newline-framed and single-shot complete JSON payloads
                try:
                    text = buf.decode("utf-8").strip()
                    if not text:
                        continue
                    payload = json.loads(text)
                    buf = b""
                    response = self._dispatch_on_main_thread(payload)
                    conn.sendall((json.dumps(response, default=str) + "\n").encode("utf-8"))
                    break
                except json.JSONDecodeError:
                    # Handle multiple newline-separated JSON requests if present
                    if b"\n" in buf:
                        line, rest = buf.split(b"\n", 1)
                        try:
                            payload = json.loads(line.decode("utf-8").strip())
                            buf = rest
                            response = self._dispatch_on_main_thread(payload)
                            conn.sendall((json.dumps(response, default=str) + "\n").encode("utf-8"))
                            break
                        except json.JSONDecodeError:
                            continue
                    continue
        except Exception as e:
            try:
                err_resp = {"status": "error", "message": str(e)}
                conn.sendall((json.dumps(err_resp) + "\n").encode("utf-8"))
            except Exception:
                pass
        finally:
            try:
                conn.close()
            except Exception:
                pass

    def _dispatch_on_main_thread(self, payload: dict) -> dict:
        done_evt = threading.Event()
        holder: dict = {}
        self._cmd_queue.put((payload, done_evt, holder))
        # Wait up to 90s for heavy renders / geometry generation
        if not done_evt.wait(timeout=90.0):
            return {"status": "error", "message": "Timed out waiting for Blender main thread execution."}
        return holder.get("response", {"status": "error", "message": "Empty response"})

    def _process_main_thread_queue(self):
        while not self._cmd_queue.empty():
            try:
                payload, done_evt, holder = self._cmd_queue.get_nowait()
            except queue.Empty:
                break
            try:
                holder["response"] = _execute_command(payload)
            except Exception as e:
                holder["response"] = {
                    "status": "error",
                    "message": str(e),
                    "traceback": traceback.format_exc(),
                }
            finally:
                done_evt.set()
        return 0.05 if self.running else None


_SERVER = _BlenderMCPServer()


def _set_principled_input(bsdf, names: tuple[str, ...], value) -> None:
    for name in names:
        sock = bsdf.inputs.get(name)
        if sock is not None:
            sock.default_value = value
            return


def _ensure_rgba(color, default=(0.8, 0.8, 0.8, 1.0)) -> tuple[float, float, float, float]:
    if not isinstance(color, (list, tuple)) or len(color) < 3:
        return default
    r, g, b = float(color[0]), float(color[1]), float(color[2])
    a = float(color[3]) if len(color) >= 4 else 1.0
    if max(r, g, b) > 1.0:
        r, g, b = r / 255.0, g / 255.0, b / 255.0
    return (r, g, b, a)


def _cmd_ping(_params: dict) -> dict:
    return {
        "status": "success",
        "result": {
            "bridge": "Annie & Ultron Blender MCP",
            "blender_version": bpy.app.version_string,
            "scene": bpy.context.scene.name if bpy.context.scene else "",
        },
    }


def _cmd_get_scene_info(_params: dict) -> dict:
    scene = bpy.context.scene
    objects = []
    for obj in scene.objects:
        mats = [m.name for m in obj.data.materials if m] if hasattr(obj.data, "materials") and obj.data else []
        objects.append({
            "name": obj.name,
            "type": obj.type,
            "location": [round(v, 4) for v in obj.location],
            "rotation_deg": [round(math.degrees(v), 2) for v in obj.rotation_euler],
            "scale": [round(v, 4) for v in obj.scale],
            "dimensions": [round(v, 4) for v in obj.dimensions],
            "visible": obj.visible_get(),
            "materials": mats,
        })
    return {
        "status": "success",
        "result": {
            "blender_version": bpy.app.version_string,
            "scene_name": scene.name,
            "filepath": bpy.data.filepath or "(unsaved)",
            "render_engine": scene.render.engine,
            "resolution": [scene.render.resolution_x, scene.render.resolution_y],
            "fps": scene.render.fps,
            "frame_current": scene.frame_current,
            "frame_range": [scene.frame_start, scene.frame_end],
            "active_camera": scene.camera.name if scene.camera else None,
            "object_count": len(objects),
            "objects": objects,
        },
    }


def _cmd_get_object_info(params: dict) -> dict:
    name = params.get("name") or params.get("object_name")
    if not name or name not in bpy.data.objects:
        return {"status": "error", "message": f"Object '{name}' not found in scene."}
    obj = bpy.data.objects[name]
    info = {
        "name": obj.name,
        "type": obj.type,
        "location": [round(v, 4) for v in obj.location],
        "rotation_deg": [round(math.degrees(v), 2) for v in obj.rotation_euler],
        "scale": [round(v, 4) for v in obj.scale],
        "dimensions": [round(v, 4) for v in obj.dimensions],
        "parent": obj.parent.name if obj.parent else None,
        "children": [c.name for c in obj.children],
        "modifiers": [{"name": m.name, "type": m.type} for m in obj.modifiers],
        "materials": [m.name for m in obj.data.materials if m] if hasattr(obj.data, "materials") and obj.data else [],
    }
    if obj.type == "MESH" and obj.data:
        info["mesh"] = {
            "vertices": len(obj.data.vertices),
            "edges": len(obj.data.edges),
            "polygons": len(obj.data.polygons),
        }
    return {"status": "success", "result": info}


def _cmd_execute_code(params: dict) -> dict:
    code = params.get("code", "")
    if not code or not str(code).strip():
        return {"status": "error", "message": "No Python code provided."}

    stdout_buf = io.StringIO()
    stderr_buf = io.StringIO()
    ns = {"bpy": bpy, "math": math, "Path": Path, "__builtins__": __builtins__}
    with contextlib.redirect_stdout(stdout_buf), contextlib.redirect_stderr(stderr_buf):
        exec(code, ns, ns)

    result_val = ns.get("result")
    return {
        "status": "success",
        "result": {
            "stdout": stdout_buf.getvalue(),
            "stderr": stderr_buf.getvalue(),
            "return_value": result_val,
            "objects": [o.name for o in bpy.context.scene.objects],
        },
    }


def _cmd_create_object(params: dict) -> dict:
    obj_type = str(params.get("type", "CUBE")).upper()
    name = params.get("name")
    location = params.get("location", [0, 0, 0])
    rotation = params.get("rotation", [0, 0, 0])
    scale = params.get("scale", [1, 1, 1])

    loc = tuple(float(v) for v in (location[:3] if len(location) >= 3 else [0, 0, 0]))
    rot = tuple(math.radians(float(v)) for v in (rotation[:3] if len(rotation) >= 3 else [0, 0, 0]))

    if obj_type == "CUBE":
        bpy.ops.mesh.primitive_cube_add(location=loc, rotation=rot)
    elif obj_type in ("SPHERE", "UV_SPHERE"):
        bpy.ops.mesh.primitive_uv_sphere_add(location=loc, rotation=rot)
    elif obj_type in ("ICOSPHERE", "ICO_SPHERE"):
        bpy.ops.mesh.primitive_ico_sphere_add(location=loc, rotation=rot)
    elif obj_type == "CYLINDER":
        bpy.ops.mesh.primitive_cylinder_add(location=loc, rotation=rot)
    elif obj_type == "CONE":
        bpy.ops.mesh.primitive_cone_add(location=loc, rotation=rot)
    elif obj_type == "TORUS":
        bpy.ops.mesh.primitive_torus_add(location=loc, rotation=rot)
    elif obj_type == "PLANE":
        bpy.ops.mesh.primitive_plane_add(location=loc, rotation=rot)
    elif obj_type == "MONKEY":
        bpy.ops.mesh.primitive_monkey_add(location=loc, rotation=rot)
    elif obj_type == "CAMERA":
        bpy.ops.object.camera_add(location=loc, rotation=rot)
        if bpy.context.scene.camera is None:
            bpy.context.scene.camera = bpy.context.active_object
    elif obj_type in ("LIGHT", "POINT", "SUN", "AREA", "SPOT"):
        ltype = "AREA" if obj_type == "LIGHT" else obj_type
        bpy.ops.object.light_add(type=ltype, location=loc, rotation=rot)
    elif obj_type == "TEXT":
        bpy.ops.object.text_add(location=loc, rotation=rot)
        if params.get("text"):
            bpy.context.active_object.data.body = str(params["text"])
    elif obj_type == "EMPTY":
        bpy.ops.object.empty_add(location=loc, rotation=rot)
    else:
        return {"status": "error", "message": f"Unsupported object type: {obj_type}"}

    obj = bpy.context.active_object
    if len(scale) >= 3:
        obj.scale = tuple(float(v) for v in scale[:3])
    if name:
        obj.name = str(name)

    if params.get("color") and hasattr(obj.data, "materials"):
        _cmd_set_material({"object_name": obj.name, "color": params["color"]})

    return {
        "status": "success",
        "result": {
            "name": obj.name,
            "type": obj.type,
            "location": [round(v, 4) for v in obj.location],
            "scale": [round(v, 4) for v in obj.scale],
        },
    }


def _cmd_modify_object(params: dict) -> dict:
    name = params.get("name") or params.get("object_name")
    if not name or name not in bpy.data.objects:
        return {"status": "error", "message": f"Object '{name}' not found."}
    obj = bpy.data.objects[name]

    if "new_name" in params and params["new_name"]:
        obj.name = str(params["new_name"])
    if "location" in params and len(params["location"]) >= 3:
        obj.location = tuple(float(v) for v in params["location"][:3])
    if "rotation" in params and len(params["rotation"]) >= 3:
        obj.rotation_euler = Euler(tuple(math.radians(float(v)) for v in params["rotation"][:3]), "XYZ")
    if "scale" in params and len(params["scale"]) >= 3:
        obj.scale = tuple(float(v) for v in params["scale"][:3])
    if "visible" in params:
        obj.hide_viewport = not bool(params["visible"])
        obj.hide_render = not bool(params["visible"])

    mod_type = params.get("add_modifier")
    if mod_type:
        mtype = str(mod_type).upper()
        mod = obj.modifiers.new(name=f"MCP_{mtype}", type=mtype)
        if mtype == "SUBSURF" and hasattr(mod, "levels"):
            mod.levels = int(params.get("levels", 2))
            mod.render_levels = int(params.get("levels", 2))
        elif mtype == "BEVEL" and hasattr(mod, "width"):
            mod.width = float(params.get("width", 0.04))
            mod.segments = int(params.get("segments", 3))
        elif mtype == "ARRAY" and hasattr(mod, "count"):
            mod.count = int(params.get("count", 3))

    return {
        "status": "success",
        "result": {
            "name": obj.name,
            "location": [round(v, 4) for v in obj.location],
            "rotation_deg": [round(math.degrees(v), 2) for v in obj.rotation_euler],
            "scale": [round(v, 4) for v in obj.scale],
        },
    }


def _cmd_delete_object(params: dict) -> dict:
    name = params.get("name") or params.get("object_name")
    if not name or name not in bpy.data.objects:
        return {"status": "error", "message": f"Object '{name}' not found."}
    obj = bpy.data.objects[name]
    bpy.data.objects.remove(obj, do_unlink=True)
    return {"status": "success", "result": {"deleted": name}}


def _cmd_set_material(params: dict) -> dict:
    obj_name = params.get("object_name") or params.get("name")
    if not obj_name or obj_name not in bpy.data.objects:
        return {"status": "error", "message": f"Object '{obj_name}' not found."}
    obj = bpy.data.objects[obj_name]
    if not hasattr(obj.data, "materials"):
        return {"status": "error", "message": f"Object '{obj_name}' does not support materials."}

    mat_name = params.get("material_name") or f"MCP_{obj.name}_Mat"
    mat = bpy.data.materials.get(mat_name) or bpy.data.materials.new(name=mat_name)
    if hasattr(mat, "use_nodes") and not mat.use_nodes:
        mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")

    if "color" in params and params["color"] is not None:
        _set_principled_input(bsdf, ("Base Color",), _ensure_rgba(params["color"]))
    if "metallic" in params:
        _set_principled_input(bsdf, ("Metallic",), float(params["metallic"]))
    if "roughness" in params:
        _set_principled_input(bsdf, ("Roughness",), float(params["roughness"]))
    if "emission_color" in params and params["emission_color"] is not None:
        _set_principled_input(bsdf, ("Emission Color", "Emission"), _ensure_rgba(params["emission_color"]))
    if "emission_strength" in params:
        _set_principled_input(bsdf, ("Emission Strength",), float(params["emission_strength"]))
    if "transmission" in params:
        _set_principled_input(bsdf, ("Transmission Weight", "Transmission"), float(params["transmission"]))

    if len(obj.data.materials) == 0:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat

    return {"status": "success", "result": {"object": obj.name, "material": mat.name}}


def _cmd_setup_lighting(params: dict) -> dict:
    preset = str(params.get("preset", "studio")).lower()
    scene = bpy.context.scene

    # Remove old MCP lights so presets stay clean
    for o in list(scene.objects):
        if o.type == "LIGHT" and o.name.startswith("MCP_Light_"):
            bpy.data.objects.remove(o, do_unlink=True)

    configs = {
        "studio": [
            ("MCP_Light_Key", "AREA", (4.5, -4.5, 5.0), (1.0, 0.96, 0.92), 600, 3.0),
            ("MCP_Light_Fill", "AREA", (-5.0, -3.0, 3.0), (0.85, 0.92, 1.0), 250, 4.0),
            ("MCP_Light_Rim", "AREA", (0.0, 5.5, 4.0), (0.95, 0.97, 1.0), 400, 2.5),
        ],
        "ultron_crimson": [
            ("MCP_Light_Key", "AREA", (4.0, -4.0, 4.5), (1.0, 0.22, 0.22), 750, 2.5),
            ("MCP_Light_Fill", "AREA", (-4.5, -3.5, 2.5), (0.15, 0.72, 1.0), 320, 3.5),
            ("MCP_Light_Rim", "AREA", (0.0, 5.0, 4.0), (1.0, 0.12, 0.18), 550, 2.0),
        ],
        "cyberpunk": [
            ("MCP_Light_Key", "AREA", (4.5, -4.0, 4.0), (1.0, 0.2, 0.7), 650, 2.5),
            ("MCP_Light_Fill", "AREA", (-4.5, -3.0, 3.0), (0.1, 0.9, 1.0), 500, 3.0),
            ("MCP_Light_Rim", "AREA", (0.0, 5.0, 4.5), (0.55, 0.25, 1.0), 450, 2.5),
        ],
        "daylight": [
            ("MCP_Light_Sun", "SUN", (5.0, -5.0, 8.0), (1.0, 0.98, 0.92), 4.0, 0.5),
            ("MCP_Light_Sky", "AREA", (-4.0, 4.0, 6.0), (0.75, 0.88, 1.0), 220, 5.0),
        ],
    }

    chosen = configs.get(preset, configs["studio"])
    created = []
    for lname, ltype, loc, col, energy, size in chosen:
        ldata = bpy.data.lights.new(name=lname, type=ltype)
        ldata.color = col
        ldata.energy = energy
        if hasattr(ldata, "size"):
            ldata.size = size
        lobj = bpy.data.objects.new(name=lname, object_data=ldata)
        lobj.location = loc
        direction = Euler((0, 0, 0))
        scene.collection.objects.link(lobj)
        # Aim toward origin
        vec = -lobj.location
        lobj.rotation_euler = vec.to_track_quat("-Z", "Y").to_euler()
        created.append(lname)

    return {"status": "success", "result": {"preset": preset, "lights": created}}


def _cmd_setup_camera(params: dict) -> dict:
    scene = bpy.context.scene
    cam = scene.camera
    if cam is None:
        bpy.ops.object.camera_add(location=(5, -5, 3.5))
        cam = bpy.context.active_object
        scene.camera = cam

    if "location" in params and len(params["location"]) >= 3:
        cam.location = tuple(float(v) for v in params["location"][:3])
    if "lens" in params:
        cam.data.lens = float(params["lens"])

    target_name = params.get("target_object")
    target_loc = params.get("target_location")
    if target_name and target_name in bpy.data.objects:
        t_obj = bpy.data.objects[target_name]
        vec = t_obj.location - cam.location
        cam.rotation_euler = vec.to_track_quat("-Z", "Y").to_euler()
    elif isinstance(target_loc, (list, tuple)) and len(target_loc) >= 3:
        from mathutils import Vector
        vec = Vector(tuple(float(v) for v in target_loc[:3])) - cam.location
        cam.rotation_euler = vec.to_track_quat("-Z", "Y").to_euler()
    else:
        vec = -cam.location
        cam.rotation_euler = vec.to_track_quat("-Z", "Y").to_euler()

    return {
        "status": "success",
        "result": {
            "camera": cam.name,
            "location": [round(v, 3) for v in cam.location],
            "lens": cam.data.lens,
        },
    }


def _cmd_render_scene(params: dict) -> dict:
    scene = bpy.context.scene
    if scene.camera is None:
        _cmd_setup_camera({"location": [5.5, -5.5, 3.8], "target_location": [0, 0, 0.5]})

    out_path = params.get("filepath")
    if not out_path:
        out_dir = Path(tempfile.gettempdir()) / "annie_blender_renders"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_path = str(out_dir / f"render_{os.getpid()}.png")

    if params.get("engine"):
        eng = str(params["engine"]).upper()
        if eng == "EEVEE":
            enum_ids = {item.identifier for item in scene.render.bl_rna.properties["engine"].enum_items}
            if "BLENDER_EEVEE_NEXT" in enum_ids:
                eng = "BLENDER_EEVEE_NEXT"
            else:
                eng = "BLENDER_EEVEE"
        scene.render.engine = eng
    if params.get("resolution_x"):
        scene.render.resolution_x = int(params["resolution_x"])
    if params.get("resolution_y"):
        scene.render.resolution_y = int(params["resolution_y"])
    if params.get("samples") and scene.render.engine == "CYCLES":
        scene.cycles.samples = int(params["samples"])

    scene.render.filepath = str(out_path)
    scene.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)
    return {"status": "success", "result": {"filepath": str(out_path), "engine": scene.render.engine}}


def _cmd_get_viewport_screenshot(params: dict) -> dict:
    out_path = params.get("filepath")
    if not out_path:
        out_dir = Path(tempfile.gettempdir()) / "annie_blender_renders"
        out_dir.mkdir(parents=True, exist_ok=True)
        out_path = str(out_dir / "viewport_preview.png")

    scene = bpy.context.scene
    prev_path = scene.render.filepath
    prev_res_x = scene.render.resolution_x
    prev_res_y = scene.render.resolution_y
    try:
        scene.render.filepath = str(out_path)
        max_size = int(params.get("max_size", 1024))
        scene.render.resolution_x = max_size
        scene.render.resolution_y = int(max_size * 0.5625)
        bpy.ops.render.opengl(write_still=True)
        return {"status": "success", "result": {"filepath": str(out_path)}}
    finally:
        scene.render.filepath = prev_path
        scene.render.resolution_x = prev_res_x
        scene.render.resolution_y = prev_res_y


def _cmd_export_scene(params: dict) -> dict:
    filepath = params.get("filepath")
    if not filepath:
        return {"status": "error", "message": "filepath is required for export."}
    fmt = str(params.get("format", Path(filepath).suffix.lstrip(".") or "glb")).lower()
    sel = bool(params.get("selected_only", False))
    Path(filepath).parent.mkdir(parents=True, exist_ok=True)

    if fmt in ("glb", "gltf"):
        bpy.ops.export_scene.gltf(
            filepath=str(filepath),
            export_format="GLB" if fmt == "glb" else "GLTF_SEPARATE",
            use_selection=sel,
        )
    elif fmt == "fbx":
        bpy.ops.export_scene.fbx(filepath=str(filepath), use_selection=sel)
    elif fmt == "obj":
        if hasattr(bpy.ops.wm, "obj_export"):
            bpy.ops.wm.obj_export(filepath=str(filepath), export_selected_objects=sel)
        else:
            bpy.ops.export_scene.obj(filepath=str(filepath), use_selection=sel)
    elif fmt == "stl":
        if hasattr(bpy.ops.wm, "stl_export"):
            bpy.ops.wm.stl_export(filepath=str(filepath), export_selected_objects=sel)
        else:
            bpy.ops.export_mesh.stl(filepath=str(filepath), use_selection=sel)
    elif fmt == "blend":
        bpy.ops.wm.save_as_mainfile(filepath=str(filepath))
    else:
        return {"status": "error", "message": f"Unsupported export format: {fmt}"}

    return {"status": "success", "result": {"filepath": str(filepath), "format": fmt}}


def _cmd_vse_edit(params: dict) -> dict:
    """Video Sequence Editor (VSE) timeline editing inside Blender."""
    scene = bpy.context.scene
    if scene.sequence_editor is None:
        scene.sequence_editor_create()
    seq = scene.sequence_editor
    op = str(params.get("vse_op") or params.get("op") or "list_strips").lower().strip()
    channel = int(params.get("channel") or 1)
    frame_start = int(params.get("frame_start") or 1)

    if op == "list_strips":
        strips = [
            {
                "name": s.name,
                "type": s.type,
                "channel": s.channel,
                "frame_start": int(s.frame_start),
                "frame_final_duration": int(s.frame_final_duration),
            }
            for s in seq.sequences_all
        ]
        return {"status": "success", "result": {"count": len(strips), "strips": strips}}

    if op == "add_video":
        fp = params.get("filepath")
        if not fp:
            return {"status": "error", "message": "filepath is required for add_video."}
        strip = seq.sequences.new_movie(
            name=params.get("strip_name") or Path(fp).stem,
            filepath=str(fp),
            channel=channel,
            frame_start=frame_start,
        )
        scene.frame_end = max(scene.frame_end, int(strip.frame_final_end))
        return {"status": "success", "result": {"strip": strip.name, "frame_end": int(strip.frame_final_end)}}

    if op == "add_audio":
        fp = params.get("filepath")
        if not fp:
            return {"status": "error", "message": "filepath is required for add_audio."}
        strip = seq.sequences.new_sound(
            name=params.get("strip_name") or Path(fp).stem,
            filepath=str(fp),
            channel=channel,
            frame_start=frame_start,
        )
        return {"status": "success", "result": {"strip": strip.name}}

    if op == "add_image":
        fp = params.get("filepath")
        if not fp:
            return {"status": "error", "message": "filepath is required for add_image."}
        strip = seq.sequences.new_image(
            name=params.get("strip_name") or Path(fp).stem,
            filepath=str(fp),
            channel=channel,
            frame_start=frame_start,
        )
        dur = int(params.get("duration") or 120)
        strip.frame_final_duration = dur
        return {"status": "success", "result": {"strip": strip.name, "duration": dur}}

    if op == "add_text":
        strip = seq.sequences.new_effect(
            name=params.get("strip_name") or "TitleText",
            type="TEXT",
            channel=channel,
            frame_start=frame_start,
            frame_end=frame_start + int(params.get("duration") or 120),
        )
        strip.text = str(params.get("text") or "Anatony Studio")
        strip.font_size = float(params.get("font_size") or 64)
        return {"status": "success", "result": {"strip": strip.name, "text": strip.text}}

    if op == "delete_strip":
        sname = str(params.get("strip_name") or "")
        target = seq.sequences.get(sname)
        if target is None:
            return {"status": "error", "message": f"Strip '{sname}' not found."}
        seq.sequences.remove(target)
        return {"status": "success", "result": {"deleted": sname}}

    if op == "render_video":
        out_fp = params.get("filepath") or str(Path(tempfile.gettempdir()) / "annie_vse_render.mp4")
        Path(out_fp).parent.mkdir(parents=True, exist_ok=True)
        scene.render.filepath = str(out_fp)
        scene.render.image_settings.file_format = "FFMPEG"
        scene.render.ffmpeg.format = "MPEG4"
        scene.render.ffmpeg.codec = "H264"
        bpy.ops.render.render(animation=True)
        return {"status": "success", "result": {"filepath": str(out_fp)}}

    return {"status": "error", "message": f"Unknown vse_op '{op}'."}


_HANDLERS = {
    "ping": _cmd_ping,
    "get_scene_info": _cmd_get_scene_info,
    "get_object_info": _cmd_get_object_info,
    "execute_code": _cmd_execute_code,
    "execute_blender_code": _cmd_execute_code,
    "create_object": _cmd_create_object,
    "modify_object": _cmd_modify_object,
    "delete_object": _cmd_delete_object,
    "set_material": _cmd_set_material,
    "setup_lighting": _cmd_setup_lighting,
    "setup_camera": _cmd_setup_camera,
    "render_scene": _cmd_render_scene,
    "render": _cmd_render_scene,
    "get_viewport_screenshot": _cmd_get_viewport_screenshot,
    "export_scene": _cmd_export_scene,
    "vse_edit": _cmd_vse_edit,
}


def _execute_command(payload: dict) -> dict:
    cmd_type = str(payload.get("type") or payload.get("command") or "").strip()
    params = payload.get("params") if isinstance(payload.get("params"), dict) else {}
    handler = _HANDLERS.get(cmd_type)
    if handler is None:
        return {
            "status": "error",
            "message": f"Unknown Blender MCP command: '{cmd_type}'. Available: {sorted(_HANDLERS.keys())}",
        }
    return handler(params)


# ── Blender Sidebar Panel (N-Key > Annie MCP) ────────────────────────────────

class ANNIE_OT_StartMCPServer(bpy.types.Operator):
    bl_idname = "annie_mcp.start_server"
    bl_label = "Start Annie/Ultron MCP Server"

    def execute(self, context):
        port = getattr(context.scene, "annie_mcp_port", 9876)
        _SERVER.port = int(port)
        ok, msg = _SERVER.start()
        self.report({"INFO" if ok else "ERROR"}, msg)
        return {"FINISHED"}


class ANNIE_OT_StopMCPServer(bpy.types.Operator):
    bl_idname = "annie_mcp.stop_server"
    bl_label = "Stop MCP Server"

    def execute(self, context):
        _SERVER.stop()
        self.report({"INFO"}, "Blender MCP Server stopped.")
        return {"FINISHED"}


class ANNIE_PT_MCPPanel(bpy.types.Panel):
    bl_label = "Annie & Ultron MCP"
    bl_idname = "ANNIE_PT_MCPPanel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Annie MCP"

    def draw(self, context):
        layout = self.layout
        layout.prop(context.scene, "annie_mcp_port")
        if _SERVER.running:
            layout.label(text=f"Status: ONLINE (:{_SERVER.port})", icon="CHECKMARK")
            layout.operator("annie_mcp.stop_server", icon="PAUSE")
        else:
            layout.label(text="Status: STOPPED", icon="CANCEL")
            layout.operator("annie_mcp.start_server", icon="PLAY")


classes = (ANNIE_OT_StartMCPServer, ANNIE_OT_StopMCPServer, ANNIE_PT_MCPPanel)


def register():
    for cls in classes:
        bpy.utils.register_class(cls)
    bpy.types.Scene.annie_mcp_port = bpy.props.IntProperty(
        name="MCP Port",
        default=9876,
        min=1024,
        max=65535,
    )
    # Auto-start bridge cleanly on register when launched for AI control
    if os.environ.get("ANNIE_BLENDER_AUTOSTART", "1") == "1":
        port = int(os.environ.get("BLENDER_PORT", "9876"))
        _SERVER.port = port
        _SERVER.start()


def unregister():
    _SERVER.stop()
    if hasattr(bpy.types.Scene, "annie_mcp_port"):
        del bpy.types.Scene.annie_mcp_port
    for cls in reversed(classes):
        bpy.utils.unregister_class(cls)


if __name__ == "__main__":
    try:
        unregister()
    except Exception:
        pass
    register()
