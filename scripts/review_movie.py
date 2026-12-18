#!/usr/bin/env python3
"""Check a local encode and sample every SRT cue for visual review."""
import argparse
from fractions import Fraction
import json
from pathlib import Path
import re
import subprocess


def milliseconds(timecode):
    h, m, s, ms = map(int, re.split("[:,]", timecode))
    if m > 59 or s > 59 or ms > 999:
        raise ValueError(f"Invalid subtitle timestamp {timecode}")
    return ((h * 60 + m) * 60 + s) * 1000 + ms


def review(movie, silent=False, position=0.7, transition_cues=()):
    streams = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_streams", "-of", "json", str(movie)
    ]))["streams"]
    video = next(s for s in streams if s["codec_type"] == "video")
    audio = next((s for s in streams if s["codec_type"] == "audio"), None)
    fps = float(Fraction(video["avg_frame_rate"]))
    length = float(video["duration"])
    tolerance = 1 / fps + .001
    if not silent:
        if not audio or abs(length - float(audio["duration"])) > tolerance:
            raise ValueError("Missing narration track or audio/video duration mismatch")
    # Decode the actual file, including audio. Catch muxes with an empty track.
    decoded = subprocess.run([
        "ffmpeg", "-v", "info", "-xerror", "-i", str(movie), "-af", "volumedetect",
        "-f", "null", "-"
    ], check=True, capture_output=True, text=True)
    peak = re.search(r"max_volume: ([-.0-9]+) dB", decoded.stderr)
    if not silent and (not peak or float(peak[1]) < -50):
        raise ValueError("No usable speech level in encoded file")
    srt = movie.with_suffix(".srt").read_text(encoding="utf-8")
    frames, end, spoken, transitions = [], 0, [], []
    for cue in re.split(r"\n\s*\n", srt.strip()):
        _, times, phrase = cue.split("\n", 2)
        start, stop = map(milliseconds, times.split(" --> "))
        if stop <= start or start != end or not phrase.strip():
            raise ValueError(f"Missing, overlapping or empty cue at {times}")
        frames.append(int((start + (stop-start)*position) * fps / 1000))
        if len(spoken) in transition_cues:
            transitions.extend(int((start + (stop-start)*fraction) * fps / 1000)
                               for fraction in (0.16, 0.40))
        spoken.append(phrase)
        end = stop
    if abs(end / 1000 - length) > tolerance:
        raise ValueError("Subtitle timeline does not span video")
    storyboard = movie.with_suffix(".visual-plan.json")
    if storyboard.exists():
        scenes = json.loads(storyboard.read_text(encoding="utf-8"))["scenes"]
        if " ".join(spoken) != " ".join(s["narration"] for s in scenes):
            raise ValueError("Captions and planned narration differ")
    sheets = []
    transitions = sorted(set(transitions))
    for label, samples in (("review", frames), ("motion", transitions)):
        for start in range(0, len(samples), 8):
            batch = samples[start:start+8]
            select = "+".join(f"eq(n,{frame})" for frame in batch)
            sheet = movie.with_name(f"{movie.stem}-{label}-{start//8+1}.jpg")
            subprocess.run([
                "ffmpeg", "-loglevel", "error", "-y", "-i", str(movie),
                "-vf", f"select='{select}',scale=640:-1,tile=2x{(len(batch)+1)//2}",
                "-frames:v", "1", "-q:v", "2", str(sheet)
            ], check=True)
            sheets.append(str(sheet))
    return dict(seconds=length, fps=fps, size=[video["width"],video["height"]],
                audio=audio["codec_name"] if audio else None, peak_db=float(peak[1]) if peak else None,
                cues=len(spoken), frames=frames, transition_frames=transitions, sheets=sheets)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("movie", type=Path)
    parser.add_argument("--silent", action="store_true", help="Skip narration requirement")
    args = parser.parse_args()
    print(json.dumps(review(args.movie, args.silent), indent=2))
