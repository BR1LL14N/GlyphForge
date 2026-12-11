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
        # Generate a tiny 0.5s synthetic test video with NO audio stream using ffmpeg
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

            # 1) Export MP4 with include_audio=true AND a silent source video -> must NOT fail on missing audio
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

            # 2) Export GIF
            res_gif = self.client.post(
                "/api/export/video",
                data={"format": "gif", "fps": "10", "include_audio": "false"},
                files={"rendered_video": ("canvas.webm", raw_bytes, "video/webm")},
            )
            self.assertEqual(res_gif.status_code, 200, res_gif.text)
            self.assertEqual(res_gif.headers["content-type"], "image/gif")
            self.assertTrue(res_gif.content.startswith(b"GIF8"))


if __name__ == "__main__":
    unittest.main()
