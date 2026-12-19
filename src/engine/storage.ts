import { DEFAULT_CONFIG, type RenderMode, type StudioConfig } from "./types";

const CONFIG_STORAGE_KEY = "glyphforge.config.v1";
const PRESETS_STORAGE_KEY = "glyphforge.customPresets.v1";

export interface CustomPreset {
  id: string;
  name: string;
  config: StudioConfig;
}

const VALID_MODES: ReadonlySet<RenderMode> = new Set([
  "line-art",
  "truecolor-ansi",
  "dot-matrix",
  "beacon",
  "sdf-3d",
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Merge untrusted/partial config JSON safely over DEFAULT_CONFIG (v1 -> v2.1 backward compatible). */
export function sanitizeConfig(raw: unknown): StudioConfig {
  if (!isPlainObject(raw)) return structuredClone(DEFAULT_CONFIG);
  const mode = typeof raw.mode === "string" && VALID_MODES.has(raw.mode as RenderMode)
    ? (raw.mode as RenderMode)
    : DEFAULT_CONFIG.mode;

  return {
    mode,
    common: isPlainObject(raw.common) ? { ...DEFAULT_CONFIG.common, ...raw.common } : { ...DEFAULT_CONFIG.common },
    lineArt: isPlainObject(raw.lineArt) ? { ...DEFAULT_CONFIG.lineArt, ...raw.lineArt } : { ...DEFAULT_CONFIG.lineArt },
    trueColorAnsi: isPlainObject(raw.trueColorAnsi)
      ? { ...DEFAULT_CONFIG.trueColorAnsi, ...raw.trueColorAnsi }
      : { ...DEFAULT_CONFIG.trueColorAnsi },
    dotMatrix: isPlainObject(raw.dotMatrix)
      ? { ...DEFAULT_CONFIG.dotMatrix, ...raw.dotMatrix }
      : { ...DEFAULT_CONFIG.dotMatrix },
    beacon: isPlainObject(raw.beacon) ? { ...DEFAULT_CONFIG.beacon, ...raw.beacon } : { ...DEFAULT_CONFIG.beacon },
    colorGrade: isPlainObject(raw.colorGrade)
      ? { ...DEFAULT_CONFIG.colorGrade, ...raw.colorGrade }
      : { ...DEFAULT_CONFIG.colorGrade },
    sdf3d: isPlainObject(raw.sdf3d) ? { ...DEFAULT_CONFIG.sdf3d, ...raw.sdf3d } : { ...DEFAULT_CONFIG.sdf3d },
  };
}

export function loadStoredConfig(): StudioConfig {
  if (typeof localStorage === "undefined") return structuredClone(DEFAULT_CONFIG);
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_CONFIG);
    return sanitizeConfig(JSON.parse(raw));
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

export function saveStoredConfig(cfg: StudioConfig): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota/privacy-mode errors
  }
}

export function parseCustomPresetsJson(jsonText: string): CustomPreset[] {
  const parsed: unknown = JSON.parse(jsonText);
  const items = Array.isArray(parsed) ? parsed : [parsed];
  const out: CustomPreset[] = [];
  for (const item of items) {
    if (!isPlainObject(item)) continue;
    const name = typeof item.name === "string" ? item.name.trim() : "";
    if (!name || !isPlainObject(item.config)) continue;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `preset-${Date.now()}-${out.length}`;
    out.push({
      id,
      name: name.slice(0, 40),
      config: sanitizeConfig(item.config),
    });
  }
  return out;
}

export function loadCustomPresets(): CustomPreset[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    return parseCustomPresetsJson(raw);
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets: CustomPreset[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota/privacy-mode errors
  }
}
