import { clamp, clamp01 } from "./sampler";
import type { DotMatrixSettings, GridSample, PalettePreset } from "./types";

// 4x4 ordered Bayer threshold matrix normalized to [0..15] / 16 - 0.5
const BAYER_4 = [
  0, 8, 2, 10,
  12, 4, 14, 6,
  3, 11, 1, 9,
  15, 7, 13, 5,
];

// 8x8 ordered Bayer threshold matrix normalized to [0..63] / 64 - 0.5
const BAYER_8 = [
  0, 32, 8, 40, 2, 34, 10, 42,
  48, 16, 56, 24, 50, 18, 58, 26,
  12, 44, 4, 36, 14, 46, 6, 38,
  60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41,
  51, 19, 59, 27, 49, 17, 57, 25,
  15, 47, 7, 39, 13, 45, 5, 37,
  63, 31, 55, 23, 61, 29, 53, 21,
];

type RgbTriplet = [number, number, number];

const PALETTES: Record<Exclude<PalettePreset, "full">, RgbTriplet[]> = {
  gameboy: [
    [15, 56, 15],
    [48, 98, 48],
    [139, 172, 15],
    [155, 188, 15],
  ],
  "amber-crt": [
    [16, 10, 4],
    [76, 42, 8],
    [172, 98, 14],
    [255, 176, 36],
    [255, 228, 148],
  ],
  cyberpunk: [
    [14, 12, 32],
    [52, 24, 96],
    [224, 48, 138],
    [48, 216, 244],
    [248, 240, 168],
  ],
  "mono-bw": [
    [8, 8, 8],
    [72, 72, 72],
    [156, 156, 156],
    [244, 244, 244],
  ],
  retro16: [
    [12, 14, 20],
    [44, 48, 64],
    [118, 126, 142],
    [238, 242, 246],
    [168, 42, 54],
    [232, 118, 58],
    [244, 204, 86],
    [64, 148, 76],
    [128, 212, 112],
    [36, 98, 188],
    [82, 184, 238],
    [142, 74, 182],
    [226, 122, 194],
    [128, 76, 48],
    [212, 158, 114],
    [38, 142, 146],
  ],
};

function nearestPaletteColor(r: number, g: number, b: number, palette: RgbTriplet[]): RgbTriplet {
  let best = palette[0]!;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const p = palette[i]!;
    const dr = r - p[0];
    const dg = g - p[1];
    const db = b - p[2];
    const dist = dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11;
    if (dist < bestDist) {
      bestDist = dist;
      best = p;
    }
  }
  return best;
}

function bayerOffset(c: number, r: number, mode: DotMatrixSettings["ditherMode"]): number {
  if (mode === "none") return 0;
  if (mode === "bayer8") {
    return (BAYER_8[(r & 7) * 8 + (c & 7)]! + 0.5) / 64 - 0.5;
  }
  return (BAYER_4[(r & 3) * 4 + (c & 3)]! + 0.5) / 16 - 0.5;
}

/**
 * Mode 3A: Applies ordered Bayer dithering + color level or retro palette quantization to a GridSample.
 * Returns quantized RGB Uint8ClampedArray of length cols * rows * 3.
 */
export function quantizeWithBayer(
  sample: GridSample,
  settings: DotMatrixSettings,
  reuseOut?: Uint8ClampedArray,
): Uint8ClampedArray {
  const { cols, rows, rgb } = sample;
  const need = cols * rows * 3;
  const out = reuseOut && reuseOut.length === need ? reuseOut : new Uint8ClampedArray(need);
  const strength = clamp(settings.ditherStrength, 0, 2);
  const levels = clamp(Math.round(settings.colorLevels), 2, 32);
  const palette = settings.palette === "full" ? null : PALETTES[settings.palette];
  const spread = palette ? 64 * strength : (255 / Math.max(1, levels - 1)) * strength;
  const invLevelsMinus1 = 1 / Math.max(1, levels - 1);
  const step = 255 * invLevelsMinus1;
  const invStep = 1 / step;
  const isNone = settings.ditherMode === "none";
  const isBayer8 = settings.ditherMode === "bayer8";

  for (let r = 0; r < rows; r++) {
    const rowShift = r * cols;
    const r7 = (r & 7) << 3;
    const r3 = (r & 3) << 2;
    for (let c = 0; c < cols; c++) {
      const idx = rowShift + c;
      const ri = idx * 3;
      let offset = 0;
      if (!isNone) {
        offset = isBayer8
          ? ((BAYER_8[r7 + (c & 7)]! + 0.5) * 0.015625 - 0.5) * spread
          : ((BAYER_4[r3 + (c & 3)]! + 0.5) * 0.0625 - 0.5) * spread;
      }

      const sr = clamp((rgb[ri] ?? 0) + offset, 0, 255);
      const sg = clamp((rgb[ri + 1] ?? 0) + offset, 0, 255);
      const sb = clamp((rgb[ri + 2] ?? 0) + offset, 0, 255);

      if (palette) {
        const picked = nearestPaletteColor(sr, sg, sb, palette);
        out[ri] = picked[0];
        out[ri + 1] = picked[1];
        out[ri + 2] = picked[2];
      } else {
        out[ri] = Math.round(clamp01(Math.round(sr * invStep) * invLevelsMinus1) * 255);
        out[ri + 1] = Math.round(clamp01(Math.round(sg * invStep) * invLevelsMinus1) * 255);
        out[ri + 2] = Math.round(clamp01(Math.round(sb * invStep) * invLevelsMinus1) * 255);
      }
    }
  }
  return out;
}

let bloomBufferCanvas: HTMLCanvasElement | null = null;
let dotQuantizeScratch = new Uint8ClampedArray(0);
let dotFrameImage: ImageData | null = null;
let cachedMaskKey = "";
let cachedMask = new Uint8Array(0);

function getDotAlphaMask(pitch: number, shape: DotMatrixSettings["shape"], dotScale: number): Uint8Array {
  const key = `${pitch}:${shape}:${dotScale.toFixed(3)}`;
  if (key === cachedMaskKey && cachedMask.length === pitch * pitch) {
    return cachedMask;
  }

  const mask = new Uint8Array(pitch * pitch);
  const dotSize = Math.max(2, pitch * dotScale);
  const half = pitch * 0.5;
  const radius = dotSize * 0.5;
  const halfBox = dotSize * 0.5;
  const cornerR = shape === "rounded" ? Math.max(1, dotSize * 0.28) : 0;

  for (let py = 0; py < pitch; py++) {
    const dy = py + 0.5 - half;
    for (let px = 0; px < pitch; px++) {
      const dx = px + 0.5 - half;
      let cov = 0;
      if (shape === "circle") {
        const dist = Math.hypot(dx, dy);
        cov = clamp01(radius + 0.5 - dist);
      } else if (shape === "rounded") {
        const inner = halfBox - cornerR;
        const qx = Math.max(Math.abs(dx) - inner, 0);
        const qy = Math.max(Math.abs(dy) - inner, 0);
        const dist = Math.hypot(qx, qy) - cornerR;
        cov = clamp01(0.5 - dist);
      } else {
        const q = Math.max(Math.abs(dx), Math.abs(dy)) - halfBox;
        cov = clamp01(0.5 - q);
      }
      mask[py * pitch + px] = Math.round(cov * 255);
    }
  }

  cachedMaskKey = key;
  cachedMask = mask;
  return mask;
}

let scanPatternCacheKey = "";
let scanPatternCache: CanvasPattern | null = null;

function getScanlinePattern(ctx: CanvasRenderingContext2D, step: number, scan: number): CanvasPattern | null {
  const key = `${step}:${scan.toFixed(2)}`;
  if (key === scanPatternCacheKey && scanPatternCache) return scanPatternCache;
  if (typeof document === "undefined") return null;
  const tile = document.createElement("canvas");
  tile.width = 4;
  tile.height = step * 2;
  const tctx = tile.getContext("2d");
  if (!tctx) return null;
  tctx.clearRect(0, 0, 4, tile.height);
  tctx.fillStyle = `rgba(0,0,0,${scan.toFixed(2)})`;
  tctx.fillRect(0, 0, 4, Math.max(1, Math.floor(step * 0.6)));
  scanPatternCache = ctx.createPattern(tile, "repeat");
  scanPatternCacheKey = key;
  return scanPatternCache;
}

/**
 * Mode 3B: Renders quantized GridSample onto HTML5 Canvas2D as LED dots / rounded tiles / pixel blocks
 * using a cached subpixel alpha mask and single putImageData blit for 60 FPS throughput.
 */
export function drawDotMatrixToCanvas(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  sample: GridSample,
  settings: DotMatrixSettings,
  cellPx: number,
): void {
  const { cols, rows } = sample;
  const pitch = Math.max(4, Math.round(cellPx));
  const targetW = cols * pitch;
  const targetH = rows * pitch;

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const qLen = cols * rows * 3;
  if (dotQuantizeScratch.length !== qLen) dotQuantizeScratch = new Uint8ClampedArray(qLen);
  const quantized = quantizeWithBayer(sample, settings, dotQuantizeScratch);

  const scale = clamp(settings.dotScale, 0.35, 1.05);
  const mask = getDotAlphaMask(pitch, settings.shape, scale);

  if (!dotFrameImage || dotFrameImage.width !== targetW || dotFrameImage.height !== targetH) {
    dotFrameImage = ctx.createImageData(targetW, targetH);
  }
  const buf = dotFrameImage.data;
  const bgR = settings.palette === "gameboy" ? 10 : 7;
  const bgG = settings.palette === "gameboy" ? 31 : 9;
  const bgB = settings.palette === "gameboy" ? 12 : 14;
  const bgPixel32 = (255 << 24) | (bgB << 16) | (bgG << 8) | bgR;
  new Uint32Array(buf.buffer).fill(bgPixel32);

  const skipNearBlack = settings.shape !== "square";
  for (let r = 0; r < rows; r++) {
    const baseY = r * pitch;
    for (let c = 0; c < cols; c++) {
      const ri = (r * cols + c) * 3;
      const cr = quantized[ri]!;
      const cg = quantized[ri + 1]!;
      const cb = quantized[ri + 2]!;
      if (skipNearBlack && cr + cg + cb < 18) continue;

      const baseX = c * pitch;
      const dr = cr - bgR;
      const dg = cg - bgG;
      const db = cb - bgB;

      for (let py = 0; py < pitch; py++) {
        let dstOff = ((baseY + py) * targetW + baseX) * 4;
        const mRow = py * pitch;
        for (let px = 0; px < pitch; px++) {
          const a = mask[mRow + px]!;
          if (a === 255) {
            buf[dstOff] = cr;
            buf[dstOff + 1] = cg;
            buf[dstOff + 2] = cb;
          } else if (a > 0) {
            buf[dstOff] = bgR + ((dr * a) >> 8);
            buf[dstOff + 1] = bgG + ((dg * a) >> 8);
            buf[dstOff + 2] = bgB + ((db * a) >> 8);
          }
          dstOff += 4;
        }
      }
    }
  }

  ctx.putImageData(dotFrameImage, 0, 0);

  // Optional Bloom pass (downsampled offscreen canvas blurred and composited with 'lighter')
  const bloom = clamp(settings.bloom, 0, 2);
  if (bloom > 0.02 && typeof document !== "undefined") {
    if (!bloomBufferCanvas) bloomBufferCanvas = document.createElement("canvas");
    const bw = Math.max(32, Math.floor(targetW / 6));
    const bh = Math.max(32, Math.floor(targetH / 6));
    if (bloomBufferCanvas.width !== bw || bloomBufferCanvas.height !== bh) {
      bloomBufferCanvas.width = bw;
      bloomBufferCanvas.height = bh;
    }
    const bctx = bloomBufferCanvas.getContext("2d");
    if (bctx) {
      bctx.clearRect(0, 0, bw, bh);
      bctx.filter = `blur(${Math.max(2, Math.round(pitch * 0.48))}px)`;
      bctx.drawImage(canvas, 0, 0, bw, bh);
      bctx.filter = "none";

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = clamp(bloom * 0.42, 0, 0.72);
      ctx.drawImage(bloomBufferCanvas, 0, 0, targetW, targetH);
      ctx.restore();
    }
  }

  // Optional subtle CRT scanline overlay via cached pattern
  const scan = clamp(settings.scanlines, 0, 0.8);
  if (scan > 0.02) {
    const step = Math.max(2, Math.round(pitch * 0.5));
    const pat = getScanlinePattern(ctx, step, scan);
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, targetW, targetH);
    }
  }
}
