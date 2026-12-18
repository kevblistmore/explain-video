"""Select the portable runtime files and preserve a matching copy with each lesson."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

SKILL = Path(__file__).resolve().parents[1]
RUNTIME = SKILL / "runtime"
PLUGIN = SKILL.parent.parent
RENDERER = RUNTIME / "remotion" if RUNTIME.is_dir() else PLUGIN / "renderer" / "remotion"

SKILL_FILES = (
    "SKILL.md", "film.md", "stage.md", "studio.py", "requirements.txt",
    "agents/openai.yaml", "scripts/skill_bundle.py", "scripts/compile_film.py", "scripts/make_movie.py",
    "scripts/review_movie.py", "scripts/doctor.py", "scripts/render_remotion.py",
    "scripts/render_tutorial.py", "scripts/validate_lesson.py", "scripts/narration.py",
)
RENDERER_FILES = ("package.json", "package-lock.json", "tsconfig.json")


def portable_files() -> dict[str, Path]:
    files = {path: SKILL / path for path in SKILL_FILES}
    files["runtime/block-schemas.json"] = (RUNTIME if RUNTIME.is_dir() else PLUGIN / "mcp") / "block-schemas.json"
    for path in RENDERER_FILES:
        files[f"runtime/remotion/{path}"] = RENDERER / path
    for source in (RENDERER / "src").rglob("*"):
        relative = source.relative_to(RENDERER)
        if source.suffix in {".ts", ".tsx"} and not any(part.startswith(".") for part in relative.parts):
            files[f"runtime/remotion/{relative.as_posix()}"] = source
    if "runtime/remotion/src/index.ts" not in files:
        raise FileNotFoundError(f"Missing renderer entry point: {RENDERER / 'src/index.ts'}")

    for source in files.values():
        if not source.is_file():
            raise FileNotFoundError(f"Missing package source: {source}")
        if source.is_symlink() or source.resolve() != source:
            raise ValueError(f"Package source must be a regular file: {source}")

    return files


def save_replay_bundle(folder: Path) -> None:
    """Only include runtime, input data and speech, never local dependencies or credentials."""
    with ZipFile(folder / "recreate.zip", "x", compression=ZIP_DEFLATED) as bundle:
        for relative, path in sorted(portable_files().items()):
            bundle.write(path, "explain-video/" + relative)
        for filename in ("film.json", "replay.json", "narration.wav"):
            if filename == "narration.wav" and not (folder / filename).exists():
                continue
            bundle.write(folder / filename, "lesson/" + filename)
        bundle.writestr("REPLAY.txt", """Recreate this lesson
Keep this archive private if your question, drawings or narration are private.
Use a trusted copy of the skill. Open the extracted folder in your agent and ask
"Use explain-video/SKILL.md to replay lesson/ into a new folder."

For a command-line replay, in the extracted directory use Python 3.10+ with
Pillow and certifi, Node.js with npm and npx, and FFmpeg with ffprobe on PATH.
On a new machine the first setup downloads packages and headless Chromium.

python3 -B explain-video/scripts/doctor.py --setup --voice off
python3 -B explain-video/scripts/make_movie.py --replay lesson --out recreated

Replay uses the saved timing and voice. No speech service is required.
Use an unused output directory. Different fonts or encoders may affect output.
""")
