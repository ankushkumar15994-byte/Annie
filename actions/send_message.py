import importlib
import io
import json
import os
import struct
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

def _load_optional_module(name: str) -> Any:
    try:
        return importlib.import_module(name)
    except ImportError:
        return None


pyautogui: Any = _load_optional_module("pyautogui")
if pyautogui is not None:
    pyautogui.FAILSAFE = True
    pyautogui.PAUSE = 0.06
_PYAUTOGUI = pyautogui is not None

pyperclip: Any = _load_optional_module("pyperclip")
_PYPERCLIP = pyperclip is not None

_pil_image: Any = _load_optional_module("PIL.Image")
_PIL = _pil_image is not None

win32clipboard: Any = _load_optional_module("win32clipboard") if sys.platform == "win32" else None
win32con: Any = _load_optional_module("win32con") if sys.platform == "win32" else None
win32gui: Any = _load_optional_module("win32gui") if sys.platform == "win32" else None
_WIN32 = win32clipboard is not None and win32con is not None and win32gui is not None

_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp", ".gif"}
_WHATSAPP_AUMID = r"5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"

def _base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).resolve().parent.parent

def _get_os() -> str:
    try:
        cfg = json.loads(
            (_base_dir() / "config" / "api_keys.json").read_text(encoding="utf-8")
        )
        return cfg.get("os_system", "windows").lower()
    except Exception:
        return "windows"


def _require_pyautogui() -> Any:
    if pyautogui is None:
        raise RuntimeError("PyAutoGUI not installed. Run: pip install pyautogui")
    return pyautogui


def _paste_text(text: str) -> None:
    pg = _require_pyautogui()

    os_name = _get_os()
    paste_hotkey = ("command", "v") if os_name == "mac" else ("ctrl", "v")

    if pyperclip is not None:
        pyperclip.copy(text)
        time.sleep(0.15)
        pg.hotkey(*paste_hotkey)
        time.sleep(0.1)
    else:
        pg.write(text, interval=0.03)


def _clear_and_paste(text: str) -> None:
    _require_pyautogui()
    os_name = _get_os()
    select_all = ("command", "a") if os_name == "mac" else ("ctrl", "a")
    pyautogui.hotkey(*select_all)
    time.sleep(0.1)
    pyautogui.press("delete")
    time.sleep(0.1)
    _paste_text(text)

def _open_app(app_name: str) -> bool:
    _require_pyautogui()
    os_name = _get_os()

    try:
        if os_name == "windows":
            pyautogui.press("win")
            time.sleep(0.5)
            _paste_text(app_name)
            time.sleep(0.6)
            pyautogui.press("enter")
            time.sleep(2.5)
            return True

        elif os_name == "mac":
            result = subprocess.run(
                ["open", "-a", app_name],
                capture_output=True, text=True, timeout=10,
            )
            if result.returncode != 0:
                result = subprocess.run(
                    ["open", "-a", f"{app_name}.app"],
                    capture_output=True, text=True, timeout=10,
                )
            time.sleep(2.5)
            return result.returncode == 0

        else: 
            launched = False
            for launcher in [
                ["gtk-launch", app_name.lower()],
                [app_name.lower()],
            ]:
                try:
                    subprocess.Popen(
                        launcher,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    launched = True
                    break
                except FileNotFoundError:
                    continue
            time.sleep(2.5)
            return launched

    except Exception as e:
        print(f"[SendMessage] ⚠️ Could not open {app_name}: {e}")
        return False


def _open_browser_url(url: str) -> bool:
    import webbrowser
    try:
        webbrowser.open(url)
        time.sleep(4.0) 
        return True
    except Exception as e:
        print(f"[SendMessage] ⚠️ Could not open browser: {e}")
        return False

def _search_in_app(query: str) -> None:
    _require_pyautogui()
    os_name = _get_os()
    search_hotkey = ("command", "f") if os_name == "mac" else ("ctrl", "f")

    pyautogui.hotkey(*search_hotkey)
    time.sleep(0.5)
    _clear_and_paste(query)
    time.sleep(1.0)

def _focus_windows_whatsapp() -> bool:
    """Bring existing WhatsApp Desktop window to foreground or launch its Store AUMID."""
    if sys.platform != "win32":
        return False

    def _find_visible_hwnd() -> int:
        if win32gui is None:
            return 0
        matches: list[int] = []
        def _cb(hwnd: int, _: Any) -> None:
            if not win32gui.IsWindowVisible(hwnd):
                return
            title = (win32gui.GetWindowText(hwnd) or "").lower()
            cls = win32gui.GetClassName(hwnd) or ""
            if "whatsapp" in title and cls in ("WinUIDesktopWin32WindowClass", "Chrome_WidgetWin_1", "ApplicationFrameWindow"):
                matches.append(hwnd)
        win32gui.EnumWindows(_cb, None)
        return matches[0] if matches else 0

    hwnd = _find_visible_hwnd()
    if hwnd and win32gui is not None and win32con is not None:
        try:
            win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
            win32gui.SetForegroundWindow(hwnd)
            time.sleep(0.8)
            return True
        except Exception:
            pass

    for launcher in (
        ["explorer.exe", f"shell:AppsFolder\\{_WHATSAPP_AUMID}"],
    ):
        try:
            subprocess.Popen(launcher, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            for _ in range(10):
                time.sleep(0.5)
                hwnd = _find_visible_hwnd()
                if hwnd and win32gui is not None and win32con is not None:
                    try:
                        win32gui.ShowWindow(hwnd, win32con.SW_RESTORE)
                        win32gui.SetForegroundWindow(hwnd)
                    except Exception:
                        pass
                    time.sleep(0.8)
                    return True
            time.sleep(1.0)
            return True
        except Exception:
            pass

    try:
        startfile_fn = getattr(os, "startfile", None)
        if startfile_fn is not None:
            startfile_fn("whatsapp:")
            time.sleep(2.5)
            return True
    except Exception:
        pass
    return False


def _copy_image_to_clipboard(image_path: Path) -> None:
    """Copy an image file onto the Windows clipboard as CF_DIB so Ctrl+V pastes a real photo."""
    if win32clipboard is None or _pil_image is None:
        raise RuntimeError("Windows image clipboard requires pywin32 and Pillow.")

    with _pil_image.open(image_path) as img:
        rgb = img.convert("RGB")
        buf = io.BytesIO()
        rgb.save(buf, format="BMP")
        dib_data = buf.getvalue()[14:]

    last_err: Exception | None = None
    for _ in range(8):
        try:
            win32clipboard.OpenClipboard()
            try:
                win32clipboard.EmptyClipboard()
                win32clipboard.SetClipboardData(win32clipboard.CF_DIB, dib_data)
            finally:
                win32clipboard.CloseClipboard()
            return
        except Exception as e:
            last_err = e
            time.sleep(0.06)
    raise RuntimeError(f"Could not write image to Windows clipboard: {last_err}")


def _copy_file_to_clipboard(file_path: Path) -> None:
    """Copy any file onto the Windows clipboard as CF_HDROP so Ctrl+V attaches the file."""
    if win32clipboard is None:
        raise RuntimeError("Windows file clipboard requires pywin32.")

    abs_path = str(file_path.resolve())
    dropfiles_header = struct.pack("IiiII", 20, 0, 0, 0, 1)
    payload = dropfiles_header + abs_path.encode("utf-16-le") + b"\x00\x00\x00\x00"

    last_err: Exception | None = None
    for _ in range(8):
        try:
            win32clipboard.OpenClipboard()
            try:
                win32clipboard.EmptyClipboard()
                win32clipboard.SetClipboardData(win32clipboard.CF_HDROP, payload)
            finally:
                win32clipboard.CloseClipboard()
            return
        except Exception as e:
            last_err = e
            time.sleep(0.06)
    raise RuntimeError(f"Could not write file drop list to Windows clipboard: {last_err}")


def _copy_media_to_clipboard(media_file: Path) -> None:
    if sys.platform != "win32":
        raise RuntimeError("Direct clipboard media attachment is currently supported on Windows.")
    if media_file.suffix.lower() in _IMAGE_EXTS:
        _copy_image_to_clipboard(media_file)
    else:
        _copy_file_to_clipboard(media_file)


def _resolve_media_path(raw_path: str) -> Path:
    cleaned = raw_path.strip().strip('"').strip("'")
    if cleaned.lower() in ("last_photo", "last_camera", "latest_photo", "camera"):
        from actions.screen_processor import LAST_CAMERA_PHOTO_PATH
        if LAST_CAMERA_PHOTO_PATH and LAST_CAMERA_PHOTO_PATH.exists():
            return LAST_CAMERA_PHOTO_PATH
        captures_dir = Path.home() / "Pictures" / "Annie_Captures"
        if captures_dir.exists():
            photos = sorted(captures_dir.glob("photo_*.jpg"), key=lambda p: p.stat().st_mtime, reverse=True)
            if photos:
                return photos[0]
        raise FileNotFoundError("No recently captured camera photo found.")

    if cleaned.lower() in ("last_screen", "latest_screen", "screenshot"):
        from actions.screen_processor import LAST_SCREEN_CAPTURE_PATH
        if LAST_SCREEN_CAPTURE_PATH and LAST_SCREEN_CAPTURE_PATH.exists():
            return LAST_SCREEN_CAPTURE_PATH
        captures_dir = Path.home() / "Pictures" / "Annie_Captures"
        if captures_dir.exists():
            shots = sorted(captures_dir.glob("screen_*.jpg"), key=lambda p: p.stat().st_mtime, reverse=True)
            if shots:
                return shots[0]
        raise FileNotFoundError("No recently captured screenshot found.")

    cand = Path(cleaned).expanduser()
    if cand.exists():
        return cand

    for folder in (
        _base_dir(),
        Path.home() / "Pictures" / "Annie_Captures",
        Path.home() / "Pictures",
        Path.home() / "Downloads",
        Path.home() / "Desktop",
    ):
        alt = folder / cleaned
        if alt.exists():
            return alt

    raise FileNotFoundError(f"Media file not found: {raw_path}")


def _desktop_send(app_name: str, receiver: str, message: str, media_file: Path | None = None) -> str:
    opened = False
    if app_name.lower() == "whatsapp" and sys.platform == "win32":
        opened = _focus_windows_whatsapp()
    if not opened and not _open_app(app_name):
        return f"Could not open {app_name}."

    time.sleep(1.0)
    pyautogui.press("escape")
    time.sleep(0.2)
    _search_in_app(receiver)
    time.sleep(0.4)
    pyautogui.press("enter")
    time.sleep(1.0)

    if media_file is not None:
        _copy_media_to_clipboard(media_file)
        time.sleep(0.25)
        paste_hotkey = ("command", "v") if _get_os() == "mac" else ("ctrl", "v")
        pyautogui.hotkey(*paste_hotkey)
        # Wait for WhatsApp / desktop media preview overlay to render before caption/send
        time.sleep(2.2)
        if message:
            _paste_text(message)
            time.sleep(0.35)
        pyautogui.press("enter")
        time.sleep(0.8)
        return f"Real media ({media_file.name}) sent to {receiver} via {app_name} (saved at {media_file})."

    _paste_text(message)
    time.sleep(0.2)
    pyautogui.press("enter")
    time.sleep(0.3)
    return f"Message sent to {receiver} via {app_name}."

def _send_whatsapp(receiver: str, message: str, media_file: Path | None = None) -> str:
    """WhatsApp goes through the verified driver when sending text-only, or desktop media paste when attaching a photo/file."""
    if media_file is not None:
        return _desktop_send("WhatsApp", receiver, message, media_file=media_file)

    try:
        wa = importlib.import_module("plugins._whatsapp_core")
    except Exception as e:
        print(f"[SendMessage] WhatsApp driver unavailable ({e}) — typing blind.")
        return _desktop_send("WhatsApp", receiver, message)

    try:
        transport, why = wa.get()
    except Exception as e:
        print(f"[SendMessage] WhatsApp driver failed to start ({e}) — typing blind.")
        return _desktop_send("WhatsApp", receiver, message)

    if transport is None:
        print(f"[SendMessage] {why} — typing blind.")
        return _desktop_send("WhatsApp", receiver, message)

    sent, failure = transport.send_message_to(receiver, message)
    if sent:
        return f"Message sent to {receiver} via WhatsApp."
    return (f"The message to {receiver} was NOT sent on WhatsApp: {failure}. "
            f"Tell the user plainly that it was not sent, and why - do not "
            f"say it was sent.")

def _send_telegram(receiver: str, message: str, media_file: Path | None = None) -> str:
    return _desktop_send("Telegram", receiver, message, media_file=media_file)

def _send_signal(receiver: str, message: str, media_file: Path | None = None) -> str:
    return _desktop_send("Signal", receiver, message, media_file=media_file)


def _send_discord(receiver: str, message: str, media_file: Path | None = None) -> str:
    return _desktop_send("Discord", receiver, message, media_file=media_file)


def _send_instagram(receiver: str, message: str, media_file: Path | None = None) -> str:
    _require_pyautogui()

    if not _open_browser_url("https://www.instagram.com/direct/new/"):
        return "Could not open Instagram in browser."

    _paste_text(receiver)
    time.sleep(1.5)

    pyautogui.press("down")
    time.sleep(0.3)
    pyautogui.press("enter")   
    time.sleep(0.4)

    for _ in range(4):
        pyautogui.press("tab")
        time.sleep(0.15)
    pyautogui.press("enter")
    time.sleep(2.0)

    if media_file is not None:
        _copy_media_to_clipboard(media_file)
        time.sleep(0.25)
        paste_hotkey = ("command", "v") if _get_os() == "mac" else ("ctrl", "v")
        pyautogui.hotkey(*paste_hotkey)
        time.sleep(1.5)
    if message:
        _paste_text(message)
        time.sleep(0.2)
    pyautogui.press("enter")
    time.sleep(0.3)

    return (
        f"Real media ({media_file.name}) sent to {receiver} via Instagram."
        if media_file is not None
        else f"Message sent to {receiver} via Instagram."
    )


def _send_messenger(receiver: str, message: str, media_file: Path | None = None) -> str:
    _require_pyautogui()

    if not _open_browser_url("https://www.messenger.com/"):
        return "Could not open Messenger in browser."


    _search_in_app(receiver)
    time.sleep(0.5)
    pyautogui.press("down")
    time.sleep(0.3)
    pyautogui.press("enter")
    time.sleep(1.0)

    if media_file is not None:
        _copy_media_to_clipboard(media_file)
        time.sleep(0.25)
        paste_hotkey = ("command", "v") if _get_os() == "mac" else ("ctrl", "v")
        pyautogui.hotkey(*paste_hotkey)
        time.sleep(1.5)
    if message:
        _paste_text(message)
        time.sleep(0.2)
    pyautogui.press("enter")
    time.sleep(0.3)

    return (
        f"Real media ({media_file.name}) sent to {receiver} via Messenger."
        if media_file is not None
        else f"Message sent to {receiver} via Messenger."
    )

_PLATFORM_MAP = [
    ({"whatsapp", "wp", "wapp"},              _send_whatsapp),
    ({"telegram", "tg"},                      _send_telegram),
    ({"instagram", "ig", "insta"},            _send_instagram),
    ({"signal"},                               _send_signal),
    ({"discord"},                              _send_discord),
    ({"messenger", "facebook", "fb"},         _send_messenger),
]


def _resolve_platform(platform_str: str):
    key = platform_str.lower().strip()
    for keywords, handler in _PLATFORM_MAP:
        if any(k in key for k in keywords):
            return handler
    return lambda r, m, media_file=None: _desktop_send(platform_str.strip().title(), r, m, media_file=media_file)


def send_message(
    parameters: dict[str, Any],
    response=None,
    player=None,
    session_memory=None,
) -> str:
    params         = parameters or {}
    receiver       = str(params.get("receiver", "") or "").strip()
    message_text   = str(params.get("message_text", "") or "").strip()
    platform       = str(params.get("platform", "whatsapp") or "whatsapp").strip()
    media_path_raw = str(params.get("media_path", "") or "").strip()
    capture_camera = bool(params.get("capture_camera", False))
    capture_screen = bool(params.get("capture_screen", False))

    if not receiver:
        return "Please specify a recipient."
    if not message_text and not media_path_raw and not capture_camera and not capture_screen:
        return "Please specify message_text or provide a photo/media file (media_path, capture_camera=True, or capture_screen=True)."
    if not _PYAUTOGUI:
        return "PyAutoGUI is not installed — cannot control the desktop."

    media_file: Path | None = None
    try:
        if capture_camera:
            from actions.screen_processor import capture_camera_to_file
            media_file, _, _ = capture_camera_to_file()
        elif capture_screen:
            from actions.screen_processor import capture_screen_to_file
            media_file, _, _ = capture_screen_to_file()
        elif media_path_raw:
            media_file = _resolve_media_path(media_path_raw)
    except Exception as e:
        return f"Could not prepare photo/media to send: {e}"

    preview = (
        f"[PHOTO/MEDIA: {media_file.name}]" + (f" {message_text[:30]}" if message_text else "")
        if media_file is not None
        else (message_text[:50] + ("…" if len(message_text) > 50 else ""))
    )
    print(f"[SendMessage] 📨 {platform} → {receiver}: {preview}")
    if player:
        player.write_log(f"[msg] {platform} → {receiver}")

    try:
        handler = _resolve_platform(platform)
        result  = handler(receiver, message_text, media_file=media_file)
    except Exception as e:
        result = f"Could not send message: {e}"

    # "NOT sent" contains "sent". The old test read that as a success and put a
    # tick next to a message that never went.
    lowered = result.lower()
    ok = "sent" in lowered and "not sent" not in lowered
    print(f"[SendMessage] {'✅' if ok else '❌'} {result}")
    if player:
        player.write_log(f"[msg] {result}")

    return result


# ── Tool declaration (auto-discovered by core/action_loader.py) ──────────────
TOOL = {
    "name": "send_message",
    "description": (
        "Sends a text message OR a real photo/camera snapshot/screenshot/file via WhatsApp, Telegram, Discord, or another messaging platform. "
        "CRITICAL PHOTO RULE: When asked to take a picture/photo/selfie and send it on WhatsApp/Telegram (or send an image/file), "
        "set capture_camera=true (or pass media_path) instead of writing descriptive text like 'live photo send' in message_text! "
        "Leave message_text empty unless the user explicitly asked for a caption. "
        "If the result says the message was NOT sent, repeat that plainly along with the reason it gives."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "receiver": {
                "type": "STRING",
                "description": "Recipient contact name"
            },
            "message_text": {
                "type": "STRING",
                "description": "Optional text message or photo caption (leave empty when sending only a photo without a caption)"
            },
            "platform": {
                "type": "STRING",
                "description": "Platform: WhatsApp, Telegram, etc."
            },
            "media_path": {
                "type": "STRING",
                "description": "Optional local path to an image/video/document file to attach, or 'last_photo' / 'last_screen' for the latest capture"
            },
            "capture_camera": {
                "type": "BOOLEAN",
                "description": "Set true to capture a fresh real photo from the webcam and send the actual image file"
            },
            "capture_screen": {
                "type": "BOOLEAN",
                "description": "Set true to capture a fresh screenshot and send the actual image file"
            }
        },
        "required": [
            "receiver",
            "platform"
        ]
    },
    "handler": send_message,
}
