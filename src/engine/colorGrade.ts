import { clamp } from "./sampler";
import type { ColorFilterPreset, ColorGradeSettings, GradientMapPreset, TintBlendMode } from "./types";

export const FILTER_PRESET_INDEX: Record<ColorFilterPreset, number> = {
  none: 0,
  bw: 1,
  sepia: 2,
  warm: 3,
  cool: 4,
  vintage: 5,
  fade: 6,
  cyber: 7,
  matrix: 8,
};

export const TINT_BLEND_INDEX: Record<TintBlendMode, number> = {
  overlay: 0,
  screen: 1,
  multiply: 2,
  color: 3,
};

export const GRADIENT_MAP_INDEX: Record<GradientMapPreset, number> = {
  none: 0,
  "cyber-cyan": 1,
  "neon-violet": 2,
  "matrix-emerald": 3,
  "amber-fire": 4,
  "mono-silver": 5,
};

export function isColorGradeActive(cg: ColorGradeSettings): boolean {
  return (
    cg.preset !== "none" ||
    cg.tintOpacity > 0.005 ||
    Math.abs(cg.vibrance) > 0.005 ||
    Math.abs(cg.hueDeg) > 0.5 ||
    cg.gradientMap !== "none" ||
    cg.grayscale > 0.005
  );
}

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0]! + clean[0]!, 16) / 255,
      parseInt(clean[1]! + clean[1]!, 16) / 255,
      parseInt(clean[2]! + clean[2]!, 16) / 255,
    ];
  }
  return [0, 0.898, 1];
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mix3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

function lumaOf(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function rotateHue(r: number, g: number, b: number, deg: number): [number, number, number] {
  const rad = (deg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const k = 1 / 3;
  const sq = Math.sqrt(k);
  const m00 = cosA + (1 - cosA) * k;
  const m01 = k * (1 - cosA) - sq * sinA;
  const m02 = k * (1 - cosA) + sq * sinA;
  const m10 = k * (1 - cosA) + sq * sinA;
  const m11 = cosA + k * (1 - cosA);
  const m12 = k * (1 - cosA) - sq * sinA;
  const m20 = k * (1 - cosA) - sq * sinA;
  const m21 = k * (1 - cosA) + sq * sinA;
  const m22 = cosA + k * (1 - cosA);
  return [
    clamp(r * m00 + g * m01 + b * m02, 0, 1),
    clamp(r * m10 + g * m11 + b * m12, 0, 1),
    clamp(r * m20 + g * m21 + b * m22, 0, 1),
  ];
}

function sampleGradientMap(lum: number, map: GradientMapPreset): [number, number, number] {
  const t = clamp(lum, 0, 1);
  let c0: [number, number, number] = [0.02, 0.03, 0.06];
  let c1: [number, number, number] = [0, 0.65, 0.85];
  let c2: [number, number, number] = [0.88, 1.0, 1.0];

  if (map === "neon-violet") {
    c0 = [0.05, 0.02, 0.1];
    c1 = [0.58, 0.2, 0.92];
    c2 = [0.96, 0.84, 1.0];
  } else if (map === "matrix-emerald") {
    c0 = [0.01, 0.05, 0.02];
    c1 = [0.13, 0.78, 0.35];
    c2 = [0.84, 1.0, 0.88];
  } else if (map === "amber-fire") {
    c0 = [0.06, 0.02, 0.01];
    c1 = [0.92, 0.45, 0.06];
    c2 = [1.0, 0.94, 0.74];
  } else if (map === "mono-silver") {
    c0 = [0.03, 0.03, 0.04];
    c1 = [0.52, 0.56, 0.64];
    c2 = [0.97, 0.98, 1.0];
  }

  return t < 0.5 ? mix3(c0, c1, t * 2) : mix3(c1, c2, (t - 0.5) * 2);
}

function overlayChan(base: number, blend: number): number {
  return base < 0.5 ? 2 * base * blend : 1 - 2 * (1 - base) * (1 - blend);
}

/** Deterministic CPU equivalent of COLOR_GRADE_FS (used by Canvas2D fallback and Vitest). */
export function applyColorGradeRgb(
  rIn: number,
  gIn: number,
  bIn: number,
  cg: ColorGradeSettings,
): [number, number, number] {
  let r = clamp(rIn, 0, 1);
  let g = clamp(gIn, 0, 1);
  let b = clamp(bIn, 0, 1);

  // 1. Preset grading
  if (cg.preset === "bw") {
    const l = lumaOf(r, g, b);
    const c = clamp((l - 0.5) * 1.18 + 0.5, 0, 1);
    r = g = b = c;
  } else if (cg.preset === "sepia") {
    const nr = clamp(r * 0.393 + g * 0.769 + b * 0.189, 0, 1);
    const ng = clamp(r * 0.349 + g * 0.686 + b * 0.168, 0, 1);
    const nb = clamp(r * 0.272 + g * 0.534 + b * 0.131, 0, 1);
    r = nr;
    g = ng;
    b = nb;
  } else if (cg.preset === "warm") {
    r = clamp(r * 1.1 + 0.02, 0, 1);
    g = clamp(g * 1.02, 0, 1);
    b = clamp(b * 0.88, 0, 1);
  } else if (cg.preset === "cool") {
    r = clamp(r * 0.88, 0, 1);
    g = clamp(g * 1.01, 0, 1);
    b = clamp(b * 1.12 + 0.02, 0, 1);
  } else if (cg.preset === "vintage") {
    r = clamp(r * 1.04 + 0.04, 0, 1);
    g = clamp(g * 0.96 + 0.03, 0, 1);
    b = clamp(b * 0.84 + 0.05, 0, 1);
  } else if (cg.preset === "fade") {
    r = clamp(r * 0.84 + 0.08, 0, 1);
    g = clamp(g * 0.84 + 0.08, 0, 1);
    b = clamp(b * 0.86 + 0.09, 0, 1);
  } else if (cg.preset === "cyber") {
    r = clamp(r * 0.95 + 0.03, 0, 1);
    g = clamp(g * 1.08, 0, 1);
    b = clamp(b * 1.2 + 0.04, 0, 1);
  } else if (cg.preset === "matrix") {
    const l = lumaOf(r, g, b);
    r = clamp(l * 0.16, 0, 1);
    g = clamp(Math.pow(l, 0.86) * 1.08, 0, 1);
    b = clamp(l * 0.28, 0, 1);
  }

  // 2. Hue rotation
  if (Math.abs(cg.hueDeg) > 0.5) {
    [r, g, b] = rotateHue(r, g, b, cg.hueDeg);
  }

  // 3. Vibrance (selective saturation boost on muted colors)
  if (Math.abs(cg.vibrance) > 0.005) {
    const maxC = Math.max(r, g, b);
    const avg = (r + g + b) / 3;
    const amt = (Math.abs(maxC - avg) * 2.0 - 1.0) * -cg.vibrance * 0.75;
    const l = lumaOf(r, g, b);
    const satFactor = clamp(1 + amt, 0, 2.5);
    r = clamp(l + (r - l) * satFactor, 0, 1);
    g = clamp(l + (g - l) * satFactor, 0, 1);
    b = clamp(l + (b - l) * satFactor, 0, 1);
  }

  // 4. Grayscale mix
  if (cg.grayscale > 0.005) {
    const l = lumaOf(r, g, b);
    const t = clamp(cg.grayscale, 0, 1);
    r = mix(r, l, t);
    g = mix(g, l, t);
    b = mix(b, l, t);
  }

  // 5. Gradient Map
  if (cg.gradientMap !== "none") {
    const l = lumaOf(r, g, b);
    [r, g, b] = sampleGradientMap(l, cg.gradientMap);
  }

  // 6. Tint + Blend
  const op = clamp(cg.tintOpacity, 0, 1);
  if (op > 0.005) {
    const [tr, tg, tb] = hexToRgb01(cg.tintHex);
    let br = r;
    let bg = g;
    let bb = b;
    if (cg.tintBlend === "overlay") {
      br = overlayChan(r, tr);
      bg = overlayChan(g, tg);
      bb = overlayChan(b, tb);
    } else if (cg.tintBlend === "screen") {
      br = 1 - (1 - r) * (1 - tr);
      bg = 1 - (1 - g) * (1 - tg);
      bb = 1 - (1 - b) * (1 - tb);
    } else if (cg.tintBlend === "multiply") {
      br = r * tr;
      bg = g * tg;
      bb = b * tb;
    } else {
      // color blend: keep source luminance, adopt tint chroma
      const l = lumaOf(r, g, b);
      const tl = Math.max(0.001, lumaOf(tr, tg, tb));
      const scale = clamp(l / tl, 0, 2.2);
      br = clamp(tr * scale, 0, 1);
      bg = clamp(tg * scale, 0, 1);
      bb = clamp(tb * scale, 0, 1);
    }
    r = mix(r, br, op);
    g = mix(g, bg, op);
    b = mix(b, bb, op);
  }

  return [clamp(r, 0, 1), clamp(g, 0, 1), clamp(b, 0, 1)];
}

export function applyColorGradeToCanvas2d(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  cg: ColorGradeSettings,
): void {
  if (!isColorGradeActive(cg)) return;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = applyColorGradeRgb(d[i]! / 255, d[i + 1]! / 255, d[i + 2]! / 255, cg);
    d[i] = Math.round(r * 255);
    d[i + 1] = Math.round(g * 255);
    d[i + 2] = Math.round(b * 255);
  }
  ctx.putImageData(img, 0, 0);
}
