import { Bookmark, Box, Camera, Film, FolderDown, FolderUp, ImagePlus, Plus, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import type { CustomPreset } from "../engine/storage";
import {
  DEFAULT_BEACON,
  DEFAULT_COLOR_GRADE,
  type SdfSceneKind,
  type SourceKind,
  type StudioConfig,
} from "../engine/types";

export interface MediaInfo {
  kind: SourceKind;
  name: string;
  width: number;
  height: number;
  durationSec?: number;
  isWebcam?: boolean;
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
    id: "beacon-cyan",
    glyph: "✦◈",
    label: "Beacon Cyan Trail",
    desc: "Sel berpendar · Ekor cahaya · Bloom",
    apply: (prev) => ({
      ...prev,
      mode: "beacon",
      common: { ...prev.common, columns: 108, contrast: 1.25, brightness: 0, saturation: 1.15, invert: false, cellAspect: 1.0 },
      beacon: {
        ...DEFAULT_BEACON,
        backdropMode: "blurred-image",
        backdropSoftness: 8,
        backdropOpacity: 0.4,
        spacing: 0.12,
        coverage: 0.76,
        tail: 0.74,
        glow: 0.62,
        glowRadius: 0.9,
        glowFade: 0.22,
        directionDeg: 0,
        autoDirection: false,
        colorSource: "source",
      },
      colorGrade: {
        ...DEFAULT_COLOR_GRADE,
        tintHex: "#00E5FF",
        tintOpacity: 0.35,
        tintBlend: "overlay",
      },
    }),
  },
  {
    id: "beacon-matrix",
    glyph: "✦▓",
    label: "Beacon Matrix Green",
    desc: "Beacon putih · Tint hijau neon",
    apply: (prev) => ({
      ...prev,
      mode: "beacon",
      common: { ...prev.common, columns: 112, contrast: 1.3, brightness: 0, saturation: 1.0, invert: false, cellAspect: 1.0 },
      beacon: {
        ...DEFAULT_BEACON,
        backdropMode: "solid",
        backdropSoftness: 0,
        backdropOpacity: 0,
        spacing: 0.1,
        coverage: 0.74,
        tail: 0.78,
        glow: 0.68,
        glowRadius: 0.95,
        glowFade: 0.2,
        directionDeg: 0,
        autoDirection: false,
        colorSource: "white",
      },
      colorGrade: {
        ...DEFAULT_COLOR_GRADE,
        tintHex: "#34C759",
        tintOpacity: 0.72,
        tintBlend: "overlay",
      },
    }),
  },
  {
    id: "neon-dotmatrix",
    glyph: "●◉",
    label: "LED Dot-Matrix",
    desc: "Bayer 4×4 · Titik LED · Bloom",
    apply: (prev) => ({
      ...prev,
      mode: "dot-matrix",
      common: { ...prev.common, columns: 112, contrast: 1.18, saturation: 1.25, invert: false, cellAspect: 1.0 },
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
      colorGrade: { ...DEFAULT_COLOR_GRADE },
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
      common: { ...prev.common, columns: 116, contrast: 1.15, saturation: 1.2, invert: false, cellAspect: 0.52 },
      trueColorAnsi: { ramp: "dense", colorMode: "fg-bg", bgOpacity: 0.25 },
      colorGrade: { ...DEFAULT_COLOR_GRADE },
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
      common: { ...prev.common, columns: 116, contrast: 1.25, saturation: 0, invert: false, cellAspect: 0.52 },
      trueColorAnsi: { ramp: "dense", colorMode: "mono-bw", bgOpacity: 0 },
      colorGrade: { ...DEFAULT_COLOR_GRADE },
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
      common: { ...prev.common, columns: 120, contrast: 1.25, invert: false, cellAspect: 0.52 },
      lineArt: { edgeThreshold: 0.16, detailFill: 0.06, glyphStyle: "unicode", theme: "blueprint" },
      colorGrade: { ...DEFAULT_COLOR_GRADE },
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
      common: { ...prev.common, columns: 100, contrast: 1.2, invert: false, cellAspect: 0.52 },
      sdf3d: {
        ...prev.sdf3d,
        scene: prev.sdf3d.scene === "relief" ? "relief" : "torus",
        autoSpin: true,
        reliefDepth: 3.0,
        specular: 0.8,
        ramp: "donut",
      },
      colorGrade: { ...DEFAULT_COLOR_GRADE },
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
  customPresets,
  webcamActive,
  loadingMsg,
  onPickFiles,
  onToggleWebcam,
  onSwitchTo3dScene,
  onGenerateDemoPhoto,
  onApplyPreset,
  onApplyCustomPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onImportPresetsJson,
  onExportPresetsJson,
}: {
  media: MediaInfo;
  config: StudioConfig;
  activePresetId?: string | null;
  customPresets: CustomPreset[];
  webcamActive: boolean;
  loadingMsg: string | null;
  onPickFiles: (files: FileList | File[]) => void;
  onToggleWebcam: () => void;
  onSwitchTo3dScene: (scene: Exclude<SdfSceneKind, "relief">) => void;
  onGenerateDemoPhoto: () => void;
  onApplyPreset: (preset: StudioPreset) => void;
  onApplyCustomPreset: (preset: CustomPreset) => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (id: string) => void;
  onImportPresetsJson: (jsonText: string) => void;
  onExportPresetsJson: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const importJsonRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [savingPreset, setSavingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState("");

  const submitPreset = () => {
    const trimmed = newPresetName.trim();
    if (!trimmed) return;
    onSaveCustomPreset(trimmed);
    setNewPresetName("");
    setSavingPreset(false);
  };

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

        <button
          type="button"
          className={`btn btn-sm ${webcamActive ? "btn-accent-active" : ""}`}
          onClick={onToggleWebcam}
        >
          <Camera size={14} strokeWidth={1.5} />
          {webcamActive ? "Hentikan Kamera" : "Buka Kamera Live"}
        </button>

        {loadingMsg && (
          <div className="status-inline">
            <span className="status-dot" data-tone="warn" />
            <span>{loadingMsg}</span>
          </div>
        )}

        <div className="media-meta-row">
          <div className="media-meta-main">
            {media.isWebcam ? (
              <Camera size={15} strokeWidth={1.5} color="var(--accent)" />
            ) : media.kind === "video" ? (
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
            {media.durationSec && !media.isWebcam ? ` · ${media.durationSec.toFixed(1)}s` : ""}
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
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <button
              type="button"
              className="text-action"
              title="Simpan pengaturan saat ini sebagai preset"
              aria-label="Simpan preset kustom"
              onClick={() => setSavingPreset((s) => !s)}
            >
              <Plus size={13} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              className="text-action"
              title="Impor preset JSON"
              aria-label="Impor preset JSON"
              onClick={() => importJsonRef.current?.click()}
            >
              <FolderUp size={13} strokeWidth={1.5} />
            </button>
            <button
              type="button"
              className="text-action"
              title="Ekspor pengaturan sebagai JSON"
              aria-label="Ekspor preset JSON"
              onClick={onExportPresetsJson}
            >
              <FolderDown size={13} strokeWidth={1.5} />
            </button>
            <input
              ref={importJsonRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void f.text().then(onImportPresetsJson);
                e.target.value = "";
              }}
            />
          </div>
        </div>

        {savingPreset && (
          <div className="preset-save-row">
            <input
              type="text"
              className="ctrl-input"
              placeholder="Nama preset…"
              value={newPresetName}
              maxLength={40}
              onChange={(e) => setNewPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitPreset();
                if (e.key === "Escape") setSavingPreset(false);
              }}
            />
            <button type="button" className="btn btn-sm btn-primary" onClick={submitPreset}>
              Simpan
            </button>
          </div>
        )}

        <div className="preset-list">
          {customPresets.map((cp) => {
            const active = activePresetId === cp.id;
            return (
              <div key={cp.id} className="preset-item-wrap">
                <button
                  type="button"
                  className="preset-row"
                  data-active={active}
                  onClick={() => onApplyCustomPreset(cp)}
                >
                  <span className="preset-glyph" aria-hidden="true">
                    <Bookmark size={12} strokeWidth={1.5} />
                  </span>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span className="preset-label">{cp.name}</span>
                    <span className="preset-desc">Preset tersimpan · {cp.config.mode}</span>
                  </span>
                </button>
                <button
                  type="button"
                  className="preset-del-btn"
                  title="Hapus preset"
                  aria-label={`Hapus preset ${cp.name}`}
                  onClick={() => onDeleteCustomPreset(cp.id)}
                >
                  <Trash2 size={12} strokeWidth={1.5} />
                </button>
              </div>
            );
          })}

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
