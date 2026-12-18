#!/usr/bin/env python3
"""Render a teacher-style code explainer video from storyboard JSON.

This renderer is intentionally simple and local-first:
- Creates an MP4 with burned-in captions and animated whiteboard-style scenes.
- Generates an SRT subtitle file and Markdown transcript.
- Narrates with local Kokoro by default.
- Can also export a GIF preview.

Storyboard schema accepts either `scenes` or the v1 `frames` array:
{
  "title": "...",
  "subtitle": "...",
  "core_crux": "...",
  "metaphor": "...",
  "teacher_goal": "...",
  "scenes": [
    {
      "title": "...",
      "narration": "...",
      "visual": "...",
      "code": "...",
      "state": "...",
      "takeaway": "...",
      "diagram": "timeline | compare | cause_effect | code_focus",
      "duration_s": 7
    }
  ]
}
"""

from __future__ import annotations

import argparse
import datetime as _dt
import json
import math
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

from doctor import DEFAULT_VOICE, VOICES
from narration import KOKORO_VOICE, OPENAI_VOICE, kokoro_audio, openai_audio

MANIFEST_NAME = ".code-movie-manifest.json"
ELEVENLABS_API = "https://api.elevenlabs.io/v1/text-to-speech"
ELEVENLABS_DEFAULT_MODEL = "eleven_turbo_v2_5"
ELEVENLABS_DEFAULT_VOICE_ID = "21m00Tcm4TlvDq8ikWAM"  # Rachel
ELEVENLABS_OUTPUT_FORMAT = "mp3_44100_128"
SKILL_DIR = Path(__file__).resolve().parent.parent

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError as exc:  # pragma: no cover
    install = shlex.join([sys.executable, "-m", "pip", "install", "-r", str(SKILL_DIR / "requirements.txt")])
    print(
        f"Missing dependency: Pillow. Use a Python virtual environment and run:\n  {install}",
        file=sys.stderr,
    )
    raise SystemExit(2) from exc

Color = Tuple[int, int, int]

BG: Color = (250, 250, 248)
INK: Color = (25, 25, 28)
MUTED: Color = (90, 90, 100)
SOFT_MUTED: Color = (126, 126, 135)
LINE: Color = (196, 196, 205)
CARD: Color = (255, 255, 255)
BOARD: Color = (255, 255, 252)
BLUE: Color = (231, 241, 255)
GREEN: Color = (231, 255, 238)
ORANGE: Color = (255, 242, 224)
PURPLE: Color = (242, 235, 255)
RED: Color = (255, 232, 232)
YELLOW: Color = (255, 248, 205)
DARK: Color = (42, 42, 48)
CODE_BG: Color = (244, 244, 247)

FONT_CANDIDATES = {
    "regular": [
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/Library/Fonts/Arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "C:/Windows/Fonts/arial.ttf",
    ],
    "bold": [
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/Library/Fonts/Arial Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
    ],
    "mono": [
        "/System/Library/Fonts/Menlo.ttc",
        "/Library/Fonts/Menlo.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "C:/Windows/Fonts/consola.ttf",
    ],
}


@lru_cache(maxsize=128)
def load_font(kind: str, size: int) -> ImageFont.ImageFont:
    for candidate in FONT_CANDIDATES.get(kind, []):
        try:
            if Path(candidate).exists():
                return ImageFont.truetype(candidate, size)
        except Exception:
            continue
    return ImageFont.load_default()


def text_bbox(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> Tuple[int, int, int, int]:
    return draw.textbbox((0, 0), text or "", font=font)


def text_width(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont) -> int:
    box = text_bbox(draw, text, font)
    return box[2] - box[0]


def font_height(font: ImageFont.ImageFont, fallback: int) -> int:
    try:
        return int(getattr(font, "size", fallback) * 1.25)
    except Exception:
        return fallback


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: int) -> List[str]:
    lines: List[str] = []
    for paragraph in str(text or "").splitlines() or [""]:
        words = paragraph.split()
        if not words:
            lines.append("")
            continue
        current = ""
        for word in words:
            candidate = f"{current} {word}".strip()
            if text_width(draw, candidate, font) <= max_width:
                current = candidate
                continue
            if current:
                lines.append(current)
            # Break very long tokens, useful for code-ish words.
            while text_width(draw, word, font) > max_width and len(word) > 6:
                cut = max(6, int(len(word) * max_width / max(text_width(draw, word, font), 1)))
                lines.append(word[:cut])
                word = word[cut:]
            current = word
        if current:
            lines.append(current)
    return lines


def draw_wrapped(
    draw: ImageDraw.ImageDraw,
    xy: Tuple[int, int],
    text: str,
    font: ImageFont.ImageFont,
    fill: Color,
    max_width: int,
    line_gap: int = 8,
    max_lines: Optional[int] = None,
) -> int:
    x, y = xy
    lines = wrap_text(draw, text, font, max_width)
    if max_lines is not None and len(lines) > max_lines:
        lines = lines[:max_lines]
        if lines:
            lines[-1] = lines[-1].rstrip(" .") + "..."
    line_h = font_height(font, 28)
    for line in lines:
        draw.text((x, y), line, font=font, fill=fill)
        y += line_h + line_gap
    return y


def rounded_box(
    draw: ImageDraw.ImageDraw,
    xy: Tuple[int, int, int, int],
    fill: Color = CARD,
    outline: Color = LINE,
    radius: int = 24,
    width: int = 2,
) -> None:
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)


def safe_slug(value: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", value.lower()).strip("-")
    return slug[:70] or "explainer"


def _now_iso() -> str:
    return _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _load_manifest(out_dir: Path) -> Dict[str, Any]:
    f = out_dir / MANIFEST_NAME
    if not f.exists():
        return {"version": 1, "renders": []}
    try:
        data = json.loads(f.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("renders"), list):
            return data
    except Exception:
        pass
    return {"version": 1, "renders": []}


def _save_manifest(out_dir: Path, manifest: Dict[str, Any]) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".code-movie-manifest-", dir=out_dir) as temp:
        path = Path(temp) / MANIFEST_NAME
        path.write_text(json.dumps(manifest, indent=2, sort_keys=True), encoding="utf-8")
        path.replace(out_dir / MANIFEST_NAME)


def _manifest_files(entry: Dict[str, Any]) -> List[str]:
    files = entry.get("files")
    if not isinstance(files, list):
        return []
    return [name for name in files if isinstance(name, str)
            and name not in ("", ".", "..", MANIFEST_NAME) and Path(name).name == name]


def cleanup_expired(out_dir: Path, ttl_hours: float, preserve: Iterable[Path] = ()) -> List[str]:
    """Delete files from manifest entries older than ttl_hours. Returns deleted file paths."""
    if ttl_hours < 0 or not out_dir.exists():
        return []
    manifest = _load_manifest(out_dir)
    preserved = {path.name for path in preserve if path.parent.resolve() == out_dir.resolve()}
    now = _dt.datetime.now(_dt.timezone.utc)
    keep: List[Dict[str, Any]] = []
    expired_files = set()
    for entry in manifest.get("renders", []):
        if not isinstance(entry, dict):
            continue
        if entry.get("keep_forever"):
            keep.append(entry)
            continue
        try:
            created = _dt.datetime.strptime(
                entry.get("created_at", ""), "%Y-%m-%dT%H:%M:%SZ"
            ).replace(tzinfo=_dt.timezone.utc)
        except Exception:
            keep.append(entry)
            continue
        if (now - created).total_seconds() / 3600.0 < ttl_hours:
            keep.append(entry)
            continue
        expired_files.update(_manifest_files(entry))
    preserved.update(fname for entry in keep for fname in _manifest_files(entry))
    deleted: List[str] = []
    for fname in sorted(expired_files - preserved):
        path = out_dir / fname
        try:
            path.unlink()
        except OSError:
            continue
        deleted.append(str(path))
    manifest["renders"] = keep
    _save_manifest(out_dir, manifest)
    return deleted


def record_render(
    out_dir: Path, slug: str, files: List[Path], keep_forever: bool
) -> None:
    manifest = _load_manifest(out_dir)
    names = {file.name for file in files if file.parent.resolve() == out_dir.resolve()}
    previous = []
    for entry in manifest["renders"]:
        if isinstance(entry, dict):
            remaining = set(_manifest_files(entry)) - names
            if remaining:
                previous.append({**entry, "files": sorted(remaining)})
    previous.append({
        "slug": slug,
        "created_at": _now_iso(),
        "files": sorted(names),
        "keep_forever": bool(keep_forever),
    })
    manifest["renders"] = previous
    _save_manifest(out_dir, manifest)


def ease_out(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** 3


def words(text: str) -> List[str]:
    return re.findall(r"[A-Za-z0-9_']+", text or "")


def estimate_duration(scene: Dict[str, Any]) -> float:
    if scene.get("duration_s"):
        try:
            return max(3.0, float(scene["duration_s"]))
        except Exception:
            pass
    if scene.get("duration_ms"):
        try:
            return max(3.0, float(scene["duration_ms"]) / 1000.0)
        except Exception:
            pass
    wc = len(words(str(scene.get("narration", ""))))
    # Teacher-like pacing: around 125 wpm, with time for visuals.
    return max(5.0, min(14.0, wc / 2.1 + 1.5))


def load_storyboard(path: Path) -> Dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError("Storyboard must be a JSON object.")
    if "scenes" not in data and "frames" in data:
        data["scenes"] = data["frames"]
    scenes = data.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        raise ValueError("Storyboard must contain a non-empty `scenes` array or v1 `frames` array.")
    if not data.get("title"):
        raise ValueError("Storyboard missing required field: title")
    if not data.get("core_crux") and not any(
        isinstance(scene, dict) and scene.get("diagram") == "stage" for scene in scenes
    ):
        data["core_crux"] = data.get("subtitle") or "The video explains the core concept step by step."
    for i, scene in enumerate(scenes, 1):
        if not isinstance(scene, dict):
            raise ValueError(f"Scene {i} must be an object.")
        if not scene.get("title"):
            raise ValueError(f"Scene {i} is missing title.")
        if not scene.get("narration"):
            raise ValueError(f"Scene {i} is missing narration.")
    return data


def draw_teacher(draw: ImageDraw.ImageDraw, x: int, y: int, pulse: float) -> None:
    # Simple teacher avatar to make the video feel like a lesson, not a slide deck.
    head_r = 32
    draw.ellipse((x - head_r, y - head_r, x + head_r, y + head_r), fill=(255, 224, 190), outline=(110, 88, 72), width=2)
    draw.arc((x - 18, y - 4, x + 18, y + 22), start=15, end=165, fill=(110, 72, 72), width=3)
    draw.ellipse((x - 14, y - 7, x - 6, y + 1), fill=INK)
    draw.ellipse((x + 6, y - 7, x + 14, y + 1), fill=INK)
    body_y = y + 36
    draw.rounded_rectangle((x - 42, body_y, x + 42, body_y + 72), radius=18, fill=(222, 235, 255), outline=(90, 105, 125), width=2)
    # Animated pointer arm.
    angle = -0.35 + 0.18 * math.sin(pulse * math.pi * 2)
    start = (x + 38, body_y + 18)
    end = (int(start[0] + 82 * math.cos(angle)), int(start[1] + 82 * math.sin(angle)))
    draw.line((start[0], start[1], end[0], end[1]), fill=(90, 80, 70), width=8)
    draw.ellipse((end[0] - 8, end[1] - 8, end[0] + 8, end[1] + 8), fill=(90, 80, 70))


def draw_code_block(
    draw: ImageDraw.ImageDraw,
    xy: Tuple[int, int, int, int],
    code: str,
    mono_font: ImageFont.ImageFont,
    progress: float,
) -> None:
    x1, y1, x2, y2 = xy
    rounded_box(draw, xy, fill=CODE_BG, outline=(190, 190, 200), radius=20, width=2)
    label_font = load_font("bold", 23)
    draw.text((x1 + 24, y1 + 18), "Code focus", font=label_font, fill=MUTED)
    y = y1 + 62
    line_h = font_height(mono_font, 25)
    max_lines = max(1, (y2 - y - 18) // line_h)
    code_lines: List[str] = []
    for raw_line in str(code or "").splitlines():
        if not raw_line:
            code_lines.append("")
        else:
            code_lines.extend(wrap_text(draw, raw_line, mono_font, x2 - x1 - 54))
    if len(code_lines) > max_lines:
        code_lines = code_lines[:max_lines]
        code_lines[-1] = code_lines[-1].rstrip() + " ..."
    active_idx = min(len(code_lines) - 1, max(0, int(progress * max(len(code_lines), 1)))) if code_lines else 0
    for i, line in enumerate(code_lines):
        if i == active_idx:
            draw.rounded_rectangle((x1 + 18, y - 5, x2 - 18, y + line_h - 3), radius=9, fill=YELLOW)
        draw.text((x1 + 28, y), line, font=mono_font, fill=DARK)
        y += line_h


COLOR_NAMES: Dict[str, Color] = {
    "BLUE": BLUE, "GREEN": GREEN, "ORANGE": ORANGE,
    "PURPLE": PURPLE, "RED": RED, "YELLOW": YELLOW, "CARD": CARD,
}


def _color(name: Optional[str], fallback: Color) -> Color:
    if not name:
        return fallback
    return COLOR_NAMES.get(str(name).upper(), fallback)


def draw_timeline_diagram(
    draw: ImageDraw.ImageDraw,
    xy: Tuple[int, int, int, int],
    scene_index: int,
    total: int,
    progress: float,
    scene: Dict[str, Any],
) -> None:
    x1, y1, x2, y2 = xy
    rounded_box(draw, xy, fill=BOARD, outline=LINE, radius=26, width=2)
    title_font = load_font("bold", 26)
    body_font = load_font("regular", 22)

    cfg = scene.get("timeline") or {}
    title = str(cfg.get("title") or "Timeline")
    steps = list(cfg.get("steps") or ["Step 1", "Step 2", "Step 3", "Step 4", "Step 5"])
    if len(steps) < 2:
        steps = steps + ["Next"] * (2 - len(steps))
    if len(steps) > 7:
        steps = steps[:7]

    draw.text((x1 + 28, y1 + 22), title, font=title_font, fill=INK)
    base_y = y1 + (y2 - y1) // 2 + 10
    left = x1 + 70
    right = x2 - 70
    draw.line((left, base_y, right, base_y), fill=(95, 95, 105), width=7)

    # Active step advances with the scene's animation progress, so a single
    # timeline scene fills left-to-right over its own duration.
    active = max(0, min(len(steps) - 1, int(progress * (len(steps) - 0.5))))
    label_font_size = 22 if len(steps) <= 5 else 18
    label_font = load_font("regular", label_font_size)

    for i, label in enumerate(steps):
        px = int(left + (right - left) * i / max(len(steps) - 1, 1))
        fill = GREEN if i <= active else CARD
        outline = (80, 130, 100) if i <= active else LINE
        draw.ellipse((px - 28, base_y - 28, px + 28, base_y + 28), fill=fill, outline=outline, width=4)
        draw.text((px - text_width(draw, str(i + 1), body_font) // 2, base_y - 14), str(i + 1), font=body_font, fill=INK)
        # Wrap label under the dot if long.
        wrapped = wrap_text(draw, str(label), label_font, max_width=160)
        ly = base_y + 44
        for line in wrapped[:2]:
            draw.text((px - text_width(draw, line, label_font) // 2, ly), line, font=label_font, fill=MUTED)
            ly += font_height(label_font, 22)

    cursor_x = int(left + (right - left) * min(1.0, (active + progress * 0.85) / max(len(steps) - 1, 1)))
    draw.polygon([(cursor_x, base_y - 64), (cursor_x - 16, base_y - 34), (cursor_x + 16, base_y - 34)], fill=ORANGE, outline=(160, 100, 50))


def draw_compare_diagram(draw: ImageDraw.ImageDraw, xy: Tuple[int, int, int, int], progress: float, scene: Dict[str, Any]) -> None:
    x1, y1, x2, y2 = xy
    title_font = load_font("bold", 24)
    body_font = load_font("regular", 22)
    mid = x1 + (x2 - x1) // 2

    cfg = scene.get("compare") or {}
    left_cfg = cfg.get("left") or {}
    right_cfg = cfg.get("right") or {}
    left_title = str(left_cfg.get("title") or "Before")
    left_body = str(left_cfg.get("body") or "What was assumed.")
    left_footer = str(left_cfg.get("footer") or "")
    right_title = str(right_cfg.get("title") or "After")
    right_body = str(right_cfg.get("body") or "What actually happens.")
    right_footer = str(right_cfg.get("footer") or "")
    left_color = _color(left_cfg.get("color"), BLUE)
    right_color = _color(right_cfg.get("color"), GREEN)

    rounded_box(draw, (x1, y1, mid - 16, y2), fill=left_color, outline=LINE, radius=26, width=2)
    rounded_box(draw, (mid + 16, y1, x2, y2), fill=right_color, outline=LINE, radius=26, width=2)
    draw.text((x1 + 28, y1 + 28), left_title, font=title_font, fill=INK)
    draw_wrapped(draw, (x1 + 28, y1 + 75), left_body, body_font, MUTED, mid - x1 - 72, max_lines=4)
    draw.text((mid + 44, y1 + 28), right_title, font=title_font, fill=INK)
    draw_wrapped(draw, (mid + 44, y1 + 75), right_body, body_font, MUTED, x2 - mid - 72, max_lines=4)

    # Animated meter — only labelled when footers are supplied.
    meter_y = y2 - 72
    draw.rounded_rectangle((x1 + 35, meter_y, mid - 55, meter_y + 24), radius=12, fill=(232, 232, 238))
    draw.rounded_rectangle((mid + 55, meter_y, x2 - 35, meter_y + 24), radius=12, fill=(232, 232, 238))
    draw.rounded_rectangle((x1 + 35, meter_y, x1 + 35 + int((mid - x1 - 90) * 0.35), meter_y + 24), radius=12, fill=RED)
    draw.rounded_rectangle((mid + 55, meter_y, mid + 55 + int((x2 - mid - 90) * max(0.1, progress)), meter_y + 24), radius=12, fill=GREEN)
    if left_footer:
        draw.text((x1 + 35, meter_y + 32), left_footer, font=body_font, fill=MUTED)
    if right_footer:
        draw.text((mid + 55, meter_y + 32), right_footer, font=body_font, fill=MUTED)


def draw_cause_effect_diagram(draw: ImageDraw.ImageDraw, xy: Tuple[int, int, int, int], progress: float, scene: Dict[str, Any]) -> None:
    x1, y1, x2, y2 = xy
    rounded_box(draw, xy, fill=BOARD, outline=LINE, radius=26, width=2)
    title_font = load_font("bold", 24)
    body_font = load_font("regular", 21)

    cfg = scene.get("cause_effect") or {}
    header = str(cfg.get("header") or "Cause -> effect -> fix")
    cards_in = cfg.get("cards") or [
        {"title": "Cause", "body": "What triggers the bug.", "color": "ORANGE"},
        {"title": "Effect", "body": "What goes wrong.", "color": "RED"},
        {"title": "Fix", "body": "How to fix it.", "color": "GREEN"},
    ]
    if not isinstance(cards_in, list) or not cards_in:
        cards_in = [{"title": "Cause", "body": "", "color": "ORANGE"}]
    cards_in = list(cards_in)[:4]  # cap at 4 cards so they fit
    default_colors = [ORANGE, RED, GREEN, PURPLE]
    cards = [
        (
            str(c.get("title") or ""),
            str(c.get("body") or ""),
            _color(c.get("color"), default_colors[i % len(default_colors)]),
        )
        for i, c in enumerate(cards_in)
    ]

    n = len(cards)
    card_w = (x2 - x1 - 32 - 20 * (n - 1) - 36) // n if n else 0
    top = y1 + 86
    for i, (title, body, color) in enumerate(cards):
        cx1 = x1 + 28 + i * (card_w + 20)
        cx2 = cx1 + card_w
        offset_y = int((1 - ease_out(min(1, progress * 2 - i * 0.25))) * 35)
        rounded_box(draw, (cx1, top + offset_y, cx2, y2 - 42 + offset_y), fill=color, outline=LINE, radius=22, width=2)
        draw.text((cx1 + 22, top + 22 + offset_y), title, font=title_font, fill=INK)
        draw_wrapped(draw, (cx1 + 22, top + 72 + offset_y), body, body_font, INK, card_w - 44, max_lines=5)
        if i < n - 1:
            ax1 = cx2 + 6
            ax2 = cx2 + 42
            ay = top + 100
            draw.line((ax1, ay, ax2, ay), fill=(90, 90, 100), width=5)
            draw.polygon([(ax2, ay), (ax2 - 14, ay - 10), (ax2 - 14, ay + 10)], fill=(90, 90, 100))
    draw.text((x1 + 30, y1 + 28), header, font=title_font, fill=INK)


def draw_generic_whiteboard(draw: ImageDraw.ImageDraw, xy: Tuple[int, int, int, int], scene: Dict[str, Any], progress: float) -> None:
    x1, y1, x2, y2 = xy
    rounded_box(draw, xy, fill=BOARD, outline=LINE, radius=26, width=2)
    title_font = load_font("bold", 25)
    body_font = load_font("regular", 22)
    draw.text((x1 + 30, y1 + 26), "Visual model", font=title_font, fill=INK)
    visual = scene.get("visual") or scene.get("takeaway") or scene.get("state") or "Step through the concept one state change at a time."
    y = draw_wrapped(draw, (x1 + 30, y1 + 78), visual, body_font, INK, x2 - x1 - 60, max_lines=6)
    # Animated underline like a teacher marking the board.
    underline_y = min(y2 - 72, y + 26)
    line_len = int((x2 - x1 - 120) * ease_out(progress))
    draw.line((x1 + 60, underline_y, x1 + 60 + line_len, underline_y), fill=(55, 120, 80), width=9)
    draw.ellipse((x1 + 60 + line_len - 10, underline_y - 10, x1 + 60 + line_len + 10, underline_y + 10), fill=(55, 120, 80))


def draw_scene(
    data: Dict[str, Any],
    scene: Dict[str, Any],
    scene_index: int,
    total_scenes: int,
    progress: float,
    size: Tuple[int, int],
    scene_time: float,
    total_time: float,
) -> Image.Image:
    target_size = size
    width, height = (1920, 1080)
    img = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(img)

    title_font = load_font("bold", 52)
    subtitle_font = load_font("regular", 31)
    scene_title_font = load_font("bold", 40)
    body_font = load_font("regular", 31)
    small_font = load_font("regular", 24)
    mono_font = load_font("mono", 24)

    # Header.
    draw.text((70, 42), str(data.get("title", "Code explainer")), font=title_font, fill=INK)
    subtitle = data.get("subtitle") or data.get("core_crux") or ""
    draw_wrapped(draw, (72, 108), subtitle, subtitle_font, MUTED, width - 160, max_lines=2)

    # Progress bar across full lesson.
    bar_x1, bar_y1, bar_x2, bar_y2 = 70, 180, width - 70, 196
    rounded_box(draw, (bar_x1, bar_y1, bar_x2, bar_y2), fill=(230, 230, 235), outline=(230, 230, 235), radius=8, width=1)
    p = min(1.0, max(0.0, scene_time / max(total_time, 0.1)))
    rounded_box(draw, (bar_x1, bar_y1, bar_x1 + int((bar_x2 - bar_x1) * p), bar_y2), fill=(120, 155, 210), outline=(120, 155, 210), radius=8, width=1)

    # Teacher area / left panel.
    teacher_x, teacher_y = 118, 295
    draw_teacher(draw, teacher_x, teacher_y, progress)

    # Scene lesson card. Animate it in slightly.
    slide = int((1 - ease_out(min(1, progress * 2))) * -60)
    card_xy = (225 + slide, 230, 890 + slide, 705)
    rounded_box(draw, card_xy, fill=CARD, outline=LINE, radius=28, width=2)
    x1, y1, x2, y2 = card_xy
    draw.text((x1 + 34, y1 + 30), f"Lesson step {scene_index + 1}/{total_scenes}", font=small_font, fill=SOFT_MUTED)
    draw_wrapped(draw, (x1 + 34, y1 + 74), str(scene.get("title", "Scene")), scene_title_font, INK, x2 - x1 - 68, max_lines=2)
    crux = scene.get("takeaway") or scene.get("state") or scene.get("visual") or data.get("core_crux") or ""
    draw_wrapped(draw, (x1 + 34, y1 + 190), crux, body_font, MUTED, x2 - x1 - 68, max_lines=5)
    if data.get("metaphor"):
        rounded_box(draw, (x1 + 32, y2 - 92, x2 - 32, y2 - 28), fill=PURPLE, outline=(215, 205, 235), radius=16, width=1)
        draw_wrapped(draw, (x1 + 52, y2 - 79), str(data.get("metaphor")), small_font, DARK, x2 - x1 - 108, max_lines=1)

    # Right visual board.
    board_xy = (930, 230, width - 70, 705)
    diagram = str(scene.get("diagram") or "").lower().strip()
    code = str(scene.get("code") or "")
    if diagram == "compare":
        draw_compare_diagram(draw, board_xy, progress, scene)
    elif diagram in {"cause_effect", "cause-effect", "fix"}:
        draw_cause_effect_diagram(draw, board_xy, progress, scene)
    elif diagram == "code_focus" or (code and not diagram):
        draw_code_block(draw, board_xy, code, mono_font, progress)
    elif diagram == "timeline":
        draw_timeline_diagram(draw, board_xy, scene_index, total_scenes, progress, scene)
    else:
        draw_generic_whiteboard(draw, board_xy, scene, progress)

    # Lower caption box: this makes the video useful even without audio.
    caption_xy = (70, 755, width - 70, height - 70)
    rounded_box(draw, caption_xy, fill=(28, 30, 36), outline=(28, 30, 36), radius=28, width=1)
    cap_label = "Teacher narration"
    draw.text((caption_xy[0] + 34, caption_xy[1] + 24), cap_label, font=small_font, fill=(180, 185, 196))
    draw_wrapped(
        draw,
        (caption_xy[0] + 34, caption_xy[1] + 66),
        str(scene.get("narration", "")),
        subtitle_font,
        (255, 255, 255),
        caption_xy[2] - caption_xy[0] - 68,
        line_gap=10,
        max_lines=4,
    )

    if target_size != (width, height):
        try:
            resample = Image.Resampling.LANCZOS
        except AttributeError:  # Pillow < 9
            resample = Image.LANCZOS
        img = img.resize(target_size, resample)
    return img


def fmt_srt_time(seconds: float) -> str:
    whole, ms = divmod(round(max(0.0, seconds) * 1000), 1000)
    s = whole % 60
    m = (whole // 60) % 60
    h = whole // 3600
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def write_srt(path: Path, scenes: List[Dict[str, Any]], durations: List[float]) -> None:
    t = 0.0
    lines: List[str] = []
    for i, (scene, dur) in enumerate(zip(scenes, durations), 1):
        start = t
        end = t + dur
        lines.append(str(i))
        lines.append(f"{fmt_srt_time(start)} --> {fmt_srt_time(end)}")
        lines.append(str(scene.get("narration", "")).strip())
        lines.append("")
        t = end
    path.write_text("\n".join(lines), encoding="utf-8")


def write_transcript(path: Path, data: Dict[str, Any], scenes: List[Dict[str, Any]], durations: List[float]) -> None:
    total = sum(durations)
    lines = [
        f"# {data.get('title', 'Code explainer')}",
        "",
        f"**Core crux:** {data.get('core_crux', '')}",
        "",
    ]
    if data.get("teacher_goal"):
        lines += [f"**Teacher goal:** {data['teacher_goal']}", ""]
    if data.get("metaphor"):
        lines += [f"**Metaphor:** {data['metaphor']}", ""]
    lines += [f"**Estimated runtime:** {total:.1f}s", "", "## Narration", ""]
    for i, (scene, dur) in enumerate(zip(scenes, durations), 1):
        lines += [f"### {i}. {scene.get('title', 'Scene')} ({dur:.1f}s)", "", str(scene.get("narration", "")).strip(), ""]
        if scene.get("code"):
            lines += ["```", str(scene.get("code", "")).strip(), "```", ""]
    path.write_text("\n".join(lines), encoding="utf-8")


def run(cmd: List[str]) -> None:
    proc = subprocess.run(cmd, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if proc.returncode != 0:
        sys.stderr.write(proc.stdout)
        sys.stderr.write(proc.stderr)
        raise SystemExit(proc.returncode)


def ffprobe_duration(path: Path) -> Optional[float]:
    if not shutil.which("ffprobe"):
        return None
    proc = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nk=1:nw=1", str(path)],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    if proc.returncode != 0:
        return None
    try:
        return float(proc.stdout.strip())
    except Exception:
        return None


def create_mac_voice_audio(text: str, output: Path, voice_name: str) -> Optional[Path]:
    if not shutil.which("say"):
        return None
    txt = output.with_suffix(".narration.txt")
    txt.write_text(text, encoding="utf-8")
    cmd = ["say", "-v", voice_name, "-o", str(output), "-f", str(txt)]
    proc = subprocess.run(cmd, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if proc.returncode != 0:
        print(proc.stderr.strip(), file=sys.stderr)
        return None
    return output


def _checkout_env_files() -> tuple[Path, ...]:
    plugin = SKILL_DIR.parent.parent
    if (SKILL_DIR / "runtime").is_dir() or not (plugin / ".claude-plugin" / "plugin.json").is_file():
        return ()
    return plugin / ".env", Path.cwd() / ".env"


def _read_env_file(path: Path) -> Dict[str, str]:
    """Minimal .env parser: KEY=value lines, ignores comments and blanks."""
    if not path.exists():
        return {}
    env: Dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def get_elevenlabs_api_key() -> Optional[str]:
    """Read process credentials, with .env fallbacks in a plugin checkout."""
    if os.environ.get("ELEVENLABS_API_KEY"):
        return os.environ["ELEVENLABS_API_KEY"]
    for candidate in _checkout_env_files():
        if (key := _read_env_file(candidate).get("ELEVENLABS_API_KEY")):
            return key
    return None


def _https_context():
    """SSL context that works on Homebrew/python.org Python builds where the
    system CA bundle isn't wired up. Prefers certifi's bundle; falls back to
    the platform default (which honors SSL_CERT_FILE if the user exported it)."""
    import ssl
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def create_elevenlabs_audio(
    text: str,
    output: Path,
    voice_id: str,
    model_id: str,
) -> Optional[Path]:
    """Stream TTS from ElevenLabs and write MP3 to `output`. Returns the path or None on failure."""
    api_key = get_elevenlabs_api_key()
    if not api_key:
        hint = "Set ELEVENLABS_API_KEY in the process environment."
        if env_files := _checkout_env_files():
            hint += f" The checkout also accepts {env_files[0]} (KEY=value format)."
        print(hint, file=sys.stderr)
        return None

    url = f"{ELEVENLABS_API}/{voice_id}/stream?output_format={ELEVENLABS_OUTPUT_FORMAT}"
    payload = json.dumps({"text": text, "model_id": model_id}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "xi-api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "audio/mpeg",
        },
        method="POST",
    )

    output.parent.mkdir(parents=True, exist_ok=True)
    start = _dt.datetime.now()
    ttfb_ms: Optional[int] = None
    try:
        with urllib.request.urlopen(req, timeout=180, context=_https_context()) as resp:
            with output.open("wb") as f:
                while True:
                    chunk = resp.read(8192)
                    if not chunk:
                        break
                    if ttfb_ms is None:
                        ttfb_ms = int((_dt.datetime.now() - start).total_seconds() * 1000)
                    f.write(chunk)
    except urllib.error.HTTPError as e:
        try:
            body = e.read().decode("utf-8", errors="ignore")
        except Exception:
            body = ""
        print(f"ElevenLabs API error {e.code}: {e.reason}\n{body}", file=sys.stderr)
        return None
    except Exception as e:
        print(f"ElevenLabs request failed: {e}", file=sys.stderr)
        return None

    total_ms = int((_dt.datetime.now() - start).total_seconds() * 1000)
    print(
        f"ElevenLabs streaming: voice={voice_id} model={model_id} "
        f"ttfb={ttfb_ms}ms total={total_ms}ms size={output.stat().st_size}B",
        file=sys.stderr,
    )
    return output


def voice_name_for(voice: str, requested: Optional[str] = None) -> Optional[str]:
    if voice == "off":
        return None
    if voice == "elevenlabs":
        return requested or ELEVENLABS_DEFAULT_VOICE_ID
    return requested or {"mac": "Samantha", "openai": OPENAI_VOICE}.get(voice, KOKORO_VOICE)


def narrate(text: str, base: Path, voice: str, name: Optional[str],
            elevenlabs_voice_id: str, elevenlabs_model: str) -> Optional[Path]:
    if voice == "off":
        return None
    if voice == "elevenlabs":
        return create_elevenlabs_audio(text, base.with_suffix(".mp3"), elevenlabs_voice_id, elevenlabs_model)
    name = voice_name_for(voice, name)
    if voice == "mac":
        return create_mac_voice_audio(text, base.with_suffix(".aiff"), name)
    if voice == "openai":
        return openai_audio(text, base.with_suffix(".wav"), name)
    if voice in ("kokoro", "auto"):
        return kokoro_audio(text, base.with_suffix(".wav"), name)
    raise ValueError(f"Unsupported voice provider {voice!r}")


def render_video(
    data: Dict[str, Any],
    out_mp4: Path,
    fps: int,
    size: Tuple[int, int],
    voice: str,
    voice_name: str,
    gif_out: Optional[Path],
    elevenlabs_voice_id: str = ELEVENLABS_DEFAULT_VOICE_ID,
    elevenlabs_model: str = ELEVENLABS_DEFAULT_MODEL,
) -> Dict[str, str]:
    scenes = list(data["scenes"])
    durations = [estimate_duration(s) for s in scenes]
    full_narration = "\n\n".join(str(s.get("narration", "")).strip() for s in scenes)
    audio_path = narrate(full_narration, out_mp4, voice, voice_name, elevenlabs_voice_id, elevenlabs_model)
    if voice != "off" and not audio_path:
        raise ValueError(f"Could not synthesize {voice} narration")

    if audio_path:
        audio_duration = ffprobe_duration(audio_path)
        if audio_duration and audio_duration > 1.0:
            weights = [max(1, len(words(str(s.get("narration", ""))))) for s in scenes]
            total_w = float(sum(weights))
            durations = [audio_duration * w / total_w for w in weights]

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    srt_path = out_mp4.with_suffix(".srt")
    transcript_path = out_mp4.with_suffix(".md")
    write_srt(srt_path, scenes, durations)
    write_transcript(transcript_path, data, scenes, durations)

    if not shutil.which("ffmpeg"):
        raise SystemExit(
            "ffmpeg is required for MP4 output. Install it on macOS with:\n"
            "  brew install ffmpeg\n"
            "Then rerun this command."
        )

    total_time = sum(durations)
    with tempfile.TemporaryDirectory(prefix="code-movie-frames-") as tmp:
        tmp_path = Path(tmp)
        frame_index = 0
        elapsed_before = 0.0
        for scene_index, (scene, duration) in enumerate(zip(scenes, durations)):
            frames_for_scene = max(1, int(round(duration * fps)))
            for local_index in range(frames_for_scene):
                progress = local_index / max(frames_for_scene - 1, 1)
                scene_time = elapsed_before + progress * duration
                img = draw_scene(data, scene, scene_index, len(scenes), progress, size, scene_time, total_time)
                img.save(tmp_path / f"frame_{frame_index:06d}.png")
                frame_index += 1
            elapsed_before += duration

        silent_mp4 = out_mp4.with_suffix(".silent.mp4") if audio_path else out_mp4
        run([
            "ffmpeg", "-y",
            "-framerate", str(fps),
            "-i", str(tmp_path / "frame_%06d.png"),
            "-c:v", "libx264",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
            str(silent_mp4),
        ])
        if audio_path:
            run([
                "ffmpeg", "-y",
                "-i", str(silent_mp4),
                "-i", str(audio_path),
                "-c:v", "copy",
                "-c:a", "aac",
                "-shortest",
                str(out_mp4),
            ])
            for p in (silent_mp4, audio_path, audio_path.with_suffix(".narration.txt")):
                try:
                    p.unlink(missing_ok=True)
                except Exception:
                    pass
            audio_path = None
        if gif_out:
            # Downscale for shareable preview GIF.
            run([
                "ffmpeg", "-y",
                "-i", str(out_mp4),
                "-vf", "fps=8,scale=960:-1:flags=lanczos",
                str(gif_out),
            ])

    result = {
        "mp4": str(out_mp4),
        "srt": str(srt_path),
        "transcript": str(transcript_path),
    }
    if gif_out:
        result["gif"] = str(gif_out)
    return result


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Render a teacher-style MP4 tutorial from storyboard JSON.")
    parser.add_argument("--storyboard", required=True, help="Path to storyboard JSON.")
    parser.add_argument("--out", required=True, help="Output .mp4 path.")
    parser.add_argument("--fps", type=int, default=12, help="Frames per second. Default: 12.")
    parser.add_argument("--width", type=int, default=1920, help="Video width. Default: 1920.")
    parser.add_argument("--height", type=int, default=1080, help="Video height. Default: 1080.")
    parser.add_argument("--voice", choices=(*VOICES, "auto"), default=DEFAULT_VOICE, help="Default: local Kokoro.")
    parser.add_argument("--voice-name", help="Kokoro, OpenAI or macOS voice name.")
    parser.add_argument("--elevenlabs-voice-id", default=ELEVENLABS_DEFAULT_VOICE_ID, help=f"ElevenLabs voice ID. Default: {ELEVENLABS_DEFAULT_VOICE_ID} (Rachel).")
    parser.add_argument("--elevenlabs-model", default=ELEVENLABS_DEFAULT_MODEL, help=f"ElevenLabs streaming model. Default: {ELEVENLABS_DEFAULT_MODEL}. Other options: eleven_flash_v2_5, eleven_multilingual_v2, eleven_v3.")
    parser.add_argument("--gif", default=None, help="Optional preview GIF output path.")
    parser.add_argument("--ttl-hours", type=float, default=24.0, help="Auto-cleanup TTL in hours for prior renders in the same output dir. Default: 24. Use 0 to expire all prior renders immediately.")
    parser.add_argument("--no-ttl", action="store_true", help="Mark this render as keep-forever (exempt from auto-cleanup). Cleanup of older renders still runs.")
    args = parser.parse_args(argv)

    storyboard = load_storyboard(Path(args.storyboard))
    if any(scene.get("diagram") == "stage" or "stage" in scene for scene in storyboard["scenes"]):
        parser.error("Stage visuals require render_remotion.py")
    out_mp4 = Path(args.out)
    if out_mp4.suffix.lower() != ".mp4":
        out_mp4 = out_mp4.with_suffix(".mp4")
    gif_out = Path(args.gif) if args.gif else None

    out_dir = out_mp4.parent
    out_dir.mkdir(parents=True, exist_ok=True)
    cleaned = cleanup_expired(out_dir, args.ttl_hours)

    result = render_video(
        storyboard,
        out_mp4=out_mp4,
        fps=max(1, args.fps),
        size=(args.width, args.height),
        voice=args.voice,
        voice_name=args.voice_name,
        gif_out=gif_out,
        elevenlabs_voice_id=args.elevenlabs_voice_id,
        elevenlabs_model=args.elevenlabs_model,
    )

    tracked: List[Path] = [Path(result[k]) for k in ("mp4", "srt", "transcript", "gif") if k in result]
    record_render(out_dir, out_mp4.stem, tracked, keep_forever=args.no_ttl)

    output: Dict[str, Any] = {"ok": True, **result}
    output["ttl"] = "kept_forever" if args.no_ttl else f"{args.ttl_hours}h"
    if cleaned:
        output["cleaned_up"] = cleaned
    print(json.dumps(output, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
