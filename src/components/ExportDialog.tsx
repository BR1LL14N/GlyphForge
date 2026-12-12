import { Download, FileCode2, FileText, Image, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { SourceKind } from "../engine/types";

export type VideoExportFormat = "mp4" | "gif";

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
  exportingMsg,
  onCancelExport,
  onExportPng,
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
  exportingMsg: string | null;
  onCancelExport?: () => void;
  onExportPng: () => void;
  onExportText: () => void;
  onExportAnsi: () => void;
  onExportVideo: (opts: { format: VideoExportFormat; fps: number; durationSec: number; includeAudio: boolean }) => Promise<void>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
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
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <h2 className="section-title">Gambar &amp; teks</h2>
          <div style={{ display: "grid", gridTemplateColumns: hasTextOutput ? "1fr 1fr 1fr" : "1fr", gap: 8 }}>
            <button type="button" className="btn" disabled={!!exportingMsg} onClick={onExportPng}>
              <Image size={15} strokeWidth={1.5} />
              Gambar .PNG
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
              <label className="switch-row">
                <span>Sertakan audio asli video</span>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={includeAudio}
                  onChange={(e) => setIncludeAudio(e.target.checked)}
                />
              </label>
            )}

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={!!exportingMsg}
                onClick={() => void onExportVideo({ format: videoFmt, fps: videoFps, durationSec: sdfDuration, includeAudio })}
              >
                <Download size={15} strokeWidth={1.75} />
                {exportingMsg ? exportingMsg : `Simpan ${backendOk ? videoFmt.toUpperCase() : "Video"}`}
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
