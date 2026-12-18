#!/usr/bin/env python3
"""Render a teacher-style MP4 tutorial using the local Remotion engine.

Same CLI shape as render_tutorial.py — drop-in alternative engine. Uses the
bundled or checkout React/TSX scenes for animation; reuses the
Python ElevenLabs/say/ffmpeg/manifest helpers from render_tutorial.py.

Usage:
  python3 render_remotion.py --storyboard ./explainers/foo.visual-plan.json \\
      --out ./explainers/foo.mp4 --gif ./explainers/foo-preview.gif

Run `python3 doctor.py --setup` for renderer prerequisites.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# Reuse helpers from the Python renderer — single source of truth for ElevenLabs,
# `say`, ffmpeg muxing, manifest TTL bookkeeping, etc.
_SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(_SCRIPTS))
if (_SCRIPTS.parent / "runtime").is_dir():
    sys.dont_write_bytecode = True
from doctor import browser_override, remotion_installed, remotion_working_dir, setup_command
from render_tutorial import (  # type: ignore  # noqa: E402
    ELEVENLABS_DEFAULT_MODEL,
    ELEVENLABS_DEFAULT_VOICE_ID,
    cleanup_expired,
    create_elevenlabs_audio,
    create_mac_voice_audio,
    estimate_duration,
    load_storyboard,
    record_render,
    write_srt,
    write_transcript,
)
from validate_lesson import validate_focus_lines, validate_stage_scenes


AUDIO_SAMPLE_RATE = 44100
STAGE_BEAT_AUDIO_PAD_S = 0.16
SCENE_AUDIO_PAD_S = 0.4


def _split_sentences(text: str) -> List[str]:
    """Split narration into sentence-ish beats at ./?/! boundaries. Used to derive
    beat timing from the transcript automatically when a scene gives no explicit
    `beats` — so the caption and animation track the voice without hand-authoring."""
    parts = re.split(r"(?<=[.!?])\s+", str(text or "").strip())
    return [p.strip() for p in parts if p.strip()]


def _scene_beats(scene: Dict[str, Any]) -> List[str]:
    """A scene's narration beats — one spoken segment per visual step. Explicit
    `beats` win; otherwise auto-split the narration into sentences; finally fall
    back to the whole string as one beat."""
    beats = scene.get("beats")
    if isinstance(beats, list) and beats:
        return [str(b).strip() or "." for b in beats]
    sentences = _split_sentences(scene.get("narration", ""))
    if len(sentences) > 1:
        return sentences
    return [str(scene.get("narration", "")).strip() or "."]


def _synthesize_audio_plan(
    scenes: List[Dict[str, Any]],
    voice: str,
    voice_name: str,
    elevenlabs_voice_id: str,
    elevenlabs_model: str,
    fps: int,
    work_dir: Path,
) -> Tuple[Optional[Path], Optional[List[Dict[str, Any]]]]:
    """Build a narration track by aligning each decoded beat to the video timeline."""
    if voice == "off":
        return None, None
    ext = ".mp3" if voice == "elevenlabs" else ".aiff"
    scene_plans: List[Dict[str, Any]] = []
    track = work_dir / "narration_track.wav"
    frame_cursor = 0
    sample_cursor = 0
    try:
        with wave.open(str(track), "wb") as audio:
            audio.setparams((2, 2, AUDIO_SAMPLE_RATE, 0, "NONE", "not compressed"))
            for si, scene in enumerate(scenes):
                scene_start = frame_cursor
                beat_starts = []
                beats = _scene_beats(scene)
                for bi, text in enumerate(beats):
                    raw = work_dir / f"s{si}_b{bi}{ext}"
                    if voice == "elevenlabs":
                        got = create_elevenlabs_audio(text, raw, elevenlabs_voice_id, elevenlabs_model)
                    else:
                        got = create_mac_voice_audio(text, raw, voice_name)
                    if not got:
                        return None, None
                    decoded = raw.with_suffix(".wav")
                    proc = subprocess.run(
                        ["ffmpeg", "-y", "-i", str(got), "-ar", str(AUDIO_SAMPLE_RATE),
                         "-ac", "2", "-c:a", "pcm_s16le", str(decoded)],
                        capture_output=True, text=True,
                    )
                    if proc.returncode != 0:
                        sys.stderr.write(proc.stderr)
                        return None, None
                    with wave.open(str(decoded), "rb") as pcm:
                        clip = pcm.readframes(pcm.getnframes())
                    samples = len(clip) // 4  # Two 16-bit channels.
                    if samples == 0:
                        print(f"{voice} returned empty audio for scene {si + 1}, beat {bi + 1}", file=sys.stderr)
                        return None, None
                    beat_starts.append(frame_cursor - scene_start)
                    pad = SCENE_AUDIO_PAD_S
                    if scene.get("diagram") == "stage" and bi < len(beats) - 1:
                        pad = STAGE_BEAT_AUDIO_PAD_S
                    frame_cursor += math.ceil((samples / AUDIO_SAMPLE_RATE + pad) * fps)
                    target_sample = round(frame_cursor * AUDIO_SAMPLE_RATE / fps)
                    audio.writeframesraw(clip)
                    audio.writeframesraw(b"\0" * (4 * (target_sample - sample_cursor - samples)))
                    sample_cursor = target_sample
                scene_plans.append({"frames": frame_cursor - scene_start, "beatStartFrames": beat_starts})
    except (wave.Error, EOFError) as error:
        print(f"Invalid decoded narration audio: {error}", file=sys.stderr)
        return None, None
    return track, scene_plans


def _build_remotion_props(
    storyboard: Dict[str, Any],
    scene_plans: Optional[List[Dict[str, Any]]],
    fallback_durations_s: List[float],
    fps: int,
) -> Dict[str, Any]:
    """Use a single frame timeline for Remotion, narration and sidecar captions."""
    scenes_in = list(storyboard["scenes"])
    out_scenes: List[Dict[str, Any]] = []
    cursor = 0
    for i, scene in enumerate(scenes_in):
        scene_copy = dict(scene)
        beats = _scene_beats(scene)
        if scene_plans is not None:
            frames = scene_plans[i]["frames"]
            scene_copy["beatStartFrames"] = scene_plans[i]["beatStartFrames"]
        else:
            frames = max(len(beats), round(fallback_durations_s[i] * fps))
            scene_copy["beatStartFrames"] = [
                (beat * frames + len(beats) - 1) // len(beats)
                for beat in range(len(beats))
            ]
        scene_copy["beats"] = beats
        scene_copy["narration"] = " ".join(beats)
        scene_copy["startFrame"] = cursor
        scene_copy["durationInFrames"] = frames
        out_scenes.append(scene_copy)
        cursor += frames
    return {
        "title": storyboard.get("title") or "Code explainer",
        "subtitle": storyboard.get("subtitle"),
        "core_crux": storyboard.get("core_crux"),
        "metaphor": storyboard.get("metaphor"),
        "symbols": storyboard.get("symbols", {}),
        "scenes": out_scenes,
        "totalDurationInFrames": cursor,
        # Playback fps must match the fps used for the frame math above —
        # Root.tsx's calculateMetadata reads this so the composition renders
        # at the same rate the durations were computed for.
        "fps": fps,
    }


def _write_sidecars(srt: Path, transcript: Path, storyboard: Dict[str, Any], props: Dict[str, Any]) -> None:
    fps = props["fps"]
    scenes = props["scenes"]
    cues = []
    durations = []
    for scene in scenes:
        starts = scene["beatStartFrames"]
        ends = starts[1:] + [scene["durationInFrames"]]
        for beat, start, end in zip(scene["beats"], starts, ends):
            cues.append({"narration": beat})
            durations.append((end - start) / fps)
    write_srt(srt, cues, durations)
    write_transcript(transcript, storyboard, scenes, [s["durationInFrames"] / fps for s in scenes])


def _ensure_remotion_installed() -> Path:
    try:
        project = remotion_working_dir()
    except (RuntimeError, OSError) as error:
        raise SystemExit(str(error)) from error
    if not remotion_installed(project):
        raise SystemExit(
            f"Remotion dependencies are missing at {project}. Run {setup_command()}."
        )
    return project


def _run_remotion_render(
    props_path: Path,
    out_silent: Path,
    scale: float,
) -> None:
    """Invoke `npx remotion render`. Duration and fps come from
    `calculateMetadata` reading props (totalDurationInFrames, fps). The
    canvas is authored at 1920x1080; `--scale` resizes the encoded output
    without disturbing the layout."""
    proj = _ensure_remotion_installed()
    try:
        browser = browser_override()
    except RuntimeError as error:
        raise SystemExit(str(error)) from error
    cmd = [
        "npx",
        "--no-install",
        "remotion",
        "render",
        "src/index.ts",
        "Lesson",
        str(out_silent),
        f"--props={props_path}",
        "--codec=h264",
    ]
    if browser:
        cmd.append(f"--browser-executable={browser}")
    if abs(scale - 1.0) > 1e-9:
        cmd.append(f"--scale={scale}")
    proc = subprocess.run(cmd, cwd=str(proj), text=True, capture_output=True)
    if proc.returncode != 0:
        sys.stderr.write("--- npx remotion render stdout ---\n")
        sys.stderr.write(proc.stdout)
        sys.stderr.write("--- npx remotion render stderr ---\n")
        sys.stderr.write(proc.stderr)
        raise SystemExit(proc.returncode or 1)


def _mux_audio(silent_mp4: Path, audio_path: Path, out_mp4: Path) -> None:
    """Replace the silent track Remotion ships with by default. The `-map` flags
    are required because Remotion's silent MP4 already contains an empty AAC
    stream; without them ffmpeg picks input 0's audio (silence) rather than
    input 1's narration."""
    cmd = [
        "ffmpeg", "-y",
        "-i", str(silent_mp4),
        "-i", str(audio_path),
        "-map", "0:v:0",
        "-map", "1:a:0",
        "-c:v", "copy",
        # Chromium renders may carry an optional encoder label on the first chunk.
        # Keep the mux consistent when replaying an otherwise identical stream.
        "-metadata:s:v:0", "encoder=",
        "-c:a", "aac",
        "-movflags", "+faststart",
        str(out_mp4),
    ]
    proc = subprocess.run(cmd, text=True, capture_output=True)
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr)
        raise SystemExit(proc.returncode)


def _make_preview_gif(mp4: Path, gif: Path) -> None:
    cmd = [
        "ffmpeg", "-y",
        "-i", str(mp4),
        "-vf", "fps=8,scale=960:-1:flags=lanczos",
        str(gif),
    ]
    proc = subprocess.run(cmd, text=True, capture_output=True)
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr)
        raise SystemExit(proc.returncode)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Render a teacher-style MP4 tutorial via local Remotion."
    )
    parser.add_argument("--storyboard", required=True, help="Path to visual-plan JSON.")
    parser.add_argument("--out", required=True, help="Output .mp4 path.")
    parser.add_argument("--fps", type=int, default=30, help="Frames per second. Default: 30.")
    parser.add_argument("--scale", type=float, default=1.0, help="Output scale factor. Layout is authored at 1920x1080; 0.5 = 960x540, 2.0 = 4K. Default: 1.0.")
    parser.add_argument(
        "--voice",
        choices=["off", "auto", "mac", "elevenlabs"],
        default="auto",
        help="Voiceover mode (same as render_tutorial.py). Default: auto.",
    )
    parser.add_argument("--voice-name", default="Samantha", help="macOS voice name.")
    parser.add_argument("--elevenlabs-voice-id", default=ELEVENLABS_DEFAULT_VOICE_ID)
    parser.add_argument("--elevenlabs-model", default=ELEVENLABS_DEFAULT_MODEL)
    parser.add_argument("--gif", default=None, help="Optional preview GIF output path.")
    parser.add_argument("--ttl-hours", type=float, default=24.0)
    parser.add_argument("--no-ttl", action="store_true")
    args = parser.parse_args(argv)

    if args.fps < 1:
        parser.error("--fps must be positive")
    if not math.isfinite(args.scale) or args.scale <= 0:
        parser.error("--scale must be a positive finite number")
    if not math.isfinite(args.ttl_hours):
        parser.error("--ttl-hours must be finite")
    try:
        storyboard = load_storyboard(Path(args.storyboard).expanduser())
    except (OSError, ValueError, RecursionError) as error:
        parser.error(str(error))
    issues = validate_stage_scenes(storyboard) + validate_focus_lines(storyboard)
    if issues:
        parser.error("\n".join(issue["msg"] for issue in issues))

    _ensure_remotion_installed()
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg required. Install with: brew install ffmpeg")
    if not shutil.which("node") or not shutil.which("npx"):
        raise SystemExit(f"Node.js and npx are required. Check prerequisites with {setup_command()}.")

    out_mp4 = Path(args.out).expanduser().resolve()
    if out_mp4.suffix.lower() != ".mp4":
        out_mp4 = out_mp4.with_suffix(".mp4")
    out_dir = out_mp4.parent
    srt_path = out_mp4.with_suffix(".srt")
    transcript_path = out_mp4.with_suffix(".md")
    gif_out = Path(args.gif).expanduser().resolve() if args.gif else None
    if gif_out in {out_mp4, srt_path, transcript_path, out_dir / ".code-movie-manifest.json"}:
        parser.error("--gif must use a separate output path")

    out_dir.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".code-movie-render-", dir=out_dir) as temp:
        workspace = Path(temp)
        audio_path, scene_plans = _synthesize_audio_plan(
            storyboard["scenes"], args.voice, args.voice_name, args.elevenlabs_voice_id,
            args.elevenlabs_model, args.fps, workspace,
        )
        if audio_path is None and args.voice in {"mac", "elevenlabs"}:
            raise SystemExit(f"Could not synthesize {args.voice} narration")
        fallback_durations = [
            scene["duration_s"] if scene.get("diagram") == "stage" else estimate_duration(scene)
            for scene in storyboard["scenes"]
        ]
        props = _build_remotion_props(storyboard, scene_plans, fallback_durations, args.fps)
        props_path = workspace / "props.json"
        props_path.write_text(json.dumps(props, indent=2), encoding="utf-8")
        video = workspace / "result.mp4"
        silent_mp4 = workspace / "silent.mp4" if audio_path else video
        _run_remotion_render(props_path, silent_mp4, args.scale)
        if audio_path:
            _mux_audio(silent_mp4, audio_path, video)
        staged_srt = workspace / "result.srt"
        staged_transcript = workspace / "result.md"
        _write_sidecars(staged_srt, staged_transcript, storyboard, props)
        if gif_out:
            gif_out.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix=".code-movie-gif-", dir=gif_out.parent) as gif_temp:
                preview = Path(gif_temp) / gif_out.name
                _make_preview_gif(video, preview)
                preview.replace(gif_out)

        tracked = [out_mp4, srt_path, transcript_path]
        if gif_out:
            tracked.append(gif_out)
        video.replace(out_mp4)
        staged_srt.replace(srt_path)
        staged_transcript.replace(transcript_path)
        cleaned = cleanup_expired(out_dir, args.ttl_hours, preserve=tracked)
        record_render(out_dir, out_mp4.stem, tracked, keep_forever=args.no_ttl)

    output: Dict[str, Any] = {
        "ok": True,
        "engine": "remotion",
        "mp4": str(out_mp4),
        "srt": str(srt_path),
        "transcript": str(transcript_path),
    }
    if gif_out:
        output["gif"] = str(gif_out)
    output["ttl"] = "kept_forever" if args.no_ttl else f"{args.ttl_hours}h"
    if cleaned:
        output["cleaned_up"] = cleaned
    print(json.dumps(output, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
