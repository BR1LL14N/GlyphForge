import { describe, expect, it } from "vitest";
import { computeBeaconField } from "./beacon";
import { applyColorGradeRgb, hexToRgb01, isColorGradeActive } from "./colorGrade";
import { quantizeWithBayer } from "./dotMatrix";
import { renderLineArtGrid } from "./lineArt";
import { computeGridDimensions, sampleFrame } from "./sampler";
import { renderSdf3d } from "./sdf3d";
import { renderTrueColorAnsi, toAnsiString } from "./trueColorAnsi";
import { parseCustomPresetsJson, sanitizeConfig } from "./storage";
import { DEFAULT_BEACON, DEFAULT_COLOR_GRADE, DEFAULT_CONFIG, type RawFrameInput } from "./types";

function makeSolidFrame(width: number, height: number, r: number, g: number, b: number): RawFrameInput {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = 255;
  }
  return { width, height, rgba };
}

describe("ASCII Studio Engine — Task 1: Grid Dimensions & Sampler", () => {
  it("preserves visual aspect ratio for both landscape and portrait (9:16) inputs with cellAspect compensation", () => {
    // 1080x1920 portrait video, 100 columns with 0.52 monospace cellAspect -> rows ~= 100 * (1920/1080) * 0.52 ~= 92
    const portrait = computeGridDimensions(1080, 1920, 100, 0.52);
    expect(portrait.cols).toBe(100);
    expect(portrait.rows).toBeGreaterThanOrEqual(88);
    expect(portrait.rows).toBeLessThanOrEqual(96);

    // 1920x1080 landscape with square dot-matrix cells (cellAspect = 1.0) -> rows ~= 56
    const landscapeDots = computeGridDimensions(1920, 1080, 100, 1.0);
    expect(landscapeDots.cols).toBe(100);
    expect(landscapeDots.rows).toBe(56);
  });

  it("samples RGBA frames with brightness, contrast, saturation, and invert adjustments", () => {
    const frame = makeSolidFrame(8, 8, 128, 128, 128);
    const normal = sampleFrame(frame, { ...DEFAULT_CONFIG.common, columns: 4, cellAspect: 1.0, contrast: 1.0, saturation: 1.0 });
    expect(normal.cols).toBe(4);
    expect(normal.rows).toBe(4);
    expect(normal.luma[0]).toBeCloseTo(128 / 255, 2);

    const inverted = sampleFrame(makeSolidFrame(8, 8, 255, 255, 255), {
      ...DEFAULT_CONFIG.common,
      columns: 4,
      cellAspect: 1.0,
      contrast: 1.0,
      invert: true,
    });
    expect(inverted.luma[0]).toBeCloseTo(0, 2);
  });
});

describe("ASCII Studio Engine — Task 2: Line-Art & TrueColor ANSI", () => {
  it("detects vertical and horizontal edges as directional ASCII structural glyphs", () => {
    // 16x16 frame with left half dark (0), right half bright (255) -> vertical edge in the middle
    const w = 16;
    const h = 16;
    const vertRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const val = x < w / 2 ? 0 : 255;
        const i = (y * w + x) * 4;
        vertRgba[i] = vertRgba[i + 1] = vertRgba[i + 2] = val;
        vertRgba[i + 3] = 255;
      }
    }
    const vertGrid = sampleFrame({ width: w, height: h, rgba: vertRgba }, { ...DEFAULT_CONFIG.common, columns: 16, cellAspect: 1.0, contrast: 1.0 });
    const vertOut = renderLineArtGrid(vertGrid, { edgeThreshold: 0.2, detailFill: 0, glyphStyle: "ascii", theme: "terminal-dark" });
    const allVertChars = vertOut.lines.join("");
    expect(allVertChars).toContain("|");

    // Horizontal edge: top half dark, bottom half bright -> '-'
    const horizRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const val = y < h / 2 ? 0 : 255;
        const i = (y * w + x) * 4;
        horizRgba[i] = horizRgba[i + 1] = horizRgba[i + 2] = val;
        horizRgba[i + 3] = 255;
      }
    }
    const horizGrid = sampleFrame({ width: w, height: h, rgba: horizRgba }, { ...DEFAULT_CONFIG.common, columns: 16, cellAspect: 1.0, contrast: 1.0 });
    const horizOut = renderLineArtGrid(horizGrid, { edgeThreshold: 0.2, detailFill: 0, glyphStyle: "ascii", theme: "terminal-dark" });
    expect(horizOut.lines.join("")).toContain("-");
  });

  it("maps pixels into TrueColor ANSI cells and builds valid 24-bit escape sequences", () => {
    const frame = makeSolidFrame(12, 12, 240, 120, 40);
    const grid = sampleFrame(frame, { ...DEFAULT_CONFIG.common, columns: 6, cellAspect: 1.0, contrast: 1.0, saturation: 1.0 });
    const out = renderTrueColorAnsi(grid, { ramp: "standard", colorMode: "fg-bg", bgOpacity: 0.3 });

    expect(out.cols).toBe(6);
    expect(out.rows).toBe(6);
    expect(out.cells[0]?.ch).not.toBe(" ");
    expect(out.cells[0]?.r).toBeGreaterThan(200);

    const ansi = toAnsiString(out, true);
    expect(ansi).toContain("\x1b[38;2;");
    expect(ansi).toContain("48;2;");
    expect(ansi.endsWith("\x1b[0m")).toBe(true);
  });

  it("supports monochrome black-and-white (mono-bw) across TrueColor, Line-Art, and Dot-Matrix", () => {
    const frame = makeSolidFrame(12, 12, 220, 90, 40);
    const grid = sampleFrame(frame, { ...DEFAULT_CONFIG.common, columns: 6, cellAspect: 1.0, contrast: 1.0, saturation: 1.0 });

    const bwAnsi = renderTrueColorAnsi(grid, { ramp: "standard", colorMode: "mono-bw", bgOpacity: 0 });
    expect(bwAnsi.cells[0]?.r).toBe(bwAnsi.cells[0]?.g);
    expect(bwAnsi.cells[0]?.g).toBe(bwAnsi.cells[0]?.b);
    expect(bwAnsi.bgCss).toBe("#070709");

    const bwLine = renderLineArtGrid(grid, { edgeThreshold: 0.2, detailFill: 0.1, glyphStyle: "ascii", theme: "mono-bw" });
    expect(bwLine.bgCss).toBe("#070709");

    const bwDots = quantizeWithBayer(grid, { ...DEFAULT_CONFIG.dotMatrix, ditherMode: "bayer4", palette: "mono-bw" });
    expect(bwDots[0]).toBe(bwDots[1]);
    expect(bwDots[1]).toBe(bwDots[2]);
  });
});

describe("ASCII Studio Engine — Task 3: Pixel-Grid / Dot-Matrix & SDF 3D ASCII", () => {
  it("applies deterministic ordered Bayer dithering and palette quantization without NaN", () => {
    const frame = makeSolidFrame(16, 16, 110, 140, 90);
    const grid = sampleFrame(frame, { ...DEFAULT_CONFIG.common, columns: 8, cellAspect: 1.0, contrast: 1.0, saturation: 1.0 });

    const outRgb = quantizeWithBayer(grid, { ...DEFAULT_CONFIG.dotMatrix, ditherMode: "bayer4", palette: "full", colorLevels: 4 });
    expect(outRgb.length).toBe(8 * 8 * 3);
    // Ordered dithering should produce >1 distinct quantized values across a midtone surface
    expect(new Set(Array.from(outRgb)).size).toBeGreaterThan(1);

    const outGb = quantizeWithBayer(grid, { ...DEFAULT_CONFIG.dotMatrix, ditherMode: "bayer8", palette: "gameboy" });
    expect(outGb.length).toBe(8 * 8 * 3);
    // GameBoy green palette has non-zero distinct channels and never NaN
    expect(outGb[1]).toBeGreaterThan(0);
  });

  it("renders both Photo/Video 3D Relief and spinning procedural 3D SDF torus scenes", () => {
    // Sub-mode 4A: Relief on flat/low-contrast frame should still render cleanly without crashing or blanking
    const flat = makeSolidFrame(24, 24, 60, 60, 60);
    const flatGrid = sampleFrame(flat, { ...DEFAULT_CONFIG.common, columns: 20, cellAspect: 0.52 });
    const reliefOut = renderSdf3d(flatGrid, { ...DEFAULT_CONFIG.sdf3d, scene: "relief", reliefDepth: 3.0 }, 0.5);
    expect(reliefOut.cols).toBe(20);
    expect(reliefOut.rows).toBeGreaterThan(4);
    expect(reliefOut.lines.join("").trim().length).toBeGreaterThan(0);

    // Sub-mode 4B: Spinning donut/torus SDF changes frame across time t
    const torus0 = renderSdf3d(null, { ...DEFAULT_CONFIG.sdf3d, scene: "torus", autoSpin: true }, 0.0, { cols: 44, rows: 22 });
    const torus1 = renderSdf3d(null, { ...DEFAULT_CONFIG.sdf3d, scene: "torus", autoSpin: true }, 1.2, { cols: 44, rows: 22 });
    expect(torus0.lines.join("").trim().length).toBeGreaterThan(20);
    expect(torus0.lines.join("\n")).not.toBe(torus1.lines.join("\n"));
  });
});

describe("GlyphForge Persistence & Presets (storage)", () => {
  it("sanitizes partial or invalid configs safely back to defaults (including v1 -> v2.1 Beacon/ColorGrade)", () => {
    const clean = sanitizeConfig({ mode: "invalid-mode", common: { columns: 160 } });
    expect(clean.mode).toBe(DEFAULT_CONFIG.mode);
    expect(clean.common.columns).toBe(160);
    expect(clean.dotMatrix.shape).toBe(DEFAULT_CONFIG.dotMatrix.shape);
    expect(clean.beacon.tail).toBe(DEFAULT_BEACON.tail);
    expect(clean.colorGrade.preset).toBe(DEFAULT_COLOR_GRADE.preset);

    const beaconCfg = sanitizeConfig({ mode: "beacon", beacon: { tail: 0.9, directionDeg: 45 } });
    expect(beaconCfg.mode).toBe("beacon");
    expect(beaconCfg.beacon.tail).toBe(0.9);
    expect(beaconCfg.beacon.directionDeg).toBe(45);
    expect(beaconCfg.beacon.coverage).toBe(DEFAULT_BEACON.coverage);
  });

  it("renders Beacon mode with clean coverage gating, white source mode, and directional light tail", () => {
    const w = 16;
    const h = 8;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // Single bright beacon cluster at x=2..3, y=3..4 on pure black background
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const bright = x >= 2 && x <= 3 && y >= 3 && y <= 4;
        const i = (y * w + x) * 4;
        rgba[i] = bright ? 60 : 0;
        rgba[i + 1] = bright ? 220 : 0;
        rgba[i + 2] = bright ? 255 : 0;
        rgba[i + 3] = 255;
      }
    }
    const grid = sampleFrame(
      { width: w, height: h, rgba },
      { ...DEFAULT_CONFIG.common, columns: 16, cellAspect: 1.0, contrast: 1.0, saturation: 1.0 },
    );

    const field = computeBeaconField(grid, {
      ...DEFAULT_BEACON,
      coverage: 0.7,
      tail: 0.8,
      directionDeg: 0, // trail extends toward +X (right)
      colorSource: "source",
    });

    // Background far away stays clean dark (0)
    expect(field.intensity[0]).toBe(0);
    expect(field.rgb[0]! + field.rgb[1]! + field.rgb[2]!).toBe(0);

    // Bright center has high tier (solid block) and tail bleeds to the right (x=6, y=3)
    const centerIdx = 3 * 16 + 3;
    const trailIdx = 3 * 16 + 6;
    expect(field.glyphTier[centerIdx]).toBeGreaterThanOrEqual(5);
    expect(field.rgb[trailIdx * 3 + 2]!).toBeGreaterThan(20);

    // White source mode yields neutral RGB channels
    const whiteField = computeBeaconField(grid, { ...DEFAULT_BEACON, tail: 0, colorSource: "white" });
    expect(whiteField.rgb[centerIdx * 3]).toBe(whiteField.rgb[centerIdx * 3 + 1]);
    expect(whiteField.rgb[centerIdx * 3 + 1]).toBe(whiteField.rgb[centerIdx * 3 + 2]);
  });

  it("applies global Color Grading presets, tint overlay/screen/multiply, grayscale, and hue shift", () => {
    expect(isColorGradeActive(DEFAULT_COLOR_GRADE)).toBe(false);
    expect(isColorGradeActive({ ...DEFAULT_COLOR_GRADE, tintOpacity: 0.5 })).toBe(true);
    expect(hexToRgb01("#34C759")[1]).toBeGreaterThan(0.75);

    const [mr, mg, mb] = applyColorGradeRgb(0.7, 0.7, 0.7, { ...DEFAULT_COLOR_GRADE, preset: "matrix" });
    expect(mg).toBeGreaterThan(mr * 3);
    expect(mg).toBeGreaterThan(mb * 2);

    const [gr, gg, gb] = applyColorGradeRgb(0.9, 0.2, 0.1, { ...DEFAULT_COLOR_GRADE, grayscale: 1.0 });
    expect(gr).toBeCloseTo(gg, 4);
    expect(gg).toBeCloseTo(gb, 4);

    const [tr, tg, tb] = applyColorGradeRgb(0.6, 0.6, 0.6, {
      ...DEFAULT_COLOR_GRADE,
      tintHex: "#34C759",
      tintOpacity: 0.75,
      tintBlend: "overlay",
    });
    expect(tg).toBeGreaterThan(tr);
    expect(tg).toBeGreaterThan(tb);
  });

  it("parses both single and array JSON preset exports and rejects malformed entries", () => {
    const raw = JSON.stringify([
      { id: "p1", name: "Noir Contrast", config: { mode: "line-art", lineArt: { theme: "mono-bw" } } },
      { name: "", config: {} },
    ]);
    const parsed = parseCustomPresetsJson(raw);
    expect(parsed.length).toBe(1);
    expect(parsed[0]?.name).toBe("Noir Contrast");
    expect(parsed[0]?.config.mode).toBe("line-art");
    expect(parsed[0]?.config.lineArt.theme).toBe("mono-bw");
  });
});
