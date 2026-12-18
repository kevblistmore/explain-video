#!/usr/bin/env python3
"""Turn a film document into a reviewed movie or replay an existing lesson."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import wave

from compile_film import compile_film
from doctor import DEFAULT_VOICE, VOICES
from review_movie import review
from skill_bundle import save_replay_bundle


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def reject_duplicates(pairs):
    obj = {}
    for k, v in pairs:
        if k in obj:
            raise ValueError(f"Duplicate field {k!r}")
        obj[k] = v
    return obj


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=reject_duplicates)


def check_timing(plan, timing, audio):
    if timing.get("version") != 1 or timing.get("fps") != 30:
        raise ValueError("Expected version 1 replay data at 30 fps")
    if timing.get("voice") not in VOICES or (
            (timing["voice"] == "off") != (audio is None) or
            (audio is None) != (timing.get("audio_sha256") is None)):
        raise ValueError("Replay voice does not match the saved narration")
    rows = timing.get("timing")
    if not isinstance(rows, list) or len(rows) != len(plan["scenes"]):
        raise ValueError("Scene count has changed")
    frames = 0
    for scene, row in zip(plan["scenes"], rows):
        n, starts = row.get("frames"), row.get("beatStartFrames")
        if (type(n) is not int or n < 1 or n > 30 * 3600 or not isinstance(starts, list)
                or len(starts) != len(scene["beats"]) or not starts or starts[0] != 0
                or any(type(b) is not int or b < 0 or b >= n for b in starts)
                or starts != sorted(set(starts))):
            raise ValueError("Invalid beat timing for " + scene["title"])
        frames += n
    if audio:
        if digest(audio) != timing["audio_sha256"]:
            raise ValueError("Saved narration has changed")
        with wave.open(str(audio), "rb") as wav:
            if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (44100, 2, 2):
                raise ValueError("Unexpected narration format")
            if wav.getnframes() != frames * 1470:
                raise ValueError("Narration does not match the frame count")


def motion_cues(film):
    beats = (beat for scene in film["scenes"] for beat in scene["beats"])
    return {i for i, beat in enumerate(beats)
            if beat.get("move") or (beat.get("show") and beat.get("hide"))}


def render(folder, replay, voice, voice_name):
    import render_remotion as renderer
    from render_tutorial import voice_name_for
    renderer._ensure_remotion_installed()
    prefix = folder / "lesson"
    plan_file = prefix.with_suffix(".visual-plan.json")
    plan = read_json(plan_file)
    audio = folder / "narration.wav"
    movie = prefix.with_suffix(".mp4")
    with tempfile.TemporaryDirectory(dir=folder) as td:
        tmp = Path(td)
        if replay:
            timing = read_json(replay / "replay.json")
            if timing["film_sha256"] != digest(folder / "film.json") or timing["plan_sha256"] != digest(plan_file):
                raise ValueError("Film or compiler output changed. Build as a new lesson from film.json.")
            if timing.get("audio_sha256"):
                shutil.copyfile(replay / "narration.wav", audio)
            else:
                audio = None
            check_timing(plan, timing, audio)
            rows = timing["timing"]
        else:
            voice_name = voice_name_for(voice, voice_name)
            voice_id = voice_name if voice == "elevenlabs" else renderer.ELEVENLABS_DEFAULT_VOICE_ID
            track, rows = renderer._synthesize_audio_plan(
                plan["scenes"], voice, voice_name, voice_id,
                renderer.ELEVENLABS_DEFAULT_MODEL, 30, tmp)
            if track:
                track.replace(audio)
            elif voice == "off":
                audio = None
            else:
                raise ValueError("No usable narration. Check the local voice or choose --voice off for captions.")
        props = renderer._build_remotion_props(plan, rows, [s["duration_s"] for s in plan["scenes"]], 30)
        if not replay:
            timing = dict(version=1, fps=30, voice=voice, voice_name=voice_name,
                          film_sha256=digest(folder / "film.json"), plan_sha256=digest(plan_file),
                          audio_sha256=digest(audio) if audio else None,
                          timing=[dict(frames=s["durationInFrames"], beatStartFrames=s["beatStartFrames"])
                                  for s in props["scenes"]])
            check_timing(plan, timing, audio)
        write_json(folder / "replay.json", timing)
        write_json(tmp / "props.json", props)
        renderer._run_remotion_render(tmp / "props.json", tmp / "silent.mp4" if audio else movie, 1.0)
        if audio:
            renderer._mux_audio(tmp / "silent.mp4", audio, movie)
        renderer._write_sidecars(prefix.with_suffix(".srt"), prefix.with_suffix(".md"), plan, props)
    report = review(movie, silent=not audio, transition_cues=motion_cues(read_json(folder / "film.json")))
    if report["cues"] != sum(len(s["beats"]) for s in props["scenes"]):
        raise ValueError("Subtitle count differs from spoken beats")
    if report["fps"] != 30 or report["size"] != [1920, 1080] or abs(
            report["seconds"] - props["totalDurationInFrames"] / 30) > 0.034:
        raise ValueError("Movie does not match the planned dimensions or timing")
    report["sheets"] = [Path(sheet).name for sheet in report["sheets"]]
    write_json(folder / "review.json", report)
    save_replay_bundle(folder)
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("film", nargs="?", type=Path)
    source.add_argument("--replay", type=Path, help="Folder from an earlier build, including film.json and replay.json")
    parser.add_argument("--out", type=Path, required=True, help="A new output directory")
    parser.add_argument("--voice", choices=VOICES, help="Defaults to local Kokoro. Cloud voices require an explicit choice.")
    parser.add_argument("--voice-name", help="Kokoro, OpenAI or macOS voice name, or ElevenLabs voice ID")
    parser.add_argument("--check", action="store_true", help="Compile and validate only")
    args = parser.parse_args(argv)
    if args.replay and (args.voice or args.voice_name or args.check):
        parser.error("Replay uses the original voice, timing and settings")
    out = args.out.expanduser().absolute()
    if out.exists() or out.is_symlink():
        parser.error("Choose an unused output directory. Existing work is preserved.")
    replay = args.replay.expanduser() if args.replay else None
    film = replay / "film.json" if replay else args.film.expanduser()
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        with tempfile.TemporaryDirectory(dir=out.parent, prefix=".explain-video-") as td:
            folder = Path(td) / "build"
            folder.mkdir()
            document = read_json(film)
            write_json(folder / "film.json", document)
            compile_film(document, folder / "lesson")
            if not args.check:
                report = render(folder, replay, args.voice or DEFAULT_VOICE, args.voice_name)
            folder.rename(out)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError,
            subprocess.CalledProcessError, wave.Error, EOFError) as error:
        parser.error(str(error))
    if args.check:
        print(f"Compiled and validated {out}")
    else:
        print(json.dumps({"movie": str(out / "lesson.mp4"), "replayed": bool(replay), **report}, indent=2))


if __name__ == "__main__":
    sys.exit(main())
