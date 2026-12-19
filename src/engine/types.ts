export type RenderMode = "line-art" | "truecolor-ansi" | "dot-matrix" | "beacon" | "sdf-3d";

export type SourceKind = "photo" | "video" | "procedural-3d";

export type CharacterRampKey = "standard" | "dense" | "minimal" | "blocks" | "donut";

export interface CommonSettings {
  columns: number; // e.g., 40..220
  brightness: number; // -0.5..0.5
  contrast: number; // 0.3..2.5
  saturation: number; // 0.0..2.5
  gamma: number; // 0.4..2.4
  invert: boolean;
  cellAspect: number; // monospace width/height ratio (~0.52 for ASCII text, 1.0 for square dots)
  fontSizePx: number; // output rendering scale (8..22)
}

export interface LineArtSettings {
  edgeThreshold: number; // 0.05..0.85
  detailFill: number; // 0..0.4 (optional subtle shading inside shapes)
  glyphStyle: "ascii" | "unicode";
  theme: "terminal-dark" | "blueprint" | "ink-paper" | "color-edge" | "mono-bw";
}

export interface TrueColorAnsiSettings {
  ramp: CharacterRampKey;
  colorMode: "fg" | "fg-bg" | "mono-green" | "mono-amber" | "mono-bw";
  bgOpacity: number; // 0..1 when fg-bg
}

export type DotShape = "circle" | "rounded" | "square";
export type PalettePreset = "full" | "retro16" | "gameboy" | "amber-crt" | "cyberpunk" | "mono-bw";

export interface DotMatrixSettings {
  shape: DotShape;
  dotScale: number; // 0.5..1.05
  ditherMode: "bayer4" | "bayer8" | "none";
  ditherStrength: number; // 0..1.5
  colorLevels: number; // 2..32 per channel when palette === "full"
  palette: PalettePreset;
  bloom: number; // 0..1.5
  scanlines: number; // 0..0.6
}

export type BeaconBackdropMode = "solid" | "blurred-image";
export type BeaconColorSource = "source" | "white";

export interface BeaconSettings {
  backdropMode: BeaconBackdropMode;
  backdropSoftness: number; // 0..24 px
  backdropOpacity: number; // 0..1
  spacing: number; // 0..0.45 gap between cells
  coverage: number; // 0.1..1.0 luminance gate (lower = cleaner dark background)
  tail: number; // 0..1.0 directional light smear length
  glow: number; // 0..1.5 bloom intensity
  glowRadius: number; // 0.2..2.0 bloom spread radius
  glowFade: number; // 0.05..0.95 light decay steepness
  directionDeg: number; // 0..360 light trail angle
  autoDirection: boolean; // derive angle from local luminance gradient
  colorSource: BeaconColorSource;
}

export type ColorFilterPreset =
  | "none"
  | "bw"
  | "sepia"
  | "warm"
  | "cool"
  | "vintage"
  | "fade"
  | "cyber"
  | "matrix";

export type TintBlendMode = "overlay" | "screen" | "multiply" | "color";

export type GradientMapPreset =
  | "none"
  | "cyber-cyan"
  | "neon-violet"
  | "matrix-emerald"
  | "amber-fire"
  | "mono-silver";

export interface ColorGradeSettings {
  preset: ColorFilterPreset;
  tintHex: string; // #RRGGBB
  tintOpacity: number; // 0..1
  tintBlend: TintBlendMode;
  vibrance: number; // -1..1
  hueDeg: number; // -180..180
  gradientMap: GradientMapPreset;
  grayscale: number; // 0..1
}

export type SdfSceneKind = "relief" | "torus" | "metaballs" | "cube" | "terrain";

export interface Sdf3dSettings {
  scene: SdfSceneKind;
  autoSpin: boolean;
  yawDeg: number; // -180..180
  pitchDeg: number; // -85..85
  lightAzimuthDeg: number; // -180..180
  lightElevationDeg: number; // 5..85
  reliefDepth: number; // 0.5..6.0 (for photo/video heightfield)
  specular: number; // 0..1.5
  useSourceColor: boolean;
  ramp: CharacterRampKey;
}

export interface StudioConfig {
  mode: RenderMode;
  common: CommonSettings;
  lineArt: LineArtSettings;
  trueColorAnsi: TrueColorAnsiSettings;
  dotMatrix: DotMatrixSettings;
  beacon: BeaconSettings;
  colorGrade: ColorGradeSettings;
  sdf3d: Sdf3dSettings;
}

export interface GridSample {
  cols: number;
  rows: number;
  rgb: Uint8ClampedArray; // length = cols * rows * 3
  luma: Float32Array; // length = cols * rows, normalized 0..1
}

export interface AsciiCell {
  ch: string;
  r: number;
  g: number;
  b: number;
  bgR?: number;
  bgG?: number;
  bgB?: number;
}

export interface AsciiTextOutput {
  cols: number;
  rows: number;
  lines: string[];
  cells: AsciiCell[]; // length = cols * rows
  bgCss: string;
}

export interface RawFrameInput {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export const DEFAULT_COLOR_GRADE: ColorGradeSettings = {
  preset: "none",
  tintHex: "#00E5FF",
  tintOpacity: 0,
  tintBlend: "overlay",
  vibrance: 0,
  hueDeg: 0,
  gradientMap: "none",
  grayscale: 0,
};

export const DEFAULT_BEACON: BeaconSettings = {
  backdropMode: "blurred-image",
  backdropSoftness: 8,
  backdropOpacity: 0.45,
  spacing: 0.12,
  coverage: 0.78,
  tail: 0.74,
  glow: 0.55,
  glowRadius: 0.85,
  glowFade: 0.25,
  directionDeg: 0,
  autoDirection: false,
  colorSource: "source",
};

export const DEFAULT_CONFIG: StudioConfig = {
  mode: "dot-matrix",
  common: {
    columns: 112,
    brightness: 0,
    contrast: 1.15,
    saturation: 1.15,
    gamma: 1.0,
    invert: false,
    cellAspect: 1.0,
    fontSizePx: 12,
  },
  lineArt: {
    edgeThreshold: 0.18,
    detailFill: 0.08,
    glyphStyle: "ascii",
    theme: "terminal-dark",
  },
  trueColorAnsi: {
    ramp: "dense",
    colorMode: "fg-bg",
    bgOpacity: 0.25,
  },
  dotMatrix: {
    shape: "circle",
    dotScale: 0.86,
    ditherMode: "bayer4",
    ditherStrength: 0.85,
    colorLevels: 8,
    palette: "full",
    bloom: 0.45,
    scanlines: 0.12,
  },
  beacon: { ...DEFAULT_BEACON },
  colorGrade: { ...DEFAULT_COLOR_GRADE },
  sdf3d: {
    scene: "relief",
    autoSpin: true,
    yawDeg: 18,
    pitchDeg: 22,
    lightAzimuthDeg: 38,
    lightElevationDeg: 52,
    reliefDepth: 2.6,
    specular: 0.65,
    useSourceColor: true,
    ramp: "donut",
  },
};

export const CHARACTER_RAMPS: Record<CharacterRampKey, string> = {
  standard: " .:-=+*#%@",
  dense: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  minimal: " .:+*#",
  blocks: " ░▒▓█",
  donut: ".,-~:;=!*#$@",
};
