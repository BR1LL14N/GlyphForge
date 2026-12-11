import { clamp } from "./sampler";
import type { AsciiCell, AsciiTextOutput, GridSample, LineArtSettings } from "./types";

const FILL_RAMP = " .,:";

function edgeGlyph(angleDeg: number, unicode: boolean): string {
  // Normalize gradient angle into [0, 180)
  let a = angleDeg % 180;
  if (a < 0) a += 180;
  // Horizontal gradient (a ~ 0 or 180) corresponds to a vertical edge contour
  if (a < 22.5 || a >= 157.5) return unicode ? "│" : "|";
  if (a < 67.5) return unicode ? "╱" : "/";
  if (a < 112.5) return unicode ? "─" : "-";
  return unicode ? "╲" : "\\";
}

function themeStyle(theme: LineArtSettings["theme"]): {
  bgCss: string;
  fg: [number, number, number];
  subtle: [number, number, number];
} {
  switch (theme) {
    case "blueprint":
      return { bgCss: "#0c2340", fg: [214, 238, 255], subtle: [78, 128, 178] };
    case "ink-paper":
      return { bgCss: "#f6f3ec", fg: [28, 25, 22], subtle: [152, 146, 138] };
    case "color-edge":
      return { bgCss: "#0a0d12", fg: [230, 238, 248], subtle: [110, 120, 135] };
    case "mono-bw":
      return { bgCss: "#070709", fg: [242, 242, 242], subtle: [118, 118, 118] };
    case "terminal-dark":
    default:
      return { bgCss: "#0b0f10", fg: [126, 249, 178], subtle: [44, 108, 72] };
  }
}

/**
 * Mode 1: Line-Art / Structural ASCII
 * Applies a 3x3 Sobel operator over the luminance grid, maps gradient orientation to directional
 * line glyphs (| - / \), detects junctions (+ / ┼), and optionally adds subtle tonal shading.
 */
export function renderLineArtGrid(sample: GridSample, settings: LineArtSettings): AsciiTextOutput {
  const { cols, rows, luma, rgb } = sample;
  const unicode = settings.glyphStyle === "unicode";
  const threshold = clamp(settings.edgeThreshold, 0.02, 0.95);
  const fillWeight = clamp(settings.detailFill, 0, 0.6);
  const style = themeStyle(settings.theme);

  const lumaAt = (c: number, r: number): number => {
    const cc = c < 0 ? 0 : c >= cols ? cols - 1 : c;
    const rr = r < 0 ? 0 : r >= rows ? rows - 1 : r;
    return luma[rr * cols + cc] ?? 0;
  };

  const mags = new Float32Array(cols * rows);
  const angles = new Float32Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const tl = lumaAt(c - 1, r - 1);
      const tc = lumaAt(c, r - 1);
      const tr = lumaAt(c + 1, r - 1);
      const ml = lumaAt(c - 1, r);
      const mr = lumaAt(c + 1, r);
      const bl = lumaAt(c - 1, r + 1);
      const bc = lumaAt(c, r + 1);
      const br = lumaAt(c + 1, r + 1);

      // Sobel kernels normalized by /4 so step edges land cleanly in [0, ~1]
      const gx = (-tl + tr - 2 * ml + 2 * mr - bl + br) * 0.25;
      const gy = (-tl - 2 * tc - tr + bl + 2 * bc + br) * 0.25;
      const mag = Math.hypot(gx, gy);
      const idx = r * cols + c;
      mags[idx] = mag;
      angles[idx] = (Math.atan2(gy, gx) * 180) / Math.PI;
    }
  }

  const cells: AsciiCell[] = new Array(cols * rows);
  const lines: string[] = new Array(rows);

  for (let r = 0; r < rows; r++) {
    let rowChars = "";
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const mag = mags[idx]!;
      let ch = " ";
      let cr = style.fg[0];
      let cg = style.fg[1];
      let cb = style.fg[2];

      if (mag >= threshold) {
        // Check if neighboring strong edges exist in orthogonal directions -> junction '+'
        const hStrong = (c > 0 && mags[idx - 1]! >= threshold) || (c + 1 < cols && mags[idx + 1]! >= threshold);
        const vStrong = (r > 0 && mags[idx - cols]! >= threshold) || (r + 1 < rows && mags[idx + cols]! >= threshold);
        if (hStrong && vStrong && Math.abs(Math.abs(angles[idx]!) - 45) < 25) {
          ch = unicode ? "┼" : "+";
        } else {
          ch = edgeGlyph(angles[idx]!, unicode);
        }

        if (settings.theme === "color-edge") {
          const ri = idx * 3;
          cr = Math.max(40, rgb[ri] ?? 220);
          cg = Math.max(40, rgb[ri + 1] ?? 220);
          cb = Math.max(40, rgb[ri + 2] ?? 220);
        }
      } else if (fillWeight > 0.01) {
        const val = settings.theme === "ink-paper" ? 1 - luma[idx]! : luma[idx]!;
        if (val > 1 - fillWeight * 1.4) {
          const fIdx = Math.min(FILL_RAMP.length - 1, Math.floor(val * FILL_RAMP.length));
          ch = FILL_RAMP[fIdx]!;
          cr = style.subtle[0];
          cg = style.subtle[1];
          cb = style.subtle[2];
        }
      }

      cells[idx] = { ch, r: cr, g: cg, b: cb };
      rowChars += ch;
    }
    lines[r] = rowChars;
  }

  return { cols, rows, lines, cells, bgCss: style.bgCss };
}
