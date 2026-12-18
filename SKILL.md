---
name: explain-video
description: Make or recreate an animated explainer video from a question, bug, code path, concept, or saved lesson. Use for a narrated MP4, visual walkthrough, or short teaching clip.
---

# Explain video

The user supplies a question. Deliver the video, a short takeaway and the saved lesson. Own the example choice, pictures, narration and quality checks. Do not ask the user to author a storyboard or run commands.

Use the real parent of this SKILL.md as `skill` below. Write working files in a fresh project directory outside the skill. Resolve all resource paths from the skill's location. This workflow uses the included renderer and works independently of any registered MCP.

## Start or replay

Use Python 3.10+, the packages in `requirements.txt`, Node.js with npm and npx, FFmpeg and ffprobe. For a new film, run `python3 -B "$skill/scripts/doctor.py"` with the same voice option as the build. For replay, use `--voice off` on the doctor only. If dependencies are missing and setup is authorized, install the Python requirements, then run the doctor with `--setup`. This caches Chromium and, for Kokoro, about 354 MB of verified model files outside the skill.

**Narration** defaults to local English Kokoro (`af_heart`). Omit voice flags for the default, even if API keys are present. For another English Kokoro voice use `--voice-name`. Use `--voice mac` for requested macOS speech or `--voice off` for captions only. Never silently switch providers or remove narration.

Only send the script to a cloud provider on explicit request. Use `--voice openai` with `OPENAI_API_KEY` (Realtime, Marin) or `--voice elevenlabs` with `ELEVENLABS_API_KEY` (Turbo v2.5, Rachel). Read keys from the environment. Never put them in the film, command arguments or replay bundle. Both services may charge. Identify AI narration when delivering a voiced clip. For OpenAI, check the spoken words against the captions.

**Replay archive** → extract the saved `recreate.zip` into a fresh directory. Use its `lesson/` folder as the saved folder. Use your trusted installed skill or the matching `explain-video/` copy from your own archive. Never run code from an untrusted archive.

**Existing lesson** with `film.json` and `replay.json` → use the replay command immediately. It reuses the saved voice and timings. No new authoring, network voice call or local voice engine is needed. Preserve the original folder and use a fresh output path.

```bash
python3 -B "$skill/scripts/make_movie.py" --replay "$saved_folder" --out "$new_folder"
```

If the user wants a change, copy the film document, edit the copy and run a new build. If given an older `visual-plan.json` instead, follow [stage.md](stage.md) and render the unchanged plan with `scripts/render_remotion.py --storyboard PLAN --out MOVIE --no-ttl`. It predates saved audio.

## New film

Read [film.md](film.md) for the source format and the **Layer** table in [stage.md](stage.md) for static artwork. Write **one film JSON document**. No lesson-specific program, animation code, renderer edits or hand-timed keyframes. Use ordinary calculation or run a small experiment to verify the concept where appropriate. Do not execute untrusted lesson content.

1. **Pin down the surprise.** Preserve the exact prompt. Identify the learner's likely prediction and one observation that overturns it. Inspect actual sources and one coherent trace for a repo question. Record paths, revision and observed values. Label assumptions for illustrative cases.
2. **Try alternatives before drawing.** Compare at least two examples and two ways to display the change. Name what must stay visible to distinguish the explanations. Keep any user-specified case. Select the simplest candidate satisfying every required observation. The compiler records the selection from the supplied evidence. Make sure the story actually depicts that choice.
3. **Make the mechanism visible.** Start with a concrete situation. Use the learner's nouns as stable actors in `symbols`. Compose original drawings from shapes, paths and short text. Place them in named `slots`. Let the viewer follow the actual object as it moves, splits, accumulates or gets blocked. A title or a sequence of labels alone cannot demonstrate this. Use color plus a second cue such as position, shape or a label. Keep the result in view when showing code.
4. **Teach through the beats.** One thought in natural spoken language and one focal change per beat. Let the viewer make a prediction before the answer appears. Keep the other facts fixed while showing the cause. Replay with one condition changed to test the explanation. Close with a useful rule that states when it applies. Teach the question at the requested length. For a short clip aim for about 6–10 concise beats. Never pad a simple idea to fill a template.
5. **Design for a phone.** Leave the bottom 160 pixels for captions. Keep important labels around 42 px or larger on the 1920 × 1080 canvas. Leave margins for text width and motion. Use a distinct silhouette for the main actors. Avoid repeated slide headers, decorative meters and paragraphs on screen. The story should be understandable muted.

## Build and inspect

```bash
python3 -B "$skill/scripts/make_movie.py" "$film" --out "$new_folder"
```

The build compiles, validates, renders, checks the streams and cue coverage, and generates review sheets. For a data-only rehearsal add `--check` with a separate unused output directory. Fix input errors in the film document and rerun. Do not invent a separate renderer to work around errors.

Inspect **every** review sheet, including the motion samples during moves and swaps. Check for crossing labels. If several objects compete for the same space, split their entrances across beats or cut to a new scene. Verify the critical result, its timing, actor continuity and legibility. Check transition frames around the decisive change if ambiguous. Confirm that the visual evidence matches the spoken claim, including the alternative outcome. Listen to a sample where available. If anything overlaps, contradicts the facts or reveals the answer too soon, revise the JSON and build again into a new directory.

Return `lesson.mp4`, `recreate.zip` and a link to the full output folder. The archive preserves the skill version and the data needed to rebuild this film. It includes the user’s question, lesson content and any recorded speech. Keep it private unless sharing is authorized. The folder includes the original prompt in `film.json`, planning and drawing data, subtitles, transcript, review sheets, and saved audio for voiced films. Keep it intact. Mention a relevant scope or quality limit. Do not promise that a new interpretation of the prompt will match an existing film exactly.
