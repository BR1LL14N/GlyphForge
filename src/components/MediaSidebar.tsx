import { Box, Film, ImagePlus, Upload } from "lucide-react";
import { useRef, useState } from "react";
import type { SdfSceneKind, SourceKind, StudioConfig } from "../engine/types";

export interface MediaInfo {
  kind: SourceKind;
  name: string;
  width: number;
  height: number;
  durationSec?: number;
}

export interface StudioPreset {
  id: string;
  glyph: string;
  label: string;
  desc: string;
  apply: (prev: StudioConfig) => StudioConfig;
}

export const STUDIO_PRESETS: StudioPreset[] = [
  {
    id: "neon-dotmatrix",
    glyph: "●◉",
    label: "LED Dot-Matrix",
    desc: "Bayer 4×4 · Titik LED · Bloom",
    apply: (prev) => ({
      ...prev,
      mode: "dot-matrix",
      common: { ...prev.common, columns: 112, contrast: 1.18, saturation: 1.25, cellAspect: 1.0 },
      dotMatrix: {
        shape: "circle",
        dotScale: 0.86,
        ditherMode: "bayer4",
        ditherStrength: 0.9,
        colorLevels: 8,
        palette: "full",
        bloom: 0.55,
        scanlines: 0.14,
      },
    }),
  },
  {
    id: "retro-ansi",
    glyph: "▓▒",
    label: "Terminal TrueColor",
    desc: "RGB 24-bit · Dense ramp",
    apply: (prev) => ({
      ...prev,
      mode: "truecolor-ansi",
      common: { ...prev.common, columns: 116, contrast: 1.15, saturation: 1.2, cellAspect: 0.52 },
      trueColorAnsi: { ramp: "dense", colorMode: "fg-bg", bgOpacity: 0.25 },
    }),
  },
  {
    id: "classic-bw",
    glyph: "░▒",
    label: "ASCII Hitam Putih",
    desc: "Grayscale B&W kontras tinggi",
    apply: (prev) => ({
      ...prev,
      mode: "truecolor-ansi",
      common: { ...prev.common, columns: 116, contrast: 1.25, saturation: 0, cellAspect: 0.52 },
      trueColorAnsi: { ramp: "dense", colorMode: "mono-bw", bgOpacity: 0 },
    }),
  },
  {
    id: "blueprint-line",
    glyph: "│─",
    label: "Blueprint Line-Art",
    desc: "Sobel kontur garis arsitektur",
    apply: (prev) => ({
      ...prev,
      mode: "line-art",
      common: { ...prev.common, columns: 120, contrast: 1.25, cellAspect: 0.52 },
      lineArt: { edgeThreshold: 0.16, detailFill: 0.06, glyphStyle: "unicode", theme: "blueprint" },
    }),
  },
  {
    id: "donut-relief",
    glyph: "◐◑",
    label: "Shader Relief 3D",
    desc: "Pencahayaan 3D & ramp donut.c",
    apply: (prev) => ({
      ...prev,
      mode: "sdf-3d",
      common: { ...prev.common, columns: 100, contrast: 1.2, cellAspect: 0.52 },
      sdf3d: {
        ...prev.sdf3d,
        scene: prev.sdf3d.scene === "relief" ? "relief" : "torus",
        autoSpin: true,
        reliefDepth: 3.0,
        specular: 0.8,
        ramp: "donut",
      },
    }),
  },
];

const PROCEDURAL_SCENES: ReadonlyArray<{ id: Exclude<SdfSceneKind, "relief">; label: string }> = [
  { id: "torus", label: "Donut 3D" },
  { id: "metaballs", label: "Metaballs" },
  { id: "cube", label: "Kubus 3D" },
  { id: "terrain", label: "Terrain" },
];

export function MediaSidebar({
  media,
  config,
  activePresetId,
  loadingMsg,
  onPickFiles,
  onSwitchTo3dScene,
  onGenerateDemoPhoto,
  onApplyPreset,
}: {
  media: MediaInfo;
  config: StudioConfig;
  activePresetId?: string | null;
  loadingMsg: string | null;
  onPickFiles: (files: FileList | File[]) => void;
  onSwitchTo3dScene: (scene: Exclude<SdfSceneKind, "relief">) => void;
  onGenerateDemoPhoto: () => void;
  onApplyPreset: (preset: StudioPreset) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <aside className="panel panel-left">
      <section className="panel-section">
        <div className="section-header">
          <h2 className="section-title">Sumber media</h2>
          {media.name !== "Sunset Demo" && (
            <button type="button" className="text-action" onClick={onGenerateDemoPhoto}>
              Muat demo
            </button>
          )}
        </div>

        <div
          role="button"
          tabIndex={0}
          data-drag={dragging}
          className="dropzone"
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files?.length) onPickFiles(e.dataTransfer.files);
          }}
        >
          <Upload size={16} strokeWidth={1.5} className="dropzone-icon" />
          <div className="dropzone-title">Pilih atau jatuhkan media</div>
          <div className="dropzone-sub">
            <span>Foto &amp; Video</span>
            <span>·</span>
            <span>
              <kbd>Ctrl</kbd>+<kbd>V</kbd>
            </span>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/*,video/*,.mkv,.avi"
            hidden
            onChange={(e) => {
              if (e.target.files?.length) onPickFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {loadingMsg && (
          <div className="status-inline">
            <span className="status-dot" data-tone="warn" />
            <span>{loadingMsg}</span>
          </div>
        )}

        <div className="media-meta-row">
          <div className="media-meta-main">
            {media.kind === "video" ? (
              <Film size={15} strokeWidth={1.5} color="var(--text-secondary)" />
            ) : media.kind === "photo" ? (
              <ImagePlus size={15} strokeWidth={1.5} color="var(--text-secondary)" />
            ) : (
              <Box size={15} strokeWidth={1.5} color="var(--text-secondary)" />
            )}
            <span className="media-meta-name">{media.name}</span>
          </div>
          <span className="media-meta-dims">
            {media.width}×{media.height}
            {media.durationSec ? ` · ${media.durationSec.toFixed(1)}s` : ""}
          </span>
        </div>
      </section>

      <section className="panel-section">
        <div className="section-header">
          <h2 className="section-title">Objek 3D</h2>
        </div>
        <div className="segmented-2x2">
          {PROCEDURAL_SCENES.map((scene) => {
            const active = config.mode === "sdf-3d" && config.sdf3d.scene === scene.id;
            return (
              <button
                key={scene.id}
                type="button"
                className="seg-btn"
                data-active={active}
                onClick={() => onSwitchTo3dScene(scene.id)}
              >
                <span className="seg-dot" />
                <span>{scene.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="panel-section">
        <div className="section-header">
          <h2 className="section-title">Preset gaya</h2>
        </div>
        <div className="preset-list">
          {STUDIO_PRESETS.map((p) => {
            const active = activePresetId === p.id;
            return (
              <button
                key={p.id}
                type="button"
                className="preset-row"
                data-active={active}
                onClick={() => onApplyPreset(p)}
              >
                <span className="preset-glyph" aria-hidden="true">
                  {p.glyph}
                </span>
                <span>
                  <span className="preset-label">{p.label}</span>
                  <span className="preset-desc">{p.desc}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </aside>
  );
}
