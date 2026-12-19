import { Columns2, Pause, Play, Repeat, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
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
  isWebcam = false,
  is3dOrbitActive = false,
  splitCompare,
  splitPos,
  stagePulse,
  onToggleSplit,
  onChangeSplitPos,
  onOrbitDelta,
  playing,
  isAnimating = true,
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
  isWebcam?: boolean;
  is3dOrbitActive?: boolean;
  splitCompare: boolean;
  splitPos: number;
  stagePulse?: boolean;
  onToggleSplit: () => void;
  onChangeSplitPos: (v: number) => void;
  onOrbitDelta?: (deltaYawDeg: number, deltaPitchDeg: number) => void;
  playing: boolean;
  isAnimating?: boolean;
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
  const frameRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number>(0); // 0 = Fit, 1 = 100%, 2 = 200%
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragMode, setDragMode] = useState<"none" | "orbit" | "pan" | "split">("none");
  const lastPtRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const resetView = () => {
    setZoom(0);
    setPan({ x: 0, y: 0 });
  };

  const handleFramePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    lastPtRef.current = { x: e.clientX, y: e.clientY };

    if (is3dOrbitActive && !e.shiftKey) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragMode("orbit");
      return;
    }

    if (zoom > 0) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragMode("pan");
    }
  };

  const handleFramePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragMode === "orbit" && onOrbitDelta) {
      const dx = e.clientX - lastPtRef.current.x;
      const dy = e.clientY - lastPtRef.current.y;
      lastPtRef.current = { x: e.clientX, y: e.clientY };
      onOrbitDelta(dx * 0.45, dy * 0.45);
    } else if (dragMode === "pan") {
      const dx = e.clientX - lastPtRef.current.x;
      const dy = e.clientY - lastPtRef.current.y;
      lastPtRef.current = { x: e.clientX, y: e.clientY };
      setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
    }
  };

  const handleFramePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragMode === "orbit" || dragMode === "pan") {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDragMode("none");
    }
  };

  const handleSplitPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragMode("split");
  };

  const handleSplitPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragMode !== "split" || !frameRef.current) return;
    e.stopPropagation();
    const rect = frameRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.round(Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100)));
    onChangeSplitPos(pct);
  };

  const handleSplitPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragMode === "split") {
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDragMode("none");
    }
  };

  const frameStyle: CSSProperties =
    zoom > 0
      ? {
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          cursor: is3dOrbitActive ? (dragMode === "orbit" ? "grabbing" : "grab") : dragMode === "pan" ? "grabbing" : "move",
        }
      : {
          cursor: is3dOrbitActive ? (dragMode === "orbit" ? "grabbing" : "grab") : undefined,
        };

  return (
    <main className="stage">
      <div className="stage-toolbar">
        <div className="telemetry-strip">
          <span>
            {isAnimating ? (
              <>
                <span className="telemetry-value">{fps.toFixed(0)}</span> fps
              </>
            ) : (
              <span className="telemetry-value">{showTimeline ? "Jeda" : "Statis"}</span>
            )}
          </span>
          <span className="v-divider" />
          <span>
            <span className="telemetry-value">
              {gridDims.cols}×{gridDims.rows}
            </span>{" "}
            sel
          </span>
          {is3dOrbitActive && (
            <>
              <span className="v-divider" />
              <span className="stage-hint">Seret kanvas untuk putar 3D</span>
            </>
          )}
        </div>

        <div className="stage-actions">
          <div className="zoom-group" role="group" aria-label="Pembesaran kanvas">
            {(
              [
                [0, "Fit"],
                [1, "100%"],
                [2, "200%"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={label}
                type="button"
                className="zoom-btn"
                data-active={zoom === val}
                onClick={() => {
                  setZoom(val);
                  setPan({ x: 0, y: 0 });
                }}
              >
                {label}
              </button>
            ))}
            {(zoom !== 0 || pan.x !== 0 || pan.y !== 0) && (
              <button type="button" className="zoom-btn" title="Reset posisi kanvas" aria-label="Reset zoom" onClick={resetView}>
                <RotateCcw size={12} strokeWidth={1.5} />
              </button>
            )}
          </div>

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
                    style={{ ...progressStyle(splitPos, 5, 95), width: 96 }}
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

      <div
        className="stage-viewport"
        onDoubleClick={() => {
          if (zoom !== 0) resetView();
        }}
      >
        <div
          ref={frameRef}
          className="canvas-frame"
          data-pulse={stagePulse ? "true" : "false"}
          data-zoomed={zoom > 0 ? "true" : "false"}
          style={frameStyle}
          onPointerDown={handleFramePointerDown}
          onPointerMove={handleFramePointerMove}
          onPointerUp={handleFramePointerUp}
          onPointerCancel={handleFramePointerUp}
        >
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
            <div
              role="slider"
              tabIndex={0}
              aria-label="Geser garis pembanding langsung"
              aria-valuemin={5}
              aria-valuemax={95}
              aria-valuenow={splitPos}
              className="split-divider"
              style={{ left: `${splitPos}%` }}
              onPointerDown={handleSplitPointerDown}
              onPointerMove={handleSplitPointerMove}
              onPointerUp={handleSplitPointerUp}
              onPointerCancel={handleSplitPointerUp}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") onChangeSplitPos(Math.max(5, splitPos - 2));
                if (e.key === "ArrowRight") onChangeSplitPos(Math.min(95, splitPos + 2));
              }}
            >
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

          {sourceKind === "video" && !isWebcam && (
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
