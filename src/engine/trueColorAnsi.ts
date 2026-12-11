import { CHARACTER_RAMPS, type AsciiCell, type AsciiTextOutput, type GridSample, type TrueColorAnsiSettings } from "./types";

/**
 * Mode 2: TrueColor ANSI ASCII (24-bit RGB)
 * Maps luminance to density ramp characters and assigns 24-bit RGB foreground (+ optional tinted background).
 */
export function renderTrueColorAnsi(sample: GridSample, settings: TrueColorAnsiSettings): AsciiTextOutput {
  const { cols, rows, rgb, luma } = sample;
  const ramp = CHARACTER_RAMPS[settings.ramp] || CHARACTER_RAMPS.dense;
  const rampMax = ramp.length - 1;
  const cells: AsciiCell[] = new Array(cols * rows);
  const lines: string[] = new Array(rows);
  const bgScale = Math.max(0, Math.min(1, settings.bgOpacity));

  for (let r = 0; r < rows; r++) {
    let rowStr = "";
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const ri = idx * 3;
      const lum = luma[idx] ?? 0;
      const ch = ramp[Math.min(rampMax, Math.max(0, Math.round(lum * rampMax)))]!;

      let cr = rgb[ri] ?? 0;
      let cg = rgb[ri + 1] ?? 0;
      let cb = rgb[ri + 2] ?? 0;

      if (settings.colorMode === "mono-green") {
        cr = Math.round(24 + lum * 72);
        cg = Math.round(60 + lum * 195);
        cb = Math.round(32 + lum * 90);
      } else if (settings.colorMode === "mono-amber") {
        cr = Math.round(80 + lum * 175);
        cg = Math.round(48 + lum * 136);
        cb = Math.round(8 + lum * 32);
      } else if (settings.colorMode === "mono-bw") {
        const bw = Math.round(35 + lum * 220);
        cr = bw;
        cg = bw;
        cb = bw;
      }

      const cell: AsciiCell = { ch, r: cr, g: cg, b: cb };
      if (settings.colorMode === "fg-bg" && bgScale > 0.01) {
        cell.bgR = Math.round(cr * bgScale);
        cell.bgG = Math.round(cg * bgScale);
        cell.bgB = Math.round(cb * bgScale);
      }

      cells[idx] = cell;
      rowStr += ch;
    }
    lines[r] = rowStr;
  }

  return {
    cols,
    rows,
    lines,
    cells,
    bgCss: settings.colorMode === "mono-amber" ? "#110b04" : settings.colorMode === "mono-bw" ? "#070709" : "#07090d",
  };
}

/**
 * Generates an ANSI 24-bit TrueColor escape-sequence string ready for `.ans` export or terminal playback.
 * Coalesces identical consecutive colors to keep output compact.
 */
export function toAnsiString(output: AsciiTextOutput, includeBg = true): string {
  const { cols, rows, cells } = output;
  const parts: string[] = [];

  for (let r = 0; r < rows; r++) {
    let prevFg = "";
    let prevBg = "";
    for (let c = 0; c < cols; c++) {
      const cell = cells[r * cols + c]!;
      const fgKey = `${cell.r};${cell.g};${cell.b}`;
      const bgKey = includeBg && cell.bgR !== undefined ? `${cell.bgR};${cell.bgG};${cell.bgB}` : "";

      if (fgKey !== prevFg || bgKey !== prevBg) {
        if (bgKey) {
          parts.push(`\x1b[38;2;${fgKey};48;2;${bgKey}m`);
        } else if (prevBg) {
          parts.push(`\x1b[49;38;2;${fgKey}m`);
        } else {
          parts.push(`\x1b[38;2;${fgKey}m`);
        }
        prevFg = fgKey;
        prevBg = bgKey;
      }
      parts.push(cell.ch);
    }
    parts.push("\x1b[0m");
    if (r < rows - 1) parts.push("\n");
  }

  return parts.join("");
}
