import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

MAX_UPLOAD_BYTES = 250 * 1024 * 1024  # 250 MiB total cap per upload request
CHUNK_SIZE = 1024 * 1024


def find_binary(name: str, fallback: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    if os.path.exists(fallback):
        return fallback
    return name


FFMPEG_BIN = find_binary("ffmpeg", r"C:\ffmpeg\bin\ffmpeg.exe")
FFPROBE_BIN = find_binary("ffprobe", r"C:\ffmpeg\bin\ffprobe.exe")

app = FastAPI(title="GlyphForge Export Bridge", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def cleanup_dir(path: str) -> None:
    shutil.rmtree(path, ignore_errors=True)


def has_audio_stream(video_path: Path) -> bool:
    try:
        res = subprocess.run(
            [
                FFPROBE_BIN,
                "-v", "error",
                "-select_streams", "a:0",
                "-show_entries", "stream=codec_type",
                "-of", "csv=p=0",
                str(video_path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        return res.returncode == 0 and "audio" in res.stdout.lower()
    except Exception:
        return False


def write_upload(upload: UploadFile, dest: Path, budget_bytes: int = MAX_UPLOAD_BYTES) -> int:
    written = 0
    with dest.open("wb") as f:
        while True:
            chunk = upload.file.read(CHUNK_SIZE)
            if not chunk:
                break
            written += len(chunk)
            if written > budget_bytes:
                raise HTTPException(status_code=413, detail="Ukuran unggahan melebihi batas maksimal (250 MB).")
            f.write(chunk)
    return written


def build_encode_cmd(
    input_args: List[str],
    fmt: str,
    safe_fps: int,
    in_source: Optional[Path],
    want_audio: bool,
    out_file: Path,
) -> tuple[List[str], str, str]:
    use_audio = fmt == "mp4" and want_audio and in_source is not None and has_audio_stream(in_source)
    cmd = [FFMPEG_BIN, "-y", *input_args]
    if fmt == "mp4":
        if use_audio and in_source is not None:
            cmd += ["-i", str(in_source), "-map", "0:v:0", "-map", "1:a:0"]
        else:
            cmd += ["-map", "0:v:0", "-an"]
        cmd += [
            "-vf", f"fps={safe_fps},scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-c:v", "libx264",
            "-preset", "fast",
            "-crf", "20",
            "-pix_fmt", "yuv420p",
            "-movflags", "+faststart",
        ]
        if use_audio:
            cmd += ["-c:a", "aac", "-b:a", "160k", "-shortest"]
        cmd.append(str(out_file))
        return cmd, "video/mp4", "glyphforge-export.mp4"

    cmd += [
        "-vf",
        f"fps={min(safe_fps, 24)},scale='min(960,iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3",
        str(out_file),
    ]
    return cmd, "image/gif", "glyphforge-export.gif"


@app.get("/api/health")
def health() -> dict:
    ok = os.path.exists(FFMPEG_BIN) or shutil.which(FFMPEG_BIN) is not None
    return {"ok": ok, "ffmpeg": FFMPEG_BIN}


@app.post("/api/export/video")
def export_video(
    rendered_video: UploadFile = File(...),
    source_video: Optional[UploadFile] = File(default=None),
    format: str = Form(default="mp4"),
    fps: int = Form(default=30),
    include_audio: str = Form(default="true"),
):
    fmt = format.strip().lower()
    if fmt not in ("mp4", "gif"):
        raise HTTPException(status_code=400, detail="Unsupported format; use 'mp4' or 'gif'.")

    safe_fps = max(5, min(60, int(fps)))
    want_audio = include_audio.strip().lower() in ("true", "1", "yes")
    tmpdir = tempfile.mkdtemp(prefix="glyphforge_export_")

    try:
        tmp_path = Path(tmpdir)
        in_rendered = tmp_path / "rendered_input.webm"
        remaining = MAX_UPLOAD_BYTES - write_upload(rendered_video, in_rendered)

        in_source: Optional[Path] = None
        if source_video is not None and source_video.filename:
            ext = Path(source_video.filename).suffix or ".mp4"
            in_source = tmp_path / f"source_input{ext}"
            write_upload(source_video, in_source, budget_bytes=remaining)

        out_file = tmp_path / f"glyphforge-export.{fmt}"
        cmd, media_type, filename = build_encode_cmd(
            ["-i", str(in_rendered)],
            fmt,
            safe_fps,
            in_source,
            want_audio,
            out_file,
        )

        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
        if proc.returncode != 0 or not out_file.exists():
            raise HTTPException(
                status_code=500,
                detail=f"FFmpeg gagal mengkodekan {fmt.upper()}: {(proc.stderr or '')[-400:]}",
            )

        return FileResponse(
            path=str(out_file),
            media_type=media_type,
            filename=filename,
            background=BackgroundTask(cleanup_dir, tmpdir),
        )
    except HTTPException:
        cleanup_dir(tmpdir)
        raise
    except Exception as exc:
        cleanup_dir(tmpdir)
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/export/frames")
def export_frames(
    frames: List[UploadFile] = File(...),
    source_video: Optional[UploadFile] = File(default=None),
    format: str = Form(default="mp4"),
    fps: int = Form(default=24),
    include_audio: str = Form(default="true"),
):
    """Encodes a deterministic sequence of rendered image frames into constant-FPS MP4 or GIF."""
    fmt = format.strip().lower()
    if fmt not in ("mp4", "gif"):
        raise HTTPException(status_code=400, detail="Unsupported format; use 'mp4' or 'gif'.")
    if not frames:
        raise HTTPException(status_code=400, detail="No frames supplied.")

    safe_fps = max(5, min(60, int(fps)))
    want_audio = include_audio.strip().lower() in ("true", "1", "yes")
    tmpdir = tempfile.mkdtemp(prefix="glyphforge_frames_")

    try:
        tmp_path = Path(tmpdir)
        frames_dir = tmp_path / "frames"
        frames_dir.mkdir(parents=True, exist_ok=True)

        remaining = MAX_UPLOAD_BYTES
        for idx, frame in enumerate(frames):
            frame_path = frames_dir / f"frame_{idx:05d}.jpg"
            remaining -= write_upload(frame, frame_path, budget_bytes=remaining)

        in_source: Optional[Path] = None
        if source_video is not None and source_video.filename:
            ext = Path(source_video.filename).suffix or ".mp4"
            in_source = tmp_path / f"source_input{ext}"
            write_upload(source_video, in_source, budget_bytes=remaining)

        out_file = tmp_path / f"glyphforge-export.{fmt}"
        pattern = str(frames_dir / "frame_%05d.jpg")
        cmd, media_type, filename = build_encode_cmd(
            ["-framerate", str(safe_fps), "-i", pattern],
            fmt,
            safe_fps,
            in_source,
            want_audio,
            out_file,
        )

        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
        if proc.returncode != 0 or not out_file.exists():
            raise HTTPException(
                status_code=500,
                detail=f"FFmpeg gagal mengkodekan {fmt.upper()}: {(proc.stderr or '')[-400:]}",
            )

        return FileResponse(
            path=str(out_file),
            media_type=media_type,
            filename=filename,
            background=BackgroundTask(cleanup_dir, tmpdir),
        )
    except HTTPException:
        cleanup_dir(tmpdir)
        raise
    except Exception as exc:
        cleanup_dir(tmpdir)
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.post("/api/transcode-input")
def transcode_input(file: UploadFile = File(...)):
    """Converts exotic containers (.mkv/.avi/.mov/HEVC) to browser-playable H.264 MP4."""
    tmpdir = tempfile.mkdtemp(prefix="glyphforge_in_")
    try:
        tmp_path = Path(tmpdir)
        ext = Path(file.filename or "input.mp4").suffix or ".mp4"
        in_file = tmp_path / f"raw{ext}"
        write_upload(file, in_file)

        out_file = tmp_path / "playable.mp4"
        cmd = [
            FFMPEG_BIN, "-y", "-i", str(in_file),
            "-vf", "scale='min(1280,iw)':-2",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k",
            "-movflags", "+faststart",
            str(out_file),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=240)
        if proc.returncode != 0 or not out_file.exists():
            raise HTTPException(status_code=500, detail=f"Gagal konversi video input: {(proc.stderr or '')[-350:]}")
        return FileResponse(
            path=str(out_file),
            media_type="video/mp4",
            filename="playable.mp4",
            background=BackgroundTask(cleanup_dir, tmpdir),
        )
    except HTTPException:
        cleanup_dir(tmpdir)
        raise
    except Exception as exc:
        cleanup_dir(tmpdir)
        raise HTTPException(status_code=500, detail=str(exc)) from exc
