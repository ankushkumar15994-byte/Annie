import asyncio
import collections
from contextlib import asynccontextmanager
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import wave
from typing import Any, Optional, cast

import edge_tts
import numpy as np
import uvicorn
from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse

# Ensure project root is importable
BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

# Windows console UTF-8 safety
for _stream in ("stdout", "stderr"):
    try:
        _s = getattr(sys, _stream, None)
        if _s is not None and hasattr(_s, "reconfigure"):
            _s.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from core import confirm as confirm_gate
from core import undo as undo_stack
from core.action_loader import discover_actions
from core.plugin_loader import discover_plugins
from memory import config_manager as cfg_mgr
from memory import memory_manager as mem_mgr

@asynccontextmanager
async def _lifespan(_app: FastAPI):
    threading.Thread(target=_get_whisper_model, daemon=True, name="WhisperPreload").start()
    yield


app = FastAPI(title="Annie + Anatony Unified AI Backend", lifespan=_lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

model = None
_MODEL_LOCK = threading.Lock()


def _get_whisper_model():
    global model
    if model is not None:
        return model
    with _MODEL_LOCK:
        if model is None:
            from faster_whisper import WhisperModel
            print("Loading Whisper small model (multilingual EN + HI)...")
            try:
                model = WhisperModel("small", device="cuda", compute_type="float16")
                print("Whisper small model loaded on CUDA float16!")
            except Exception as e:
                print(f"CUDA small failed ({e}), falling back to base CPU...")
                model = WhisperModel("base", device="cpu", compute_type="int8")
                print("Whisper base model loaded on CPU!")
    return model


# ── Event Bus for Real-Time HUD / SSE Streaming ──────────────────────────────
_EVENT_LOCK = threading.Lock()
_EVENT_SEQ = 0
_EVENT_HISTORY: collections.deque[dict] = collections.deque(maxlen=250)
_SSE_SUBSCRIBERS: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = []

_ACTIVE_TASK = {
    "name": "IDLE",
    "category": "IDLE",
    "label": "SYSTEM STANDBY",
    "details": "All protocols nominal",
    "updatedAt": time.time(),
}
_PENDING_CONFIRM: Optional[dict] = None
_VIDEO_PLAYING = False
_VIDEO_MUTED = False
_VIDEO_SOURCE = ""

# Background Dashboard state
_DASHBOARD_THREAD: Optional[threading.Thread] = None
_DASHBOARD_INFO: dict = {"running": False, "url": "", "port": 8000, "key": ""}

# Task-to-HUD-Category mapper
_TASK_CATEGORY_MAP = {
    "web_search": "SEARCH",
    "web_autopilot": "SEARCH",
    "bounty_hunter": "SEARCH",
    "flight_finder": "SEARCH",
    "purge_protocol": "PURGE",
    "ghost_pilot": "GHOST",
    "computer_control": "GHOST",
    "drone_swarm": "SWARM",
    "sentry_protocol": "SENTRY",
    "biometric_sentinel": "SENTRY",
    "network_auditor": "SENTRY",
    "network_scanner": "SENTRY",
    "airspace_sentinel": "SENTRY",
    "system_status": "MATRIX",
    "war_room": "MATRIX",
    "chronos_predictive": "MATRIX",
    "cloud_watchtower": "MATRIX",
    "code_helper": "CODE",
    "dev_agent": "CODE",
    "git_sentinel": "CODE",
    "system_command": "CODE",
    "file_processor": "CODE",
    "self_evolution": "CODE",
    "audio_matrix": "SONIC",
    "voice_matrix": "SONIC",
    "video_player": "SONIC",
    "youtube_video": "SONIC",
    "media_controller": "SONIC",
    "media_editor": "SONIC",
    "workspace_matrix": "WORKSPACE",
    "desktop_control": "WORKSPACE",
    "macro_protocol": "WORKSPACE",
    "iot_overlord": "WORKSPACE",
    "blender_mcp": "WORKSPACE",
    "internet_learn": "SEARCH",
    "cerebro_memory": "COGNITION",
    "workspace_recall": "COGNITION",
    "save_memory": "COGNITION",
    "recall_memory": "COGNITION",
}


def _emit_event(event_type: str, payload: dict) -> None:
    global _EVENT_SEQ
    with _EVENT_LOCK:
        _EVENT_SEQ += 1
        evt = {
            "id": _EVENT_SEQ,
            "type": event_type,
            "timestamp": time.time(),
            "payload": payload,
        }
        _EVENT_HISTORY.append(evt)
        subs = list(_SSE_SUBSCRIBERS)

    for loop, q in subs:
        try:
            loop.call_soon_threadsafe(q.put_nowait, evt)
        except Exception:
            pass


class PlayerBridge:
    """Bridges Ultron action callbacks (player.*) to Annie's React/Electron HUD via SSE."""

    def write_log(self, msg: str) -> None:
        text = msg.strip() if msg else ""
        if text:
            print(f"[UltronLog] {text}")
            _emit_event("log", {"text": text})

    def set_active_task(self, task_name: Optional[str], label: str = "", details: str = "") -> None:
        global _ACTIVE_TASK
        if not task_name:
            _ACTIVE_TASK = {
                "name": "IDLE",
                "category": "IDLE",
                "label": "SYSTEM STANDBY",
                "details": "",
                "updatedAt": time.time(),
            }
        else:
            cat = _TASK_CATEGORY_MAP.get(task_name.lower(), task_name.upper())
            if cat not in (
                "IDLE", "SEARCH", "PURGE", "GHOST", "SWARM",
                "SENTRY", "MATRIX", "CODE", "SONIC", "WORKSPACE", "COGNITION",
            ):
                cat = "MATRIX"
            _ACTIVE_TASK = {
                "name": task_name,
                "category": cat,
                "label": label or task_name.replace("_", " ").upper(),
                "details": details or "",
                "updatedAt": time.time(),
            }
        _emit_event("task", dict(_ACTIVE_TASK))

    def show_content(self, title: str, content: str) -> None:
        _emit_event("content", {"title": title, "content": content})

    def show_video(self, source: str, title: str = "") -> None:
        global _VIDEO_PLAYING, _VIDEO_SOURCE
        _VIDEO_PLAYING = True
        _VIDEO_SOURCE = source
        _emit_event("video", {"action": "play", "source": _VIDEO_SOURCE, "title": title})

    def stop_video(self) -> None:
        global _VIDEO_PLAYING, _VIDEO_SOURCE
        _VIDEO_PLAYING = False
        _VIDEO_SOURCE = ""
        _emit_event("video", {"action": "stop"})

    def set_video_muted(self, muted: bool) -> None:
        global _VIDEO_MUTED
        _VIDEO_MUTED = muted
        _emit_event("video", {"action": "mute", "muted": _VIDEO_MUTED})

    def video_is_playing(self) -> bool:
        return _VIDEO_PLAYING

    def speak(self, text: str) -> None:
        clean = text.strip() if text else ""
        if clean:
            _emit_event("speak", {"text": clean})

    def request_say(self, text: str) -> None:
        self.speak(text)


player_bridge = PlayerBridge()

# Bind Ultron confirmation gate to SSE events
def _on_confirm_show(title: str, detail: str) -> None:
    global _PENDING_CONFIRM
    _PENDING_CONFIRM = {"title": title, "detail": detail, "at": time.time()}
    _emit_event("confirm_show", _PENDING_CONFIRM)


def _on_confirm_hide() -> None:
    global _PENDING_CONFIRM
    _PENDING_CONFIRM = None
    _emit_event("confirm_hide", {})


confirm_gate.bind(_on_confirm_show, _on_confirm_hide, player_bridge.write_log)

# Wire Project Minority gesture events to SSE
try:
    from actions.gesture_control import set_gesture_callback
    set_gesture_callback(lambda g: _emit_event("gesture", {"gesture": g}))
except Exception:
    pass

# Discover Ultron actions & plugins
action_registry = discover_actions(BASE_DIR / "actions", logger=lambda m: print(f"[Actions] {m}"))
plugin_registry = discover_plugins(
    BASE_DIR / "plugins",
    core_tool_names=action_registry.names(),
    logger=lambda m: print(f"[Plugins] {m}"),
    notify=player_bridge.write_log,
)

# Wire Project Prometheus (self-evolution hot-reloader)
try:
    from actions.self_evolution import set_live_registries
    set_live_registries(action_registry, plugin_registry)
except Exception as e:
    print(f"[Prometheus] Registry hook failed: {e}")

# ── Inline Core Tools (from Ultron main.py) ──────────────────────────────────
INLINE_TOOLS: list[dict] = [
    {
        "name": "system_status",
        "description": (
            "Returns real-time system metrics: CPU usage, RAM, GPU load, CPU temperature, "
            "uptime, and process count. Use when the user asks about computer performance, "
            "temperature, memory, or resource usage."
        ),
        "parameters": {"type": "OBJECT", "properties": {}},
    },
    {
        "name": "screen_process",
        "description": (
            "Captures the screen or webcam image so it can be analyzed. "
            "Use when the user asks what is on screen or to look at the webcam."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "angle": {"type": "STRING", "description": "'screen' or 'camera'"},
                "text": {"type": "STRING", "description": "Question or instruction about the capture"},
            },
            "required": ["text"],
        },
    },
    {
        "name": "manage_monitor",
        "description": (
            "Add, remove, or list background news/topic monitors. "
            "Use action='add', 'remove', or 'list'."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "action": {"type": "STRING", "description": "add | remove | list"},
                "topic": {"type": "STRING", "description": "Topic to monitor"},
            },
            "required": ["action"],
        },
    },
    {
        "name": "save_memory",
        "description": (
            "Save an important personal fact about the Boss/Master to persistent long-term memory. "
            "Categories: identity, preferences, projects, relationships, wishes, notes."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "category": {"type": "STRING", "description": "identity | preferences | projects | relationships | wishes | notes"},
                "key": {"type": "STRING", "description": "Short snake_case key"},
                "value": {"type": "STRING", "description": "Concise fact value"},
            },
            "required": ["category", "key", "value"],
        },
    },
    {
        "name": "recall_memory",
        "description": "Search or list long-term memories stored in Ultron's persistent memory store.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "query": {"type": "STRING", "description": "Keyword to search, or empty for all memories"},
            },
            "required": [],
        },
    },
    {
        "name": "undo",
        "description": (
            "Reverse the last reversible change Anatony/Annie made to the PC (moved/written files, "
            "volume, brightness, settings). Use action='undo' or action='list'."
        ),
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "action": {"type": "STRING", "description": "undo (default) | list"},
            },
            "required": [],
        },
    },
]


def _run_inline_tool(name: str, params: dict) -> Optional[str]:
    if name == "system_status":
        from actions.system_monitor import get_system_status
        status_res = get_system_status()
        return status_res if isinstance(status_res, str) else json.dumps(status_res, indent=2, default=str)

    if name == "screen_process":
        from actions.screen_processor import capture_camera_to_file, capture_screen_to_file
        angle = (params.get("angle") or "screen").lower().strip()
        try:
            out_path, img_bytes, mime = (
                capture_camera_to_file() if angle == "camera" else capture_screen_to_file()
            )
            import base64
            b64 = base64.b64encode(img_bytes).decode("ascii")
            _emit_event(
                "vision_capture",
                {
                    "angle": angle,
                    "mime": mime,
                    "path": str(out_path),
                    "base64": f"data:{mime};base64,{b64}",
                },
            )
            return (
                f"Captured {angle} frame ({len(img_bytes)} bytes, {mime}). "
                f"Saved file path: {out_path}. Visual frame dispatched to HUD. "
                f"To send this actual image via WhatsApp or Telegram, pass media_path='{out_path}' to send_message."
            )
        except Exception as e:
            return f"Capture failed ({angle}): {e}"

    if name == "manage_monitor":
        from actions.background_monitor import add_monitor, list_monitors, remove_monitor
        act = (params.get("action") or "list").lower().strip()
        topic = (params.get("topic") or "").strip()
        if act == "add":
            return add_monitor(topic)
        if act == "remove":
            return remove_monitor(topic)
        topics = list_monitors()
        return "Monitored topics:\n" + ("\n".join(f"- {t}" for t in topics) if topics else "None active.")

    if name == "save_memory":
        cat = (params.get("category") or "notes").strip()
        key = (params.get("key") or "note").strip()
        val = (params.get("value") or "").strip()
        return mem_mgr.remember(key, val, category=cat)

    if name == "recall_memory":
        q = (params.get("query") or "").strip()
        if q:
            return mem_mgr.search_memory(q)
        mem = mem_mgr.load_memory()
        return mem_mgr.format_memory_for_prompt(mem) or "No persistent memories recorded yet."

    if name == "undo":
        act = (params.get("action") or "undo").lower().strip()
        if act == "list":
            hist = undo_stack.history()
            return "Undo stack:\n" + ("\n".join(f"{i+1}. {h}" for i, h in enumerate(hist)) if hist else "Nothing to undo.")
        res = undo_stack.undo_last()
        _emit_event("undo_changed", {"history": undo_stack.history()})
        return res

    return None


# ── Whisper STT Endpoint ─────────────────────────────────────────────────────
@app.post("/v1/audio/transcriptions")
async def transcribe_audio(
    file: UploadFile = File(...),
    model_name: str = Form(default="whisper-1"),
    language: str = Form(default=None),
):
    w_model = await asyncio.to_thread(_get_whisper_model)

    with tempfile.NamedTemporaryFile(delete=False, suffix=".webm") as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    try:
        lang_arg = None if not language or language.strip().lower() in ("auto", "none", "") else language.strip()

        def _is_hallucination(txt: str, avg_no_speech: float) -> bool:
            clean = txt.strip()
            if not clean:
                return True
            if avg_no_speech > 0.78 and len(clean) < 25:
                return True
            low = clean.lower().strip(".,!?। ")
            # Common Whisper silence hallucinations
            hallucinations = {
                "thank you", "thanks for watching", "thank you for watching",
                "subtitles by", "amara.org", "bye", "you", "mbc", "1.5%", "1,5%",
                "1.5kg", "1kg", "eeeeee", "oh", "hmm",
            }
            if low in hallucinations:
                return True
            tokens = [t.strip(".,!?। ") for t in low.split() if t.strip(".,!?। ")]
            # Repeated tokens (3+ repeats) like "बॉस बॉस बॉस" or "1kg 1kg 1kg"
            if len(tokens) >= 3 and len(set(tokens)) <= 1:
                return True
            if len(set(low.replace(".", "").replace(",", "").split())) <= 1 and len(low) > 10:
                return True
            return False

        def _has_arabic_urdu_script(s: str) -> bool:
            return any("\u0600" <= ch <= "\u06ff" for ch in s)

        def do_transcribe():
            hi_prompt = "नमस्ते एनी और अनाटोनी, आज क्या काम है?"
            auto_prompt = "Annie, Anatony, WhatsApp, Blender. नमस्ते एनी और अनाटोनी।"
            initial_p = hi_prompt if lang_arg == "hi" else (auto_prompt if lang_arg is None else "Annie, Anatony.")
            segments, info = w_model.transcribe(
                tmp_path,
                beam_size=1,
                best_of=1,
                temperature=0.0,
                language=lang_arg,
                initial_prompt=initial_p,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 150, "speech_pad_ms": 300},
                condition_on_previous_text=False,
                no_speech_threshold=0.72,
            )
            seg_list = list(segments)
            detected = getattr(info, "language", lang_arg or "auto")
            text = " ".join([s.text for s in seg_list]).strip()
            active_no_speech = (
                sum(getattr(s, "no_speech_prob", 0.0) for s in seg_list) / len(seg_list)
                if seg_list else 1.0
            )
            if _is_hallucination(text, active_no_speech):
                return "", detected

            # Only re-decode in Hindi if Whisper emitted Arabic/Urdu script for spoken Hindi/Urdu
            indic_arabic_langs = ("hi", "ur", "sd", "pa")
            if lang_arg is None and (_has_arabic_urdu_script(text) or (detected in indic_arabic_langs and not any("\u0900" <= ch <= "\u097f" for ch in text) and not any("a" <= ch.lower() <= "z" for ch in text))):
                segments_hi, _ = w_model.transcribe(
                    tmp_path,
                    beam_size=1,
                    best_of=1,
                    temperature=0.0,
                    language="hi",
                    initial_prompt=hi_prompt,
                    vad_filter=True,
                    vad_parameters={"min_silence_duration_ms": 150, "speech_pad_ms": 300},
                    condition_on_previous_text=False,
                    no_speech_threshold=0.72,
                )
                seg_hi_list = list(segments_hi)
                hi_text = " ".join([s.text for s in seg_hi_list]).strip()
                hi_no_speech = (
                    sum(getattr(s, "no_speech_prob", 0.0) for s in seg_hi_list) / len(seg_hi_list)
                    if seg_hi_list else 1.0
                )
                if hi_text and not _is_hallucination(hi_text, hi_no_speech):
                    text = hi_text
                    detected = "hi"
                    active_no_speech = hi_no_speech
            elif lang_arg is None and detected not in ("en", "hi", "ur", "mr", "ne", "sa"):
                segments2, info2 = w_model.transcribe(
                    tmp_path,
                    beam_size=1,
                    best_of=1,
                    temperature=0.0,
                    language="en",
                    initial_prompt="Annie and Anatony.",
                    vad_filter=True,
                    vad_parameters={"min_silence_duration_ms": 150, "speech_pad_ms": 300},
                    condition_on_previous_text=False,
                    no_speech_threshold=0.72,
                )
                seg_list2 = list(segments2)
                en_text = " ".join([s.text for s in seg_list2]).strip()
                en_no_speech = (
                    sum(getattr(s, "no_speech_prob", 0.0) for s in seg_list2) / len(seg_list2)
                    if seg_list2 else 1.0
                )
                if en_text and not _is_hallucination(en_text, en_no_speech):
                    text = en_text
                    detected = getattr(info2, "language", "en")
                    active_no_speech = en_no_speech

            if _is_hallucination(text, active_no_speech):
                return "", detected

            with open("stt_debug.log", "a", encoding="utf-8") as f:
                f.write(f"Transcribed ({detected}): {text}\n")
            return text, detected

        text, detected_lang = await asyncio.to_thread(do_transcribe)
        return {"text": text.strip(), "language": detected_lang}
    except Exception as e:
        with open("stt_debug.log", "a", encoding="utf-8") as f:
            f.write(f"Route error: {str(e)}\n")
        return {"text": ""}
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)


# ── Project Deep-Vocal TTS Endpoint (EdgeTTS + Spader DSP Warp + Offline) ───
def _pcm_to_wav_bytes(samples: np.ndarray, sample_rate: int = 24000) -> bytes:
    clipped = np.clip(samples, -1.0, 1.0)
    pcm16 = (clipped * 32767.0).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm16.tobytes())
    return buf.getvalue()


def _warp_mp3_bytes(mp3_bytes: bytes, intensity: float) -> bytes:
    import miniaudio
    from core.tts import apply_ultron_voice_warp

    decoded = miniaudio.decode(
        mp3_bytes,
        output_format=miniaudio.SampleFormat.FLOAT32,
        nchannels=1,
    )
    samples = np.array(decoded.samples, dtype=np.float32)
    warped = apply_ultron_voice_warp(samples, sr=decoded.sample_rate, intensity=intensity)
    return _pcm_to_wav_bytes(warped, decoded.sample_rate)


def _offline_sapi_wav(text: str, warp: bool, intensity: float, voice: str = "en-US-AriaNeural") -> bytes:
    import pyttsx3
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
    tmp.close()
    try:
        engine = pyttsx3.init()
        v_lower = (voice or "").lower()
        wants_male = warp or any(
            m in v_lower for m in ("guy", "madhur", "prabhat", "christopher", "andrew", "ryan", "eric", "davis", "tony", "david", "male")
        )
        try:
            raw_voices = engine.getProperty("voices")
            sapi_voices = cast(list[Any], raw_voices) if isinstance(raw_voices, (list, tuple)) else []
            picked_id = None
            if wants_male:
                for sv in sapi_voices:
                    sname = f"{getattr(sv, 'name', '')} {getattr(sv, 'id', '')}".lower()
                    if any(k in sname for k in ("david", "mark", "george", "hemant", "male")):
                        picked_id = sv.id
                        break
            else:
                for sv in sapi_voices:
                    sname = f"{getattr(sv, 'name', '')} {getattr(sv, 'id', '')}".lower()
                    if any(k in sname for k in ("zira", "hazel", "heera", "kalpana", "aria", "swara", "female")):
                        picked_id = sv.id
                        break
            if picked_id:
                engine.setProperty("voice", picked_id)
        except Exception:
            pass

        engine.setProperty("rate", 155 if wants_male else 172)
        engine.save_to_file(text, tmp.name)
        engine.runAndWait()
        raw = Path(tmp.name).read_bytes()
        if len(raw) <= 128:
            return b""
        if warp:
            import miniaudio
            from core.tts import apply_ultron_voice_warp
            decoded = miniaudio.decode(raw, output_format=miniaudio.SampleFormat.FLOAT32, nchannels=1)
            samples = np.array(decoded.samples, dtype=np.float32)
            warped = apply_ultron_voice_warp(samples, sr=decoded.sample_rate, intensity=intensity)
            return _pcm_to_wav_bytes(warped, decoded.sample_rate)
        return raw
    finally:
        if os.path.exists(tmp.name):
            os.remove(tmp.name)


def _gtts_mp3_bytes(text: str, is_hindi: bool) -> bytes:
    from gtts import gTTS
    buf = io.BytesIO()
    tts = gTTS(text=text, lang="hi" if is_hindi else "en", tld="co.in" if is_hindi else "com")
    tts.write_to_fp(buf)
    return buf.getvalue()


@app.post("/v1/audio/speech")
async def text_to_speech(
    text: str = Form(...),
    voice: str = Form(default="en-US-AriaNeural"),
    warp: Optional[str] = Form(default=None),
    intensity: Optional[float] = Form(default=None),
):
    use_warp = (
        warp.lower() in ("1", "true", "yes", "on")
        if warp is not None
        else cfg_mgr.get_ultron_voice_warp()
    )
    warp_intensity = (
        max(0.0, min(1.0, float(intensity)))
        if intensity is not None
        else cfg_mgr.get_voice_warp_intensity()
    )
    is_hindi_tts = (
        any("\u0900" <= ch <= "\u097f" for ch in text)
        or voice.lower().startswith("hi-")
        or any(k in voice.lower() for k in ("swara", "madhur"))
    )

    # Fast Path 1: Local SAPI5 David + Ultron DSP warp (~0.55s, zero network latency) for English Ultron
    if use_warp and not is_hindi_tts:
        try:
            sapi_ultron = await asyncio.to_thread(_offline_sapi_wav, text, True, warp_intensity, voice)
            if len(sapi_ultron) > 128:
                return Response(content=sapi_ultron, media_type="audio/wav")
        except Exception:
            pass

    # Fast Path 2: gTTS (~0.32s EN / ~0.37s HI — 15x faster than EdgeTTS's ~6s WebSocket latency)
    try:
        gtts_mp3 = await asyncio.to_thread(_gtts_mp3_bytes, text, is_hindi_tts)
        if len(gtts_mp3) > 256:
            if use_warp:
                wav_bytes = await asyncio.to_thread(_warp_mp3_bytes, gtts_mp3, warp_intensity)
                return Response(content=wav_bytes, media_type="audio/wav")
            return Response(content=gtts_mp3, media_type="audio/mpeg")
    except Exception:
        pass

    # Backup Path 3: Single fast EdgeTTS attempt (4s timeout) if gTTS is unavailable
    last_edge_err: Optional[Exception] = None
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=".mp3")
    tmp.close()
    try:
        communicate = edge_tts.Communicate(text, voice)
        await asyncio.wait_for(communicate.save(tmp.name), timeout=4.0)
        mp3_bytes = Path(tmp.name).read_bytes()
        if len(mp3_bytes) > 256:
            if use_warp:
                wav_bytes = await asyncio.to_thread(_warp_mp3_bytes, mp3_bytes, warp_intensity)
                return Response(content=wav_bytes, media_type="audio/wav")
            return Response(content=mp3_bytes, media_type="audio/mpeg")
    except Exception as e:
        last_edge_err = e
    finally:
        if os.path.exists(tmp.name):
            os.remove(tmp.name)

    # Offline SAPI5 fallback (preserving female Zira for Annie vs male David+warp for Ultron)
    try:
        wav_bytes = await asyncio.to_thread(_offline_sapi_wav, text, use_warp, warp_intensity, voice)
        if len(wav_bytes) > 128:
            return Response(content=wav_bytes, media_type="audio/wav")
        raise RuntimeError("Offline SAPI5 produced empty audio (e.g. non-Latin script without SAPI voice)")
    except Exception as e2:
        with open("stt_debug.log", "a", encoding="utf-8") as f:
            f.write(f"TTS error: {last_edge_err} / offline fallback: {e2}\n")
        return JSONResponse(status_code=500, content={"error": str(last_edge_err or e2)})


# ── Ultron API Endpoints ─────────────────────────────────────────────────────
@app.get("/api/ultron/health")
async def ultron_health():
    return {
        "status": "online",
        "actionsCount": len(action_registry.names()),
        "inlineCount": len(INLINE_TOOLS),
        "totalTools": len(action_registry.names()) + len(INLINE_TOOLS) + len(plugin_registry.get_tool_declarations()),
        "activeTask": _ACTIVE_TASK,
        "pendingConfirm": _PENDING_CONFIRM,
        "undoHistory": undo_stack.history(),
        "voiceWarp": cfg_mgr.get_ultron_voice_warp(),
        "voiceWarpIntensity": cfg_mgr.get_voice_warp_intensity(),
        "dashboard": _DASHBOARD_INFO,
    }


@app.get("/api/ultron/tools")
async def ultron_tools():
    decls = list(INLINE_TOOLS) + action_registry.get_tool_declarations() + plugin_registry.get_tool_declarations()
    return {
        "count": len(decls),
        "tools": decls,
        "actionNames": sorted(action_registry.names()),
        "inlineNames": [t["name"] for t in INLINE_TOOLS],
        "plugins": plugin_registry.list_for_ui(),
    }


@app.post("/api/ultron/execute")
async def ultron_execute(req: Request):
    body = await req.json()
    name = (body.get("name") or "").strip()
    params = body.get("parameters") or {}
    if not name:
        return JSONResponse(status_code=400, content={"success": False, "error": "Tool name is required"})

    player_bridge.set_active_task(name, name.replace("_", " ").upper(), json.dumps(params)[:120])

    def _run():
        inline_res = _run_inline_tool(name, params)
        if inline_res is not None:
            return inline_res, "WHEN_IDLE"
        if action_registry.has(name):
            res = action_registry.run(
                name,
                params,
                ctx={
                    "player": player_bridge,
                    "speak": player_bridge.speak,
                    "response": None,
                    "session_memory": {},
                },
            )
            return res, action_registry.scheduling(name)
        if plugin_registry.has(name):
            res = plugin_registry.run(name, params, player=player_bridge, session_memory={})
            return res, plugin_registry.scheduling(name)
        return f"Tool '{name}' not found in registry.", "WHEN_IDLE"

    try:
        result, scheduling = await asyncio.to_thread(_run)
        _emit_event("tool_result", {"name": name, "result": result[:2000]})
        return {
            "success": True,
            "name": name,
            "result": result,
            "scheduling": scheduling,
            "undoHistory": undo_stack.history(),
            "pendingConfirm": _PENDING_CONFIRM,
        }
    except Exception as e:
        return JSONResponse(status_code=500, content={"success": False, "name": name, "error": str(e)})
    finally:
        player_bridge.set_active_task(None)


@app.get("/api/ultron/events")
async def ultron_events(request: Request):
    loop = asyncio.get_running_loop()
    q: asyncio.Queue = asyncio.Queue(maxsize=100)
    with _EVENT_LOCK:
        _SSE_SUBSCRIBERS.append((loop, q))
        snapshot = list(_EVENT_HISTORY)[-15:]

    async def event_stream():
        try:
            init_payload = json.dumps({
                "type": "init",
                "payload": {
                    "activeTask": _ACTIVE_TASK,
                    "pendingConfirm": _PENDING_CONFIRM,
                    "undoHistory": undo_stack.history(),
                    "recentEvents": snapshot,
                },
            })
            yield f"data: {init_payload}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    evt = await asyncio.wait_for(q.get(), timeout=15.0)
                    yield f"data: {json.dumps(evt)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            with _EVENT_LOCK:
                if (loop, q) in _SSE_SUBSCRIBERS:
                    _SSE_SUBSCRIBERS.remove((loop, q))

    return StreamingResponse(event_stream(), media_type="text/event-stream")


@app.post("/api/ultron/confirm")
async def ultron_confirm(req: Request):
    body = await req.json()
    accepted = bool(body.get("accepted", False))
    confirm_gate.resolve(accepted)
    return {"ok": True, "accepted": accepted, "pendingConfirm": _PENDING_CONFIRM}


@app.get("/api/ultron/undo")
async def ultron_undo_list():
    return {"history": undo_stack.history(), "canUndo": undo_stack.can_undo()}


@app.post("/api/ultron/undo")
async def ultron_undo_run():
    res = await asyncio.to_thread(undo_stack.undo_last)
    _emit_event("undo_changed", {"history": undo_stack.history()})
    return {"result": res, "history": undo_stack.history()}


@app.get("/api/ultron/telemetry")
async def ultron_telemetry():
    def _collect():
        import psutil
        cpu = psutil.cpu_percent(interval=0.1)
        vm = psutil.virtual_memory()
        batt = psutil.sensors_battery()
        gpu_load = -1.0
        gpu_temp = -1.0
        gpu_vram_used = 0.0
        gpu_vram_total = 0.0
        gpu_name = "RTX GPU"
        try:
            import pynvml
            pynvml.nvmlInit()
            h = pynvml.nvmlDeviceGetHandleByIndex(0)
            gpu_name = str(pynvml.nvmlDeviceGetName(h))
            gpu_load = float(pynvml.nvmlDeviceGetUtilizationRates(h).gpu)
            gpu_temp = float(pynvml.nvmlDeviceGetTemperature(h, pynvml.NVML_TEMPERATURE_GPU))
            mem_info = pynvml.nvmlDeviceGetMemoryInfo(h)
            gpu_vram_used = round(float(mem_info.used) / (1024 ** 3), 2)
            gpu_vram_total = round(float(mem_info.total) / (1024 ** 3), 2)
        except Exception:
            pass

        chronos_state = {}
        try:
            import actions.chronos_predictive as cp
            win_title, win_cat = cp._get_active_window_info()
            chronos_state = {
                "activeWindow": win_title,
                "category": win_cat,
                "overdrive": cp._OVERDRIVE_ACTIVE,
                "watchdogActive": cp._WATCHDOG_ACTIVE,
                "focusMinutes": round((time.time() - cp._FOCUS_START_TIME) / 60.0, 1),
            }
        except Exception:
            pass

        gesture_state = {}
        try:
            import actions.gesture_control as gc
            gesture_state = {
                "running": gc._GESTURE_RUNNING,
                "lastGesture": gc._LAST_GESTURE_NAME,
            }
        except Exception:
            pass

        return {
            "cpu": cpu,
            "ramPercent": vm.percent,
            "ramUsedGB": round(vm.used / (1024 ** 3), 1),
            "ramTotalGB": round(vm.total / (1024 ** 3), 1),
            "batteryPercent": batt.percent if batt else None,
            "batteryPlugged": batt.power_plugged if batt else None,
            "gpuName": gpu_name,
            "gpuLoad": gpu_load,
            "gpuTemp": gpu_temp,
            "gpuVramUsed": gpu_vram_used,
            "gpuVramTotal": gpu_vram_total,
            "chronos": chronos_state,
            "gesture": gesture_state,
            "voiceWarp": cfg_mgr.get_ultron_voice_warp(),
            "voiceWarpIntensity": cfg_mgr.get_voice_warp_intensity(),
            "activeTask": _ACTIVE_TASK,
        }

    return await asyncio.to_thread(_collect)


@app.get("/api/ultron/cerebro")
async def ultron_cerebro_get(q: str = "", top_k: int = 8):
    def _query():
        from memory.cerebro_graph import _get_db, get_graph_metrics, semantic_query
        metrics = get_graph_metrics()
        matches = semantic_query(q, top_k=top_k, depth=1) if q.strip() else []
        conn = _get_db()
        try:
            cur = conn.cursor()
            cur.execute("SELECT id, entity, node_type, label, properties FROM nodes ORDER BY updated_at DESC LIMIT 40")
            nodes = [
                {
                    "id": r[0],
                    "entity": r[1],
                    "type": r[2],
                    "label": r[3],
                    "properties": json.loads(r[4] or "{}"),
                }
                for r in cur.fetchall()
            ]
            cur.execute("SELECT source_id, target_id, relation, weight FROM edges LIMIT 80")
            edges = [
                {"source": r[0], "target": r[1], "relation": r[2], "weight": r[3]}
                for r in cur.fetchall()
            ]
        finally:
            conn.close()
        return {"metrics": metrics, "matches": matches, "nodes": nodes, "edges": edges}

    return await asyncio.to_thread(_query)


@app.post("/api/ultron/cerebro")
async def ultron_cerebro_post(req: Request):
    body = await req.json()
    from memory.cerebro_graph import link_entities, upsert_node
    entity = (body.get("entity") or "").strip()
    if not entity:
        return JSONResponse(status_code=400, content={"error": "entity is required"})
    node_id = upsert_node(
        entity=entity,
        node_type=body.get("node_type") or "concept",
        label=body.get("label") or entity,
        properties=body.get("properties") or {},
    )
    link_to = (body.get("link_to") or "").strip()
    if link_to:
        link_entities(entity, link_to, relation=body.get("relation") or "related_to")
    return {"ok": True, "nodeId": node_id}


@app.get("/api/ultron/plugins")
async def ultron_plugins_list():
    return {
        "plugins": plugin_registry.list_for_ui(),
        "schemas": plugin_registry.settings_schemas(),
    }


@app.post("/api/ultron/plugins/toggle")
async def ultron_plugins_toggle(req: Request):
    body = await req.json()
    name = (body.get("name") or "").strip()
    enabled = bool(body.get("enabled", True))
    cfg_mgr.save_plugin_enabled(name, enabled)
    return {"ok": True, "name": name, "enabled": enabled}


@app.get("/api/ultron/config")
async def ultron_config_get():
    cfg = cfg_mgr.load_api_keys()
    return {
        "assistant_name": cfg.get("assistant_name", "Annie / Anatony"),
        "ai_provider": cfg.get("ai_provider", cfg.get("provider", "gemini")),
        "ai_model": cfg.get("ai_model", cfg.get("model", "gemini-flash-latest")),
        "has_gemini_key": bool(cfg.get("gemini_api_key")),
        "ultron_voice_warp": cfg_mgr.get_ultron_voice_warp(),
        "voice_warp_intensity": cfg_mgr.get_voice_warp_intensity(),
        "user_name": cfg.get("user_name", "Boss"),
        "home_assistant_url": cfg.get("home_assistant_url", ""),
    }


@app.post("/api/ultron/config")
async def ultron_config_post(req: Request):
    body = await req.json()
    cfg_mgr.ensure_config_dir()
    cfg = cfg_mgr.load_api_keys()
    before = json.dumps(cfg, sort_keys=True)
    for key in (
        "gemini_api_key", "provider", "ai_provider", "model", "ai_model",
        "openai_api_key", "groq_api_key", "llm_url", "user_name",
        "assistant_name", "home_assistant_url", "home_assistant_token",
    ):
        if key in body and body[key] is not None:
            cfg[key] = body[key]
    if "ultron_voice_warp" in body:
        cfg["ultron_voice_warp"] = bool(body["ultron_voice_warp"])
    if "voice_warp_intensity" in body:
        cfg["voice_warp_intensity"] = float(body["voice_warp_intensity"])
    if json.dumps(cfg, sort_keys=True) != before:
        cfg_mgr.CONFIG_FILE.write_text(json.dumps(cfg, indent=2), encoding="utf-8")
    return {"ok": True}


_DASHBOARD_INSTANCE: Any = None


@app.get("/api/ultron/ollama/models")
async def ultron_ollama_models():
    def _inspect():
        import requests
        import subprocess
        ollama_url = (cfg_mgr.load_api_keys().get("llm_url") or "http://localhost:11434").rstrip("/")
        if ollama_url.endswith("/api/chat"):
            ollama_url = ollama_url[: -len("/api/chat")]
        try:
            r = requests.get(f"{ollama_url}/api/tags", timeout=2)
            if r.ok:
                models = r.json().get("models", [])
                enriched = []
                for m in models:
                    name = m.get("name", "")
                    caps = ["completion"]
                    try:
                        sr = requests.post(f"{ollama_url}/api/show", json={"name": name}, timeout=2)
                        if sr.ok:
                            caps = sr.json().get("capabilities", caps)
                    except Exception:
                        pass
                    enriched.append({"name": name, "size": m.get("size", 0), "capabilities": caps})
                return {"running": True, "url": ollama_url, "models": enriched}
        except Exception:
            pass
        return {"running": False, "url": ollama_url, "models": []}

    return await asyncio.to_thread(_inspect)


@app.post("/api/ultron/ollama/ensure")
async def ultron_ollama_ensure():
    def _ensure():
        import requests
        import subprocess
        ollama_url = (cfg_mgr.load_api_keys().get("llm_url") or "http://localhost:11434").rstrip("/")
        if ollama_url.endswith("/api/chat"):
            ollama_url = ollama_url[: -len("/api/chat")]

        def _check():
            try:
                r = requests.get(f"{ollama_url}/api/tags", timeout=2)
                if r.ok:
                    return r.json().get("models", [])
            except Exception:
                return None
            return None

        models = _check()
        if models is None:
            try:
                kw: dict = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
                if sys.platform == "win32":
                    kw["creationflags"] = subprocess.CREATE_NO_WINDOW
                subprocess.Popen(["ollama", "serve"], **kw)
                for _ in range(12):
                    time.sleep(1.0)
                    models = _check()
                    if models is not None:
                        break
            except Exception as e:
                return {"running": False, "error": str(e), "models": []}

        if models is None:
            return {"running": False, "error": "Ollama did not respond in time.", "models": []}

        enriched = []
        for m in models:
            name = m.get("name", "")
            caps = ["completion"]
            try:
                sr = requests.post(f"{ollama_url}/api/show", json={"name": name}, timeout=2)
                if sr.ok:
                    caps = sr.json().get("capabilities", caps)
            except Exception:
                pass
            enriched.append({"name": name, "size": m.get("size", 0), "capabilities": caps})
        return {"running": True, "url": ollama_url, "models": enriched}

    return await asyncio.to_thread(_ensure)


@app.get("/api/ultron/dashboard/status")
async def ultron_dashboard_status():
    if _DASHBOARD_INSTANCE is not None:
        return {
            **_DASHBOARD_INFO,
            "url": _DASHBOARD_INSTANCE.get_url(),
            "manualUrl": _DASHBOARD_INSTANCE.get_manual_url(),
        }
    return _DASHBOARD_INFO


@app.post("/api/ultron/dashboard/new-key")
async def ultron_dashboard_new_key():
    if _DASHBOARD_INSTANCE is None:
        return JSONResponse(status_code=400, content={"error": "Dashboard not running"})
    key = _DASHBOARD_INSTANCE.new_key(expiry_secs=1800)
    _DASHBOARD_INFO["key"] = key
    return {"ok": True, "key": key, "url": _DASHBOARD_INSTANCE.get_url()}


@app.post("/api/ultron/dashboard/start")
async def ultron_dashboard_start():
    global _DASHBOARD_THREAD, _DASHBOARD_INFO, _DASHBOARD_INSTANCE
    if _DASHBOARD_INFO.get("running") and _DASHBOARD_INSTANCE is not None:
        key = _DASHBOARD_INSTANCE.new_key(expiry_secs=1800)
        _DASHBOARD_INFO["key"] = key
        return _DASHBOARD_INFO
    try:
        from dashboard.server import DashboardServer

        dash = DashboardServer()
        _DASHBOARD_INSTANCE = dash
        key = dash.new_key(expiry_secs=1800)

        def _run_dash():
            async def _runner():
                async def _pump_cmds():
                    while True:
                        cmd = await dash._command_queue.get()
                        if cmd:
                            _emit_event("dashboard_command", {"text": str(cmd)})

                await asyncio.gather(dash.serve(), _pump_cmds())

            asyncio.run(_runner())

        _DASHBOARD_THREAD = threading.Thread(
            target=_run_dash,
            daemon=True,
            name="UltronDashboard",
        )
        _DASHBOARD_THREAD.start()
        await asyncio.sleep(0.8)

        _DASHBOARD_INFO = {
            "running": True,
            "url": dash.get_url(),
            "manualUrl": dash.get_manual_url(),
            "localUrl": f"http://127.0.0.1:{dash.get_url().split(':')[-1]}",
            "port": int(dash.get_url().split(":")[-1]),
            "key": key,
        }
        return _DASHBOARD_INFO
    except Exception as e:
        return JSONResponse(status_code=500, content={"running": False, "error": str(e)})


if __name__ == "__main__":
    uvicorn.run("stt_server:app", host="127.0.0.1", port=8055, reload=False)
