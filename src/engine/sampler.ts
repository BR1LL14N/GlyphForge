import type { CommonSettings, GridSample, RawFrameInput } from "./types";

/** Clamp float into [0, 1]. */
export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Clamp number into [min, max]. */
export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Compute target grid dimensions (cols x rows) while compensating for monospace cell aspect ratio
 * (~0.52 width/height for ASCII text, 1.0 for square dot-matrix cells).
 */
export function computeGridDimensions(
  srcWidth: number,
  srcHeight: number,
  columns: number,
  cellAspect: number,
): { cols: number; rows: number } {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  const cols = clamp(Math.round(columns), 4, 320);
  const aspect = clamp(cellAspect, 0.25, 2.0);
  const rows = clamp(Math.round(cols * (safeH / safeW) * aspect), 4, 320);
  return { cols, rows };
}

/** Reusable scratch buffer pool so 60 FPS sampling avoids allocating huge typed arrays every frame. */
export class GridBufferPool {
  private rgb = new Uint8ClampedArray(0);
  private luma = new Float32Array(0);

  acquire(cols: number, rows: number): GridSample {
    const count = cols * rows;
    if (this.rgb.length !== count * 3) {
      this.rgb = new Uint8ClampedArray(count * 3);
      this.luma = new Float32Array(count);
    }
    return { cols, rows, rgb: this.rgb, luma: this.luma };
  }
}

/**
 * Downsample an RGBA frame into an adjusted RGB + normalized luminance grid using box-area averaging
 * across each target cell, then apply gamma, contrast, brightness, saturation, and optional inversion.
 */
export function sampleFrame(
  frame: RawFrameInput,
  settings: CommonSettings,
  pool?: GridBufferPool,
): GridSample {
  const { cols, rows } = computeGridDimensions(frame.width, frame.height, settings.columns, settings.cellAspect);
  const out = pool
    ? pool.acquire(cols, rows)
    : {
        cols,
        rows,
        rgb: new Uint8ClampedArray(cols * rows * 3),
        luma: new Float32Array(cols * rows),
      };

  const srcW = frame.width;
  const srcH = frame.height;
  const rgba = frame.rgba;
  const invGamma = 1 / clamp(settings.gamma, 0.2, 4.0);
  const contrast = clamp(settings.contrast, 0.1, 4.0);
  const brightness = clamp(settings.brightness, -1.0, 1.0);
  const saturation = clamp(settings.saturation, 0.0, 3.0);
  const invert = settings.invert;

  for (let row = 0; row < rows; row++) {
    const y0 = Math.floor((row * srcH) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((row + 1) * srcH) / rows));
    for (let col = 0; col < cols; col++) {
      const x0 = Math.floor((col * srcW) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((col + 1) * srcW) / cols));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let n = 0;

      // Stride inside large cells keeps 4K downsampling ultra-fast while preserving representative averages
      const stepY = Math.max(1, Math.floor((y1 - y0) / 4));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 4));
      for (let sy = y0; sy < y1; sy += stepY) {
        const rowOff = sy * srcW * 4;
        for (let sx = x0; sx < x1; sx += stepX) {
          const i = rowOff + sx * 4;
          sumR += rgba[i] ?? 0;
          sumG += rgba[i + 1] ?? 0;
          sumB += rgba[i + 2] ?? 0;
          n++;
        }
      }

      const invN = n > 0 ? 1 / (n * 255) : 0;
      let r = sumR * invN;
      let g = sumG * invN;
      let b = sumB * invN;

      if (invGamma !== 1) {
        r = Math.pow(clamp01(r), invGamma);
        g = Math.pow(clamp01(g), invGamma);
        b = Math.pow(clamp01(b), invGamma);
      }

      r = clamp01((r - 0.5) * contrast + 0.5 + brightness);
      g = clamp01((g - 0.5) * contrast + 0.5 + brightness);
      b = clamp01((b - 0.5) * contrast + 0.5 + brightness);

      let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (saturation !== 1) {
        r = clamp01(luma + (r - luma) * saturation);
        g = clamp01(luma + (g - luma) * saturation);
        b = clamp01(luma + (b - luma) * saturation);
        luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      }

      if (invert) {
        r = 1 - r;
        g = 1 - g;
        b = 1 - b;
        luma = 1 - luma;
      }

      const cellIdx = row * cols + col;
      const rgbIdx = cellIdx * 3;
      out.rgb[rgbIdx] = Math.round(r * 255);
      out.rgb[rgbIdx + 1] = Math.round(g * 255);
      out.rgb[rgbIdx + 2] = Math.round(b * 255);
      out.luma[cellIdx] = luma;
    }
  }

  return out;
}
