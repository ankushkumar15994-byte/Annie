"""
Standalone Model Context Protocol (MCP) stdio server for Blender.

Zero external pip dependencies — implements MCP JSON-RPC 2.0 over stdin/stdout
(`initialize`, `tools/list`, `tools/call`) and bridges directly to Blender via
`actions/blender_mcp.py` (socket 127.0.0.1:9876 + auto-launch/install/headless).

Can be registered in Antigravity, Claude Desktop, Cursor, or any MCP client:
  command: python
  args: ["c:/Users/ANKUSH/Downloads/Annie/mcp_servers/blender_mcp_server.py"]
"""
from __future__ import annotations

import json
from pathlib import Path
import sys

_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from actions.blender_mcp import (  # noqa: E402
    find_blender_executables,
    install_addon,
    is_blender_mcp_alive,
    launch_blender,
    send_blender_command,
    _headless_run,
)

SERVER_INFO = {"name": "annie-blender-mcp", "version": "1.0.0"}
PROTOCOL_VERSION = "2024-11-05"

MCP_TOOLS = [
    {
        "name": "blender_status",
        "description": "Detect installed Blender executables, addon status, and test live MCP bridge connection (127.0.0.1:9876).",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "launch_blender",
        "description": "Launch Blender GUI with the Annie/Ultron MCP socket server enabled automatically on port 9876.",
        "inputSchema": {
            "type": "object",
            "properties": {"blend_file": {"type": "string", "description": "Optional .blend file to open"}},
        },
    },
    {
        "name": "install_blender_addon",
        "description": "Install annie_blender_mcp.py into Blender's local addons directory.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "get_scene_info",
        "description": "Get detailed info about the current Blender scene, objects, materials, cameras, and render settings.",
        "inputSchema": {"type": "object", "properties": {}},
    },
    {
        "name": "get_object_info",
        "description": "Get detailed geometry, transform, modifier, and material info for a named object in Blender.",
        "inputSchema": {
            "type": "object",
            "properties": {"object_name": {"type": "string"}},
            "required": ["object_name"],
        },
    },
    {
        "name": "execute_blender_code",
        "description": "Execute arbitrary Python code using `bpy` inside the running Blender instance (or pass headless=true).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "code": {"type": "string", "description": "Python script using bpy"},
                "headless": {"type": "boolean", "description": "Run via blender --background if GUI isn't used"},
            },
            "required": ["code"],
        },
    },
    {
        "name": "create_object",
        "description": "Create a 3D mesh primitive, light, camera, text, or empty in Blender.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "type": {"type": "string", "description": "CUBE, SPHERE, CYLINDER, CONE, TORUS, PLANE, MONKEY, CAMERA, AREA, SUN, POINT, TEXT"},
                "name": {"type": "string"},
                "location": {"type": "array", "items": {"type": "number"}},
                "rotation": {"type": "array", "items": {"type": "number"}},
                "scale": {"type": "array", "items": {"type": "number"}},
                "color": {"type": "array", "items": {"type": "number"}},
                "text": {"type": "string"},
            },
            "required": ["type"],
        },
    },
    {
        "name": "modify_object",
        "description": "Transform, rename, toggle visibility, or add modifiers (SUBSURF, BEVEL, ARRAY, MIRROR, SOLIDIFY) on an object.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "name": {"type": "string"},
                "new_name": {"type": "string"},
                "location": {"type": "array", "items": {"type": "number"}},
                "rotation": {"type": "array", "items": {"type": "number"}},
                "scale": {"type": "array", "items": {"type": "number"}},
                "add_modifier": {"type": "string"},
            },
            "required": ["name"],
        },
    },
    {
        "name": "delete_object",
        "description": "Delete an object from the active Blender scene.",
        "inputSchema": {
            "type": "object",
            "properties": {"name": {"type": "string"}},
            "required": ["name"],
        },
    },
    {
        "name": "set_material",
        "description": "Create/update a Principled BSDF PBR material on an object (color, metallic, roughness, emission, transmission).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "object_name": {"type": "string"},
                "color": {"type": "array", "items": {"type": "number"}},
                "metallic": {"type": "number"},
                "roughness": {"type": "number"},
                "emission_color": {"type": "array", "items": {"type": "number"}},
                "emission_strength": {"type": "number"},
                "transmission": {"type": "number"},
            },
            "required": ["object_name"],
        },
    },
    {
        "name": "setup_lighting",
        "description": "Apply lighting preset in Blender: studio, ultron_crimson, cyberpunk, or daylight.",
        "inputSchema": {
            "type": "object",
            "properties": {"preset": {"type": "string"}},
        },
    },
    {
        "name": "setup_camera",
        "description": "Move and aim the active camera at a target object or coordinates.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "location": {"type": "array", "items": {"type": "number"}},
                "target_object": {"type": "string"},
                "target_location": {"type": "array", "items": {"type": "number"}},
                "lens": {"type": "number"},
            },
        },
    },
    {
        "name": "render_scene",
        "description": "Render the active Blender scene to a PNG file.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "filepath": {"type": "string"},
                "engine": {"type": "string"},
                "samples": {"type": "integer"},
                "resolution_x": {"type": "integer"},
                "resolution_y": {"type": "integer"},
            },
        },
    },
    {
        "name": "get_viewport_screenshot",
        "description": "Capture an OpenGL viewport screenshot to PNG for inspection.",
        "inputSchema": {
            "type": "object",
            "properties": {"filepath": {"type": "string"}},
        },
    },
    {
        "name": "export_scene",
        "description": "Export Blender scene or selection to GLB, GLTF, FBX, OBJ, STL, or BLEND.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "filepath": {"type": "string"},
                "format": {"type": "string"},
                "selected_only": {"type": "boolean"},
            },
            "required": ["filepath"],
        },
    },
]


def _ensure_live() -> None:
    alive, _ = is_blender_mcp_alive()
    if not alive:
        launch_blender(wait_seconds=12.0)


def _call_tool(name: str, args: dict) -> dict:
    if name == "blender_status":
        exes = find_blender_executables()
        alive, info = is_blender_mcp_alive()
        return {"executables": exes, "mcp_bridge_online": alive, "live_info": info}
    if name == "launch_blender":
        return launch_blender(blend_file=args.get("blend_file"))
    if name == "install_blender_addon":
        return install_addon()
    if name == "execute_blender_code" and args.get("headless"):
        return {"output": _headless_run(str(args.get("code", "")))}

    _ensure_live()
    mapping = {
        "get_scene_info": "get_scene_info",
        "get_object_info": "get_object_info",
        "execute_blender_code": "execute_code",
        "create_object": "create_object",
        "modify_object": "modify_object",
        "delete_object": "delete_object",
        "set_material": "set_material",
        "setup_lighting": "setup_lighting",
        "setup_camera": "setup_camera",
        "render_scene": "render_scene",
        "get_viewport_screenshot": "get_viewport_screenshot",
        "export_scene": "export_scene",
    }
    cmd = mapping.get(name)
    if not cmd:
        raise ValueError(f"Unknown MCP tool: {name}")
    return send_blender_command(cmd, args)


def main() -> None:
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            method = req.get("method", "")
            params = req.get("params") or {}

            if method == "initialize":
                resp = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": PROTOCOL_VERSION,
                        "capabilities": {"tools": {}},
                        "serverInfo": SERVER_INFO,
                    },
                }
            elif method in ("notifications/initialized", "notifications/cancelled"):
                continue
            elif method == "tools/list":
                resp = {"jsonrpc": "2.0", "id": req_id, "result": {"tools": MCP_TOOLS}}
            elif method == "tools/call":
                tname = params.get("name", "")
                targs = params.get("arguments") or {}
                out = _call_tool(tname, targs)
                resp = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{"type": "text", "text": json.dumps(out, indent=2, default=str)}],
                        "isError": False,
                    },
                }
            elif method == "ping":
                resp = {"jsonrpc": "2.0", "id": req_id, "result": {}}
            elif req_id is not None:
                resp = {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": f"Method not found: {method}"},
                }
            else:
                continue

            sys.stdout.write(json.dumps(resp) + "\n")
            sys.stdout.flush()
        except Exception as e:
            if req and req.get("id") is not None:
                err_resp = {
                    "jsonrpc": "2.0",
                    "id": req["id"],
                    "result": {"content": [{"type": "text", "text": f"Error: {e}"}], "isError": True},
                }
                sys.stdout.write(json.dumps(err_resp) + "\n")
                sys.stdout.flush()


if __name__ == "__main__":
    main()
