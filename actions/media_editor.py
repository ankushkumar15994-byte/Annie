"""
actions/media_editor.py — Complete Local Video, Audio & Image Editor for Annie & Anatony.

Powered by FFmpeg/FFprobe, Pillow, and OpenCV for zero-bloat local editing:
  - Video: trim, merge, speed, crop/aspect-ratio (9:16 / 16:9 / 1:1), resize, rotate/flip,
           color/visual filters, text overlays, audio mute/replace/mix, GIF export, compress, convert.
  - Audio: trim, merge, convert, volume gain, speed, fade in/out.
  - Image: crop, resize, rotate/flip, filters (grayscale/sepia/blur/sharpen/brightness/contrast/saturation),
           text captions, image watermarks, multi-image collage, format conversion.
Auto-discovered by core/action_loader.py.
"""
from __future__ import annotations

import importlib
import json
import math
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any

_pil_image: Any = None
_pil_draw: Any = None
_pil_enhance: Any = None
_pil_filter: Any = None
_pil_font: Any = None
_pil_ops: Any = None
try:
    _pil_image = importlib.import_module("PIL.Image")
    _pil_draw = importlib.import_module("PIL.ImageDraw")
    _pil_enhance = importlib.import_module("PIL.ImageEnhance")
    _pil_filter = importlib.import_module("PIL.ImageFilter")
    _pil_font = importlib.import_module("PIL.ImageFont")
    _pil_ops = importlib.import_module("PIL.ImageOps")
except ImportError:
    pass


def _find_ffmpeg_bin(name: str = "ffmpeg") -> str | None:
    return shutil.which(name)


def _resolve_input_path(raw: str) -> Path:
    cleaned = str(raw or "").strip().strip('"').strip("'")
    if not cleaned:
        raise ValueError("Input file path is required.")
    cand = Path(cleaned).expanduser()
    if cand.exists():
        return cand.resolve()

    home = Path.home()
    for base in (
        home / "Videos",
        home / "Pictures",
        home / "Pictures" / "Annie_Captures",
        home / "Music",
        home / "Downloads",
        home / "Desktop",
        home / "Documents",
        Path(__file__).resolve().parent.parent,
    ):
        alt = base / cleaned
        if alt.exists():
            return alt.resolve()
    raise FileNotFoundError(f"File not found: {raw}")


def _make_output_path(src: Path, tag: str, ext: str | None = None, explicit: str = "") -> Path:
    if explicit and str(explicit).strip():
        out = Path(str(explicit).strip().strip('"').strip("'")).expanduser()
        out.parent.mkdir(parents=True, exist_ok=True)
        return out
    suffix = ext if (ext and ext.startswith(".")) else (f".{ext}" if ext else src.suffix)
    stamp = datetime.now().strftime("%H%M%S")
    return src.parent / f"{src.stem}_{tag}_{stamp}{suffix}"


def _run_ffmpeg(cmd: list[str], timeout: int = 1200) -> None:
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(err[-500:] if err else f"FFmpeg exited with code {proc.returncode}")


def _probe_media(path: Path) -> dict[str, Any]:
    ffprobe = _find_ffmpeg_bin("ffprobe")
    if not ffprobe:
        return {}
    proc = subprocess.run(
        [ffprobe, "-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        capture_output=True, text=True, timeout=15,
    )
    if proc.returncode != 0 or not proc.stdout:
        return {}
    return json.loads(proc.stdout)


def _has_audio_stream(path: Path) -> bool:
    info = _probe_media(path)
    return any(s.get("codec_type") == "audio" for s in info.get("streams", []))


def _build_atempo_filter(speed: float) -> str:
    """Chain valid FFmpeg atempo filters (each step strictly within 0.5..2.0)."""
    remaining = max(0.25, min(8.0, float(speed)))
    parts: list[str] = []
    while remaining > 2.0:
        parts.append("atempo=2.0")
        remaining /= 2.0
    while remaining < 0.5:
        parts.append("atempo=0.5")
        remaining /= 0.5
    parts.append(f"atempo={remaining:.4f}")
    return ",".join(parts)


# ── Video Editing Actions ────────────────────────────────────────────────────

def _edit_video(action: str, params: dict[str, Any]) -> str:
    ffmpeg = _find_ffmpeg_bin("ffmpeg")
    if not ffmpeg:
        return "FFmpeg is not available on PATH."

    if action == "video_merge":
        raw_list = params.get("media_paths") or []
        if not isinstance(raw_list, list) or len(raw_list) < 2:
            return "Pass at least 2 video paths in media_paths to merge."
        inputs = [_resolve_input_path(p) for p in raw_list]
        out = _make_output_path(inputs[0], "merged", ".mp4", str(params.get("output_path") or ""))

        first_info = _probe_media(inputs[0])
        vstream = next((s for s in first_info.get("streams", []) if s.get("codec_type") == "video"), {})
        tw = int(vstream.get("width") or 1280)
        th = int(vstream.get("height") or 720)
        all_have_audio = all(_has_audio_stream(p) for p in inputs)

        cmd: list[str] = [ffmpeg, "-y"]
        for p in inputs:
            cmd += ["-i", str(p)]
        filter_parts: list[str] = []
        concat_inputs: list[str] = []
        for idx in range(len(inputs)):
            filter_parts.append(
                f"[{idx}:v]scale={tw}:{th}:force_original_aspect_ratio=decrease,"
                f"pad={tw}:{th}:(ow-iw)/2:(oh-ih)/2,setsar=1[v{idx}]"
            )
            if all_have_audio:
                filter_parts.append(f"[{idx}:a]aresample=44100[a{idx}]")
                concat_inputs.append(f"[v{idx}][a{idx}]")
            else:
                concat_inputs.append(f"[v{idx}]")
        a_flag = 1 if all_have_audio else 0
        filter_parts.append(f"{''.join(concat_inputs)}concat=n={len(inputs)}:v=1:a={a_flag}[outv]" + ("[outa]" if all_have_audio else ""))
        cmd += ["-filter_complex", ";".join(filter_parts), "-map", "[outv]"]
        if all_have_audio:
            cmd += ["-map", "[outa]"]
        cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22", str(out)]
        _run_ffmpeg(cmd)
        return f"Merged {len(inputs)} videos into {out}"

    src = _resolve_input_path(str(params.get("file_path") or ""))
    out_raw = str(params.get("output_path") or "")

    if action == "video_trim":
        start = str(params.get("start") or "00:00:00")
        end = str(params.get("end") or "")
        out = _make_output_path(src, "trimmed", src.suffix, out_raw)
        cmd = [ffmpeg, "-y", "-ss", start, "-i", str(src)]
        if end:
            cmd += ["-to", end]
        cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-c:a", "aac", str(out)]
        _run_ffmpeg(cmd)
        return f"Trimmed video saved: {out}"

    if action == "video_speed":
        speed = max(0.25, min(8.0, float(params.get("speed") or 1.5)))
        out = _make_output_path(src, f"speed_{speed}x", ".mp4", out_raw)
        pts = 1.0 / speed
        if _has_audio_stream(src):
            fc = f"[0:v]setpts={pts:.4f}*PTS[v];[0:a]{_build_atempo_filter(speed)}[a]"
            cmd = [ffmpeg, "-y", "-i", str(src), "-filter_complex", fc, "-map", "[v]", "-map", "[a]", str(out)]
        else:
            cmd = [ffmpeg, "-y", "-i", str(src), "-vf", f"setpts={pts:.4f}*PTS", str(out)]
        _run_ffmpeg(cmd)
        return f"Adjusted video speed to {speed}x: {out}"

    if action == "video_crop":
        aspect = str(params.get("aspect") or "").strip()
        w = int(params.get("width") or 0)
        h = int(params.get("height") or 0)
        x = params.get("x")
        y = params.get("y")
        if aspect:
            aspect_map = {
                "9:16": "crop='min(iw,ih*9/16)':'min(ih,iw*16/9)'",
                "16:9": "crop='min(iw,ih*16/9)':'min(ih,iw*9/16)'",
                "1:1": "crop='min(iw,ih)':'min(iw,ih)'",
                "4:5": "crop='min(iw,ih*4/5)':'min(ih,iw*5/4)'",
            }
            vf = aspect_map.get(aspect)
            if not vf:
                return f"Unsupported aspect '{aspect}'. Use 9:16, 16:9, 1:1, or 4:5."
        elif w > 0 and h > 0:
            cx = str(int(x)) if x is not None else "(iw-ow)/2"
            cy = str(int(y)) if y is not None else "(ih-oh)/2"
            vf = f"crop={w}:{h}:{cx}:{cy}"
        else:
            return "Specify aspect (9:16, 16:9, 1:1, 4:5) or width & height to crop."
        out = _make_output_path(src, "cropped", ".mp4", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-vf", vf, "-c:a", "copy", str(out)])
        return f"Cropped video saved: {out}"

    if action == "video_resize":
        w = int(params.get("width") or 0)
        h = int(params.get("height") or 0)
        preset = str(params.get("preset") or "").lower().strip()
        if preset == "1080p":
            w, h = -2, 1080
        elif preset == "720p":
            w, h = -2, 720
        elif preset == "480p":
            w, h = -2, 480
        elif w <= 0 and h <= 0:
            return "Provide width/height or preset ('1080p', '720p', '480p')."
        sw = w if w else -2
        sh = h if h else -2
        out = _make_output_path(src, "resized", ".mp4", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-vf", f"scale={sw}:{sh}", "-c:a", "copy", str(out)])
        return f"Resized video saved: {out}"

    if action == "video_rotate":
        mode = str(params.get("angle") or params.get("mode") or "90").lower().strip()
        vf_map = {
            "90": "transpose=1",
            "180": "transpose=1,transpose=1",
            "270": "transpose=2",
            "-90": "transpose=2",
            "hflip": "hflip",
            "vflip": "vflip",
        }
        vf = vf_map.get(mode)
        if not vf:
            return f"Unsupported rotate/flip '{mode}'. Use 90, 180, 270, hflip, or vflip."
        out = _make_output_path(src, f"rot_{mode}", ".mp4", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-vf", vf, "-c:a", "copy", str(out)])
        return f"Rotated/flipped video saved: {out}"

    if action == "video_filter":
        preset = str(params.get("preset") or "cinematic").lower().strip()
        vf_map = {
            "grayscale": "hue=s=0",
            "vintage": "colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131",
            "cinematic": "eq=contrast=1.12:brightness=-0.02:saturation=1.18,unsharp=5:5:0.7:5:5:0.0",
            "warm": "colortemperature=temperature=4500",
            "cool": "colortemperature=temperature=8500",
            "blur": "boxblur=4:1",
            "sharpen": "unsharp=5:5:1.2:5:5:0.0",
            "brighten": "eq=brightness=0.12:contrast=1.05",
            "contrast": "eq=contrast=1.25",
        }
        vf = vf_map.get(preset)
        if not vf:
            return f"Unknown filter preset '{preset}'. Available: {', '.join(sorted(vf_map))}"
        out = _make_output_path(src, preset, ".mp4", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-vf", vf, "-c:a", "copy", str(out)])
        return f"Applied '{preset}' filter to video: {out}"

    if action == "video_text":
        overlay_text = str(params.get("text") or "").strip()
        if not overlay_text:
            return "Specify 'text' for video_text overlay."
        safe_txt = overlay_text.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
        font_size = int(params.get("font_size") or 42)
        color = str(params.get("color") or "white")
        x_expr = str(params.get("x") or "(w-text_w)/2")
        y_expr = str(params.get("y") or "h-text_h-48")
        vf = f"drawtext=text='{safe_txt}':fontcolor={color}:fontsize={font_size}:box=1:boxcolor=black@0.45:boxborderw=10:x={x_expr}:y={y_expr}"
        out = _make_output_path(src, "titled", ".mp4", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-vf", vf, "-c:a", "copy", str(out)])
        return f"Added text overlay to video: {out}"

    if action == "video_audio":
        mode = str(params.get("mode") or "mute").lower().strip()
        volume = float(params.get("volume") or 0.5)
        out = _make_output_path(src, f"audio_{mode}", ".mp4", out_raw)
        if mode == "mute":
            _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-an", "-c:v", "copy", str(out)])
            return f"Muted video saved: {out}"
        audio_raw = str(params.get("audio_path") or "")
        if not audio_raw:
            return "Provide 'audio_path' when mode is 'replace' or 'mix'."
        audio_src = _resolve_input_path(audio_raw)
        if mode == "replace":
            _run_ffmpeg([
                ffmpeg, "-y", "-i", str(src), "-i", str(audio_src),
                "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-shortest", str(out),
            ])
            return f"Replaced video audio track: {out}"
        if mode == "mix":
            if not _has_audio_stream(src):
                _run_ffmpeg([
                    ffmpeg, "-y", "-i", str(src), "-i", str(audio_src),
                    "-filter_complex", f"[1:a]volume={volume}[a1]",
                    "-map", "0:v:0", "-map", "[a1]", "-c:v", "copy", "-shortest", str(out),
                ])
            else:
                _run_ffmpeg([
                    ffmpeg, "-y", "-i", str(src), "-i", str(audio_src),
                    "-filter_complex", f"[1:a]volume={volume}[bg];[0:a][bg]amix=inputs=2:duration=first[aout]",
                    "-map", "0:v:0", "-map", "[aout]", "-c:v", "copy", str(out),
                ])
            return f"Mixed audio track into video: {out}"
        return "mode must be 'mute', 'replace', or 'mix'."

    if action == "video_to_gif":
        fps = int(params.get("fps") or 12)
        w = int(params.get("width") or 480)
        start = str(params.get("start") or "")
        end = str(params.get("end") or "")
        out = _make_output_path(src, "clip", ".gif", out_raw)
        cmd = [ffmpeg, "-y"]
        if start:
            cmd += ["-ss", start]
        cmd += ["-i", str(src)]
        if end:
            cmd += ["-to", end]
        cmd += ["-vf", f"fps={fps},scale={w}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse", str(out)]
        _run_ffmpeg(cmd)
        return f"Created animated GIF: {out}"

    return f"Unknown video action '{action}'."


# ── Audio Editing Actions ────────────────────────────────────────────────────

def _edit_audio(action: str, params: dict[str, Any]) -> str:
    ffmpeg = _find_ffmpeg_bin("ffmpeg")
    if not ffmpeg:
        return "FFmpeg is not available on PATH."

    if action == "audio_merge":
        raw_list = params.get("media_paths") or []
        if not isinstance(raw_list, list) or len(raw_list) < 2:
            return "Pass at least 2 audio paths in media_paths to merge."
        inputs = [_resolve_input_path(p) for p in raw_list]
        out = _make_output_path(inputs[0], "merged", inputs[0].suffix or ".mp3", str(params.get("output_path") or ""))
        cmd = [ffmpeg, "-y"]
        for p in inputs:
            cmd += ["-i", str(p)]
        streams = "".join(f"[{i}:a]" for i in range(len(inputs)))
        cmd += ["-filter_complex", f"{streams}concat=n={len(inputs)}:v=0:a=1[aout]", "-map", "[aout]", str(out)]
        _run_ffmpeg(cmd)
        return f"Merged {len(inputs)} audio clips: {out}"

    src = _resolve_input_path(str(params.get("file_path") or ""))
    out_raw = str(params.get("output_path") or "")

    if action == "audio_trim":
        start = str(params.get("start") or "0")
        end = str(params.get("end") or "")
        out = _make_output_path(src, "trimmed", src.suffix or ".mp3", out_raw)
        cmd = [ffmpeg, "-y", "-ss", start, "-i", str(src)]
        if end:
            cmd += ["-to", end]
        cmd += [str(out)]
        _run_ffmpeg(cmd)
        return f"Trimmed audio saved: {out}"

    if action == "audio_convert":
        fmt = str(params.get("format") or "mp3").lstrip(".").lower()
        out = _make_output_path(src, "converted", f".{fmt}", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), str(out)])
        return f"Converted audio to {fmt.upper()}: {out}"

    if action == "audio_volume":
        vol = str(params.get("volume") or "1.5").strip()
        out = _make_output_path(src, "vol", src.suffix or ".mp3", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-af", f"volume={vol}", str(out)])
        return f"Adjusted audio volume ({vol}): {out}"

    if action == "audio_speed":
        speed = max(0.25, min(8.0, float(params.get("speed") or 1.25)))
        out = _make_output_path(src, f"speed_{speed}x", src.suffix or ".mp3", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-af", _build_atempo_filter(speed), str(out)])
        return f"Adjusted audio speed to {speed}x: {out}"

    if action == "audio_fade":
        fade_in = float(params.get("fade_in") or 1.5)
        fade_out = float(params.get("fade_out") or 1.5)
        info = _probe_media(src)
        dur = float(info.get("format", {}).get("duration") or 0)
        filters: list[str] = []
        if fade_in > 0:
            filters.append(f"afade=t=in:st=0:d={fade_in:.2f}")
        if fade_out > 0 and dur > fade_out:
            st = max(0.0, dur - fade_out)
            filters.append(f"afade=t=out:st={st:.2f}:d={fade_out:.2f}")
        if not filters:
            return "Could not determine audio duration for fade."
        out = _make_output_path(src, "faded", src.suffix or ".mp3", out_raw)
        _run_ffmpeg([ffmpeg, "-y", "-i", str(src), "-af", ",".join(filters), str(out)])
        return f"Applied audio fade: {out}"

    return f"Unknown audio action '{action}'."


# ── Image Editing Actions ────────────────────────────────────────────────────

def _edit_image(action: str, params: dict[str, Any]) -> str:
    if _pil_image is None:
        return "Pillow is not installed."

    out_raw = str(params.get("output_path") or "")

    if action == "image_collage":
        raw_list = params.get("media_paths") or []
        if not isinstance(raw_list, list) or len(raw_list) < 2:
            return "Pass at least 2 image paths in media_paths for image_collage."
        imgs = [_pil_image.open(_resolve_input_path(p)).convert("RGB") for p in raw_list]
        cols = max(1, int(params.get("columns") or min(len(imgs), 2)))
        rows = math.ceil(len(imgs) / cols)
        cell_w = max(im.width for im in imgs)
        cell_h = max(im.height for im in imgs)
        canvas = _pil_image.new("RGB", (cols * cell_w, rows * cell_h), (15, 23, 42))
        for idx, im in enumerate(imgs):
            fitted = _pil_ops.contain(im, (cell_w, cell_h))
            gx = (idx % cols) * cell_w + (cell_w - fitted.width) // 2
            gy = (idx // cols) * cell_h + (cell_h - fitted.height) // 2
            canvas.paste(fitted, (gx, gy))
        first_src = _resolve_input_path(raw_list[0])
        out = _make_output_path(first_src, "collage", ".jpg", out_raw)
        canvas.save(out, quality=92)
        return f"Created {cols}x{rows} collage ({len(imgs)} images): {out}"

    src = _resolve_input_path(str(params.get("file_path") or ""))
    img = _pil_image.open(src)

    if action == "image_crop":
        aspect = str(params.get("aspect") or "").strip()
        if aspect:
            ratio_map = {"1:1": (1, 1), "16:9": (16, 9), "9:16": (9, 16), "4:5": (4, 5)}
            if aspect not in ratio_map:
                return f"Unsupported aspect '{aspect}'. Use 1:1, 16:9, 9:16, or 4:5."
            rw, rh = ratio_map[aspect]
            iw, ih = img.size
            if iw / ih > rw / rh:
                nw = int(ih * rw / rh)
                nh = ih
            else:
                nw = iw
                nh = int(iw * rh / rw)
            left = (iw - nw) // 2
            top = (ih - nh) // 2
            cropped = img.crop((left, top, left + nw, top + nh))
        else:
            x = int(params.get("x") or 0)
            y = int(params.get("y") or 0)
            w = int(params.get("width") or img.width - x)
            h = int(params.get("height") or img.height - y)
            cropped = img.crop((x, y, x + w, y + h))
        out = _make_output_path(src, "cropped", src.suffix, out_raw)
        cropped.save(out)
        return f"Cropped image saved ({cropped.size[0]}x{cropped.size[1]}): {out}"

    if action == "image_resize":
        w = int(params.get("width") or 0)
        h = int(params.get("height") or 0)
        scale = float(params.get("scale") or 0)
        iw, ih = img.size
        if scale > 0:
            size = (max(1, int(iw * scale)), max(1, int(ih * scale)))
        elif w > 0 and h > 0:
            size = (w, h)
        elif w > 0:
            size = (w, max(1, int(ih * w / iw)))
        elif h > 0:
            size = (max(1, int(iw * h / ih)), h)
        else:
            return "Specify width, height, or scale."
        resized = img.resize(size, _pil_image.Resampling.LANCZOS)
        out = _make_output_path(src, f"{size[0]}x{size[1]}", src.suffix, out_raw)
        resized.save(out)
        return f"Resized image to {size[0]}x{size[1]}: {out}"

    if action == "image_rotate":
        mode = str(params.get("angle") or params.get("mode") or "90").lower().strip()
        if mode == "hflip":
            edited = _pil_ops.mirror(img)
        elif mode == "vflip":
            edited = _pil_ops.flip(img)
        else:
            edited = img.rotate(-float(mode), expand=True)
        out = _make_output_path(src, f"rot_{mode}", src.suffix, out_raw)
        edited.save(out)
        return f"Rotated/flipped image saved: {out}"

    if action == "image_filter":
        preset = str(params.get("preset") or "sharpen").lower().strip()
        rgb = img.convert("RGB")
        if preset == "grayscale":
            edited = _pil_ops.grayscale(rgb).convert("RGB")
        elif preset == "sepia":
            gray = _pil_ops.grayscale(rgb)
            edited = _pil_ops.colorize(gray, black="#2e1d0f", white="#f5deb3")
        elif preset == "blur":
            edited = rgb.filter(_pil_filter.GaussianBlur(radius=4))
        elif preset == "sharpen":
            edited = rgb.filter(_pil_filter.SHARPEN)
        elif preset == "contour":
            edited = rgb.filter(_pil_filter.CONTOUR)
        elif preset == "emboss":
            edited = rgb.filter(_pil_filter.EMBOSS)
        elif preset == "brightness":
            factor = float(params.get("intensity") or 1.25)
            edited = _pil_enhance.Brightness(rgb).enhance(factor)
        elif preset == "contrast":
            factor = float(params.get("intensity") or 1.3)
            edited = _pil_enhance.Contrast(rgb).enhance(factor)
        elif preset == "saturation":
            factor = float(params.get("intensity") or 1.35)
            edited = _pil_enhance.Color(rgb).enhance(factor)
        else:
            return f"Unknown image filter '{preset}'."
        out = _make_output_path(src, preset, src.suffix, out_raw)
        edited.save(out)
        return f"Applied '{preset}' filter to image: {out}"

    if action == "image_text":
        caption = str(params.get("text") or "").strip()
        if not caption:
            return "Specify 'text' for image_text."
        rgba = img.convert("RGBA")
        draw = _pil_draw.Draw(rgba)
        font_size = int(params.get("font_size") or max(20, rgba.height // 18))
        try:
            font = _pil_font.truetype("arial.ttf", font_size)
        except Exception:
            font = _pil_font.load_default()
        bbox = draw.textbbox((0, 0), caption, font=font)
        tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
        px = params.get("x")
        py = params.get("y")
        x = int(px) if px is not None else max(12, (rgba.width - tw) // 2)
        y = int(py) if py is not None else max(12, rgba.height - th - 28)
        draw.rectangle([x - 10, y - 6, x + tw + 10, y + th + 10], fill=(0, 0, 0, 145))
        draw.text((x, y), caption, font=font, fill=str(params.get("color") or "white"))
        out = _make_output_path(src, "captioned", src.suffix, out_raw)
        (rgba.convert("RGB") if out.suffix.lower() in (".jpg", ".jpeg") else rgba).save(out)
        return f"Added text overlay to image: {out}"

    if action == "image_watermark":
        wm_raw = str(params.get("watermark_path") or "")
        if not wm_raw:
            return "Specify 'watermark_path' for image_watermark."
        base = img.convert("RGBA")
        wm = _pil_image.open(_resolve_input_path(wm_raw)).convert("RGBA")
        scale = float(params.get("scale") or 0.22)
        wm_w = max(24, int(base.width * scale))
        wm_h = max(24, int(wm.height * (wm_w / wm.width)))
        wm = wm.resize((wm_w, wm_h), _pil_image.Resampling.LANCZOS)
        opacity = max(0.05, min(1.0, float(params.get("opacity") or 0.75)))
        alpha = wm.getchannel("A").point(lambda a: int(a * opacity))
        wm.putalpha(alpha)
        base.paste(wm, (base.width - wm_w - 20, base.height - wm_h - 20), wm)
        out = _make_output_path(src, "watermarked", src.suffix, out_raw)
        (base.convert("RGB") if out.suffix.lower() in (".jpg", ".jpeg") else base).save(out)
        return f"Applied watermark to image: {out}"

    if action == "image_convert":
        fmt = str(params.get("format") or "png").lstrip(".").lower()
        pil_map = {"jpg": "JPEG", "jpeg": "JPEG", "png": "PNG", "webp": "WEBP", "bmp": "BMP", "ico": "ICO", "pdf": "PDF"}
        pil_fmt = pil_map.get(fmt, fmt.upper())
        out = _make_output_path(src, "converted", f".{fmt}", out_raw)
        save_img = img.convert("RGB") if fmt in ("jpg", "jpeg", "pdf") else img
        save_img.save(out, pil_fmt)
        return f"Converted image to {fmt.upper()}: {out}"

    return f"Unknown image action '{action}'."


# ── Dispatcher & Tool Declaration ────────────────────────────────────────────

def media_editor(parameters: dict[str, Any] | None = None, player=None, **kwargs) -> str:
    params = parameters or {}
    action = str(params.get("action") or "").lower().strip()
    if not action:
        return "Specify an editing action (e.g. video_trim, video_merge, video_speed, video_crop, video_filter, video_text, video_audio, video_to_gif, audio_trim, audio_merge, image_crop, image_filter, image_text, image_collage)."

    if player and hasattr(player, "write_log"):
        player.write_log(f"[edit] media_editor {action}")

    try:
        if action.startswith("video_"):
            return _edit_video(action, params)
        if action.startswith("audio_"):
            return _edit_audio(action, params)
        if action.startswith("image_"):
            return _edit_image(action, params)
        return f"Unsupported action '{action}'. Prefix with video_, audio_, or image_."
    except Exception as e:
        return f"Media editing failed ({action}): {e}"


TOOL = {
    "name": "media_editor",
    "description": (
        "Full local FFmpeg + Pillow media editing suite for Video, Audio, and Images. "
        "Video actions: video_trim, video_merge, video_speed, video_crop (9:16 Reels / 16:9 / 1:1 / custom), "
        "video_resize (1080p/720p/480p), video_rotate (90/180/270/hflip/vflip), video_filter (cinematic/grayscale/vintage/blur/sharpen/warm/cool), "
        "video_text (burn title/caption), video_audio (mute/replace/mix music), video_to_gif. "
        "Audio actions: audio_trim, audio_merge, audio_convert, audio_volume, audio_speed, audio_fade. "
        "Image actions: image_crop, image_resize, image_rotate, image_filter, image_text, image_watermark, image_collage, image_convert."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "action": {"type": "STRING", "description": "Editing action (e.g. video_trim, video_merge, video_speed, video_crop, video_filter, video_text, video_audio, video_to_gif, audio_trim, audio_merge, image_crop, image_filter, image_text, image_collage)"},
            "file_path": {"type": "STRING", "description": "Input video, audio, or image file path"},
            "media_paths": {"type": "ARRAY", "items": {"type": "STRING"}, "description": "List of file paths for video_merge, audio_merge, or image_collage"},
            "output_path": {"type": "STRING", "description": "Optional custom output file path"},
            "start": {"type": "STRING", "description": "Start timestamp (seconds or HH:MM:SS)"},
            "end": {"type": "STRING", "description": "End timestamp (seconds or HH:MM:SS)"},
            "speed": {"type": "NUMBER", "description": "Playback speed factor (0.25 to 8.0)"},
            "aspect": {"type": "STRING", "description": "Crop aspect ratio: 9:16 | 16:9 | 1:1 | 4:5"},
            "preset": {"type": "STRING", "description": "Resize preset (1080p|720p|480p) or filter preset (cinematic|grayscale|vintage|warm|cool|blur|sharpen|brighten|contrast|sepia|saturation)"},
            "angle": {"type": "STRING", "description": "Rotation/flip: 90 | 180 | 270 | hflip | vflip"},
            "text": {"type": "STRING", "description": "Text overlay for video_text or image_text"},
            "mode": {"type": "STRING", "description": "For video_audio: mute | replace | mix"},
            "audio_path": {"type": "STRING", "description": "Music/audio track path for video_audio replace/mix"},
            "watermark_path": {"type": "STRING", "description": "Watermark image path for image_watermark"},
            "format": {"type": "STRING", "description": "Target format for convert (mp4, mp3, wav, png, jpg, webp, pdf)"},
            "width": {"type": "INTEGER", "description": "Target width"},
            "height": {"type": "INTEGER", "description": "Target height"},
            "x": {"type": "INTEGER", "description": "Crop/text X coordinate"},
            "y": {"type": "INTEGER", "description": "Crop/text Y coordinate"},
            "volume": {"type": "STRING", "description": "Volume factor (e.g. '1.5' or '6dB')"},
            "intensity": {"type": "NUMBER", "description": "Filter intensity factor for image brightness/contrast/saturation"},
            "font_size": {"type": "INTEGER", "description": "Font size for text overlay"},
            "color": {"type": "STRING", "description": "Text color (e.g. white, yellow, cyan)"},
            "columns": {"type": "INTEGER", "description": "Grid columns for image_collage"},
        },
        "required": ["action"],
    },
    "handler": media_editor,
}
