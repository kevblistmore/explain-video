# Explain code via video

## For humans

**Turn code or a Markdown file into a short video.** Follow one example step by step, with captions and optional narration.

**First time?** Paste this into an AI assistant that can read files and run commands on your computer.

```text
Install https://github.com/kevblistmore/explain-video as a skill and check the setup.
```

Attach a file, paste a snippet, or give its path. Replace the filenames below with yours.

> **Code** · Use Explain Video on `search.js`. I typed Rome last. Show me the exact line that puts Paris back on screen.

> **Markdown** · Use Explain Video on `docs/login.md`. Walk me through what happens when my session expires.

[![A late response puts Paris back in the results while the search box still says Rome.](examples/search-race/preview.gif)](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/search-race/lesson.mp4)

**[Full video · 1:01](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/search-race/lesson.mp4)** · [Why averages can mislead · 0:39](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/weighted-averages/lesson.mp4) · [Same fence, more space · 0:43](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/area-and-perimeter/lesson.mp4)

**No extra API key needed.** Ask for captions only or use your [Mac’s built-in voice](https://www.apple.com/legal/sla/docs/macOSTahoe.pdf#page=3) for personal projects.

<details>
<summary>Where to put your ElevenLabs API key (optional)</summary>

[Create a key](https://elevenlabs.io/app/api/api-keys) with Text to Speech access. Add it as `ELEVENLABS_API_KEY` in your assistant’s environment settings. Keep it out of chat and project files.

Using Bash or Zsh? Run this, paste the key when prompted, press Enter, then launch your assistant in the same terminal.

```bash
printf 'ElevenLabs key: ' && read -rs ELEVENLABS_API_KEY && export ELEVENLABS_API_KEY
```

Ask for “ElevenLabs narration.” This sends the script to ElevenLabs and may use paid credits.

</details>

## For agents

Clone this [Agent Skill](https://agentskills.io/home) with Git into your host’s skills directory as `explain-video`. Read [SKILL.md](SKILL.md).

Requires Python 3.10+ with pip, Node.js with npm and npx, and FFmpeg with ffprobe. Run once from the skill directory to install dependencies and Chromium.

```bash
python3 -m pip install -r requirements.txt
python3 -B scripts/doctor.py --setup
```

Trace one example through the supplied file. Return the MP4 and replay archive. Use `--voice off` for captions, `--voice mac` for local speech, or `--voice elevenlabs` only on request.

[Editable examples](examples/) · [Lesson format](film.md) · [Drawing guide](stage.md)

The demos use [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) narration added separately.
