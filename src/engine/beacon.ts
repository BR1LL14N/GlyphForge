import { clamp } from "./sampler";
import type { BeaconSettings, GridSample } from "./types";

export interface BeaconCellResult {
  cols: number;
  rows: number;
  /** RGB values (0..255) for each cell, length = cols * rows * 3 */
  rgb: Uint8ClampedArray;
  /** Emissive intensity (0..1) per cell; 0 means background-gated empty cell */
  intensity: Float32Array;
  /** Micro-glyph index: 0=empty, 1='.', 2=':', 3='+', 4='x', 5=small square, 6=solid block */
  glyphTier: Uint8Array;
}

/**
 * Pure deterministic Beacon cell + directional tail solver.
 * Used both as Canvas2D fallback (non-WebGL2 environments) and for unit testing.
 */
export function computeBeaconField(grid: GridSample, settings: BeaconSettings): BeaconCellResult {
  const { cols, rows, rgb, luma } = grid;
  const total = cols * rows;
  const outRgb = new Uint8ClampedArray(total * 3);
  const intensity = new Float32Array(total);
  const glyphTier = new Uint8Array(total);

  const cov = clamp(settings.coverage, 0.1, 1.0);
  const gate = (1.0 - cov) * 0.85;
  const invSpan = 1.0 / Math.max(0.05, 1.0 - gate);

  // Pass 1: Thresholded luminous cells & micro-glyph tiers
  for (let i = 0; i < total; i++) {
    const lum = luma[i]!;
    if (lum <= gate) continue;
    const norm = clamp((lum - gate) * invSpan, 0, 1);
    intensity[i] = norm;

    if (norm < 0.16) glyphTier[i] = 1;
    else if (norm < 0.30) glyphTier[i] = 2;
    else if (norm < 0.46) glyphTier[i] = 3;
    else if (norm < 0.62) glyphTier[i] = 4;
    else if (norm < 0.78) glyphTier[i] = 5;
    else glyphTier[i] = 6;

    const p = i * 3;
    if (settings.colorSource === "white") {
      const v = Math.round(clamp(norm * 1.15, 0, 1) * 255);
      outRgb[p] = v;
      outRgb[p + 1] = v;
      outRgb[p + 2] = v;
    } else {
      const boost = 0.75 + norm * 0.55;
      outRgb[p] = clamp(Math.round(rgb[p]! * boost), 0, 255);
      outRgb[p + 1] = clamp(Math.round(rgb[p + 1]! * boost), 0, 255);
      outRgb[p + 2] = clamp(Math.round(rgb[p + 2]! * boost), 0, 255);
    }
  }

  // Pass 2: Optional directional light tail propagation along directionDeg
  const tailLen = Math.round(clamp(settings.tail, 0, 1) * 14);
  if (tailLen > 0) {
    const rad = (settings.directionDeg * Math.PI) / 180;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const decayRate = 1.4 + clamp(settings.glowFade, 0.05, 0.95) * 4.5;
    const trailRgb = new Float32Array(total * 3);

    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const idx = y * cols + x;
        const p = idx * 3;
        let accR = outRgb[p]!;
        let accG = outRgb[p + 1]!;
        let accB = outRgb[p + 2]!;

        for (let step = 1; step <= tailLen; step++) {
          const sx = Math.round(x - dx * step);
          const sy = Math.round(y - dy * step);
          if (sx < 0 || sx >= cols || sy < 0 || sy >= rows) break;
          const sIdx = sy * cols + sx;
          if (intensity[sIdx]! <= 0.01) continue;
          const w = Math.exp((-step / tailLen) * decayRate) * 0.34;
          const sp = sIdx * 3;
          accR += outRgb[sp]! * w;
          accG += outRgb[sp + 1]! * w;
          accB += outRgb[sp + 2]! * w;
        }
        trailRgb[p] = accR;
        trailRgb[p + 1] = accG;
        trailRgb[p + 2] = accB;
      }
    }

    for (let i = 0; i < total * 3; i++) {
      outRgb[i] = clamp(Math.round(trailRgb[i]!), 0, 255);
    }
  }

  return { cols, rows, rgb: outRgb, intensity, glyphTier };
}

export function drawBeaconToCanvas(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  grid: GridSample,
  settings: BeaconSettings,
  pitchPx: number,
): void {
  const pitch = Math.max(4, Math.round(pitchPx));
  const targetW = grid.cols * pitch;
  const targetH = grid.rows * pitch;
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.fillStyle = "#05070b";
  ctx.fillRect(0, 0, targetW, targetH);

  const field = computeBeaconField(grid, settings);
  const gap = clamp(settings.spacing, 0, 0.45) * pitch;
  const cellDraw = Math.max(2, pitch - gap);
  const offset = (pitch - cellDraw) * 0.5;

  const microGlyphs = ["", ".", ":", "+", "×"];
  ctx.font = `600 ${Math.max(6, Math.round(cellDraw))}px "JetBrains Mono", Consolas, monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let y = 0; y < field.rows; y++) {
    for (let x = 0; x < field.cols; x++) {
      const idx = y * field.cols + x;
      const p = idx * 3;
      const r = field.rgb[p]!;
      const g = field.rgb[p + 1]!;
      const b = field.rgb[p + 2]!;
      if (r + g + b < 8) continue;

      const px = x * pitch;
      const py = y * pitch;
      const tier = field.glyphTier[idx]!;

      // Soft directional trail glow on background cells
      if (tier === 0) {
        ctx.fillStyle = `rgba(${r},${g},${b},0.48)`;
        ctx.fillRect(px, py, pitch, pitch);
        continue;
      }

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      if (tier >= 6) {
        ctx.fillRect(px + offset, py + offset, cellDraw, cellDraw);
      } else if (tier === 5) {
        const s = cellDraw * 0.72;
        const o = (pitch - s) * 0.5;
        ctx.fillRect(px + o, py + o, s, s);
      } else {
        ctx.fillText(microGlyphs[tier]!, px + pitch * 0.5, py + pitch * 0.52);
      }
    }
  }
}
