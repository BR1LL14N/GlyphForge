import { clamp, clamp01 } from "./sampler";
import { CHARACTER_RAMPS, type AsciiCell, type AsciiTextOutput, type GridSample, type Sdf3dSettings } from "./types";

const DEG2RAD = Math.PI / 180;

function lightDirection(azDeg: number, elDeg: number): [number, number, number] {
  const az = azDeg * DEG2RAD;
  const el = elDeg * DEG2RAD;
  const cosEl = Math.cos(el);
  return [cosEl * Math.sin(az), Math.sin(el), cosEl * Math.cos(az)];
}

/**
 * Mode 4A: Photo/Video -> 3D Heightfield Relief Shader.
 * Treats input luminance as an elevation surface z(x, y), computes smoothed 3D surface normals,
 * rotates slightly with camera yaw/pitch, applies Lambertian + specular Phong lighting, and
 * maps shading to ASCII characters.
 */
function renderRelief3d(sample: GridSample, settings: Sdf3dSettings, timeSec: number): AsciiTextOutput {
  const { cols, rows, luma, rgb } = sample;
  const ramp = CHARACTER_RAMPS[settings.ramp] || CHARACTER_RAMPS.donut;
  const rampMax = ramp.length - 1;
  const depthScale = clamp(settings.reliefDepth, 0.2, 8.0);
  const specWeight = clamp(settings.specular, 0, 2.0);

  const yaw = (settings.yawDeg + (settings.autoSpin ? Math.sin(timeSec * 0.9) * 14 : 0)) * DEG2RAD;
  const pitch = (settings.pitchDeg + (settings.autoSpin ? Math.cos(timeSec * 0.7) * 8 : 0)) * DEG2RAD;
  const [lx, ly, lz] = lightDirection(
    settings.lightAzimuthDeg + (settings.autoSpin ? timeSec * 45 : 0),
    settings.lightElevationDeg,
  );

  // Compute min/max luma so flat/dark images still normalize into clear 3D relief
  let minL = 1;
  let maxL = 0;
  for (let i = 0; i < luma.length; i++) {
    const v = luma[i]!;
    if (v < minL) minL = v;
    if (v > maxL) maxL = v;
  }
  const span = Math.max(0.08, maxL - minL);

  const heightAt = (c: number, r: number): number => {
    const cc = c < 0 ? 0 : c >= cols ? cols - 1 : c;
    const rr = r < 0 ? 0 : r >= rows ? rows - 1 : r;
    const raw = luma[rr * cols + cc] ?? 0;
    return ((raw - minL) / span) * depthScale;
  };

  // Gentle 3x3 Gaussian blur on heightfield for smooth 3D normals
  const smoothZ = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      smoothZ[r * cols + c] =
        (heightAt(c - 1, r - 1) + 2 * heightAt(c, r - 1) + heightAt(c + 1, r - 1) +
          2 * heightAt(c - 1, r) + 4 * heightAt(c, r) + 2 * heightAt(c + 1, r) +
          heightAt(c - 1, r + 1) + 2 * heightAt(c, r + 1) + heightAt(c + 1, r + 1)) /
        16;
    }
  }

  const zAt = (c: number, r: number): number => {
    const cc = c < 0 ? 0 : c >= cols ? cols - 1 : c;
    const rr = r < 0 ? 0 : r >= rows ? rows - 1 : r;
    return smoothZ[rr * cols + cc]!;
  };

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const cells: AsciiCell[] = new Array(cols * rows);
  const lines: string[] = new Array(rows);

  for (let r = 0; r < rows; r++) {
    let rowStr = "";
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const dzdx = (zAt(c + 1, r) - zAt(c - 1, r)) * 0.5;
      const dzdy = (zAt(c, r + 1) - zAt(c, r - 1)) * 0.5;

      // Local normal tilted slightly by camera yaw/pitch
      const nx0 = -dzdx;
      const ny0 = dzdy;
      const nz0 = 1.0;

      // Rotate normal by yaw (Y-axis) and pitch (X-axis)
      const nx1 = nx0 * cosY + nz0 * sinY;
      const nz1 = -nx0 * sinY + nz0 * cosY;
      const ny2 = ny0 * cosP - nz1 * sinP;
      const nz2 = ny0 * sinP + nz1 * cosP;

      const invLen = 1 / (Math.hypot(nx1, ny2, nz2) || 1);
      const nx = nx1 * invLen;
      const ny = ny2 * invLen;
      const nz = nz2 * invLen;

      const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
      // Blinn-Phong half-vector with view = (0, 0, 1)
      const hx = lx;
      const hy = ly;
      const hz = lz + 1;
      const hInv = 1 / (Math.hypot(hx, hy, hz) || 1);
      const spec = Math.pow(Math.max(0, nx * hx * hInv + ny * hy * hInv + nz * hz * hInv), 22) * specWeight;

      const baseLum = luma[idx] ?? 0;
      const shade = clamp01(0.14 + diff * 0.72 + spec * 0.55 + baseLum * 0.16);
      const ch = ramp[Math.min(rampMax, Math.floor(shade * rampMax))]!;

      let cr: number;
      let cg: number;
      let cb: number;
      if (settings.useSourceColor) {
        const ri = idx * 3;
        const boost = 0.45 + shade * 0.9;
        cr = clamp(Math.round((rgb[ri] ?? 120) * boost + spec * 90), 20, 255);
        cg = clamp(Math.round((rgb[ri + 1] ?? 120) * boost + spec * 90), 20, 255);
        cb = clamp(Math.round((rgb[ri + 2] ?? 120) * boost + spec * 90), 20, 255);
      } else {
        cr = clamp(Math.round(70 + shade * 185), 40, 255);
        cg = clamp(Math.round(95 + shade * 160), 40, 255);
        cb = clamp(Math.round(135 + shade * 120), 60, 255);
      }

      cells[idx] = { ch, r: cr, g: cg, b: cb };
      rowStr += ch;
    }
    lines[r] = rowStr;
  }

  return { cols, rows, lines, cells, bgCss: "#06080d" };
}

function sdTorus(px: number, py: number, pz: number, majorR: number, minorR: number): number {
  const qx = Math.hypot(px, pz) - majorR;
  return Math.hypot(qx, py) - minorR;
}

function sdBox(px: number, py: number, pz: number, b: number): number {
  const qx = Math.abs(px) - b;
  const qy = Math.abs(py) - b;
  const qz = Math.abs(pz) - b;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0));
  const inside = Math.min(Math.max(qx, qy, qz), 0);
  return outside + inside;
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function evalSceneSdfPrecomputed(
  x: number,
  y: number,
  z: number,
  scene: Sdf3dSettings["scene"],
  ca: number,
  sa: number,
  cb: number,
  sb: number,
  mO: number,
  mCos: number,
  mSin: number,
  t15: number,
  t11: number,
): number {
  const x1 = x * ca + z * sa;
  const z1 = -x * sa + z * ca;
  const y2 = y * cb - z1 * sb;
  const z2 = y * sb + z1 * cb;

  if (scene === "cube") {
    return sdBox(x1, y2, z2, 0.72) - 0.1;
  }
  if (scene === "metaballs") {
    const d1 = Math.hypot(x1 - mO, y2, z2) - 0.56;
    const d2 = Math.hypot(x1 + mO, y2 * 0.9 - mCos, z2) - 0.52;
    const d3 = Math.hypot(x1, y2 + mSin, z2) - 0.42;
    return smin(smin(d1, d2, 0.45), d3, 0.45);
  }
  if (scene === "terrain") {
    const wave = Math.sin(x * 2.1 + t15) * 0.34 + Math.cos(z * 2.1 - t11) * 0.34;
    return y + 0.65 - wave;
  }
  return sdTorus(x1, y2, z2, 0.92, 0.38);
}

function estimateNormalPrecomputed(
  x: number,
  y: number,
  z: number,
  scene: Sdf3dSettings["scene"],
  ca: number,
  sa: number,
  cb: number,
  sb: number,
  mO: number,
  mCos: number,
  mSin: number,
  t15: number,
  t11: number,
): [number, number, number] {
  const e = 0.005;
  const nx =
    evalSceneSdfPrecomputed(x + e, y, z, scene, ca, sa, cb, sb, mO, mCos, mSin, t15, t11) -
    evalSceneSdfPrecomputed(x - e, y, z, scene, ca, sa, cb, sb, mO, mCos, mSin, t15, t11);
  const ny =
    evalSceneSdfPrecomputed(x, y + e, z, scene, ca, sa, cb, sb, mO, mCos, mSin, t15, t11) -
    evalSceneSdfPrecomputed(x, y - e, z, scene, ca, sa, cb, sb, mO, mCos, mSin, t15, t11);
  const nz =
    evalSceneSdfPrecomputed(x, y, z + e, scene, ca, sa, cb, sb, mO, mCos, mSin, t15, t11) -
    evalSceneSdfPrecomputed(x, y, z - e, scene, ca, sa, cb, sb, mO, mCos, mSin, t15, t11);
  const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
  return [nx * inv, ny * inv, nz * inv];
}

/**
 * Mode 4: Raymarched 3D SDF ASCII (donut.c style) + Photo/Video 3D Depth Relief Shader.
 */
export function renderSdf3d(
  sample: GridSample | null,
  settings: Sdf3dSettings,
  timeSec: number,
  proceduralDims: { cols: number; rows: number } = { cols: 88, rows: 42 },
  cellAspect = 0.52,
): AsciiTextOutput {
  if (settings.scene === "relief" && sample) {
    return renderRelief3d(sample, settings, timeSec);
  }

  const cols = sample ? sample.cols : clamp(Math.round(proceduralDims.cols), 24, 240);
  const rows = sample ? sample.rows : clamp(Math.round(proceduralDims.rows), 16, 180);
  const ramp = CHARACTER_RAMPS[settings.ramp] || CHARACTER_RAMPS.donut;
  const rampMax = ramp.length - 1;

  const rotA = settings.yawDeg * DEG2RAD + (settings.autoSpin ? timeSec * 1.15 : 0);
  const rotB = settings.pitchDeg * DEG2RAD + (settings.autoSpin ? timeSec * 0.72 : 0);
  const cosA = Math.cos(rotA);
  const sinA = Math.sin(rotA);
  const cosB = Math.cos(rotB);
  const sinB = Math.sin(rotB);
  const mO = Math.sin(timeSec * 1.4) * 0.65;
  const mCos = Math.cos(timeSec) * 0.25;
  const mSin = Math.sin(timeSec * 1.1) * 0.45;
  const t15 = timeSec * 1.5;
  const t11 = timeSec * 1.1;

  const [lx, ly, lz] = lightDirection(settings.lightAzimuthDeg, settings.lightElevationDeg);
  const specWeight = clamp(settings.specular, 0, 2.0);
  const aspectRatio = (cols * cellAspect) / Math.max(1, rows);

  const cells: AsciiCell[] = new Array(cols * rows);
  const lines: string[] = new Array(rows);

  const camZ = settings.scene === "terrain" ? -3.4 : -3.1;
  const camY = settings.scene === "terrain" ? 0.55 : 0.0;
  // Analytical bounding sphere radius^2 around origin for bounded scenes skips empty rays in 4 flops
  const boundSq = settings.scene === "terrain" ? -1 : 1.55 * 1.55;
  const bgCell: AsciiCell = { ch: " ", r: 16, g: 20, b: 28 };

  for (let r = 0; r < rows; r++) {
    let rowStr = "";
    const uvY = 1 - ((r + 0.5) / rows) * 2;
    const rowBase = r * cols;
    for (let c = 0; c < cols; c++) {
      const uvX = (((c + 0.5) / cols) * 2 - 1) * aspectRatio;
      const rInv = 1 / Math.hypot(uvX, uvY, 1.55);
      const rdx = uvX * rInv;
      const rdy = uvY * rInv;
      const rdz = 1.55 * rInv;

      const idx = rowBase + c;
      let t = 0;
      let hit = false;

      if (boundSq > 0) {
        // Ray from (0, camY, camZ) to sphere centered at origin: bDot = rdy*camY + rdz*camZ
        const bProj = -(rdy * camY + rdz * camZ);
        const origSq = camY * camY + camZ * camZ;
        const dSq = origSq - bProj * bProj;
        if (dSq > boundSq) {
          cells[idx] = bgCell;
          rowStr += " ";
          continue;
        }
        // Start marching cleanly near the front edge of the bounding sphere
        t = Math.max(0, bProj - Math.sqrt(boundSq - dSq));
      }

      for (let step = 0; step < 26; step++) {
        const px = rdx * t;
        const py = camY + rdy * t;
        const pz = camZ + rdz * t;
        const d = evalSceneSdfPrecomputed(px, py, pz, settings.scene, cosA, sinA, cosB, sinB, mO, mCos, mSin, t15, t11);
        if (d < 0.014) {
          hit = true;
          break;
        }
        t += d;
        if (t > 7.5) break;
      }

      if (!hit) {
        cells[idx] = bgCell;
        rowStr += " ";
        continue;
      }

      const hx = rdx * t;
      const hy = camY + rdy * t;
      const hz = camZ + rdz * t;
      const [nx, ny, nz] = estimateNormalPrecomputed(hx, hy, hz, settings.scene, cosA, sinA, cosB, sinB, mO, mCos, mSin, t15, t11);

      const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
      const hvx = lx;
      const hvy = ly;
      const hvz = lz - 1;
      const hvInv = 1 / (Math.hypot(hvx, hvy, hvz) || 1);
      const spec = Math.pow(Math.max(0, nx * hvx * hvInv + ny * hvy * hvInv + nz * hvz * hvInv), 24) * specWeight;

      const shade = clamp01(0.08 + diff * 0.78 + spec * 0.65);
      const ch = ramp[Math.min(rampMax, Math.max(1, Math.round(shade * rampMax)))]!;

      // Normal-iridescent palette shading
      const cr = clamp(Math.round((0.5 + 0.5 * nx) * (110 + shade * 145) + spec * 75), 35, 255);
      const cg = clamp(Math.round((0.5 + 0.5 * ny) * (120 + shade * 135) + spec * 75), 55, 255);
      const cb = clamp(Math.round((0.5 + 0.5 * -nz) * (135 + shade * 120) + spec * 85), 75, 255);

      cells[idx] = { ch, r: cr, g: cg, b: cb };
      rowStr += ch;
    }
    lines[r] = rowStr;
  }

  return { cols, rows, lines, cells, bgCss: "#05070b" };
}
