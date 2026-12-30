# Annie & Anatony — Dual-AI Desktop Companion & Workstation OS

A Windows-first Electron + React + Python agentic desktop assistant featuring **two distinct AI characters** (**Annie** and **Anatony**), low-latency bilingual speech recognition (**English & Hindi**), multimodal file/video understanding, workstation automation, and live **Blender 3D MCP** control.

---

## Core Capabilities

- **Dual-Character Interactive Stage (`src/App.tsx`, `src/components/Mascot/`)**
  - Floating chibi widget (`320x380`) with expandable full-stage UI (`640x760`) and holographic HUD (`HolographicHUD`, `UltronCommandCenter`).
  - Address **Annie** directly, command **Anatony** directly, or ask **both** to speak sequentially one by one with distinct voices and avatars.
  - Structured Gemini/ChatGPT-style Markdown answers with **GFM** tables, syntax-aware copy, and **KaTeX** math rendering.

- **Low-Latency Bilingual Voice Engine (`stt_server.py`, `src/services/voice/voiceEngine.ts`)**
  - Local CUDA **Faster-Whisper** (`small`, `float16` with CPU fallback) on port `8055` supporting **English, Hindi (Devanagari), and Hinglish**.
  - RMS Voice Activity Detection (VAD), strict wake-word filtering (`Annie` / `Anatony`) to ignore unrelated room conversations, and immediate `"stop"` / `"ruko"` barge-in interruption.
  - Distinct speech synthesis: fast **gTTS** / neural speech for Annie and local **SAPI5 + Deep-Vocal DSP Warp** (`core/tts.py`) for Anatony.

- **Multi-Provider AI Core & Multimodal Uploads (`src/services/ai/agentCore.ts`)**
  - Supports **Google Gemini**, **Groq**, **OpenAI**, and local offline **Ollama** (with automatic service check and model-capability routing).
  - Drag-and-drop or attach **images, videos (with frame sampling), audio, PDFs, and code/text files** directly in chat.

- **Workstation Automation & MCP Arsenal (`actions/`, `mcp_servers/`, `blender_addon/`)**
  - **53+ Action Modules**: Desktop/window control (`ghost_pilot`, `computer_control`), Microsoft Word `.docx` creation & editing (`file_controller` + `python-docx`), WhatsApp Desktop camera photo/screenshot/text messaging (`send_message` + `screen_processor`), web search & learning (`internet_learner`, `web_search`), Android ADB control (`android_bridge`, `PhoneModal`), system telemetry, and network/security tools.
  - **Blender MCP Bridge (`blender_addon/annie_blender_mcp.py`, `mcp_servers/blender_mcp_server.py`)**: Live TCP socket (`127.0.0.1:9876`) + headless Blender fallback for scene inspection, procedural 3D modeling, materials, cameras, lighting presets, viewport previews, and GLB/FBX/OBJ/STL exports.
  - **Cerebro Memory (`memory/cerebro_graph.py`) & Mobile Dashboard (`dashboard/server.py`)**: Persistent SQLite knowledge graph and companion dashboard server on port `8000`.

---

## Project Structure

```text
Annie/
├── electron/            # Electron main process, native IPC, clipboard, tray, ADB bridge
├── src/
│   ├── components/      # Mascot stage, VRM/Anime avatars, HUD, Settings, Phone/Theme modals
│   └── services/        # AgentCore (LLM + tools), VoiceEngine (VAD/TTS), PCSkills, UltronClient
├── actions/             # 53+ auto-discovered Python workstation & automation tools
├── core/                # Action/plugin loaders, Gemini client, TTS DSP warp, undo stack
├── memory/              # Cerebro SQLite knowledge graph, config manager, workspace presets
├── dashboard/           # Mobile/web companion server & static HUD assets
├── mcp_servers/         # Standalone Blender MCP server & config template
├── blender_addon/       # Blender live socket addon (annie_blender_mcp.py)
├── stt_server.py        # FastAPI unified Whisper STT, TTS, and Anatony tool server (:8055)
├── START_ANNIE.bat      # Windows smart launcher (builds app, starts backend + Electron)
└── SILENT_START.vbs     # Windowless Windows launcher helper
```

---

## Getting Started (Windows)

### 1. Prerequisites
- **Node.js** 20+ and **npm**
- **Python 3.11+** (CUDA GPU optional for `faster-whisper` `float16` acceleration)
- *(Optional)* **Ollama** for local offline models, **Blender** for 3D MCP, and Android **ADB** for phone controls

### 2. Install Frontend Dependencies
```powershell
npm install
```

### 3. Configure API Keys (Kept Out of Git)
Copy the example config to `config/api_keys.json` and fill in your credentials:
```powershell
Copy-Item config/api_keys.json.example config/api_keys.json
```
> `config/api_keys.json`, `.env`, local databases (`memory/*.db`), and log files are ignored by `.gitignore` and never committed. You can also configure Gemini, Groq, Ollama, and language preferences directly from the in-app **Settings** modal.

### 4. Run the App
Use the included smart launcher:
```powershell
.\START_ANNIE.bat
```
Or start backend and frontend manually in separate terminals:
```powershell
python stt_server.py
npm run dev
```

---

## Useful Scripts

- `npm run build` — Type-check with TypeScript and build renderer + Electron bundles (`dist/` and `dist-electron/`)
- `npm run lint` — Run `oxlint` across the frontend codebase
- `npm run dist` — Package Windows installers via `electron-builder`
