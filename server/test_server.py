import subprocess
import tempfile
import unittest
from pathlib import Path
from fastapi.testclient import TestClient

from server.app import FFMPEG_BIN, app


class TestExportServer(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_health_reports_ffmpeg(self) -> None:
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertTrue(body["ok"])
        self.assertTrue(body["ffmpeg"])

    def test_export_mp4_and_gif_handles_video_without_audio(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            sample_webm = Path(tmp) / "canvas.webm"
            subprocess.run(
                [
                    FFMPEG_BIN, "-y",
                    "-f", "lavfi", "-i", "color=c=blue:s=65x49:d=0.5:r=10",
                    "-c:v", "libvpx", str(sample_webm),
                ],
                check=True,
                capture_output=True,
            )
            raw_bytes = sample_webm.read_bytes()

            res_mp4 = self.client.post(
                "/api/export/video",
                data={"format": "mp4", "fps": "10", "include_audio": "true"},
                files={
                    "rendered_video": ("canvas.webm", raw_bytes, "video/webm"),
                    "source_video": ("silent.webm", raw_bytes, "video/webm"),
                },
            )
            self.assertEqual(res_mp4.status_code, 200, res_mp4.text)
            self.assertEqual(res_mp4.headers["content-type"], "video/mp4")
            self.assertGreater(len(res_mp4.content), 500)

            res_gif = self.client.post(
                "/api/export/video",
                data={"format": "gif", "fps": "10", "include_audio": "false"},
                files={"rendered_video": ("canvas.webm", raw_bytes, "video/webm")},
            )
            self.assertEqual(res_gif.status_code, 200, res_gif.text)
            self.assertEqual(res_gif.headers["content-type"], "image/gif")
            self.assertTrue(res_gif.content.startswith(b"GIF8"))

    def test_export_frames_deterministic_mp4_and_gif(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            frame_jpg = Path(tmp) / "frame.jpg"
            subprocess.run(
                [
                    FFMPEG_BIN, "-y",
                    "-f", "lavfi", "-i", "color=c=orange:s=64x48:d=0.1",
                    "-frames:v", "1", str(frame_jpg),
                ],
                check=True,
                capture_output=True,
            )
            jpg_bytes = frame_jpg.read_bytes()
            files = [("frames", (f"frame_{i:05d}.jpg", jpg_bytes, "image/jpeg")) for i in range(6)]

            res_mp4 = self.client.post(
                "/api/export/frames",
                data={"format": "mp4", "fps": "12", "include_audio": "false"},
                files=files,
            )
            self.assertEqual(res_mp4.status_code, 200, res_mp4.text)
            self.assertEqual(res_mp4.headers["content-type"], "video/mp4")
            self.assertGreater(len(res_mp4.content), 400)

            res_gif = self.client.post(
                "/api/export/frames",
                data={"format": "gif", "fps": "12", "include_audio": "false"},
                files=files,
            )
            self.assertEqual(res_gif.status_code, 200, res_gif.text)
            self.assertEqual(res_gif.headers["content-type"], "image/gif")
            self.assertTrue(res_gif.content.startswith(b"GIF8"))

    def test_transcode_input_and_invalid_format_rejection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            sample_webm = Path(tmp) / "clip.webm"
            subprocess.run(
                [
                    FFMPEG_BIN, "-y",
                    "-f", "lavfi", "-i", "color=c=green:s=64x48:d=0.4:r=10",
                    "-c:v", "libvpx", str(sample_webm),
                ],
                check=True,
                capture_output=True,
            )
            res_tc = self.client.post(
                "/api/transcode-input",
                files={"file": ("clip.webm", sample_webm.read_bytes(), "video/webm")},
            )
            self.assertEqual(res_tc.status_code, 200, res_tc.text)
            self.assertEqual(res_tc.headers["content-type"], "video/mp4")
            self.assertGreater(len(res_tc.content), 500)

            res_bad = self.client.post(
                "/api/export/frames",
                data={"format": "avi", "fps": "12"},
                files=[("frames", ("f.jpg", b"123", "image/jpeg"))],
            )
            self.assertEqual(res_bad.status_code, 400)


if __name__ == "__main__":
    unittest.main()
