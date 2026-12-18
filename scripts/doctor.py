#!/usr/bin/env python3
"""Check the runtime and optionally install the renderer and local voice files."""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import os
from pathlib import Path
import platform
import shlex
import shutil
import subprocess
import sys
import tempfile
import urllib.request


SCRIPTS = Path(__file__).resolve().parent
SKILL = SCRIPTS.parent
REPO = SKILL.parent.parent
RUNTIME = SKILL / "runtime"
PACKAGED = RUNTIME.is_dir()
RENDERER_FILES = ("package.json", "package-lock.json", "tsconfig.json")
KOKORO_RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
KOKORO_FILES = {
    "kokoro-v1.0.onnx": "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
DEFAULT_VOICE = "kokoro"
VOICES = ("kokoro", "openai", "elevenlabs", "mac", "off")


def setup_command() -> str:
    return shlex.join([sys.executable, str(SCRIPTS / "doctor.py"), "--setup"])


def remotion_source() -> Path:
    source = RUNTIME / "remotion" if PACKAGED else REPO / "renderer" / "remotion"
    for filename in (*RENDERER_FILES, "src/index.ts"):
        if not (source / filename).is_file():
            raise RuntimeError(
                f"Remotion renderer is missing {source / filename}. "
                "Use the complete packaged explain-video folder or the code-movie checkout."
            )
    return source


def _cache_root() -> Path:
    configured = Path(os.environ.get("XDG_CACHE_HOME", ""))
    if configured.is_absolute():
        return configured
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches"
    if sys.platform == "win32" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"])
    return Path.home() / ".cache"


def _matches(path: Path, expected: str) -> bool:
    if not path.is_file():
        return False
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest() == expected


def kokoro_files(*, setup=False) -> tuple[Path, Path]:
    """Only explicit setup downloads weights. Never send lesson text or credentials."""
    cache = (_cache_root() / "explain-video" / "kokoro").resolve()
    if cache.is_relative_to(SKILL):
        raise ValueError("Set XDG_CACHE_HOME to a writable directory outside the installed skill.")
    for name, expected in KOKORO_FILES.items():
        path = cache / name
        if _matches(path, expected):
            continue
        if not setup:
            raise ValueError(f"Kokoro file missing or corrupt: {path}. Run {setup_command()}.")
        import ssl
        import certifi
        cache.mkdir(parents=True, exist_ok=True)
        print(f"Downloading {name} into {cache}", file=sys.stderr)
        with tempfile.TemporaryDirectory(dir=cache) as scratch:
            temp = Path(scratch) / name
            context = ssl.create_default_context(cafile=certifi.where())
            with urllib.request.urlopen(f"{KOKORO_RELEASE}/{name}", timeout=120, context=context) as src:
                with temp.open("wb") as out:
                    shutil.copyfileobj(src, out, 1024 * 1024)
            if not _matches(temp, expected):
                raise ValueError(f"Kokoro checksum failed for {name}. The download was discarded.")
            temp.replace(path)
    return tuple(cache / name for name in KOKORO_FILES)


def remotion_working_dir() -> Path:
    source = remotion_source()
    if not PACKAGED:
        return source

    digest = hashlib.sha256(f"{sys.platform}/{platform.machine()}\0".encode())
    files = [source / filename for filename in RENDERER_FILES]
    files.extend(path for path in (source / "src").rglob("*") if path.is_file())
    for path in sorted(files):
        digest.update(path.relative_to(source).as_posix().encode() + b"\0")
        digest.update(hashlib.sha256(path.read_bytes()).digest())
    cached = (_cache_root() / "explain-video" / "remotion" / digest.hexdigest()[:24]).resolve()
    if cached.is_relative_to(SKILL):
        raise RuntimeError("Set XDG_CACHE_HOME to a writable directory outside the installed skill.")
    return cached


def remotion_installed(project: Path) -> bool:
    return all((project / "node_modules" / name / "package.json").is_file() for name in ("remotion", "@remotion/cli"))


def browser_override() -> Path | None:
    configured = os.environ.get("EXPLAIN_VIDEO_BROWSER")
    if not configured:
        return None
    browser = Path(configured).expanduser().resolve()
    if not browser.is_file() or not os.access(browser, os.X_OK):
        raise RuntimeError(f"EXPLAIN_VIDEO_BROWSER must point to an executable Chromium binary: {browser}")
    return browser


def _browser_available(project: Path) -> bool:
    if browser_override():
        return True
    browser_dir = project / "node_modules" / ".remotion" / "chrome-headless-shell"
    return any(
        path.name in {"chrome-headless-shell", "chrome-headless-shell.exe", "headless_shell"}
        and path.is_file() and os.access(path, os.X_OK)
        for path in browser_dir.rglob("*")
    )


def _install(project: Path) -> None:
    if not remotion_installed(project):
        npm = ["npm", "ci", "--no-audit", "--no-fund"]
        if PACKAGED:
            source = remotion_source()
            project.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.TemporaryDirectory(prefix=".install-", dir=project.parent) as scratch:
                staged = Path(scratch) / "remotion"
                staged.mkdir()
                for filename in RENDERER_FILES:
                    shutil.copyfile(source / filename, staged / filename)
                shutil.copytree(source / "src", staged / "src")
                subprocess.run(npm, cwd=staged, check=True, stdout=sys.stderr)
                try:
                    staged.rename(project)
                except OSError:
                    if not remotion_installed(project):
                        raise
        else:
            subprocess.run(npm, cwd=project, check=True, stdout=sys.stderr)
    if not _browser_available(project):
        subprocess.run(
            ["npx", "--no-install", "remotion", "browser", "ensure"],
            cwd=project, check=True, stdout=sys.stderr,
        )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--setup", action="store_true", help="Install renderer, Chromium and selected voice assets.")
    parser.add_argument("--voice", choices=(*VOICES, "auto"), default=DEFAULT_VOICE)
    args = parser.parse_args()
    sys.dont_write_bytecode = True

    errors = []
    if sys.version_info < (3, 10):
        errors.append("Install Python 3.10 or newer and run this script with that interpreter.")
    pillow = importlib.util.find_spec("PIL") is not None
    install = shlex.join([sys.executable, "-m", "pip", "install", "-r", str(SKILL / "requirements.txt")])
    if not pillow:
        errors.append(f"Pillow is missing. Use a Python virtual environment and run {install}.")
    if args.voice in ("kokoro", "auto"):
        try:
            import certifi
            from kokoro_onnx import Kokoro
            kokoro_files(setup=args.setup)
        except ImportError as error:
            errors.append(f"{error}. Run {install}.")
        except (OSError, ValueError, RuntimeError) as error:
            errors.append(str(error))
    if args.voice == "openai":
        if importlib.util.find_spec("websocket") is None:
            errors.append(f"Missing websocket-client. Run {install}.")
        if not os.environ.get("OPENAI_API_KEY"):
            errors.append("Set OPENAI_API_KEY in the process environment for OpenAI narration.")
    missing = [command for command in ("node", "npm", "npx") if not shutil.which(command)]
    if missing:
        errors.append(f"Install Node.js with npm and add it to PATH. Missing: {', '.join(missing)}.")
    if not all(shutil.which(command) for command in ("ffmpeg", "ffprobe")):
        errors.append("Install FFmpeg with ffprobe and add both to PATH (for example, brew install ffmpeg on macOS).")
    if args.voice == "mac" and not shutil.which("say"):
        errors.append("macOS narration requires say on PATH. Use --voice off for a silent render on this host.")
    if args.voice == "elevenlabs" and pillow:
        from render_tutorial import get_elevenlabs_api_key
        if not get_elevenlabs_api_key():
            errors.append("Set ELEVENLABS_API_KEY in the process environment for ElevenLabs narration.")

    project = None
    try:
        project = remotion_working_dir()
        browser_override()
        if args.setup and not missing:
            _install(project)
        if not remotion_installed(project):
            errors.append(f"Remotion dependencies are missing. Run {setup_command()}.")
        elif not _browser_available(project):
            errors.append(f"Chromium is missing. Run {setup_command()} or set EXPLAIN_VIDEO_BROWSER to a compatible local executable.")
    except subprocess.CalledProcessError as error:
        errors.append(f"Renderer setup failed ({shlex.join(error.cmd)} exited {error.returncode}). See its output above.")
    except (RuntimeError, OSError) as error:
        errors.append(str(error))

    for error in errors:
        print(f"Missing or unavailable: {error}", file=sys.stderr)
    if errors:
        return 1
    print(f"Ready for --voice {args.voice}. Renderer: {project}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
