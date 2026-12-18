"""Focused offline checks for the film entrypoint and optional voice providers."""
import base64
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import wave

SKILL = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SKILL / "scripts"))

import doctor
import make_movie
import render_remotion
import render_tutorial


class NarrationTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)

    @patch.dict(os.environ, {"OPENAI_API_KEY": "mock", "ELEVENLABS_API_KEY": "mock"})
    def test_omitting_voice_uses_kokoro_even_with_both_keys(self):
        film = SKILL / "examples/search-race/film.json"
        with patch.object(render_tutorial, "kokoro_audio", side_effect=ValueError("local test")) as local, \
                patch.object(render_tutorial, "openai_audio") as openai, \
                patch.object(render_tutorial, "create_elevenlabs_audio") as eleven, \
                patch.object(render_remotion, "_ensure_remotion_installed"), \
                patch("argparse.ArgumentParser.error", side_effect=SystemExit) as error:
            with self.assertRaises(SystemExit):
                make_movie.main([str(film), "--out", str(self.folder / "movie")])
            error.assert_called_once_with("local test")
            self.assertEqual(local.call_args.args[2], "af_heart")
            openai.assert_not_called()
            eleven.assert_not_called()

    def test_realtime_collects_pcm_and_rejects_partials(self):
        pcm = b"\x11\x22" * 240
        for status in ("completed", "incomplete"):
            socket = Mock()
            socket.recv.side_effect = [
                json.dumps({"type":"response.output_audio.delta","delta":base64.b64encode(pcm).decode()}),
                json.dumps({"type":"response.done","response":{"status":status}}),
            ]
            with patch.dict(os.environ, {"OPENAI_API_KEY":"mock"}), \
                    patch("websocket.create_connection", return_value=socket) as connect:
                args = ("A short phrase.", self.folder / status, "openai", None, "", "")
                if status == "incomplete":
                    with self.assertRaisesRegex(ValueError, "did not complete"):
                        render_tutorial.narrate(*args)
                    self.assertFalse((self.folder / "incomplete.wav").exists())
                else:
                    with wave.open(str(render_tutorial.narrate(*args))) as audio:
                        self.assertEqual(audio.getframerate(), 24000)
                        self.assertEqual(audio.readframes(240), pcm)
                self.assertEqual(connect.call_count, 1)
                request = json.loads(socket.send.call_args.args[0])["response"]
                self.assertEqual(request["audio"]["output"]["voice"], "marin")
                self.assertEqual(request["input"][0]["content"][0]["text"], args[0])
                socket.close.assert_called_once()

    def test_elevenlabs_preserves_voice_and_model(self):
        with patch.object(render_tutorial, "create_elevenlabs_audio") as eleven:
            render_tutorial.narrate("A beat", self.folder / "beat", "elevenlabs", None, "id", "model")
            eleven.assert_called_once_with("A beat", self.folder / "beat.mp3", "id", "model")

    def test_off_skips_all_speech(self):
        with patch.object(render_remotion, "narrate") as speak:
            result = render_remotion._synthesize_audio_plan([{}], "off", None, "", "", 30, self.folder)
            self.assertEqual(result, (None, None))
            speak.assert_not_called()

    def test_corrupt_cache_requires_explicit_setup(self):
        cache = self.folder / "explain-video/kokoro"
        cache.mkdir(parents=True)
        (cache / "kokoro-v1.0.onnx").write_bytes(b"incomplete")
        with patch.object(doctor, "_cache_root", return_value=self.folder), \
                patch("urllib.request.urlopen") as download:
            with self.assertRaisesRegex(ValueError, "--setup"):
                doctor.kokoro_files()
            download.assert_not_called()


if __name__ == "__main__":
    unittest.main()
