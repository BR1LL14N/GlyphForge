import { Download } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExportDialog, type ExportScale, type VideoExportFormat } from "./components/ExportDialog";
import { InspectorPanel } from "./components/InspectorPanel";
import { MediaSidebar, type MediaInfo, type StudioPreset } from "./components/MediaSidebar";
import { PreviewStage } from "./components/PreviewStage";
import { drawBeaconToCanvas } from "./engine/beacon";
import { drawAsciiTextToCanvas } from "./engine/canvasText";
import { applyColorGradeToCanvas2d } from "./engine/colorGrade";
import { drawDotMatrixToCanvas } from "./engine/dotMatrix";
import { renderLineArtGrid } from "./engine/lineArt";
import { GridBufferPool, sampleFrame } from "./engine/sampler";
import { renderSdf3d } from "./engine/sdf3d";
import { renderTrueColorAnsi, toAnsiString } from "./engine/trueColorAnsi";
import {
  loadCustomPresets,
  loadStoredConfig,
  parseCustomPresetsJson,
  saveCustomPresets,
  saveStoredConfig,
  type CustomPreset,
} from "./engine/storage";
import { WebGLAsciiRenderer } from "./engine/webglRenderer";
import {
  DEFAULT_COLOR_GRADE,
  DEFAULT_CONFIG,
  type AsciiTextOutput,
  type GridSample,
  type RawFrameInput,
  type RenderMode,
  type SdfSceneKind,
  type SourceKind,
  type StudioConfig,
} from "./engine/types";

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createDemoPhotoCanvas(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 480;
  const ctx = c.getContext("2d")!;

  // Twilight sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, 310);
  sky.addColorStop(0, "#090f28");
  sky.addColorStop(0.55, "#1e2e66");
  sky.addColorStop(1, "#e86f68");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 640, 310);

  // Glowing sun
  const sun = ctx.createRadialGradient(430, 175, 10, 430, 175, 92);
  sun.addColorStop(0, "#fff8d6");
  sun.addColorStop(0.42, "#ffbe55");
  sun.addColorStop(1, "rgba(255,110,70,0)");
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(430, 175, 92, 0, Math.PI * 2);
  ctx.fill();

  // Sharp geometric mountain peaks (great contrast for Line-Art, Dot-Matrix, and 3D Relief)
  ctx.fillStyle = "#16203d";
  ctx.beginPath();
  ctx.moveTo(0, 310);
  ctx.lineTo(140, 145);
  ctx.lineTo(270, 255);
  ctx.lineTo(395, 160);
  ctx.lineTo(540, 275);
  ctx.lineTo(640, 190);
  ctx.lineTo(640, 310);
  ctx.closePath();
  ctx.fill();

  // Reflective lake
  const water = ctx.createLinearGradient(0, 310, 0, 480);
  water.addColorStop(0, "#19264d");
  water.addColorStop(1, "#070b17");
  ctx.fillStyle = water;
  ctx.fillRect(0, 310, 640, 170);

  // Shimmering sun reflection bands on water
  for (let i = 0; i < 9; i++) {
    const y = 322 + i * 16;
    const w = 120 - i * 9;
    ctx.fillStyle = `rgba(255, 206, 120, ${0.75 - i * 0.07})`;
    ctx.fillRect(430 - w / 2 + Math.sin(i) * 8, y, w, 5);
  }

  // Stylized tree silhouette on the left
  ctx.strokeStyle = "#080d1a";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(95, 420);
  ctx.lineTo(115, 230);
  ctx.lineTo(65, 165);
  ctx.moveTo(115, 230);
  ctx.lineTo(175, 185);
  ctx.stroke();

  ctx.fillStyle = "#144240";
  ctx.beginPath();
  ctx.arc(115, 165, 66, 0, Math.PI * 2);
  ctx.fill();

  return c;
}

export function App() {
  const [config, setConfig] = useState<StudioConfig>(() => loadStoredConfig());
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>(() => loadCustomPresets());
  const [mobileTab, setMobileTab] = useState<"controls" | "media">("controls");
  const [media, setMedia] = useState<MediaInfo>({
    kind: "photo",
    name: "Sunset Demo",
    width: 640,
    height: 480,
  });
  const [splitCompare, setSplitCompare] = useState(false);
  const [splitPos, setSplitPos] = useState(50);
  const [playing, setPlaying] = useState(true);
  const [loop, setLoop] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [fps, setFps] = useState(30);
  const [gridDims, setGridDims] = useState({ cols: 112, rows: 84 });
  const [loadingMsg, setLoadingMsg] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingMsg, setExportingMsg] = useState<string | null>(null);
  const [backendOk, setBackendOk] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>("neon-dotmatrix");
  const [stagePulse, setStagePulse] = useState(false);
  const pulseTimerRef = useRef<number | null>(null);

  const triggerStagePulse = useCallback(() => {
    setStagePulse(false);
    if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current);
    requestAnimationFrame(() => {
      setStagePulse(true);
      pulseTimerRef.current = window.setTimeout(() => setStagePulse(false), 220);
    });
  }, []);

  const outputCanvasRef = useRef<HTMLCanvasElement>(null);
  const webglRef = useRef<WebGLAsciiRenderer | null>(null);
  const webglAttemptedRef = useRef(false);
  const lastRenderTimeRef = useRef(0);
  const compareCanvasRef = useRef<HTMLCanvasElement>(null);
  const samplerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceImageRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
  const sourceVideoElRef = useRef<HTMLVideoElement | null>(null);
  const sourceFileRef = useRef<File | null>(null);
  const videoUrlRef = useRef<string | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const poolRef = useRef(new GridBufferPool());
  const cachedFrameRef = useRef<RawFrameInput | null>(null);
  const lastTextOutRef = useRef<AsciiTextOutput | null>(null);
  const gridDimsRef = useRef({ cols: 112, rows: 84 });
  const lastUiTimeRef = useRef(0);
  const configRef = useRef(config);
  const mediaKindRef = useRef<SourceKind>(media.kind);
  const splitRef = useRef(splitCompare);
  const splitPosRef = useRef(splitPos);
  const playingRef = useRef(playing);

  configRef.current = config;
  mediaKindRef.current = media.kind;
  splitRef.current = splitCompare;
  splitPosRef.current = splitPos;
  playingRef.current = playing;

  const isWebcamRef = useRef(Boolean(media.isWebcam));
  isWebcamRef.current = Boolean(media.isWebcam);

  // Debounced persistence (280ms) to avoid synchronous localStorage writes on every slider tick
  useEffect(() => {
    const timer = window.setTimeout(() => saveStoredConfig(config), 280);
    return () => window.clearTimeout(timer);
  }, [config]);

  useEffect(() => {
    const flush = () => saveStoredConfig(configRef.current);
    window.addEventListener("beforeunload", flush);
    return () => window.removeEventListener("beforeunload", flush);
  }, []);

  const stopWebcamStream = useCallback(() => {
    if (webcamStreamRef.current) {
      for (const track of webcamStreamRef.current.getTracks()) track.stop();
      webcamStreamRef.current = null;
    }
  }, []);

  const syncGridDims = useCallback((cols: number, rows: number) => {
    if (gridDimsRef.current.cols !== cols || gridDimsRef.current.rows !== rows) {
      gridDimsRef.current = { cols, rows };
      setGridDims({ cols, rows });
    }
  }, []);

  // Check backend FFmpeg bridge availability
  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ok) setBackendOk(true);
      })
      .catch(() => setBackendOk(false));
  }, []);

  const extractSourceToRawFrame = useCallback((el: CanvasImageSource, srcW: number, srcH: number, maxWidthCap = 640): RawFrameInput | null => {
    if (!srcW || !srcH) return null;
    if (!samplerCanvasRef.current) samplerCanvasRef.current = document.createElement("canvas");
    const sc = samplerCanvasRef.current;
    // Cap offscreen sampling surface proportionally to target grid columns so GPU->CPU readback stays 60 FPS
    const maxW = Math.min(640, Math.max(160, maxWidthCap));
    const scale = srcW > maxW ? maxW / srcW : 1;
    const w = Math.max(8, Math.round(srcW * scale));
    const h = Math.max(8, Math.round(srcH * scale));
    if (sc.width !== w || sc.height !== h) {
      sc.width = w;
      sc.height = h;
    }
    const sctx = sc.getContext("2d", { willReadFrequently: true });
    if (!sctx) return null;
    sctx.drawImage(el, 0, 0, w, h);
    const img = sctx.getImageData(0, 0, w, h);
    return { width: w, height: h, rgba: img.data };
  }, []);

  const renderOnce = useCallback(
    (timeSec: number, outputScale = 1, forceNoSplit = false) => {
      const canvas = outputCanvasRef.current;
      if (!canvas) return;
      lastRenderTimeRef.current = timeSec;

      if (!webglAttemptedRef.current) {
        webglAttemptedRef.current = true;
        webglRef.current = WebGLAsciiRenderer.tryCreate(canvas);
      }

      const cfg = configRef.current;
      const kind = mediaKindRef.current;
      const glRenderer = webglRef.current;

      if (glRenderer) {
        let srcEl: TexImageSource | null = null;
        let srcW = 640;
        let srcH = 480;
        if (kind === "video") {
          const vid = sourceVideoElRef.current;
          if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
            srcEl = vid;
            srcW = vid.videoWidth;
            srcH = vid.videoHeight;
          }
        } else if (kind === "photo" && sourceImageRef.current) {
          srcEl = sourceImageRef.current;
          srcW = media.width;
          srcH = media.height;
        }
        const splitFrac = !forceNoSplit && splitRef.current && kind !== "procedural-3d" ? splitPosRef.current / 100 : -1;
        const dims = glRenderer.render(
          canvas,
          cfg,
          kind,
          srcEl,
          srcW,
          srcH,
          timeSec,
          splitFrac,
          outputScale,
          isWebcamRef.current,
        );
        if (dims) syncGridDims(dims.cols, dims.rows);
      } else {
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        let raw: RawFrameInput | null = cachedFrameRef.current;
        if (kind === "video") {
          const vid = sourceVideoElRef.current;
          if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
            raw = extractSourceToRawFrame(vid, vid.videoWidth, vid.videoHeight, cfg.common.columns * 2);
            cachedFrameRef.current = raw;
          }
        } else if (kind === "photo" && !raw && sourceImageRef.current) {
          raw = extractSourceToRawFrame(sourceImageRef.current, media.width, media.height, 640);
          cachedFrameRef.current = raw;
        }

        const isProceduralSdf = cfg.mode === "sdf-3d" && (kind === "procedural-3d" || cfg.sdf3d.scene !== "relief");
        let sample: GridSample | null = null;
        if (raw && !isProceduralSdf) {
          sample = sampleFrame(raw, cfg.common, poolRef.current);
        }

        if (cfg.mode === "beacon") {
          if (!sample) return;
          lastTextOutRef.current = null;
          const beaconPitch = Math.max(4, Math.round(cfg.common.fontSizePx * 0.78 * outputScale));
          drawBeaconToCanvas(ctx, canvas, sample, cfg.beacon, beaconPitch);
          applyColorGradeToCanvas2d(ctx, canvas, cfg.colorGrade);
          syncGridDims(sample.cols, sample.rows);
        } else if (cfg.mode === "dot-matrix") {
          if (!sample) return;
          lastTextOutRef.current = null;
          const dotPitch = Math.max(4, Math.round(cfg.common.fontSizePx * 0.72 * outputScale));
          drawDotMatrixToCanvas(ctx, canvas, sample, cfg.dotMatrix, dotPitch);
          applyColorGradeToCanvas2d(ctx, canvas, cfg.colorGrade);
          syncGridDims(sample.cols, sample.rows);
        } else if (cfg.mode === "line-art") {
          if (!sample) return;
          const out = renderLineArtGrid(sample, cfg.lineArt);
          lastTextOutRef.current = out;
          drawAsciiTextToCanvas(ctx, canvas, out, cfg.common.fontSizePx * outputScale, cfg.common.cellAspect);
          applyColorGradeToCanvas2d(ctx, canvas, cfg.colorGrade);
          syncGridDims(out.cols, out.rows);
        } else if (cfg.mode === "truecolor-ansi") {
          if (!sample) return;
          const out = renderTrueColorAnsi(sample, cfg.trueColorAnsi);
          lastTextOutRef.current = out;
          drawAsciiTextToCanvas(ctx, canvas, out, cfg.common.fontSizePx * outputScale, cfg.common.cellAspect);
          applyColorGradeToCanvas2d(ctx, canvas, cfg.colorGrade);
          syncGridDims(out.cols, out.rows);
        } else {
          const procRows = Math.max(18, Math.round(cfg.common.columns * 0.48));
          const out = renderSdf3d(isProceduralSdf ? null : sample, cfg.sdf3d, timeSec, { cols: cfg.common.columns, rows: procRows }, cfg.common.cellAspect);
          lastTextOutRef.current = out;
          drawAsciiTextToCanvas(ctx, canvas, out, cfg.common.fontSizePx * outputScale, cfg.common.cellAspect);
          applyColorGradeToCanvas2d(ctx, canvas, cfg.colorGrade);
          syncGridDims(out.cols, out.rows);
        }

        // Canvas2D fallback split-compare overlay (not needed when WebGL2 draws split directly on GPU)
        if (!forceNoSplit && splitRef.current && kind !== "procedural-3d") {
          const cmp = compareCanvasRef.current;
          const drawSource = kind === "video" ? sourceVideoElRef.current : sourceImageRef.current;
          if (cmp && drawSource) {
            if (cmp.width !== canvas.width || cmp.height !== canvas.height) {
              cmp.width = canvas.width;
              cmp.height = canvas.height;
            }
            const cctx = cmp.getContext("2d");
            if (cctx) cctx.drawImage(drawSource, 0, 0, cmp.width, cmp.height);
          }
        }
      }
    },
    [extractSourceToRawFrame, media.height, media.width, syncGridDims],
  );

  // Build plain/ANSI text output strictly on demand for clipboard copy & .txt/.ans export
  const computeCurrentTextOutput = useCallback((): AsciiTextOutput | null => {
    const cfg = configRef.current;
    if (cfg.mode === "dot-matrix" || cfg.mode === "beacon") return null;
    const kind = mediaKindRef.current;
    const isProceduralSdf = cfg.mode === "sdf-3d" && (kind === "procedural-3d" || cfg.sdf3d.scene !== "relief");

    let sample: GridSample | null = null;
    if (!isProceduralSdf) {
      let raw: RawFrameInput | null = cachedFrameRef.current;
      if (kind === "video") {
        const vid = sourceVideoElRef.current;
        if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
          raw = extractSourceToRawFrame(vid, vid.videoWidth, vid.videoHeight, 640);
        }
      } else if (kind === "photo" && !raw && sourceImageRef.current) {
        raw = extractSourceToRawFrame(sourceImageRef.current, media.width, media.height, 640);
        cachedFrameRef.current = raw;
      }
      if (!raw) return lastTextOutRef.current;
      sample = sampleFrame(raw, cfg.common, poolRef.current);
    }

    if (cfg.mode === "line-art") return sample ? renderLineArtGrid(sample, cfg.lineArt) : null;
    if (cfg.mode === "truecolor-ansi") return sample ? renderTrueColorAnsi(sample, cfg.trueColorAnsi) : null;
    const procRows = Math.max(18, Math.round(cfg.common.columns * 0.48));
    return renderSdf3d(isProceduralSdf ? null : sample, cfg.sdf3d, lastRenderTimeRef.current, { cols: cfg.common.columns, rows: procRows }, cfg.common.cellAspect);
  }, [extractSourceToRawFrame, media.height, media.width]);

  // Initialize demo photo on mount
  const loadDemoPhoto = useCallback(() => {
    stopWebcamStream();
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = null;
    }
    if (sourceVideoElRef.current) {
      sourceVideoElRef.current.pause();
      sourceVideoElRef.current.srcObject = null;
      sourceVideoElRef.current = null;
    }
    sourceFileRef.current = null;
    const demo = createDemoPhotoCanvas();
    sourceImageRef.current = demo;
    cachedFrameRef.current = null;
    webglRef.current?.invalidateStaticSource();
    setMedia({ kind: "photo", name: "Sunset Demo", width: demo.width, height: demo.height });
    setCurrentTime(0);
    setConfig((prev) => ({
      ...prev,
      sdf3d: { ...prev.sdf3d, scene: "relief" },
    }));
  }, [stopWebcamStream]);

  useEffect(() => {
    loadDemoPhoto();
    return () => {
      stopWebcamStream();
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      webglRef.current?.dispose();
      webglRef.current = null;
      webglAttemptedRef.current = false;
    };
  }, [loadDemoPhoto, stopWebcamStream]);

  const isAnimating =
    (media.kind === "video" && playing) ||
    (config.mode === "sdf-3d" && config.sdf3d.autoSpin && playing);

  // Decoupled continuous RAF loop — never torn down by slider drags or split-compare moves
  useEffect(() => {
    if (!isAnimating) return;

    let rafId = 0;
    let frameCount = 0;
    let lastFpsStamp = performance.now();

    const tick = (now: number) => {
      renderOnce(now * 0.001);

      const vid = sourceVideoElRef.current;
      if (mediaKindRef.current === "video" && vid && Math.abs(vid.currentTime - lastUiTimeRef.current) >= 0.1) {
        lastUiTimeRef.current = vid.currentTime;
        setCurrentTime(vid.currentTime);
      }

      frameCount++;
      const elapsed = now - lastFpsStamp;
      if (elapsed >= 500) {
        setFps(Math.round((frameCount * 1000) / elapsed));
        frameCount = 0;
        lastFpsStamp = now;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [isAnimating, renderOnce]);

  // Single-frame redraw whenever parameters/media/split change while paused or viewing a static photo
  useEffect(() => {
    if (isAnimating) return;
    renderOnce(lastRenderTimeRef.current || performance.now() * 0.001);
  }, [isAnimating, config, media, splitCompare, splitPos, renderOnce]);

  const loadFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const file = Array.from(fileList)[0];
      if (!file) return;
      setStatusNote(null);

      const isImage = file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
      const isVideo = file.type.startsWith("video/") || /\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(file.name);

      if (!isImage && !isVideo) {
        setStatusNote("Format file tidak didukung. Pilih foto atau video.");
        return;
      }

      stopWebcamStream();
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
      if (sourceVideoElRef.current) {
        sourceVideoElRef.current.pause();
        sourceVideoElRef.current.srcObject = null;
        sourceVideoElRef.current = null;
      }

      if (isImage) {
        setLoadingMsg("Memuat foto…");
        try {
          const url = URL.createObjectURL(file);
          const img = new window.Image();
          await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = () => reject(new Error("Gagal membaca gambar"));
            img.src = url;
          });
          sourceFileRef.current = file;
          sourceImageRef.current = img;
          cachedFrameRef.current = null;
          webglRef.current?.invalidateStaticSource();
          URL.revokeObjectURL(url);
          setMedia({ kind: "photo", name: file.name, width: img.naturalWidth, height: img.naturalHeight });
          setConfig((prev) => ({
            ...prev,
            sdf3d: { ...prev.sdf3d, scene: "relief" },
          }));
        } catch (err) {
          setStatusNote((err as Error).message);
        } finally {
          setLoadingMsg(null);
        }
        return;
      }

      // Video upload with automatic FFmpeg H.264 fallback if codec unsupported by Chromium
      setLoadingMsg("Memuat video…");
      const tryPlayVideo = async (blobOrFile: Blob): Promise<HTMLVideoElement> => {
        const url = URL.createObjectURL(blobOrFile);
        const vid = document.createElement("video");
        vid.playsInline = true;
        vid.loop = loop;
        vid.muted = muted;
        vid.preload = "auto";
        await new Promise<void>((resolve, reject) => {
          vid.onloadeddata = () => {
            if (vid.videoWidth > 0 && vid.videoHeight > 0) resolve();
            else {
              URL.revokeObjectURL(url);
              reject(new Error("Track video tidak terbaca oleh browser"));
            }
          };
          vid.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error("Codec video tidak didukung browser"));
          };
          vid.src = url;
        });
        videoUrlRef.current = url;
        return vid;
      };

      try {
        let vid: HTMLVideoElement;
        try {
          vid = await tryPlayVideo(file);
        } catch {
          if (!backendOk) throw new Error("Format video ini belum bisa diputar langsung di browser. Coba unggah MP4 atau WebM.");
          setLoadingMsg("Menyiapkan video…");
          const fd = new FormData();
          fd.append("file", file);
          const resp = await fetch("/api/transcode-input", { method: "POST", body: fd });
          if (!resp.ok) throw new Error("Gagal mengonversi video input.");
          const converted = await resp.blob();
          vid = await tryPlayVideo(converted);
        }

        sourceFileRef.current = file;
        sourceImageRef.current = null;
        sourceVideoElRef.current = vid;
        cachedFrameRef.current = extractSourceToRawFrame(vid, vid.videoWidth, vid.videoHeight);
        webglRef.current?.invalidateStaticSource();
        setMedia({
          kind: "video",
          name: file.name,
          width: vid.videoWidth,
          height: vid.videoHeight,
          durationSec: vid.duration,
        });
        setCurrentTime(0);
        setPlaying(true);
        setConfig((prev) => ({
          ...prev,
          sdf3d: { ...prev.sdf3d, scene: "relief" },
        }));
        await vid.play().catch(() => undefined);
      } catch (err) {
        setStatusNote((err as Error).message);
      } finally {
        setLoadingMsg(null);
      }
    },
    [backendOk, extractSourceToRawFrame, loop, muted, stopWebcamStream],
  );

  const handleToggleWebcam = useCallback(async () => {
    if (media.isWebcam) {
      triggerStagePulse();
      loadDemoPhoto();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusNote("Browser ini tidak mendukung akses kamera.");
      return;
    }
    setStatusNote(null);
    setLoadingMsg("Membuka kamera…");
    try {
      stopWebcamStream();
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
      if (sourceVideoElRef.current) {
        sourceVideoElRef.current.pause();
        sourceVideoElRef.current.srcObject = null;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      webcamStreamRef.current = stream;

      const vid = document.createElement("video");
      vid.playsInline = true;
      vid.muted = true;
      vid.srcObject = stream;
      await new Promise<void>((resolve, reject) => {
        vid.onloadedmetadata = () => resolve();
        vid.onerror = () => reject(new Error("Gagal menginisialisasi stream kamera."));
      });
      await vid.play();

      sourceFileRef.current = null;
      sourceImageRef.current = null;
      sourceVideoElRef.current = vid;
      cachedFrameRef.current = null;
      triggerStagePulse();
      setMedia({
        kind: "video",
        name: "Kamera Live",
        width: vid.videoWidth || 1280,
        height: vid.videoHeight || 720,
        isWebcam: true,
      });
      setCurrentTime(0);
      setPlaying(true);
      setConfig((prev) => ({
        ...prev,
        sdf3d: { ...prev.sdf3d, scene: "relief" },
      }));
    } catch (err) {
      stopWebcamStream();
      setStatusNote((err as Error).message || "Izin kamera ditolak atau tidak ditemukan.");
    } finally {
      setLoadingMsg(null);
    }
  }, [loadDemoPhoto, media.isWebcam, stopWebcamStream, triggerStagePulse]);

  // Support Ctrl+V paste images from clipboard
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) void loadFiles(files);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadFiles]);

  // Sync video loop & mute controls
  useEffect(() => {
    const vid = sourceVideoElRef.current;
    if (!vid) return;
    vid.loop = loop;
    vid.muted = muted;
  }, [loop, muted]);

  const changeMode = (mode: RenderMode) => {
    setActivePresetId(null);
    triggerStagePulse();
    setConfig((prev) => ({
      ...prev,
      mode,
      common: {
        ...prev.common,
        cellAspect: mode === "dot-matrix" || mode === "beacon" ? 1.0 : 0.52,
      },
    }));
  };

  const SCENE_NAMES: Record<Exclude<SdfSceneKind, "relief">, string> = {
    torus: "Donut 3D",
    metaballs: "Metaballs 3D",
    cube: "Kubus 3D",
    terrain: "Terrain 3D",
  };

  const switchTo3dScene = (scene: Exclude<SdfSceneKind, "relief">) => {
    stopWebcamStream();
    if (sourceVideoElRef.current) {
      sourceVideoElRef.current.pause();
      sourceVideoElRef.current.srcObject = null;
      sourceVideoElRef.current = null;
    }
    setActivePresetId(null);
    triggerStagePulse();
    setMedia({ kind: "procedural-3d", name: SCENE_NAMES[scene], width: 640, height: 480 });
    setPlaying(true);
    setConfig((prev) => ({
      ...prev,
      mode: "sdf-3d",
      common: { ...prev.common, cellAspect: 0.52 },
      sdf3d: { ...prev.sdf3d, scene, autoSpin: true },
    }));
  };

  const handleOrbitDelta = useCallback((dYaw: number, dPitch: number) => {
    setActivePresetId(null);
    setConfig((prev) => {
      let nextYaw = prev.sdf3d.yawDeg + dYaw;
      if (nextYaw > 180) nextYaw -= 360;
      if (nextYaw < -180) nextYaw += 360;
      const nextPitch = Math.max(-85, Math.min(85, prev.sdf3d.pitchDeg + dPitch));
      return {
        ...prev,
        sdf3d: {
          ...prev.sdf3d,
          autoSpin: false,
          yawDeg: Math.round(nextYaw),
          pitchDeg: Math.round(nextPitch),
        },
      };
    });
  }, []);

  const handleSaveCustomPreset = (name: string) => {
    const newItem: CustomPreset = {
      id: `custom-${Date.now()}`,
      name,
      config: structuredClone(config),
    };
    const next = [newItem, ...customPresets];
    setCustomPresets(next);
    saveCustomPresets(next);
    setActivePresetId(newItem.id);
  };

  const handleDeleteCustomPreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    saveCustomPresets(next);
    if (activePresetId === id) setActivePresetId(null);
  };

  const handleImportPresetsJson = (jsonText: string) => {
    try {
      const imported = parseCustomPresetsJson(jsonText);
      if (imported.length === 0) {
        setStatusNote("File JSON tidak berisi preset yang valid.");
        return;
      }
      const next = [...imported, ...customPresets];
      setCustomPresets(next);
      saveCustomPresets(next);
      setActivePresetId(imported[0]!.id);
      triggerStagePulse();
      setConfig(structuredClone(imported[0]!.config));
    } catch {
      setStatusNote("Gagal membaca file JSON preset.");
    }
  };

  const handleExportPresetsJson = () => {
    const payload =
      customPresets.length > 0
        ? customPresets
        : [{ id: "current", name: `GlyphForge ${config.mode}`, config }];
    downloadBlob(
      new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" }),
      "glyphforge-presets.json",
    );
  };

  const handleResetCommon = () => {
    setActivePresetId(null);
    setConfig((prev) => ({
      ...prev,
      common: {
        ...DEFAULT_CONFIG.common,
        cellAspect: prev.mode === "dot-matrix" || prev.mode === "beacon" ? 1.0 : 0.52,
      },
    }));
  };

  const handleResetColorGrade = () => {
    setActivePresetId(null);
    setConfig((prev) => ({
      ...prev,
      colorGrade: { ...DEFAULT_COLOR_GRADE },
    }));
  };

  const handleTogglePlay = () => {
    const vid = sourceVideoElRef.current;
    if (media.kind === "video" && vid) {
      if (playing) {
        vid.pause();
        setPlaying(false);
      } else {
        void vid.play();
        setPlaying(true);
      }
      return;
    }
    setPlaying((p) => !p);
  };

  const handleSeek = (sec: number) => {
    const vid = sourceVideoElRef.current;
    if (!vid) return;
    vid.currentTime = sec;
    setCurrentTime(sec);
    requestAnimationFrame(() => renderOnce(performance.now() * 0.001));
  };

  const handleExportImage = (format: "png" | "jpg", scale: ExportScale) => {
    const canvas = outputCanvasRef.current;
    if (!canvas) return;
    const t = lastRenderTimeRef.current;
    renderOnce(t, scale, true);
    const mime = format === "jpg" ? "image/jpeg" : "image/png";
    const quality = format === "jpg" ? 0.94 : undefined;
    canvas.toBlob(
      (blob) => {
        renderOnce(t, 1, false);
        if (blob) downloadBlob(blob, `glyphforge-${config.mode}-${scale}x.${format}`);
      },
      mime,
      quality,
    );
  };

  const handleExportText = () => {
    const out = computeCurrentTextOutput();
    if (!out) return;
    downloadBlob(new Blob([out.lines.join("\n")], { type: "text/plain;charset=utf-8" }), `ascii-${config.mode}.txt`);
  };

  const handleExportAnsi = () => {
    const out = computeCurrentTextOutput();
    if (!out) return;
    const ansi = toAnsiString(out, true);
    downloadBlob(new Blob([ansi], { type: "text/plain;charset=utf-8" }), `ascii-${config.mode}.ans`);
  };

  const handleExportVideo = async ({
    format,
    fps: targetFps,
    durationSec,
    includeAudio,
    scale,
  }: {
    format: VideoExportFormat;
    fps: number;
    durationSec: number;
    includeAudio: boolean;
    scale: ExportScale;
  }) => {
    const canvas = outputCanvasRef.current;
    if (!canvas) return;

    const vid = sourceVideoElRef.current;
    const wasPlaying = playing;
    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      // Deterministic frame-by-frame export when FFmpeg backend is connected (non-webcam)
      if (backendOk && !media.isWebcam) {
        if (media.kind === "video" && vid) vid.pause();
        setPlaying(false);

        const totalDuration =
          media.kind === "video" && vid && Number.isFinite(vid.duration) && vid.duration > 0
            ? vid.duration
            : durationSec;
        const totalFrames = Math.max(6, Math.min(720, Math.round(totalDuration * targetFps)));

        const fd = new FormData();
        for (let i = 0; i < totalFrames; i++) {
          if (controller.signal.aborted) throw new DOMException("Ekspor dibatalkan", "AbortError");
          const t = i / targetFps;

          if (media.kind === "video" && vid) {
            vid.currentTime = Math.min(Math.max(0, (vid.duration || totalDuration) - 0.01), t);
            await new Promise<void>((res) => {
              const timer = window.setTimeout(res, 300);
              vid.addEventListener(
                "seeked",
                () => {
                  window.clearTimeout(timer);
                  res();
                },
                { once: true },
              );
            });
          }

          renderOnce(t, scale, true);
          const jpgBlob = await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              (b) => (b ? resolve(b) : reject(new Error("Gagal mengambil frame kanvas."))),
              "image/jpeg",
              0.92,
            );
          });
          fd.append("frames", jpgBlob, `frame_${String(i).padStart(5, "0")}.jpg`);

          if (i % 4 === 0 || i === totalFrames - 1) {
            setExportingMsg(`Merender frame ${i + 1}/${totalFrames} (${scale}×)…`);
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        if (controller.signal.aborted) throw new DOMException("Ekspor dibatalkan", "AbortError");
        if (media.kind === "video" && sourceFileRef.current) {
          fd.append("source_video", sourceFileRef.current, sourceFileRef.current.name);
        }
        fd.append("format", format);
        fd.append("fps", String(targetFps));
        fd.append("include_audio", String(includeAudio && media.kind === "video"));

        setExportingMsg(`Menyusun ${format.toUpperCase()}…`);
        const resp = await fetch("/api/export/frames", {
          method: "POST",
          body: fd,
          signal: controller.signal,
        });
        if (!resp.ok) {
          const errText = await resp.text();
          throw new Error(errText || "Ekspor video gagal.");
        }
        const finalBlob = await resp.blob();
        downloadBlob(finalBlob, `glyphforge-${config.mode}.${format}`);
        setExportingMsg(null);
        setExportOpen(false);
        return;
      }

      // Real-time fallback for browser-only / live webcam export
      if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
        setStatusNote("Browser tidak mendukung perekaman kanvas.");
        return;
      }

      setExportingMsg("Merekam video…");
      const stream = canvas.captureStream(targetFps);
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const stopped = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
      });

      if (media.kind === "video" && !media.isWebcam && vid) {
        vid.pause();
        vid.loop = false;
        vid.currentTime = 0;
        await new Promise<void>((res) => {
          vid.onseeked = () => res();
          setTimeout(res, 350);
        });
        setPlaying(true);
        recorder.start(100);
        await vid.play();
        await new Promise<void>((res) => {
          const abortHandler = () => {
            vid.pause();
            res();
          };
          controller.signal.addEventListener("abort", abortHandler, { once: true });
          vid.onended = () => res();
        });
        recorder.stop();
        vid.loop = loop;
      } else {
        setPlaying(true);
        recorder.start(100);
        await new Promise<void>((r) => {
          const timer = window.setTimeout(r, durationSec * 1000);
          controller.signal.addEventListener(
            "abort",
            () => {
              window.clearTimeout(timer);
              r();
            },
            { once: true },
          );
        });
        recorder.stop();
      }

      const webmBlob = await stopped;
      if (controller.signal.aborted) {
        setExportingMsg(null);
        return;
      }

      if (!backendOk) {
        downloadBlob(webmBlob, `glyphforge-${config.mode}.webm`);
        setExportingMsg(null);
        return;
      }

      setExportingMsg(`Menyusun ${format.toUpperCase()}…`);
      const fd = new FormData();
      fd.append("rendered_video", webmBlob, "canvas.webm");
      fd.append("format", format);
      fd.append("fps", String(targetFps));
      fd.append("include_audio", "false");

      const resp = await fetch("/api/export/video", {
        method: "POST",
        body: fd,
        signal: controller.signal,
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(errText || "Ekspor video gagal.");
      }
      const finalBlob = await resp.blob();
      downloadBlob(finalBlob, `glyphforge-${config.mode}.${format}`);
      setExportingMsg(null);
      setExportOpen(false);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setStatusNote((err as Error).message);
      }
      setExportingMsg(null);
    } finally {
      exportAbortRef.current = null;
      renderOnce(lastRenderTimeRef.current, 1, false);
      setPlaying(wasPlaying);
    }
  };

  const hasTextGrid = config.mode !== "dot-matrix" && config.mode !== "beacon";
  const baseCanvasSize = {
    width: outputCanvasRef.current?.width || Math.max(640, gridDims.cols * 9),
    height: outputCanvasRef.current?.height || Math.max(480, gridDims.rows * 9),
  };

  return (
    <div className="studio-shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                <rect x="2" y="2" width="4" height="4" rx="0.5" fill="#ecebe7" />
                <rect x="8" y="2" width="4" height="4" rx="0.5" fill="#ecebe7" fillOpacity="0.45" />
                <rect x="14" y="2" width="4" height="4" rx="0.5" fill="#ecebe7" />
                <rect x="2" y="8" width="4" height="4" rx="0.5" fill="#ecebe7" fillOpacity="0.45" />
                <rect x="8" y="8" width="4" height="4" rx="0.5" fill="#e5a00d" />
                <rect x="14" y="8" width="4" height="4" rx="0.5" fill="#ecebe7" fillOpacity="0.45" />
                <rect x="2" y="14" width="4" height="4" rx="0.5" fill="#ecebe7" />
                <rect x="8" y="14" width="4" height="4" rx="0.5" fill="#ecebe7" fillOpacity="0.45" />
                <rect x="14" y="14" width="4" height="4" rx="0.5" fill="#ecebe7" />
              </svg>
            </div>
            <span className="brand-name">GlyphForge</span>
          </div>

          <span className="v-divider" />

          <div className="source-crumb">
            <span className="source-crumb-name">{media.name}</span>
            <span className="mono-num">
              {media.width}×{media.height}
            </span>
          </div>
        </div>

        <div className="topbar-right">
          {statusNote && (
            <button
              type="button"
              className="status-note text-action"
              title="Klik untuk menutup pesan"
              onClick={() => setStatusNote(null)}
            >
              {statusNote}
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setExportOpen(true)}>
            <Download size={14} strokeWidth={1.75} />
            Ekspor
          </button>
        </div>
      </header>

      <div className="workspace" data-mobile-tab={mobileTab}>
        <div className="mobile-tabs" role="tablist" aria-label="Panel kerja">
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "controls"}
            data-active={mobileTab === "controls"}
            className="mobile-tab-btn"
            onClick={() => setMobileTab("controls")}
          >
            Gaya &amp; Parameter
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTab === "media"}
            data-active={mobileTab === "media"}
            className="mobile-tab-btn"
            onClick={() => setMobileTab("media")}
          >
            Sumber &amp; Preset
          </button>
        </div>

        <MediaSidebar
          media={media}
          config={config}
          activePresetId={activePresetId}
          customPresets={customPresets}
          webcamActive={Boolean(media.isWebcam)}
          loadingMsg={loadingMsg}
          onPickFiles={(f) => void loadFiles(f)}
          onToggleWebcam={() => void handleToggleWebcam()}
          onSwitchTo3dScene={switchTo3dScene}
          onGenerateDemoPhoto={() => {
            triggerStagePulse();
            loadDemoPhoto();
          }}
          onApplyPreset={(preset: StudioPreset) => {
            setActivePresetId(preset.id);
            triggerStagePulse();
            setConfig((prev) => preset.apply(prev));
          }}
          onApplyCustomPreset={(preset: CustomPreset) => {
            setActivePresetId(preset.id);
            triggerStagePulse();
            setConfig(structuredClone(preset.config));
          }}
          onSaveCustomPreset={handleSaveCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onImportPresetsJson={handleImportPresetsJson}
          onExportPresetsJson={handleExportPresetsJson}
        />

        <PreviewStage
          outputCanvasRef={outputCanvasRef}
          compareCanvasRef={compareCanvasRef}
          sourceKind={media.kind}
          isWebcam={Boolean(media.isWebcam)}
          is3dOrbitActive={config.mode === "sdf-3d"}
          splitCompare={splitCompare}
          splitPos={splitPos}
          stagePulse={stagePulse}
          onToggleSplit={() => setSplitCompare((s) => !s)}
          onChangeSplitPos={setSplitPos}
          onOrbitDelta={handleOrbitDelta}
          playing={playing}
          isAnimating={isAnimating}
          loop={loop}
          muted={muted}
          currentTime={currentTime}
          duration={media.durationSec ?? 0}
          fps={fps}
          gridDims={gridDims}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onToggleLoop={() => setLoop((l) => !l)}
          onToggleMute={() => setMuted((m) => !m)}
        />

        <InspectorPanel
          config={config}
          sourceKind={media.kind}
          hasTextGrid={hasTextGrid}
          onChangeMode={changeMode}
          onUpdateCommon={(patch) => {
            setActivePresetId(null);
            setConfig((prev) => ({ ...prev, common: { ...prev.common, ...patch } }));
          }}
          onResetCommon={handleResetCommon}
          onUpdateLineArt={(patch) => {
            setActivePresetId(null);
            setConfig((prev) => ({ ...prev, lineArt: { ...prev.lineArt, ...patch } }));
          }}
          onUpdateTrueColor={(patch) => {
            setActivePresetId(null);
            setConfig((prev) => ({ ...prev, trueColorAnsi: { ...prev.trueColorAnsi, ...patch } }));
          }}
          onUpdateDotMatrix={(patch) => {
            setActivePresetId(null);
            setConfig((prev) => ({ ...prev, dotMatrix: { ...prev.dotMatrix, ...patch } }));
          }}
          onUpdateBeacon={(patch) => {
            setActivePresetId(null);
            setConfig((prev) => ({ ...prev, beacon: { ...prev.beacon, ...patch } }));
          }}
          onUpdateColorGrade={(patch) => {
            setActivePresetId(null);
            setConfig((prev) => ({ ...prev, colorGrade: { ...prev.colorGrade, ...patch } }));
          }}
          onResetColorGrade={handleResetColorGrade}
          onUpdateSdf3d={(patch) => {
            setActivePresetId(null);
            setConfig((prev) => ({ ...prev, sdf3d: { ...prev.sdf3d, ...patch } }));
          }}
          onCopyText={async () => {
            const out = computeCurrentTextOutput();
            if (!out) return;
            await navigator.clipboard.writeText(out.lines.join("\n"));
          }}
          onCopyAnsi={async () => {
            const out = computeCurrentTextOutput();
            if (!out) return;
            await navigator.clipboard.writeText(toAnsiString(out, true));
          }}
        />
      </div>

      <ExportDialog
        open={exportOpen}
        onClose={() => {
          if (!exportingMsg) setExportOpen(false);
        }}
        sourceKind={media.kind}
        isWebcam={Boolean(media.isWebcam)}
        hasTextOutput={hasTextGrid}
        backendOk={backendOk}
        baseCanvasSize={baseCanvasSize}
        exportingMsg={exportingMsg}
        onCancelExport={() => exportAbortRef.current?.abort()}
        onExportImage={handleExportImage}
        onExportText={handleExportText}
        onExportAnsi={handleExportAnsi}
        onExportVideo={handleExportVideo}
      />
    </div>
  );
}
