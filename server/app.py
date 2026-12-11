import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask


def find_binary(name: str, fallback: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    if os.path.exists(fallback):
        return fallback
    return name


FFMPEG_BIN = find_binary("ffmpeg", r"C:\ffmpeg\bin\ffmpeg.exe")
FFPROBE_BIN = find_binary("ffprobe", r"C:\ffmpeg\bin\ffprobe.exe")

app = FastAPI(title="ASCII Art Studio Export Bridge", version="1.0.0")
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


def write_upload(upload: UploadFile, dest: Path) -> None:
    with dest.open("wb") as f:
        shutil.copyfileobj(upload.file, f)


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
    tmpdir = tempfile.mkdtemp(prefix="ascii_export_")

    try:
        tmp_path = Path(tmpdir)
        in_rendered = tmp_path / "rendered_input.webm"
        write_upload(rendered_video, in_rendered)

        in_source: Optional[Path] = None
        if source_video is not None and source_video.filename:
            ext = Path(source_video.filename).suffix or ".mp4"
            in_source = tmp_path / f"source_input{ext}"
            write_upload(source_video, in_source)

        use_audio = fmt == "mp4" and want_audio and in_source is not None and has_audio_stream(in_source)

        if fmt == "mp4":
            out_file = tmp_path / "ascii-studio-export.mp4"
            cmd = [FFMPEG_BIN, "-y", "-i", str(in_rendered)]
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
            media_type = "video/mp4"
            filename = "ascii-studio-export.mp4"
        else:
            out_file = tmp_path / "ascii-studio-export.gif"
            cmd = [
                FFMPEG_BIN, "-y", "-i", str(in_rendered),
                "-vf", f"fps={min(safe_fps, 24)},scale='min(960,iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3",
                str(out_file),
            ]
            media_type = "image/gif"
            filename = "ascii-studio-export.gif"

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
    tmpdir = tempfile.mkdtemp(prefix="ascii_in_")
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
