import { Columns2, Pause, Play, Repeat, Volume2, VolumeX } from "lucide-react";
import type { CSSProperties, RefObject } from "react";
import type { SourceKind } from "../engine/types";

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function progressStyle(value: number, min: number, max: number): CSSProperties {
  const span = Math.max(1e-6, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
  return { "--slider-progress": `${pct.toFixed(2)}%` } as CSSProperties;
}

export function PreviewStage({
  outputCanvasRef,
  compareCanvasRef,
  sourceKind,
  splitCompare,
  splitPos,
  stagePulse,
  onToggleSplit,
  onChangeSplitPos,
  playing,
  loop,
  muted,
  currentTime,
  duration,
  fps,
  gridDims,
  onTogglePlay,
  onSeek,
  onToggleLoop,
  onToggleMute,
}: {
  outputCanvasRef: RefObject<HTMLCanvasElement | null>;
  compareCanvasRef: RefObject<HTMLCanvasElement | null>;
  sourceKind: SourceKind;
  splitCompare: boolean;
  splitPos: number;
  stagePulse?: boolean;
  onToggleSplit: () => void;
  onChangeSplitPos: (v: number) => void;
  playing: boolean;
  loop: boolean;
  muted: boolean;
  currentTime: number;
  duration: number;
  fps: number;
  gridDims: { cols: number; rows: number };
  onTogglePlay: () => void;
  onSeek: (sec: number) => void;
  onToggleLoop: () => void;
  onToggleMute: () => void;
}) {
  const showTimeline = sourceKind === "video" || sourceKind === "procedural-3d";

  return (
    <main className="stage">
      <div className="stage-toolbar">
        <div className="telemetry-strip">
          <span>
            <span className="telemetry-value">{fps.toFixed(0)}</span> fps
          </span>
          <span className="v-divider" />
          <span>
            <span className="telemetry-value">
              {gridDims.cols}×{gridDims.rows}
            </span>{" "}
            sel
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {sourceKind !== "procedural-3d" && (
            <>
              {splitCompare && (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <input
                    aria-label="Geser pembanding asli vs ASCII"
                    className="range-input"
                    type="range"
                    min={5}
                    max={95}
                    value={splitPos}
                    style={{ ...progressStyle(splitPos, 5, 95), width: 112 }}
                    onChange={(e) => onChangeSplitPos(Number(e.target.value))}
                  />
                  <span className="mono-num" style={{ fontSize: 11, color: "var(--text-secondary)", minWidth: 32, textAlign: "right" }}>
                    {splitPos}%
                  </span>
                </div>
              )}
              <button
                type="button"
                className={`btn btn-sm ${splitCompare ? "btn-accent-active" : ""}`}
                onClick={onToggleSplit}
              >
                <Columns2 size={14} strokeWidth={1.5} />
                Bandingkan
              </button>
            </>
          )}
        </div>
      </div>

      <div className="stage-viewport">
        <div className="canvas-frame" data-pulse={stagePulse ? "true" : "false"}>
          <canvas ref={outputCanvasRef} aria-label="Pratinjau render ASCII Art" />
          <div
            className="split-overlay"
            style={{
              display: splitCompare && sourceKind !== "procedural-3d" ? "block" : "none",
              clipPath: `inset(0 ${100 - splitPos}% 0 0)`,
            }}
          >
            <canvas ref={compareCanvasRef} aria-hidden="true" />
          </div>
          {splitCompare && sourceKind !== "procedural-3d" && (
            <div className="split-divider" style={{ left: `${splitPos}%` }}>
              <span className="split-tag">ASLI | ASCII</span>
            </div>
          )}
        </div>
      </div>

      {showTimeline && (
        <div className="stage-controls">
          <button type="button" className="btn btn-sm" onClick={onTogglePlay}>
            {playing ? <Pause size={14} strokeWidth={1.5} /> : <Play size={14} strokeWidth={1.5} />}
            {playing ? "Jeda" : "Putar"}
          </button>

          {sourceKind === "video" && (
            <>
              <span className="mono-num" style={{ fontSize: 11.5, color: "var(--text-secondary)", minWidth: 88 }}>
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
              <input
                aria-label="Timeline video"
                className="range-input"
                type="range"
                min={0}
                max={Math.max(0.1, duration)}
                step={0.05}
                value={currentTime}
                style={{ ...progressStyle(currentTime, 0, Math.max(0.1, duration)), flex: 1 }}
                onChange={(e) => onSeek(Number(e.target.value))}
              />
              <button
                type="button"
                className={`btn btn-sm btn-icon ${loop ? "btn-accent-active" : ""}`}
                title="Ulangi terus"
                aria-label="Ulangi video"
                onClick={onToggleLoop}
              >
                <Repeat size={14} strokeWidth={1.5} />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-icon"
                title={muted ? "Suara mati" : "Suara aktif"}
                aria-label={muted ? "Aktifkan suara" : "Matikan suara"}
                onClick={onToggleMute}
              >
                {muted ? <VolumeX size={14} strokeWidth={1.5} /> : <Volume2 size={14} strokeWidth={1.5} />}
              </button>
            </>
          )}
        </div>
      )}
    </main>
  );
}
