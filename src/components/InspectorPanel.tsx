import { Check, Copy } from "lucide-react";
import { useState, type CSSProperties } from "react";
import type {
  CharacterRampKey,
  DotShape,
  LineArtSettings,
  PalettePreset,
  RenderMode,
  SdfSceneKind,
  SourceKind,
  StudioConfig,
  TrueColorAnsiSettings,
} from "../engine/types";

const MODE_OPTIONS: ReadonlyArray<{
  id: RenderMode;
  title: string;
  sub: string;
  specimen: string;
}> = [
  { id: "line-art", title: "Line-Art", sub: "Kontur tepi | - / \\", specimen: "│─╱" },
  { id: "truecolor-ansi", title: "TrueColor", sub: "Teks RGB 24-bit", specimen: "▀▄█" },
  { id: "dot-matrix", title: "Dot-Matrix", sub: "Bayer + Bloom", specimen: "●◉○" },
  { id: "sdf-3d", title: "3D Shader", sub: "Relief & Objek 3D", specimen: "◐◓◑" },
];

function SliderRow({
  label,
  value,
  display,
  min,
  max,
  step,
  defaultValue,
  onChange,
}: {
  label: string;
  value: number;
  display?: string;
  min: number;
  max: number;
  step: number;
  defaultValue?: number;
  onChange: (v: number) => void;
}) {
  const span = Math.max(1e-6, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));
  const style = { "--slider-progress": `${pct.toFixed(2)}%` } as CSSProperties;

  return (
    <label
      className="field-row"
      title={defaultValue !== undefined ? "Klik ganda untuk mengembalikan nilai default" : undefined}
      onDoubleClick={() => {
        if (defaultValue !== undefined) onChange(defaultValue);
      }}
    >
      <span className="field-head">
        <span>{label}</span>
        <span className="field-val">{display ?? value}</span>
      </span>
      <input
        className="range-input"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={style}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function InspectorPanel({
  config,
  sourceKind,
  hasTextGrid,
  onChangeMode,
  onUpdateCommon,
  onResetCommon,
  onUpdateLineArt,
  onUpdateTrueColor,
  onUpdateDotMatrix,
  onUpdateSdf3d,
  onCopyText,
  onCopyAnsi,
}: {
  config: StudioConfig;
  sourceKind: SourceKind;
  hasTextGrid: boolean;
  onChangeMode: (mode: RenderMode) => void;
  onUpdateCommon: (patch: Partial<StudioConfig["common"]>) => void;
  onResetCommon: () => void;
  onUpdateLineArt: (patch: Partial<LineArtSettings>) => void;
  onUpdateTrueColor: (patch: Partial<TrueColorAnsiSettings>) => void;
  onUpdateDotMatrix: (patch: Partial<StudioConfig["dotMatrix"]>) => void;
  onUpdateSdf3d: (patch: Partial<StudioConfig["sdf3d"]>) => void;
  onCopyText: () => Promise<void>;
  onCopyAnsi: () => Promise<void>;
}) {
  const [copiedKind, setCopiedKind] = useState<"txt" | "ansi" | null>(null);

  const handleCopy = async (kind: "txt" | "ansi") => {
    if (kind === "txt") await onCopyText();
    else await onCopyAnsi();
    setCopiedKind(kind);
    setTimeout(() => setCopiedKind(null), 1600);
  };

  const defaultAspect = config.mode === "dot-matrix" ? 1.0 : 0.52;

  return (
    <aside className="panel panel-right">
      <section className="panel-section">
        <div className="section-header">
          <h2 className="section-title">Gaya visual</h2>
        </div>
        <div className="mode-grid">
          {MODE_OPTIONS.map((m) => (
            <label key={m.id} className="mode-option">
              <input
                type="radio"
                name="ascii-mode"
                checked={config.mode === m.id}
                onChange={() => onChangeMode(m.id)}
              />
              <span className="mode-head">
                <span className="mode-title">{m.title}</span>
                <span className="mode-specimen" aria-hidden="true">
                  {m.specimen}
                </span>
              </span>
              <span className="mode-sub">{m.sub}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="panel-section">
        <div className="section-header">
          <h2 className="section-title">Kanvas &amp; warna</h2>
          <button type="button" className="text-action" onClick={onResetCommon}>
            Reset
          </button>
        </div>

        <SliderRow label="Lebar grid (kolom)" value={config.common.columns} min={32} max={220} step={4} defaultValue={112} onChange={(columns) => onUpdateCommon({ columns })} />
        <SliderRow label="Ukuran sel (px)" value={config.common.fontSizePx} min={6} max={22} step={1} defaultValue={12} onChange={(fontSizePx) => onUpdateCommon({ fontSizePx })} />
        <SliderRow label="Kontras" value={config.common.contrast} display={config.common.contrast.toFixed(2)} min={0.3} max={2.4} step={0.05} defaultValue={1.15} onChange={(contrast) => onUpdateCommon({ contrast })} />
        <SliderRow label="Kecerahan" value={config.common.brightness} display={config.common.brightness.toFixed(2)} min={-0.45} max={0.45} step={0.02} defaultValue={0} onChange={(brightness) => onUpdateCommon({ brightness })} />
        <SliderRow label="Saturasi" value={config.common.saturation} display={config.common.saturation.toFixed(2)} min={0} max={2.5} step={0.05} defaultValue={1.15} onChange={(saturation) => onUpdateCommon({ saturation })} />
        <SliderRow label="Rasio aspek sel" value={config.common.cellAspect} display={config.common.cellAspect.toFixed(2)} min={0.4} max={1.2} step={0.02} defaultValue={defaultAspect} onChange={(cellAspect) => onUpdateCommon({ cellAspect })} />

        <label className="switch-row">
          <span>Balik kecerahan (invert)</span>
          <input
            type="checkbox"
            className="switch-input"
            checked={config.common.invert}
            onChange={(e) => onUpdateCommon({ invert: e.target.checked })}
          />
        </label>
      </section>

      {config.mode === "line-art" && (
        <section key="line-art" className="panel-section mode-section-animate">
          <div className="section-header">
            <h2 className="section-title">Pengaturan Line-Art</h2>
          </div>
          <SliderRow label="Sensitivitas tepi (Sobel)" value={config.lineArt.edgeThreshold} display={config.lineArt.edgeThreshold.toFixed(2)} min={0.04} max={0.65} step={0.02} defaultValue={0.18} onChange={(edgeThreshold) => onUpdateLineArt({ edgeThreshold })} />
          <SliderRow label="Isian shading halus" value={config.lineArt.detailFill} display={config.lineArt.detailFill.toFixed(2)} min={0} max={0.4} step={0.02} defaultValue={0.08} onChange={(detailFill) => onUpdateLineArt({ detailFill })} />
          <label className="field-row">
            <span className="field-head">Gaya karakter garis</span>
            <select className="ctrl-select" value={config.lineArt.glyphStyle} onChange={(e) => onUpdateLineArt({ glyphStyle: e.target.value as LineArtSettings["glyphStyle"] })}>
              <option value="ascii">ASCII Murni (| - / \ +)</option>
              <option value="unicode">Box-Drawing Unicode (│ ─ ╱ ╲ ┼)</option>
            </select>
          </label>
          <label className="field-row">
            <span className="field-head">Tema warna</span>
            <select className="ctrl-select" value={config.lineArt.theme} onChange={(e) => onUpdateLineArt({ theme: e.target.value as LineArtSettings["theme"] })}>
              <option value="terminal-dark">Terminal Matrix (Hijau)</option>
              <option value="mono-bw">Hitam Putih (Garis Putih)</option>
              <option value="color-edge">Garis Berwarna Asli</option>
              <option value="blueprint">Blueprint Arsitektur</option>
              <option value="ink-paper">Tinta di Kertas (Terang)</option>
            </select>
          </label>
        </section>
      )}

      {config.mode === "truecolor-ansi" && (
        <section key="truecolor-ansi" className="panel-section mode-section-animate">
          <div className="section-header">
            <h2 className="section-title">Pengaturan TrueColor</h2>
          </div>
          <label className="field-row">
            <span className="field-head">Karakter teks</span>
            <select className="ctrl-select" value={config.trueColorAnsi.ramp} onChange={(e) => onUpdateTrueColor({ ramp: e.target.value as CharacterRampKey })}>
              <option value="dense">Dense (70 karakter detail tinggi)</option>
              <option value="standard">Standard (.:-=+*#%@)</option>
              <option value="minimal">Minimal (.:+*#)</option>
              <option value="blocks">Unicode Blocks ( ░▒▓█)</option>
            </select>
          </label>
          <label className="field-row">
            <span className="field-head">Mode warna ANSI</span>
            <select className="ctrl-select" value={config.trueColorAnsi.colorMode} onChange={(e) => onUpdateTrueColor({ colorMode: e.target.value as TrueColorAnsiSettings["colorMode"] })}>
              <option value="fg-bg">24-bit FG + Background Tint</option>
              <option value="fg">24-bit Foreground Saja</option>
              <option value="mono-bw">Hitam Putih (B&amp;W)</option>
              <option value="mono-green">CRT Fosfor Hijau</option>
              <option value="mono-amber">CRT Amber Retro</option>
            </select>
          </label>
          {config.trueColorAnsi.colorMode === "fg-bg" && (
            <SliderRow label="Opasitas latar sel" value={config.trueColorAnsi.bgOpacity} display={config.trueColorAnsi.bgOpacity.toFixed(2)} min={0} max={0.9} step={0.05} defaultValue={0.25} onChange={(bgOpacity) => onUpdateTrueColor({ bgOpacity })} />
          )}
        </section>
      )}

      {config.mode === "dot-matrix" && (
        <section key="dot-matrix" className="panel-section mode-section-animate">
          <div className="section-header">
            <h2 className="section-title">Pengaturan Dot-Matrix</h2>
          </div>
          <label className="field-row">
            <span className="field-head">Bentuk piksel</span>
            <select className="ctrl-select" value={config.dotMatrix.shape} onChange={(e) => onUpdateDotMatrix({ shape: e.target.value as DotShape })}>
              <option value="circle">Lingkaran LED (Dot-Matrix)</option>
              <option value="rounded">Kotak Membulat (Rounded Tile)</option>
              <option value="square">Piksel Tajam (Crisp Pixel)</option>
            </select>
          </label>
          <label className="field-row">
            <span className="field-head">Palet warna</span>
            <select className="ctrl-select" value={config.dotMatrix.palette} onChange={(e) => onUpdateDotMatrix({ palette: e.target.value as PalettePreset })}>
              <option value="full">Full RGB Terkuantisasi</option>
              <option value="mono-bw">Hitam Putih (Halftone B&amp;W)</option>
              <option value="retro16">Retro 16-Color</option>
              <option value="cyberpunk">Neon Cyberpunk</option>
              <option value="amber-crt">Amber CRT</option>
              <option value="gameboy">GameBoy Klasik</option>
            </select>
          </label>
          <label className="field-row">
            <span className="field-head">Pola dithering</span>
            <select className="ctrl-select" value={config.dotMatrix.ditherMode} onChange={(e) => onUpdateDotMatrix({ ditherMode: e.target.value as StudioConfig["dotMatrix"]["ditherMode"] })}>
              <option value="bayer4">Bayer 4×4 Matrix</option>
              <option value="bayer8">Bayer 8×8 Matrix (Halus)</option>
              <option value="none">Tanpa Dithering</option>
            </select>
          </label>
          <SliderRow label="Kekuatan dither" value={config.dotMatrix.ditherStrength} display={config.dotMatrix.ditherStrength.toFixed(2)} min={0} max={1.5} step={0.05} defaultValue={0.85} onChange={(ditherStrength) => onUpdateDotMatrix({ ditherStrength })} />
          {config.dotMatrix.palette === "full" && (
            <SliderRow label="Level warna / kanal" value={config.dotMatrix.colorLevels} min={2} max={24} step={1} defaultValue={8} onChange={(colorLevels) => onUpdateDotMatrix({ colorLevels })} />
          )}
          <SliderRow label="Ukuran dot" value={config.dotMatrix.dotScale} display={config.dotMatrix.dotScale.toFixed(2)} min={0.45} max={1.0} step={0.02} defaultValue={0.86} onChange={(dotScale) => onUpdateDotMatrix({ dotScale })} />
          <SliderRow label="Efek glow / bloom" value={config.dotMatrix.bloom} display={config.dotMatrix.bloom.toFixed(2)} min={0} max={1.4} step={0.05} defaultValue={0.45} onChange={(bloom) => onUpdateDotMatrix({ bloom })} />
          <SliderRow label="Garis scanline" value={config.dotMatrix.scanlines} display={config.dotMatrix.scanlines.toFixed(2)} min={0} max={0.5} step={0.02} defaultValue={0.12} onChange={(scanlines) => onUpdateDotMatrix({ scanlines })} />
        </section>
      )}

      {config.mode === "sdf-3d" && (
        <section key="sdf-3d" className="panel-section mode-section-animate">
          <div className="section-header">
            <h2 className="section-title">Pengaturan 3D</h2>
          </div>
          <label className="field-row">
            <span className="field-head">Adegan 3D</span>
            <select className="ctrl-select" value={config.sdf3d.scene} onChange={(e) => onUpdateSdf3d({ scene: e.target.value as SdfSceneKind })}>
              {sourceKind !== "procedural-3d" && <option value="relief">Relief 3D dari Foto / Video</option>}
              <option value="torus">Donut 3D (donut.c klasik)</option>
              <option value="metaballs">Morphing Metaballs 3D</option>
              <option value="cube">Kubus Berputar 3D</option>
              <option value="terrain">Gelombang Terrain 3D</option>
            </select>
          </label>
          <label className="switch-row">
            <span>Putar &amp; animasi cahaya otomatis</span>
            <input
              type="checkbox"
              className="switch-input"
              checked={config.sdf3d.autoSpin}
              onChange={(e) => onUpdateSdf3d({ autoSpin: e.target.checked })}
            />
          </label>
          {config.sdf3d.scene === "relief" && (
            <>
              <SliderRow label="Kedalaman relief 3D" value={config.sdf3d.reliefDepth} display={config.sdf3d.reliefDepth.toFixed(1)} min={0.5} max={6.0} step={0.1} defaultValue={2.6} onChange={(reliefDepth) => onUpdateSdf3d({ reliefDepth })} />
              <label className="switch-row">
                <span>Gunakan warna media asli</span>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={config.sdf3d.useSourceColor}
                  onChange={(e) => onUpdateSdf3d({ useSourceColor: e.target.checked })}
                />
              </label>
            </>
          )}
          <SliderRow label="Rotasi yaw (°)" value={config.sdf3d.yawDeg} min={-180} max={180} step={2} defaultValue={18} onChange={(yawDeg) => onUpdateSdf3d({ yawDeg })} />
          <SliderRow label="Rotasi pitch (°)" value={config.sdf3d.pitchDeg} min={-85} max={85} step={2} defaultValue={22} onChange={(pitchDeg) => onUpdateSdf3d({ pitchDeg })} />
          <SliderRow label="Sudut cahaya (°)" value={config.sdf3d.lightAzimuthDeg} min={-180} max={180} step={4} defaultValue={38} onChange={(lightAzimuthDeg) => onUpdateSdf3d({ lightAzimuthDeg })} />
          <SliderRow label="Kilau specular" value={config.sdf3d.specular} display={config.sdf3d.specular.toFixed(2)} min={0} max={1.5} step={0.05} defaultValue={0.65} onChange={(specular) => onUpdateSdf3d({ specular })} />
        </section>
      )}

      {hasTextGrid && (
        <div className="panel-footer" style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => void handleCopy("txt")}>
            {copiedKind === "txt" ? <Check size={14} strokeWidth={1.5} className="icon-pop" color="var(--status-ok)" /> : <Copy size={14} strokeWidth={1.5} />}
            {copiedKind === "txt" ? "Tersalin" : "Salin TXT"}
          </button>
          <button type="button" className="btn btn-sm" style={{ flex: 1 }} onClick={() => void handleCopy("ansi")}>
            {copiedKind === "ansi" ? <Check size={14} strokeWidth={1.5} className="icon-pop" color="var(--status-ok)" /> : <Copy size={14} strokeWidth={1.5} />}
            {copiedKind === "ansi" ? "Tersalin" : "Salin ANSI"}
          </button>
        </div>
      )}
    </aside>
  );
}
