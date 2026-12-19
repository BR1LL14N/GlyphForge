import { Download, FileCode2, FileImage, FileText, Image, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { SourceKind } from "../engine/types";

export type VideoExportFormat = "mp4" | "gif";
export type ExportScale = 1 | 2;

function progressStyle(value: number, min: number, max: number): CSSProperties {
  const span = Math.max(1e-6, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
  return { "--slider-progress": `${pct.toFixed(2)}%` } as CSSProperties;
}

export function ExportDialog({
  open,
  onClose,
  sourceKind,
  isWebcam = false,
  hasTextOutput,
  backendOk,
  baseCanvasSize,
  exportingMsg,
  onCancelExport,
  onExportImage,
  onExportText,
  onExportAnsi,
  onExportVideo,
}: {
  open: boolean;
  onClose: () => void;
  sourceKind: SourceKind;
  isWebcam?: boolean;
  hasTextOutput: boolean;
  backendOk: boolean;
  baseCanvasSize: { width: number; height: number };
  exportingMsg: string | null;
  onCancelExport?: () => void;
  onExportImage: (format: "png" | "jpg", scale: ExportScale) => void;
  onExportText: () => void;
  onExportAnsi: () => void;
  onExportVideo: (opts: {
    format: VideoExportFormat;
    fps: number;
    durationSec: number;
    includeAudio: boolean;
    scale: ExportScale;
  }) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [scale, setScale] = useState<ExportScale>(1);
  const [videoFmt, setVideoFmt] = useState<VideoExportFormat>("mp4");
  const [videoFps, setVideoFps] = useState(24);
  const [sdfDuration, setSdfDuration] = useState(5);
  const [includeAudio, setIncludeAudio] = useState(true);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  // Progressive fallback for browsers lacking native `closedby` attribute support per Modern Web Guidance
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || "closedBy" in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const outside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = outside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && outside(e)) dlg.close();
    };
    dlg.addEventListener("pointerdown", onDown);
    dlg.addEventListener("pointerup", onUp);
    return () => {
      dlg.removeEventListener("pointerdown", onDown);
      dlg.removeEventListener("pointerup", onUp);
    };
  }, []);

  const canExportMotion = sourceKind === "video" || sourceKind === "procedural-3d";
  const rawW = Math.max(1, baseCanvasSize.width) * scale;
  const rawH = Math.max(1, baseCanvasSize.height) * scale;
  const capRatio = Math.max(rawW, rawH) > 3840 ? 3840 / Math.max(rawW, rawH) : 1;
  const estW = Math.round(rawW * capRatio);
  const estH = Math.round(rawH * capRatio);

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: "any" } as Record<string, string>)}
      aria-labelledby="export-dialog-title"
      className="export-dialog"
      onClose={() => {
        if (dialogRef.current) dialogRef.current.returnValue = "";
        onClose();
      }}
    >
      <div className="dialog-header">
        <h1 id="export-dialog-title" className="dialog-title">
          Ekspor karya
        </h1>
        <button type="button" className="btn btn-sm btn-icon" aria-label="Tutup dialog ekspor" onClick={onClose}>
          <X size={15} strokeWidth={1.5} />
        </button>
      </div>

      <div className="dialog-body">
        <div className="export-scale-bar">
          <div className="section-header">
            <h2 className="section-title">Resolusi output</h2>
            <span className="field-val mono-num">
              {estW} × {estH} px
            </span>
          </div>
          <div className="export-seg-group" role="group" aria-label="Skala resolusi ekspor">
            <button
              type="button"
              className="export-seg-btn"
              data-active={scale === 1}
              disabled={!!exportingMsg}
              onClick={() => setScale(1)}
            >
              1× Standar
            </button>
            <button
              type="button"
              className="export-seg-btn"
              data-active={scale === 2}
              disabled={!!exportingMsg}
              onClick={() => setScale(2)}
            >
              2× HD / 4K
            </button>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h2 className="section-title">Gambar &amp; teks</h2>
          <div className="export-btn-grid" data-cols={hasTextOutput ? "2" : "2"}>
            <button type="button" className="btn" disabled={!!exportingMsg} onClick={() => onExportImage("png", scale)}>
              <Image size={15} strokeWidth={1.5} />
              Gambar .PNG
            </button>
            <button type="button" className="btn" disabled={!!exportingMsg} onClick={() => onExportImage("jpg", scale)}>
              <FileImage size={15} strokeWidth={1.5} />
              Gambar .JPG
            </button>
            {hasTextOutput && (
              <>
                <button type="button" className="btn" disabled={!!exportingMsg} onClick={onExportText}>
                  <FileText size={15} strokeWidth={1.5} />
                  Teks .TXT
                </button>
                <button type="button" className="btn" disabled={!!exportingMsg} onClick={onExportAnsi}>
                  <FileCode2 size={15} strokeWidth={1.5} />
                  ANSI .ANS
                </button>
              </>
            )}
          </div>
        </div>

        {canExportMotion && (
          <div className="dialog-subblock">
            <div className="section-header">
              <h2 className="section-title">Video atau animasi</h2>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <label className="field-row">
                <span className="field-head">Format</span>
                <select className="ctrl-select" value={videoFmt} onChange={(e) => setVideoFmt(e.target.value as VideoExportFormat)}>
                  <option value="mp4">MP4 (H.264)</option>
                  <option value="gif">GIF Animasi</option>
                </select>
              </label>

              <label className="field-row">
                <span className="field-head">FPS output</span>
                <select className="ctrl-select" value={videoFps} onChange={(e) => setVideoFps(Number(e.target.value))}>
                  <option value={15}>15 fps</option>
                  <option value={24}>24 fps</option>
                  <option value={30}>30 fps</option>
                </select>
              </label>
            </div>

            {(sourceKind === "procedural-3d" || isWebcam) && (
              <label className="field-row">
                <span className="field-head">
                  <span>Durasi rekam</span>
                  <span className="field-val">{sdfDuration} dtk</span>
                </span>
                <input
                  className="range-input"
                  type="range"
                  min={2}
                  max={15}
                  step={1}
                  value={sdfDuration}
                  style={progressStyle(sdfDuration, 2, 15)}
                  onChange={(e) => setSdfDuration(Number(e.target.value))}
                />
              </label>
            )}

            {sourceKind === "video" && !isWebcam && videoFmt === "mp4" && backendOk && (
              <div className="field-row">
                <span className="field-head">Audio video</span>
                <div className="export-seg-group" role="group" aria-label="Pengaturan audio video">
                  <button
                    type="button"
                    className="export-seg-btn"
                    data-active={includeAudio}
                    disabled={!!exportingMsg}
                    onClick={() => setIncludeAudio(true)}
                  >
                    <Volume2 size={13} strokeWidth={1.6} />
                    Dengan audio
                  </button>
                  <button
                    type="button"
                    className="export-seg-btn"
                    data-active={!includeAudio}
                    disabled={!!exportingMsg}
                    onClick={() => setIncludeAudio(false)}
                  >
                    <VolumeX size={13} strokeWidth={1.6} />
                    Tanpa audio
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={!!exportingMsg}
                onClick={() =>
                  void onExportVideo({
                    format: videoFmt,
                    fps: videoFps,
                    durationSec: sdfDuration,
                    includeAudio,
                    scale,
                  })
                }
              >
                <Download size={15} strokeWidth={1.75} />
                {exportingMsg ? exportingMsg : `Simpan ${backendOk ? videoFmt.toUpperCase() : "Video"} (${scale}×)`}
              </button>
              {exportingMsg && onCancelExport && (
                <button type="button" className="btn" onClick={onCancelExport}>
                  Batalkan
                </button>
              )}
            </div>
          </div>
        )}

        {exportingMsg && (
          <div className="status-inline">
            <span className="status-dot" data-tone="warn" />
            <span>{exportingMsg}</span>
          </div>
        )}
      </div>
    </dialog>
  );
}
