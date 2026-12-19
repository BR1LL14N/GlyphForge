import { Check, Copy, Palette, SlidersHorizontal } from "lucide-react";
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { isColorGradeActive } from "../engine/colorGrade";
import type {
  BeaconBackdropMode,
  BeaconColorSource,
  BeaconSettings,
  CharacterRampKey,
  ColorFilterPreset,
  ColorGradeSettings,
  DotShape,
  GradientMapPreset,
  LineArtSettings,
  PalettePreset,
  RenderMode,
  SdfSceneKind,
  SourceKind,
  StudioConfig,
  TintBlendMode,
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
  { id: "beacon", title: "Beacon", sub: "Glow + Light Tail + Mikro-Glyph", specimen: "✦▪+" },
];

const COLOR_PRESETS: ReadonlyArray<{ id: ColorFilterPreset; label: string }> = [
  { id: "none", label: "None" },
  { id: "bw", label: "B&W" },
  { id: "cyber", label: "Cyber" },
  { id: "matrix", label: "Matrix" },
  { id: "sepia", label: "Sepia" },
  { id: "warm", label: "Warm" },
  { id: "cool", label: "Cool" },
  { id: "vintage", label: "Vintage" },
  { id: "fade", label: "Fade" },
];

const TINT_SWATCHES: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: "#00E5FF", label: "Cyan" },
  { hex: "#34C759", label: "Matrix Green" },
  { hex: "#A855F7", label: "Neon Violet" },
  { hex: "#F59E0B", label: "Amber" },
  { hex: "#F43F5E", label: "Crimson" },
  { hex: "#38BDF8", label: "Ice Sky" },
  { hex: "#2DD4BF", label: "Mint" },
  { hex: "#FFFFFF", label: "Pure White" },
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

function AngleDial({
  label,
  valueDeg,
  disabled,
  onChange,
}: {
  label: string;
  valueDeg: number;
  disabled?: boolean;
  onChange: (deg: number) => void;
}) {
  const dialRef = useRef<HTMLDivElement>(null);

  const updateFromPointer = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const el = dialRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let deg = Math.round((Math.atan2(e.clientY - cy, e.clientX - cx) * 180) / Math.PI);
    if (deg < 0) deg += 360;
    onChange(deg % 360);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChange((valueDeg + 5) % 360);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChange((valueDeg + 355) % 360);
    } else if (e.key === "Home") {
      e.preventDefault();
      onChange(0);
    }
  };

  return (
    <div className="dial-row" data-disabled={disabled ? "true" : "false"}>
      <span className="dial-label">{label}</span>
      <div className="dial-control">
        <div
          ref={dialRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={359}
          aria-valuenow={Math.round(valueDeg)}
          className="angle-dial"
          title="Seret untuk mengubah sudut arah ekor cahaya (klik ganda = 0°)"
          onDoubleClick={() => {
            if (!disabled) onChange(0);
          }}
          onPointerDown={(e) => {
            if (disabled) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            updateFromPointer(e);
          }}
          onPointerMove={(e) => {
            if (disabled || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
            updateFromPointer(e);
          }}
          onKeyDown={handleKeyDown}
        >
          <span
            className="angle-dial-needle"
            style={{ transform: `rotate(${valueDeg}deg)` }}
            aria-hidden="true"
          />
          <span className="angle-dial-hub" aria-hidden="true" />
        </div>
        <span className="field-val dial-deg">{Math.round(valueDeg)}°</span>
      </div>
    </div>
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
  onUpdateBeacon,
  onUpdateColorGrade,
  onResetColorGrade,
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
  onUpdateBeacon: (patch: Partial<BeaconSettings>) => void;
  onUpdateColorGrade: (patch: Partial<ColorGradeSettings>) => void;
  onResetColorGrade: () => void;
  onUpdateSdf3d: (patch: Partial<StudioConfig["sdf3d"]>) => void;
  onCopyText: () => Promise<void>;
  onCopyAnsi: () => Promise<void>;
}) {
  const [activeTab, setActiveTab] = useState<"effect" | "color">("effect");
  const [copiedKind, setCopiedKind] = useState<"txt" | "ansi" | null>(null);

  const handleCopy = async (kind: "txt" | "ansi") => {
    if (kind === "txt") await onCopyText();
    else await onCopyAnsi();
    setCopiedKind(kind);
    setTimeout(() => setCopiedKind(null), 1600);
  };

  const defaultAspect = config.mode === "dot-matrix" || config.mode === "beacon" ? 1.0 : 0.52;
  const colorGradeActive = isColorGradeActive(config.colorGrade);

  return (
    <aside className="panel panel-right">
      <div className="inspector-tabs" role="tablist" aria-label="Kategori inspector">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "effect"}
          data-active={activeTab === "effect"}
          className="inspector-tab-btn"
          onClick={() => setActiveTab("effect")}
        >
          <SlidersHorizontal size={13} strokeWidth={1.6} />
          Efek
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "color"}
          data-active={activeTab === "color"}
          className="inspector-tab-btn"
          onClick={() => setActiveTab("color")}
        >
          <Palette size={13} strokeWidth={1.6} />
          Warna
          {colorGradeActive && <span className="inspector-tab-dot" aria-label="Grading warna aktif" />}
        </button>
      </div>

      {activeTab === "effect" ? (
        <>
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
              <h2 className="section-title">Kanvas &amp; grid</h2>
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

          {config.mode === "beacon" && (
            <section key="beacon" className="panel-section mode-section-animate">
              <div className="section-header">
                <h2 className="section-title">Pengaturan Beacon</h2>
              </div>

              <label className="field-row">
                <span className="field-head">Backdrop</span>
                <select
                  className="ctrl-select"
                  value={config.beacon.backdropMode}
                  onChange={(e) => onUpdateBeacon({ backdropMode: e.target.value as BeaconBackdropMode })}
                >
                  <option value="blurred-image">Gambar Blur (Cinematic)</option>
                  <option value="solid">Hitam Pekat (Solid)</option>
                </select>
              </label>

              {config.beacon.backdropMode === "blurred-image" && (
                <>
                  <SliderRow
                    label="Kelembutan backdrop"
                    value={config.beacon.backdropSoftness}
                    display={`${config.beacon.backdropSoftness}px`}
                    min={0}
                    max={24}
                    step={1}
                    defaultValue={8}
                    onChange={(backdropSoftness) => onUpdateBeacon({ backdropSoftness })}
                  />
                  <SliderRow
                    label="Opasitas backdrop"
                    value={config.beacon.backdropOpacity}
                    display={`${Math.round(config.beacon.backdropOpacity * 100)}%`}
                    min={0}
                    max={1}
                    step={0.05}
                    defaultValue={0.45}
                    onChange={(backdropOpacity) => onUpdateBeacon({ backdropOpacity })}
                  />
                </>
              )}

              <SliderRow
                label="Jarak antar sel (spacing)"
                value={config.beacon.spacing}
                display={`${Math.round(config.beacon.spacing * 100)}%`}
                min={0}
                max={0.45}
                step={0.02}
                defaultValue={0.12}
                onChange={(spacing) => onUpdateBeacon({ spacing })}
              />
              <SliderRow
                label="Cakupan cahaya (coverage)"
                value={config.beacon.coverage}
                display={`${Math.round(config.beacon.coverage * 100)}%`}
                min={0.1}
                max={1.0}
                step={0.02}
                defaultValue={0.78}
                onChange={(coverage) => onUpdateBeacon({ coverage })}
              />
              <SliderRow
                label="Panjang ekor (tail)"
                value={config.beacon.tail}
                display={`${Math.round(config.beacon.tail * 100)}%`}
                min={0}
                max={1.0}
                step={0.02}
                defaultValue={0.74}
                onChange={(tail) => onUpdateBeacon({ tail })}
              />
              <SliderRow
                label="Intensitas glow"
                value={config.beacon.glow}
                display={`${Math.round(config.beacon.glow * 100)}%`}
                min={0}
                max={1.5}
                step={0.05}
                defaultValue={0.55}
                onChange={(glow) => onUpdateBeacon({ glow })}
              />
              <SliderRow
                label="Radius glow"
                value={config.beacon.glowRadius}
                display={`${Math.round(config.beacon.glowRadius * 100)}%`}
                min={0.2}
                max={2.0}
                step={0.05}
                defaultValue={0.85}
                onChange={(glowRadius) => onUpdateBeacon({ glowRadius })}
              />
              <SliderRow
                label="Peluruhan cahaya (fade)"
                value={config.beacon.glowFade}
                display={`${Math.round(config.beacon.glowFade * 100)}%`}
                min={0.05}
                max={0.95}
                step={0.05}
                defaultValue={0.25}
                onChange={(glowFade) => onUpdateBeacon({ glowFade })}
              />

              <AngleDial
                label="Arah ekor (direction)"
                valueDeg={config.beacon.directionDeg}
                disabled={config.beacon.autoDirection}
                onChange={(directionDeg) => onUpdateBeacon({ directionDeg })}
              />

              <label className="switch-row">
                <span>Arah otomatis (auto direction)</span>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={config.beacon.autoDirection}
                  onChange={(e) => onUpdateBeacon({ autoDirection: e.target.checked })}
                />
              </label>

              <label className="field-row">
                <span className="field-head">Sumber warna sel</span>
                <select
                  className="ctrl-select"
                  value={config.beacon.colorSource}
                  onChange={(e) => onUpdateBeacon({ colorSource: e.target.value as BeaconColorSource })}
                >
                  <option value="source">Dari media asli (From source)</option>
                  <option value="white">Putih murni (White — cocok untuk Tint)</option>
                </select>
              </label>
            </section>
          )}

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
        </>
      ) : (
        <div key="color-tab" className="mode-section-animate">
          <section className="panel-section">
            <div className="section-header">
              <h2 className="section-title">Filter warna global</h2>
              <button type="button" className="text-action" onClick={onResetColorGrade}>
                Reset
              </button>
            </div>
            <div className="color-preset-grid">
              {COLOR_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="color-chip"
                  data-active={config.colorGrade.preset === p.id}
                  onClick={() => onUpdateColorGrade({ preset: p.id })}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </section>

          <section className="panel-section">
            <div className="section-header">
              <h2 className="section-title">Tint &amp; Blend</h2>
            </div>

            <div className="tint-picker-row">
              <label className="tint-picker-label">
                <span>Warna tint</span>
                <span className="tint-picker-ctrl">
                  <input
                    type="color"
                    className="color-input"
                    aria-label="Pilih warna tint"
                    value={config.colorGrade.tintHex}
                    onChange={(e) => {
                      const nextHex = e.target.value.toUpperCase();
                      onUpdateColorGrade({
                        tintHex: nextHex,
                        tintOpacity: config.colorGrade.tintOpacity < 0.05 ? 0.65 : config.colorGrade.tintOpacity,
                      });
                    }}
                  />
                  <span className="field-val">{config.colorGrade.tintHex.toUpperCase()}</span>
                </span>
              </label>

              <div className="swatch-row" role="group" aria-label="Pilihan cepat warna tint">
                {TINT_SWATCHES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    className="swatch-btn"
                    title={sw.label}
                    aria-label={`Tint ${sw.label}`}
                    data-active={
                      config.colorGrade.tintOpacity > 0.01 &&
                      config.colorGrade.tintHex.toUpperCase() === sw.hex
                    }
                    style={{ "--swatch-color": sw.hex } as CSSProperties}
                    onClick={() =>
                      onUpdateColorGrade({
                        tintHex: sw.hex,
                        tintOpacity: config.colorGrade.tintOpacity < 0.05 ? 0.65 : config.colorGrade.tintOpacity,
                      })
                    }
                  />
                ))}
              </div>
            </div>

            <SliderRow
              label="Opasitas tint"
              value={config.colorGrade.tintOpacity}
              display={`${Math.round(config.colorGrade.tintOpacity * 100)}%`}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0}
              onChange={(tintOpacity) => onUpdateColorGrade({ tintOpacity })}
            />

            <label className="field-row">
              <span className="field-head">Mode blend</span>
              <select
                className="ctrl-select"
                value={config.colorGrade.tintBlend}
                onChange={(e) => onUpdateColorGrade({ tintBlend: e.target.value as TintBlendMode })}
              >
                <option value="overlay">Overlay</option>
                <option value="screen">Screen (Pendar Terang)</option>
                <option value="multiply">Multiply (Dalam)</option>
                <option value="color">Color (Preservasi Luminance)</option>
              </select>
            </label>
          </section>

          <section className="panel-section">
            <div className="section-header">
              <h2 className="section-title">Penyesuaian &amp; Gradient Map</h2>
            </div>

            <SliderRow
              label="Vibrance"
              value={config.colorGrade.vibrance}
              display={`${Math.round(config.colorGrade.vibrance * 100)}%`}
              min={-1}
              max={1}
              step={0.05}
              defaultValue={0}
              onChange={(vibrance) => onUpdateColorGrade({ vibrance })}
            />
            <SliderRow
              label="Pergeseran Hue (°)"
              value={config.colorGrade.hueDeg}
              display={`${Math.round(config.colorGrade.hueDeg)}°`}
              min={-180}
              max={180}
              step={2}
              defaultValue={0}
              onChange={(hueDeg) => onUpdateColorGrade({ hueDeg })}
            />
            <label className="field-row">
              <span className="field-head">Gradient Map</span>
              <select
                className="ctrl-select"
                value={config.colorGrade.gradientMap}
                onChange={(e) => onUpdateColorGrade({ gradientMap: e.target.value as GradientMapPreset })}
              >
                <option value="none">Tidak aktif (None)</option>
                <option value="cyber-cyan">Cyber Cyan</option>
                <option value="neon-violet">Neon Violet</option>
                <option value="matrix-emerald">Matrix Emerald</option>
                <option value="amber-fire">Amber Fire</option>
                <option value="mono-silver">Mono Silver</option>
              </select>
            </label>
            <SliderRow
              label="Grayscale"
              value={config.colorGrade.grayscale}
              display={`${Math.round(config.colorGrade.grayscale * 100)}%`}
              min={0}
              max={1}
              step={0.02}
              defaultValue={0}
              onChange={(grayscale) => onUpdateColorGrade({ grayscale })}
            />
            <label className="switch-row">
              <span>Balik warna (Invert)</span>
              <input
                type="checkbox"
                className="switch-input"
                checked={config.common.invert}
                onChange={(e) => onUpdateCommon({ invert: e.target.checked })}
              />
            </label>
          </section>
        </div>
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
