import type { AsciiTextOutput } from "./types";

let glyphScratchCanvas: HTMLCanvasElement | null = null;
let glyphScratchCtx: CanvasRenderingContext2D | null = null;
let glyphAtlasKey = "";
const glyphMaskCache = new Map<string, Uint8Array>();
let textFrameImage: ImageData | null = null;

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.startsWith("#") ? hex.slice(1) : hex;
  if (clean.length === 6) {
    const n = Number.parseInt(clean, 16);
    if (!Number.isNaN(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  return [6, 8, 13];
}

function getGlyphAlphaMask(ch: string, fs: number, charW: number, charH: number): Uint8Array {
  const layoutKey = `${fs}:${charW}:${charH}`;
  if (layoutKey !== glyphAtlasKey) {
    glyphAtlasKey = layoutKey;
    glyphMaskCache.clear();
  }

  const cached = glyphMaskCache.get(ch);
  if (cached) return cached;

  const mask = new Uint8Array(charW * charH);
  if (typeof document === "undefined") {
    glyphMaskCache.set(ch, mask);
    return mask;
  }

  if (!glyphScratchCanvas) {
    glyphScratchCanvas = document.createElement("canvas");
    glyphScratchCtx = glyphScratchCanvas.getContext("2d", { willReadFrequently: true });
  }
  if (glyphScratchCanvas.width !== charW || glyphScratchCanvas.height !== charH) {
    glyphScratchCanvas.width = charW;
    glyphScratchCanvas.height = charH;
  }

  const gctx = glyphScratchCtx;
  if (gctx) {
    gctx.clearRect(0, 0, charW, charH);
    gctx.font = `500 ${fs}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;
    gctx.textBaseline = "top";
    gctx.textAlign = "left";
    gctx.fillStyle = "#ffffff";
    gctx.fillText(ch, 0, 0);
    const data = gctx.getImageData(0, 0, charW, charH).data;
    for (let i = 0; i < mask.length; i++) {
      mask[i] = data[i * 4 + 3]!;
    }
  }

  glyphMaskCache.set(ch, mask);
  return mask;
}

/**
 * Renders any AsciiTextOutput grid onto an HTML5 Canvas2D using a cached glyph alpha atlas
 * and single putImageData blit, avoiding thousands of slow fillText calls per frame.
 */
export function drawAsciiTextToCanvas(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  output: AsciiTextOutput,
  fontSizePx: number,
  cellAspect: number,
): void {
  const { cols, rows, cells, bgCss } = output;
  const fs = Math.max(7, Math.min(26, fontSizePx));
  const charH = Math.max(8, Math.round(fs * 1.12));
  const charW = Math.max(4, Math.round(charH * cellAspect));
  const targetW = cols * charW;
  const targetH = rows * charH;

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  if (!textFrameImage || textFrameImage.width !== targetW || textFrameImage.height !== targetH) {
    textFrameImage = ctx.createImageData(targetW, targetH);
  }

  const buf = textFrameImage.data;
  const [baseR, baseG, baseB] = parseHexRgb(bgCss);
  const bgPixel32 = (255 << 24) | (baseB << 16) | (baseG << 8) | baseR;
  new Uint32Array(buf.buffer).fill(bgPixel32);

  for (let r = 0; r < rows; r++) {
    const py = r * charH;
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      const cell = cells[rowOff + c]!;
      const hasBg = cell.bgR !== undefined && cell.bgG !== undefined && cell.bgB !== undefined;
      const cellBgR = hasBg ? cell.bgR! : baseR;
      const cellBgG = hasBg ? cell.bgG! : baseG;
      const cellBgB = hasBg ? cell.bgB! : baseB;
      const px = c * charW;

      if (hasBg && cell.ch === " ") {
        for (let gy = 0; gy < charH; gy++) {
          let dstOff = ((py + gy) * targetW + px) * 4;
          for (let gx = 0; gx < charW; gx++) {
            buf[dstOff] = cellBgR;
            buf[dstOff + 1] = cellBgG;
            buf[dstOff + 2] = cellBgB;
            dstOff += 4;
          }
        }
        continue;
      }

      if (cell.ch === " ") continue;

      const mask = getGlyphAlphaMask(cell.ch, fs, charW, charH);
      const dr = cell.r - cellBgR;
      const dg = cell.g - cellBgG;
      const db = cell.b - cellBgB;

      for (let gy = 0; gy < charH; gy++) {
        let dstOff = ((py + gy) * targetW + px) * 4;
        const mRow = gy * charW;
        for (let gx = 0; gx < charW; gx++) {
          const a = mask[mRow + gx]!;
          if (a === 255) {
            buf[dstOff] = cell.r;
            buf[dstOff + 1] = cell.g;
            buf[dstOff + 2] = cell.b;
          } else if (a === 0) {
            if (hasBg) {
              buf[dstOff] = cellBgR;
              buf[dstOff + 1] = cellBgG;
              buf[dstOff + 2] = cellBgB;
            }
          } else {
            buf[dstOff] = cellBgR + ((dr * a) >> 8);
            buf[dstOff + 1] = cellBgG + ((dg * a) >> 8);
            buf[dstOff + 2] = cellBgB + ((db * a) >> 8);
          }
          dstOff += 4;
        }
      }
    }
  }

  ctx.putImageData(textFrameImage, 0, 0);
}
