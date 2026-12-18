# Explain Video

Turn a question into a narrated, animated **1080p explainer** in Codex. Ask about a bug, a code path, or a concept. You get an MP4 with captions, an editable lesson, and a replay archive.

> **$explain-video** I searched for Paris, then Rome. Rome appeared first, but a second later Paris replaced it even though the search box still said Rome. Why? Show me the exact moment it goes wrong and how to fix it in JavaScript.

[![Animated preview. A late Paris response replaces Rome in the results while the search box still says Rome.](examples/search-race/preview.gif)](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/search-race/lesson.mp4)

**[▶ Watch the full explanation · 1:01](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/search-race/lesson.mp4)** &nbsp; · &nbsp; [Lesson JSON](examples/search-race/film.json) &nbsp; · &nbsp; [Captions](examples/search-race/lesson.srt)

Watch the result list at **0:15**. The late reply overwrites Rome when it calls `show(rows)`. At **0:51**, the same reply arrives again, but this time the code checks its request number first.

## More examples

| Why can an average of averages be wrong? | How can the same fence enclose more space? |
| :--- | :--- |
| [![Coffee cups move into equal shares to show why the average customer waited five minutes.](examples/weighted-averages/preview.gif)](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/weighted-averages/lesson.mp4) | [![Twelve fence panels move from a long rectangle to a square with space for four more plants.](examples/area-and-perimeter/preview.gif)](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/area-and-perimeter/lesson.mp4) |
| Two days average **4 minutes**. The four customers average **5 minutes**. Count the cups to see why. | Move twelve one-metre panels around the same garden and the planting area grows from **5 m² to 9 m²**. |
| **[▶ Watch · 0:39](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/weighted-averages/lesson.mp4)** · [Lesson JSON](examples/weighted-averages/film.json) · [Captions](examples/weighted-averages/lesson.srt) | **[▶ Watch · 0:43](https://raw.githubusercontent.com/kevblistmore/explain-video/main/examples/area-and-perimeter/lesson.mp4)** · [Lesson JSON](examples/area-and-perimeter/film.json) · [Captions](examples/area-and-perimeter/lesson.srt) |

The previews are short, silent loops. Select a preview for the full narrated MP4. Each example began in a separate Codex session with the skill and a question. The public soundtracks use [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (`af_heart`), added locally after rendering. The built-in voice options are listed below.

## Install in Codex

You’ll need Git, Python 3.10+, Node.js with npm and npx, and FFmpeg with ffprobe. These examples were tested on macOS with Python 3.12 and Node.js 24.

Clone the skill once into your [personal skills folder](https://developers.openai.com/codex/skills/). Use a Python environment that Codex can access.

```bash
skill="$HOME/.agents/skills/explain-video"
git clone https://github.com/kevblistmore/explain-video.git "$skill"
python3 -m pip install -r "$skill/requirements.txt"
python3 -B "$skill/scripts/doctor.py" --setup
```

First setup installs the locked renderer dependencies and downloads headless Chromium into a local cache. If your Python installation requires a virtual environment, activate it before installing the packages and use the same interpreter for the skill.

In a Codex chat, type `$explain-video` followed by your question. If the skill doesn’t appear, restart Codex.

```text
$explain-video Show me why binary search can discard half the list after one comparison.
```

If you’re already discussing a bug, refer to the current conversation.

```text
$explain-video Use the failing test we just ran. Show the first wrong state,
then replay the same input with the fix. Keep it under a minute.
```

## How it works

1. **Codex plans the lesson.** Your active model checks the example, writes the narration, draws the objects, and describes what changes with each spoken line in [one JSON document](film.md).
2. **The compiler creates the motion.** It turns actions like `show`, `move` and `focus` into animation keyframes. Remotion draws the frames and FFmpeg combines them with the audio. No separate video model or topic-specific animation script is required.
3. **The skill checks the result.** It decodes the movie, checks caption coverage and audio levels, and samples each cue and key transitions. Codex reviews those frames for clarity and factual errors.

### Choose a voice

| Option | What it does |
| --- | --- |
| `--voice mac` | Uses macOS speech locally. The default voice is Samantha. See [Apple’s system voice terms, section 2F](https://www.apple.com/legal/sla/docs/macOSTahoe.pdf#page=3) before sharing a recording. |
| `--voice off` | Renders a silent, captioned video without a speech service. |
| `--voice elevenlabs` | Sends the narration to ElevenLabs. Set `ELEVENLABS_API_KEY` in the environment and explicitly request this option. Provider charges may apply. |

### Render an example without Codex

From the repository root, run the following with an unused output directory. This example needs no API key.

```bash
python3 -B scripts/make_movie.py examples/weighted-averages/film.json \
  --voice off --out ../coffee-demo
```

Open `../coffee-demo/lesson.mp4`. To change the example, edit a copy of the [lesson source](examples/weighted-averages/film.json) and build into another directory. The [drawing reference](stage.md) describes the shapes and text you can use.

## Save and replay

| File | What to keep it for |
| --- | --- |
| `lesson.mp4` | The original video, with captions drawn into the frames |
| `film.json` | The question, evidence, drawings, narration, and actions |
| `lesson.srt` and `lesson.md` | Timed subtitles and a readable transcript |
| `lesson-review-*.jpg` and `lesson-motion-*.jpg` | Still frames for checking the explanation and transitions |
| `recreate.zip` | A matching copy of the skill, lesson data, timing, and recorded speech when present |

To rebuild a saved lesson, give Codex your trusted archive and ask it to replay the lesson. Or point the command at a previous output folder.

```bash
python3 -B scripts/make_movie.py --replay ../coffee-demo --out ../coffee-replay
```

Replay reuses the recorded speech and timing without a new voice request. Keep the original MP4 if you need the exact file. Fonts and encoding can vary between renders.

**Before sharing a lesson**, check its source and archive for private prompts, code, and narration. Only run scripts from an archive you trust.
