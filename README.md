# Explain code via video

## For humans

**Turn code or a Markdown file into a short video.** Follow one example step by step, with captions and a local AI narrator.

[![Watch the intro. A pear, a lemon and cherries show which item pop() and shift() remove.](examples/pop-and-shift/preview.gif)](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/pop-and-shift/lesson.mp4)

**[▶ Watch with sound · 16 seconds](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/pop-and-shift/lesson.mp4)** · [Editable lesson](examples/pop-and-shift/film.json)

**First time?** Paste this into an AI assistant that can read files and run commands on your computer.

```text
Install https://github.com/kevblistmore/explain-video as a skill and check the setup.
```

Attach a file or paste a snippet. Try asking one of these questions.

> **Code** · Start with `["pear", "lemon", "cherries"]`. Show me what `pop()` and `shift()` each remove from a fresh copy.

> **Markdown** · Use Explain Video on `docs/login.md`. Walk me through what happens when my session expires.

**No API key needed.** [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) reads the script on your computer. Ask for “captions only” to skip the voice.

<details>
<summary>Prefer OpenAI or ElevenLabs?</summary>

Set [`OPENAI_API_KEY`](https://platform.openai.com/api-keys) or [`ELEVENLABS_API_KEY`](https://elevenlabs.io/app/api/api-keys) in your assistant’s environment settings. Keep keys out of chat and project files. Ask for “OpenAI narration” or “ElevenLabs narration.” Only the selected service receives the script and may charge for usage.

</details>

**More videos** · [Why Paris replaces Rome · 1:01](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/search-race/lesson.mp4) · [Why averages can mislead · 0:39](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/weighted-averages/lesson.mp4) · [Same fence, more space · 0:43](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/area-and-perimeter/lesson.mp4)

## For agents

Clone this [Agent Skill](https://agentskills.io/home) with Git into your host’s skills directory as `explain-video`. Read [SKILL.md](SKILL.md).

Requires Python 3.10+ with pip, Node.js with npm and npx, and FFmpeg with ffprobe. Run once from the skill directory to install dependencies, Chromium and the Kokoro voice files (about 354 MB).

```bash
python3 -m pip install -r requirements.txt
python3 -B scripts/doctor.py --setup
```

Trace one example through the supplied file. Return the MP4 and replay archive. Omit `--voice` for local Kokoro (`af_heart`). Use `--voice off` for captions, `--voice mac` for macOS speech or, only on request, `--voice openai` or `--voice elevenlabs`. Pass the same option to the setup check.

[Editable examples](examples/) · [Lesson format](film.md) · [Drawing guide](stage.md)
