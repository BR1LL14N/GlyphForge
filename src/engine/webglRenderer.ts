import {
  FILTER_PRESET_INDEX,
  GRADIENT_MAP_INDEX,
  hexToRgb01,
  isColorGradeActive,
  TINT_BLEND_INDEX,
} from "./colorGrade";
import { clamp, computeGridDimensions } from "./sampler";
import {
  CHARACTER_RAMPS,
  type PalettePreset,
  type SourceKind,
  type StudioConfig,
} from "./types";

const FULLSCREEN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const COLOR_ADJUST_GLSL = `
uniform sampler2D u_srcTex;
uniform vec2 u_srcSize;
uniform vec2 u_grid;
uniform float u_invGamma;
uniform float u_contrast;
uniform float u_brightness;
uniform float u_saturation;
uniform float u_invert;
uniform float u_splitPos;

vec4 sampleAdjusted(vec2 uv) {
  float scaleRatio = max(u_srcSize.x / max(1.0, u_grid.x), u_srcSize.y / max(1.0, u_grid.y));
  float lod = max(0.0, log2(max(1.0, scaleRatio)) - 0.35);
  vec3 c = textureLod(u_srcTex, clamp(uv, 0.0005, 0.9995), lod).rgb;
  if (abs(u_invGamma - 1.0) > 0.005) {
    c = pow(clamp(c, 0.0, 1.0), vec3(u_invGamma));
  }
  c = clamp((c - 0.5) * u_contrast + 0.5 + u_brightness, 0.0, 1.0);
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  if (abs(u_saturation - 1.0) > 0.005) {
    c = clamp(vec3(lum) + (c - vec3(lum)) * u_saturation, 0.0, 1.0);
    lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  }
  if (u_invert > 0.5) {
    c = 1.0 - c;
    lum = 1.0 - lum;
  }
  return vec4(c, lum);
}

float sampleGlyph(sampler2D atlas, int glyphIdx, int glyphCount, vec2 cellUv) {
  float u = (float(glyphIdx) + clamp(cellUv.x, 0.04, 0.96)) / float(max(1, glyphCount));
  return texture(atlas, vec2(u, clamp(cellUv.y, 0.02, 0.98))).a;
}
`;

const LINE_ART_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${COLOR_ADJUST_GLSL}
uniform sampler2D u_atlasTex;
uniform int u_glyphCount;
uniform float u_edgeThreshold;
uniform float u_detailFill;
uniform int u_theme; // 0:term, 1:color-edge, 2:blueprint, 3:ink-paper, 4:mono-bw

void sobelAt(vec2 centerUv, vec2 stepUv, out float mag, out float angDeg, out vec3 centerRgb, out float centerLum) {
  float tl = sampleAdjusted(centerUv + vec2(-stepUv.x, -stepUv.y)).a;
  float tc = sampleAdjusted(centerUv + vec2(0.0, -stepUv.y)).a;
  float tr = sampleAdjusted(centerUv + vec2(stepUv.x, -stepUv.y)).a;
  float ml = sampleAdjusted(centerUv + vec2(-stepUv.x, 0.0)).a;
  vec4 mc = sampleAdjusted(centerUv);
  float mr = sampleAdjusted(centerUv + vec2(stepUv.x, 0.0)).a;
  float bl = sampleAdjusted(centerUv + vec2(-stepUv.x, stepUv.y)).a;
  float bc = sampleAdjusted(centerUv + vec2(0.0, stepUv.y)).a;
  float br = sampleAdjusted(centerUv + vec2(stepUv.x, stepUv.y)).a;

  centerRgb = mc.rgb;
  centerLum = mc.a;
  float gx = (-tl + tr - 2.0 * ml + 2.0 * mr - bl + br) * 0.25;
  float gy = (-tl - 2.0 * tc - tr + bl + 2.0 * bc + br) * 0.25;
  mag = length(vec2(gx, gy));
  angDeg = degrees(atan(gy, gx));
}

float sobelMagQuick(vec2 centerUv, vec2 stepUv) {
  float tl = sampleAdjusted(centerUv + vec2(-stepUv.x, -stepUv.y)).a;
  float tc = sampleAdjusted(centerUv + vec2(0.0, -stepUv.y)).a;
  float tr = sampleAdjusted(centerUv + vec2(stepUv.x, -stepUv.y)).a;
  float ml = sampleAdjusted(centerUv + vec2(-stepUv.x, 0.0)).a;
  float mr = sampleAdjusted(centerUv + vec2(stepUv.x, 0.0)).a;
  float bl = sampleAdjusted(centerUv + vec2(-stepUv.x, stepUv.y)).a;
  float bc = sampleAdjusted(centerUv + vec2(0.0, stepUv.y)).a;
  float br = sampleAdjusted(centerUv + vec2(stepUv.x, stepUv.y)).a;
  float gx = (-tl + tr - 2.0 * ml + 2.0 * mr - bl + br) * 0.25;
  float gy = (-tl - 2.0 * tc - tr + bl + 2.0 * bc + br) * 0.25;
  return length(vec2(gx, gy));
}

void main() {
  if (u_splitPos > 0.0 && v_uv.x < u_splitPos) {
    fragColor = vec4(textureLod(u_srcTex, clamp(v_uv, 0.0005, 0.9995), 0.0).rgb, 1.0);
    return;
  }
  vec2 cellCoord = floor(v_uv * u_grid);
  vec2 cellUv = fract(v_uv * u_grid);
  vec2 stepUv = 1.0 / u_grid;
  vec2 centerUv = (cellCoord + 0.5) * stepUv;

  vec3 bgCol = vec3(11.0, 15.0, 16.0) / 255.0;
  vec3 fgDef = vec3(126.0, 249.0, 178.0) / 255.0;
  vec3 subCol = vec3(44.0, 108.0, 72.0) / 255.0;

  if (u_theme == 2) {
    bgCol = vec3(12.0, 35.0, 64.0) / 255.0;
    fgDef = vec3(214.0, 238.0, 255.0) / 255.0;
    subCol = vec3(78.0, 128.0, 178.0) / 255.0;
  } else if (u_theme == 3) {
    bgCol = vec3(246.0, 243.0, 236.0) / 255.0;
    fgDef = vec3(28.0, 25.0, 22.0) / 255.0;
    subCol = vec3(152.0, 146.0, 138.0) / 255.0;
  } else if (u_theme == 1) {
    bgCol = vec3(10.0, 13.0, 18.0) / 255.0;
    fgDef = vec3(230.0, 238.0, 248.0) / 255.0;
    subCol = vec3(110.0, 120.0, 135.0) / 255.0;
  } else if (u_theme == 4) {
    bgCol = vec3(7.0, 7.0, 9.0) / 255.0;
    fgDef = vec3(242.0, 242.0, 242.0) / 255.0;
    subCol = vec3(118.0, 118.0, 118.0) / 255.0;
  }

  float mag;
  float angDeg;
  vec3 centerRgb;
  float centerLum;
  sobelAt(centerUv, stepUv, mag, angDeg, centerRgb, centerLum);

  int glyphIdx = 0;
  vec3 fgCol = fgDef;

  if (mag >= u_edgeThreshold) {
    float a = mod(angDeg, 180.0);
    if (a < 0.0) a += 180.0;
    bool hStrong = sobelMagQuick(centerUv - vec2(stepUv.x, 0.0), stepUv) >= u_edgeThreshold ||
                   sobelMagQuick(centerUv + vec2(stepUv.x, 0.0), stepUv) >= u_edgeThreshold;
    bool vStrong = sobelMagQuick(centerUv - vec2(0.0, stepUv.y), stepUv) >= u_edgeThreshold ||
                   sobelMagQuick(centerUv + vec2(0.0, stepUv.y), stepUv) >= u_edgeThreshold;

    if (hStrong && vStrong && abs(abs(angDeg) - 45.0) < 25.0) {
      glyphIdx = 8;
    } else if (a < 22.5 || a >= 157.5) {
      glyphIdx = 4;
    } else if (a < 67.5) {
      glyphIdx = 6;
    } else if (a < 112.5) {
      glyphIdx = 5;
    } else {
      glyphIdx = 7;
    }

    if (u_theme == 1) {
      fgCol = max(centerRgb, vec3(40.0 / 255.0));
    }
  } else if (u_detailFill > 0.01) {
    float val = (u_theme == 3) ? (1.0 - centerLum) : centerLum;
    if (val > 1.0 - u_detailFill * 1.4) {
      glyphIdx = int(min(3.0, floor(val * 4.0)));
      fgCol = subCol;
    }
  }

  float alpha = glyphIdx == 0 ? 0.0 : sampleGlyph(u_atlasTex, glyphIdx, u_glyphCount, cellUv);
  fragColor = vec4(mix(bgCol, fgCol, alpha), 1.0);
}`;

const TRUECOLOR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${COLOR_ADJUST_GLSL}
uniform sampler2D u_atlasTex;
uniform int u_glyphCount;
uniform int u_colorMode; // 0:fg-bg, 1:fg, 2:mono-green, 3:mono-amber, 4:mono-bw
uniform float u_bgOpacity;

void main() {
  if (u_splitPos > 0.0 && v_uv.x < u_splitPos) {
    fragColor = vec4(textureLod(u_srcTex, clamp(v_uv, 0.0005, 0.9995), 0.0).rgb, 1.0);
    return;
  }
  vec2 cellCoord = floor(v_uv * u_grid);
  vec2 cellUv = fract(v_uv * u_grid);
  vec2 centerUv = (cellCoord + 0.5) / u_grid;

  vec4 samp = sampleAdjusted(centerUv);
  vec3 c = samp.rgb;
  float lum = samp.a;

  int glyphIdx = int(clamp(round(lum * float(u_glyphCount - 1)), 0.0, float(u_glyphCount - 1)));

  vec3 baseBg = vec3(7.0, 9.0, 13.0) / 255.0;
  if (u_colorMode == 3) baseBg = vec3(17.0, 11.0, 4.0) / 255.0;
  else if (u_colorMode == 4) baseBg = vec3(7.0, 7.0, 9.0) / 255.0;

  vec3 fg = c;
  if (u_colorMode == 2) {
    fg = vec3(24.0 + lum * 72.0, 60.0 + lum * 195.0, 32.0 + lum * 90.0) / 255.0;
  } else if (u_colorMode == 3) {
    fg = vec3(80.0 + lum * 175.0, 48.0 + lum * 136.0, 8.0 + lum * 32.0) / 255.0;
  } else if (u_colorMode == 4) {
    float bw = (35.0 + lum * 220.0) / 255.0;
    fg = vec3(bw);
  }

  vec3 cellBg = (u_colorMode == 0 && u_bgOpacity > 0.01) ? fg * u_bgOpacity : baseBg;
  float alpha = glyphIdx == 0 ? 0.0 : sampleGlyph(u_atlasTex, glyphIdx, u_glyphCount, cellUv);
  fragColor = vec4(mix(cellBg, fg, alpha), 1.0);
}`;

const DOT_MATRIX_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${COLOR_ADJUST_GLSL}
uniform int u_shape; // 0:circle, 1:rounded, 2:square
uniform float u_dotScale;
uniform float u_pitch;
uniform int u_ditherMode; // 0:bayer4, 1:bayer8, 2:none
uniform float u_ditherStrength;
uniform float u_colorLevels;
uniform int u_usePalette;
uniform int u_paletteLen;
uniform vec3 u_palette[16];
uniform int u_isGameboy;

const float BAYER4[16] = float[16](
  0.0, 8.0, 2.0, 10.0,
  12.0, 4.0, 14.0, 6.0,
  3.0, 11.0, 1.0, 9.0,
  15.0, 7.0, 13.0, 5.0
);

const float BAYER8[64] = float[64](
  0.0, 32.0, 8.0, 40.0, 2.0, 34.0, 10.0, 42.0,
  48.0, 16.0, 56.0, 24.0, 50.0, 18.0, 58.0, 26.0,
  12.0, 44.0, 4.0, 36.0, 14.0, 46.0, 6.0, 38.0,
  60.0, 28.0, 52.0, 20.0, 62.0, 30.0, 54.0, 22.0,
  3.0, 35.0, 11.0, 43.0, 1.0, 33.0, 9.0, 41.0,
  51.0, 19.0, 59.0, 27.0, 49.0, 17.0, 57.0, 25.0,
  15.0, 47.0, 7.0, 39.0, 13.0, 45.0, 5.0, 37.0,
  63.0, 31.0, 55.0, 23.0, 61.0, 29.0, 53.0, 21.0
);

void main() {
  vec2 cellCoord = floor(v_uv * u_grid);
  vec2 cellUv = fract(v_uv * u_grid);
  vec2 centerUv = (cellCoord + 0.5) / u_grid;

  vec3 bgCol = u_isGameboy == 1 ? vec3(10.0, 31.0, 12.0) / 255.0 : vec3(7.0, 9.0, 14.0) / 255.0;
  vec3 c = sampleAdjusted(centerUv).rgb * 255.0;

  float offset = 0.0;
  float spread = u_usePalette == 1 ? (64.0 * u_ditherStrength) : (255.0 / max(1.0, u_colorLevels - 1.0)) * u_ditherStrength;
  int cx = int(cellCoord.x);
  int cy = int(cellCoord.y);
  if (u_ditherMode == 0) {
    float b = BAYER4[(cy & 3) * 4 + (cx & 3)];
    offset = ((b + 0.5) / 16.0 - 0.5) * spread;
  } else if (u_ditherMode == 1) {
    float b = BAYER8[(cy & 7) * 8 + (cx & 7)];
    offset = ((b + 0.5) / 64.0 - 0.5) * spread;
  }

  vec3 sc = clamp(c + vec3(offset), 0.0, 255.0);
  vec3 qc;
  if (u_usePalette == 1) {
    float bestDist = 1e12;
    vec3 best = u_palette[0];
    for (int i = 0; i < 16; i++) {
      if (i >= u_paletteLen) break;
      vec3 diff = sc - u_palette[i];
      float d = dot(diff * diff, vec3(0.3, 0.59, 0.11));
      if (d < bestDist) {
        bestDist = d;
        best = u_palette[i];
      }
    }
    qc = best / 255.0;
  } else {
    float stepVal = 255.0 / max(1.0, u_colorLevels - 1.0);
    qc = clamp(round(sc / stepVal) / max(1.0, u_colorLevels - 1.0), 0.0, 1.0);
  }

  if (u_shape != 2 && (qc.r + qc.g + qc.b) * 255.0 < 18.0) {
    fragColor = vec4(bgCol, 1.0);
    return;
  }

  vec2 dxy = (cellUv - 0.5) * u_pitch;
  float dotSize = max(2.0, u_pitch * u_dotScale);
  float cov = 0.0;
  if (u_shape == 0) {
    float dist = length(dxy);
    cov = clamp(dotSize * 0.5 + 0.5 - dist, 0.0, 1.0);
  } else if (u_shape == 1) {
    float cornerR = max(1.0, dotSize * 0.28);
    float inner = dotSize * 0.5 - cornerR;
    vec2 q = max(abs(dxy) - vec2(inner), 0.0);
    cov = clamp(0.5 - (length(q) - cornerR), 0.0, 1.0);
  } else {
    float q = max(abs(dxy.x), abs(dxy.y)) - dotSize * 0.5;
    cov = clamp(0.5 - q, 0.0, 1.0);
  }

  fragColor = vec4(mix(bgCol, qc, cov), 1.0);
}`;

const DOT_BLOOM_COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_dotTex;
uniform sampler2D u_srcTex;
uniform vec2 u_res;
uniform float u_bloom;
uniform float u_scanlines;
uniform float u_pitch;
uniform float u_splitPos;

void main() {
  if (u_splitPos > 0.0 && v_uv.x < u_splitPos) {
    fragColor = vec4(textureLod(u_srcTex, clamp(v_uv, 0.0005, 0.9995), 0.0).rgb, 1.0);
    return;
  }
  vec2 fboUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec3 base = texture(u_dotTex, fboUv).rgb;

  if (u_bloom > 0.02) {
    vec2 px = (1.0 / u_res) * max(1.5, u_pitch * 0.55);
    vec3 glow = vec3(0.0);
    glow += texture(u_dotTex, fboUv + vec2(-2.0, -2.0) * px).rgb * 0.06;
    glow += texture(u_dotTex, fboUv + vec2( 0.0, -2.0) * px).rgb * 0.10;
    glow += texture(u_dotTex, fboUv + vec2( 2.0, -2.0) * px).rgb * 0.06;
    glow += texture(u_dotTex, fboUv + vec2(-2.0,  0.0) * px).rgb * 0.10;
    glow += texture(u_dotTex, fboUv + vec2( 0.0,  0.0) * px).rgb * 0.16;
    glow += texture(u_dotTex, fboUv + vec2( 2.0,  0.0) * px).rgb * 0.10;
    glow += texture(u_dotTex, fboUv + vec2(-2.0,  2.0) * px).rgb * 0.06;
    glow += texture(u_dotTex, fboUv + vec2( 0.0,  2.0) * px).rgb * 0.10;
    glow += texture(u_dotTex, fboUv + vec2( 2.0,  2.0) * px).rgb * 0.06;
    glow += texture(u_dotTex, fboUv + vec2(-4.0,  0.0) * px).rgb * 0.05;
    glow += texture(u_dotTex, fboUv + vec2( 4.0,  0.0) * px).rgb * 0.05;
    glow += texture(u_dotTex, fboUv + vec2( 0.0, -4.0) * px).rgb * 0.05;
    glow += texture(u_dotTex, fboUv + vec2( 0.0,  4.0) * px).rgb * 0.05;
    base = min(vec3(1.0), base + glow * clamp(u_bloom * 0.52, 0.0, 0.85));
  }

  if (u_scanlines > 0.02) {
    float stepPx = max(2.0, round(u_pitch * 0.5));
    float barH = max(1.0, floor(stepPx * 0.6));
    float yMod = mod(v_uv.y * u_res.y, stepPx * 2.0);
    if (yMod < barH) {
      base *= (1.0 - clamp(u_scanlines, 0.0, 0.8));
    }
  }

  fragColor = vec4(base, 1.0);
}`;

/* ============================================================================
 * Mode 5: BEACON (Pass 1A: Thresholded Luminous Pixel + Micro-Glyph Matrix)
 * ============================================================================ */
const BEACON_CELL_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${COLOR_ADJUST_GLSL}
uniform sampler2D u_atlasTex;
uniform int u_glyphCount; // 5 glyphs: " .:+x"
uniform float u_pitch;
uniform float u_spacing;  // 0..0.45
uniform float u_coverage; // 0.1..1.0
uniform int u_colorSource; // 0:from-source, 1:white

void main() {
  vec2 cellCoord = floor(v_uv * u_grid);
  vec2 cellUv = fract(v_uv * u_grid);
  vec2 centerUv = (cellCoord + 0.5) / u_grid;

  vec4 samp = sampleAdjusted(centerUv);
  float lum = samp.a;

  // Coverage gate: dark background stays clean black with zero random glyph clutter
  float gate = (1.0 - clamp(u_coverage, 0.1, 1.0)) * 0.85;
  if (lum <= gate) {
    fragColor = vec4(0.0);
    return;
  }

  float norm = clamp((lum - gate) / max(0.05, 1.0 - gate), 0.0, 1.0);
  vec3 cellCol = u_colorSource == 1
    ? vec3(1.0)
    : clamp(max(samp.rgb, vec3(0.08)) * (0.85 + norm * 0.48), 0.0, 1.0);

  vec2 dxy = (cellUv - 0.5) * u_pitch;
  float maxSide = max(2.0, u_pitch * (1.0 - clamp(u_spacing, 0.0, 0.45)));
  float cov = 0.0;

  if (norm >= 0.72) {
    // Bright highlight: crisp glowing LED-square block
    float halfS = maxSide * 0.5;
    float corner = min(1.2, maxSide * 0.14);
    vec2 q = max(abs(dxy) - vec2(halfS - corner), 0.0);
    cov = clamp(0.5 - (length(q) - corner), 0.0, 1.0);
  } else if (norm >= 0.52) {
    // Upper midtone: compact glowing inner square
    float halfS = maxSide * 0.36;
    float q = max(abs(dxy.x), abs(dxy.y)) - halfS;
    cov = clamp(0.5 - q, 0.0, 1.0);
  } else {
    // Transition edge: sparkling micro-ASCII glyphs ('.', ':', '+', 'x')
    int gIdx = 1 + int(clamp(floor((norm / 0.52) * float(max(1, u_glyphCount - 1))), 0.0, float(u_glyphCount - 2)));
    cov = sampleGlyph(u_atlasTex, gIdx, u_glyphCount, cellUv);
  }

  float emissive = cov * (0.35 + norm * 0.65);
  fragColor = vec4(cellCol * cov, emissive);
}`;

/* ============================================================================
 * Mode 5: BEACON (Pass 1B: Backdrop + Directional Light Tail + Multi-Ring Bloom)
 * ============================================================================ */
const BEACON_TRAIL_BLOOM_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_cellTex;
uniform sampler2D u_srcTex;
uniform vec2 u_res;
uniform float u_pitch;
uniform int u_backdropMode; // 0:solid, 1:blurred-image
uniform float u_backdropSoftness;
uniform float u_backdropOpacity;
uniform float u_tail;
uniform float u_glow;
uniform float u_glowRadius;
uniform float u_glowFade;
uniform float u_directionRad;
uniform float u_autoDirection;
uniform float u_splitPos;

vec3 sampleBackdrop(vec2 uv) {
  if (u_backdropMode == 0 || u_backdropOpacity <= 0.01) {
    return vec3(0.014, 0.018, 0.026);
  }
  float lod = clamp(u_backdropSoftness * 0.32, 0.0, 6.5);
  vec2 stepUv = (1.0 / u_res) * max(1.0, u_backdropSoftness * 0.85);
  vec3 b = textureLod(u_srcTex, clamp(uv, 0.001, 0.999), lod).rgb * 0.40;
  b += textureLod(u_srcTex, clamp(uv + vec2(stepUv.x, 0.0), 0.001, 0.999), lod).rgb * 0.15;
  b += textureLod(u_srcTex, clamp(uv - vec2(stepUv.x, 0.0), 0.001, 0.999), lod).rgb * 0.15;
  b += textureLod(u_srcTex, clamp(uv + vec2(0.0, stepUv.y), 0.001, 0.999), lod).rgb * 0.15;
  b += textureLod(u_srcTex, clamp(uv - vec2(0.0, stepUv.y), 0.001, 0.999), lod).rgb * 0.15;
  return mix(vec3(0.014, 0.018, 0.026), b * 0.36, clamp(u_backdropOpacity, 0.0, 1.0));
}

void main() {
  if (u_splitPos > 0.0 && v_uv.x < u_splitPos) {
    fragColor = vec4(textureLod(u_srcTex, clamp(v_uv, 0.0005, 0.9995), 0.0).rgb, 1.0);
    return;
  }

  vec2 fboUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec4 cell = texture(u_cellTex, fboUv);
  vec3 bg = sampleBackdrop(v_uv);

  // Direction vector in FBO UV space (Y inverted relative to screen)
  vec2 dir = vec2(cos(u_directionRad), -sin(u_directionRad));
  if (u_autoDirection > 0.5) {
    vec2 gStep = (1.0 / u_res) * max(4.0, u_pitch);
    float lx1 = dot(textureLod(u_srcTex, clamp(v_uv + vec2(gStep.x, 0.0), 0.001, 0.999), 2.0).rgb, vec3(0.2126, 0.7152, 0.0722));
    float lx0 = dot(textureLod(u_srcTex, clamp(v_uv - vec2(gStep.x, 0.0), 0.001, 0.999), 2.0).rgb, vec3(0.2126, 0.7152, 0.0722));
    float ly1 = dot(textureLod(u_srcTex, clamp(v_uv + vec2(0.0, gStep.y), 0.001, 0.999), 2.0).rgb, vec3(0.2126, 0.7152, 0.0722));
    float ly0 = dot(textureLod(u_srcTex, clamp(v_uv - vec2(0.0, gStep.y), 0.001, 0.999), 2.0).rgb, vec3(0.2126, 0.7152, 0.0722));
    vec2 grad = vec2(lx1 - lx0, -(ly1 - ly0));
    if (length(grad) > 0.015) {
      dir = normalize(grad);
    }
  }

  // Directional light tail (adaptive 12-tap on 2x/4K, 16-tap on 1x)
  vec3 trail = vec3(0.0);
  if (u_tail > 0.01) {
    int taps = max(u_res.x, u_res.y) > 2200.0 ? 12 : 16;
    float fTaps = float(taps);
    float maxLenPx = u_tail * max(20.0, min(u_res.x, u_res.y) * 0.22);
    vec2 stepUv = (dir * (maxLenPx / fTaps)) / u_res;
    float decay = 1.15 + clamp(u_glowFade, 0.05, 0.95) * 4.2;
    float wSum = 0.0;
    for (int i = 1; i <= 16; i++) {
      if (i > taps) break;
      float fi = float(i) / fTaps;
      float w = exp(-fi * decay);
      vec2 suv = fboUv - stepUv * float(i);
      if (suv.x >= 0.0 && suv.x <= 1.0 && suv.y >= 0.0 && suv.y <= 1.0) {
        vec4 s = texture(u_cellTex, suv);
        trail += s.rgb * (0.45 + 0.55 * s.a) * w;
      }
      wSum += w;
    }
    trail = (trail / max(0.001, wSum)) * (0.65 + u_tail * 0.75);
  }

  // Dual-ring radial bloom (skips outer ring when glowFade is near max)
  vec3 bloom = vec3(0.0);
  if (u_glow > 0.01) {
    float r1 = max(1.5, u_pitch * 0.65 * u_glowRadius);
    float r2 = r1 * 2.15;
    vec2 px1 = vec2(r1) / u_res;
    vec2 px2 = vec2(r2) / u_res;
    float fadeClamped = clamp(u_glowFade, 0.05, 0.95);
    float outerW = mix(0.65, 0.18, fadeClamped);
    bool useOuter = fadeClamped < 0.85;

    for (int k = 0; k < 8; k++) {
      float ang = float(k) * 0.78539816339; // pi / 4
      vec2 o = vec2(cos(ang), sin(ang));
      bloom += texture(u_cellTex, clamp(fboUv + o * px1, 0.001, 0.999)).rgb * 0.085;
      if (useOuter) {
        bloom += texture(u_cellTex, clamp(fboUv + o * px2, 0.001, 0.999)).rgb * (0.055 * outerW);
      }
    }
    bloom *= clamp(u_glow * 1.15, 0.0, 2.2);
  }

  vec3 combined = bg + trail * 0.88 + bloom + cell.rgb;
  // Gentle shoulder to preserve bright cyan/white glow detail
  vec3 finalCol = clamp(combined / (vec3(1.0) + combined * 0.14), 0.0, 1.0);
  fragColor = vec4(finalCol, 1.0);
}`;

/* ============================================================================
 * STAGE 2: UNIFIED GLOBAL COLOR GRADING & SPLIT COMPARE (All 5 Modes)
 * ============================================================================ */
const COLOR_GRADE_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D u_stageTex;
uniform sampler2D u_srcTex;
uniform int u_preset;      // 0:none, 1:bw, 2:sepia, 3:warm, 4:cool, 5:vintage, 6:fade, 7:cyber, 8:matrix
uniform vec3 u_tintRgb;
uniform float u_tintOpacity;
uniform int u_tintBlend;   // 0:overlay, 1:screen, 2:multiply, 3:color
uniform float u_vibrance;
uniform float u_hueRad;
uniform int u_gradientMap; // 0:none, 1:cyber-cyan, 2:neon-violet, 3:matrix-emerald, 4:amber-fire, 5:mono-silver
uniform float u_grayscale;
uniform float u_splitPos;

float lumaOf(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 rotateHue(vec3 c, float rad) {
  float cosA = cos(rad);
  float sinA = sin(rad);
  float k = 0.33333333;
  float sq = 0.57735027;
  mat3 m = mat3(
    cosA + (1.0 - cosA) * k, k * (1.0 - cosA) - sq * sinA, k * (1.0 - cosA) + sq * sinA,
    k * (1.0 - cosA) + sq * sinA, cosA + k * (1.0 - cosA), k * (1.0 - cosA) - sq * sinA,
    k * (1.0 - cosA) - sq * sinA, k * (1.0 - cosA) + sq * sinA, cosA + k * (1.0 - cosA)
  );
  return clamp(c * m, 0.0, 1.0);
}

vec3 evalGradientMap(float lum, int mapId) {
  float t = clamp(lum, 0.0, 1.0);
  vec3 c0 = vec3(0.02, 0.03, 0.06);
  vec3 c1 = vec3(0.00, 0.65, 0.85);
  vec3 c2 = vec3(0.88, 1.00, 1.00);
  if (mapId == 2) {
    c0 = vec3(0.05, 0.02, 0.10);
    c1 = vec3(0.58, 0.20, 0.92);
    c2 = vec3(0.96, 0.84, 1.00);
  } else if (mapId == 3) {
    c0 = vec3(0.01, 0.05, 0.02);
    c1 = vec3(0.13, 0.78, 0.35);
    c2 = vec3(0.84, 1.00, 0.88);
  } else if (mapId == 4) {
    c0 = vec3(0.06, 0.02, 0.01);
    c1 = vec3(0.92, 0.45, 0.06);
    c2 = vec3(1.00, 0.94, 0.74);
  } else if (mapId == 5) {
    c0 = vec3(0.03, 0.03, 0.04);
    c1 = vec3(0.52, 0.56, 0.64);
    c2 = vec3(0.97, 0.98, 1.00);
  }
  return t < 0.5 ? mix(c0, c1, t * 2.0) : mix(c1, c2, (t - 0.5) * 2.0);
}

vec3 blendOverlay(vec3 base, vec3 top) {
  return mix(2.0 * base * top, 1.0 - 2.0 * (1.0 - base) * (1.0 - top), step(0.5, base));
}

void main() {
  if (u_splitPos > 0.0 && v_uv.x < u_splitPos) {
    fragColor = vec4(textureLod(u_srcTex, clamp(v_uv, 0.0005, 0.9995), 0.0).rgb, 1.0);
    return;
  }

  vec2 fboUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec3 c = texture(u_stageTex, fboUv).rgb;

  // 1. Preset grading
  if (u_preset == 1) {
    float l = lumaOf(c);
    c = vec3(clamp((l - 0.5) * 1.18 + 0.5, 0.0, 1.0));
  } else if (u_preset == 2) {
    c = clamp(vec3(
      dot(c, vec3(0.393, 0.769, 0.189)),
      dot(c, vec3(0.349, 0.686, 0.168)),
      dot(c, vec3(0.272, 0.534, 0.131))
    ), 0.0, 1.0);
  } else if (u_preset == 3) {
    c = clamp(vec3(c.r * 1.10 + 0.02, c.g * 1.02, c.b * 0.88), 0.0, 1.0);
  } else if (u_preset == 4) {
    c = clamp(vec3(c.r * 0.88, c.g * 1.01, c.b * 1.12 + 0.02), 0.0, 1.0);
  } else if (u_preset == 5) {
    c = clamp(vec3(c.r * 1.04 + 0.04, c.g * 0.96 + 0.03, c.b * 0.84 + 0.05), 0.0, 1.0);
  } else if (u_preset == 6) {
    c = clamp(vec3(c.r * 0.84 + 0.08, c.g * 0.84 + 0.08, c.b * 0.86 + 0.09), 0.0, 1.0);
  } else if (u_preset == 7) {
    c = clamp(vec3(c.r * 0.95 + 0.03, c.g * 1.08, c.b * 1.20 + 0.04), 0.0, 1.0);
  } else if (u_preset == 8) {
    float l = lumaOf(c);
    c = clamp(vec3(l * 0.16, pow(max(l, 0.0), 0.86) * 1.08, l * 0.28), 0.0, 1.0);
  }

  // 2. Hue rotation
  if (abs(u_hueRad) > 0.008) {
    c = rotateHue(c, u_hueRad);
  }

  // 3. Vibrance
  if (abs(u_vibrance) > 0.005) {
    float maxC = max(c.r, max(c.g, c.b));
    float avg = (c.r + c.g + c.b) * 0.33333333;
    float amt = (abs(maxC - avg) * 2.0 - 1.0) * -u_vibrance * 0.75;
    float l = lumaOf(c);
    c = clamp(vec3(l) + (c - vec3(l)) * clamp(1.0 + amt, 0.0, 2.5), 0.0, 1.0);
  }

  // 4. Grayscale
  if (u_grayscale > 0.005) {
    c = mix(c, vec3(lumaOf(c)), clamp(u_grayscale, 0.0, 1.0));
  }

  // 5. Gradient Map
  if (u_gradientMap > 0) {
    c = evalGradientMap(lumaOf(c), u_gradientMap);
  }

  // 6. Tint + Blend Mode
  if (u_tintOpacity > 0.005) {
    vec3 blended = c;
    if (u_tintBlend == 0) {
      blended = blendOverlay(c, u_tintRgb);
    } else if (u_tintBlend == 1) {
      blended = 1.0 - (1.0 - c) * (1.0 - u_tintRgb);
    } else if (u_tintBlend == 2) {
      blended = c * u_tintRgb;
    } else {
      float l = lumaOf(c);
      float tl = max(0.001, lumaOf(u_tintRgb));
      blended = clamp(u_tintRgb * clamp(l / tl, 0.0, 2.2), 0.0, 1.0);
    }
    c = mix(c, blended, clamp(u_tintOpacity, 0.0, 1.0));
  }

  fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const SDF_3D_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${COLOR_ADJUST_GLSL}
uniform sampler2D u_atlasTex;
uniform int u_glyphCount;
uniform int u_scene; // 0:relief, 1:torus, 2:metaballs, 3:cube, 4:terrain
uniform float u_time;
uniform float u_autoSpin;
uniform float u_yawDeg;
uniform float u_pitchDeg;
uniform float u_lightAzDeg;
uniform float u_lightElDeg;
uniform float u_reliefDepth;
uniform float u_specular;
uniform int u_useSourceColor;
uniform float u_cellAspect;

float sdTorus(vec3 p, float majorR, float minorR) {
  return length(vec2(length(p.xz) - majorR, p.y)) - minorR;
}

float sdBox(vec3 p, float b) {
  vec3 q = abs(p) - vec3(b);
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float evalSdf(vec3 p, float cosA, float sinA, float cosB, float sinB) {
  float x1 = p.x * cosA + p.z * sinA;
  float z1 = -p.x * sinA + p.z * cosA;
  float y2 = p.y * cosB - z1 * sinB;
  float z2 = p.y * sinB + z1 * cosB;
  vec3 rp = vec3(x1, y2, z2);

  if (u_scene == 3) return sdBox(rp, 0.72) - 0.1;
  if (u_scene == 2) {
    float o = sin(u_time * 1.4) * 0.65;
    float d1 = length(rp - vec3(o, 0.0, 0.0)) - 0.56;
    float d2 = length(vec3(rp.x + o, rp.y * 0.9 - cos(u_time) * 0.25, rp.z)) - 0.52;
    float d3 = length(rp + vec3(0.0, sin(u_time * 1.1) * 0.45, 0.0)) - 0.42;
    return smin(smin(d1, d2, 0.45), d3, 0.45);
  }
  if (u_scene == 4) {
    float wave = sin(p.x * 2.1 + u_time * 1.5) * 0.34 + cos(p.z * 2.1 - u_time * 1.1) * 0.34;
    return p.y + 0.65 - wave;
  }
  return sdTorus(rp, 0.92, 0.38);
}

vec3 calcNormal(vec3 p, float cosA, float sinA, float cosB, float sinB) {
  float e = 0.004;
  return normalize(vec3(
    evalSdf(p + vec3(e, 0.0, 0.0), cosA, sinA, cosB, sinB) - evalSdf(p - vec3(e, 0.0, 0.0), cosA, sinA, cosB, sinB),
    evalSdf(p + vec3(0.0, e, 0.0), cosA, sinA, cosB, sinB) - evalSdf(p - vec3(0.0, e, 0.0), cosA, sinA, cosB, sinB),
    evalSdf(p + vec3(0.0, 0.0, e), cosA, sinA, cosB, sinB) - evalSdf(p - vec3(0.0, 0.0, e), cosA, sinA, cosB, sinB)
  ));
}

float smoothHeight(vec2 uv, vec2 stepUv) {
  float s =
    sampleAdjusted(uv + vec2(-stepUv.x, -stepUv.y)).a +
    2.0 * sampleAdjusted(uv + vec2(0.0, -stepUv.y)).a +
    sampleAdjusted(uv + vec2(stepUv.x, -stepUv.y)).a +
    2.0 * sampleAdjusted(uv + vec2(-stepUv.x, 0.0)).a +
    4.0 * sampleAdjusted(uv).a +
    2.0 * sampleAdjusted(uv + vec2(stepUv.x, 0.0)).a +
    sampleAdjusted(uv + vec2(-stepUv.x, stepUv.y)).a +
    2.0 * sampleAdjusted(uv + vec2(0.0, stepUv.y)).a +
    sampleAdjusted(uv + vec2(stepUv.x, stepUv.y)).a;
  return (s / 16.0) * u_reliefDepth;
}

void main() {
  if (u_scene == 0 && u_splitPos > 0.0 && v_uv.x < u_splitPos) {
    fragColor = vec4(textureLod(u_srcTex, clamp(v_uv, 0.0005, 0.9995), 0.0).rgb, 1.0);
    return;
  }
  vec2 cellCoord = floor(v_uv * u_grid);
  vec2 cellUv = fract(v_uv * u_grid);
  vec2 stepUv = 1.0 / u_grid;
  vec2 centerUv = (cellCoord + 0.5) * stepUv;

  float el = radians(u_lightElDeg);
  float azBias = (u_scene == 0 && u_autoSpin > 0.5) ? (u_time * 45.0) : 0.0;
  float az = radians(u_lightAzDeg + azBias);
  vec3 lightDir = vec3(cos(el) * sin(az), sin(el), cos(el) * cos(az));

  if (u_scene == 0) {
    vec3 bgCol = vec3(6.0, 8.0, 13.0) / 255.0;
    float yaw = radians(u_yawDeg + (u_autoSpin > 0.5 ? sin(u_time * 0.9) * 14.0 : 0.0));
    float pitch = radians(u_pitchDeg + (u_autoSpin > 0.5 ? cos(u_time * 0.7) * 8.0 : 0.0));

    float dzdx = (smoothHeight(centerUv + vec2(stepUv.x, 0.0), stepUv) - smoothHeight(centerUv - vec2(stepUv.x, 0.0), stepUv)) * 0.5;
    float dzdy = (smoothHeight(centerUv + vec2(0.0, stepUv.y), stepUv) - smoothHeight(centerUv - vec2(0.0, stepUv.y), stepUv)) * 0.5;

    float cy = cos(yaw); float sy = sin(yaw);
    float cp = cos(pitch); float sp = sin(pitch);
    vec3 n0 = vec3(-dzdx, dzdy, 1.0);
    float nx1 = n0.x * cy + n0.z * sy;
    float nz1 = -n0.x * sy + n0.z * cy;
    vec3 n = normalize(vec3(nx1, n0.y * cp - nz1 * sp, n0.y * sp + nz1 * cp));

    float diff = max(0.0, dot(n, lightDir));
    vec3 hv = normalize(lightDir + vec3(0.0, 0.0, 1.0));
    float spec = pow(max(0.0, dot(n, hv)), 22.0) * u_specular;

    vec4 base = sampleAdjusted(centerUv);
    float shade = clamp(0.14 + diff * 0.72 + spec * 0.55 + base.a * 0.16, 0.0, 1.0);
    int glyphIdx = int(min(float(u_glyphCount - 1), floor(shade * float(u_glyphCount - 1))));

    vec3 fgCol;
    if (u_useSourceColor == 1) {
      float boost = 0.45 + shade * 0.9;
      fgCol = clamp(base.rgb * boost + vec3(spec * (90.0 / 255.0)), 20.0 / 255.0, 1.0);
    } else {
      fgCol = clamp((vec3(70.0, 95.0, 135.0) + shade * vec3(185.0, 160.0, 120.0)) / 255.0, 40.0 / 255.0, 1.0);
    }
    float alpha = glyphIdx == 0 ? 0.0 : sampleGlyph(u_atlasTex, glyphIdx, u_glyphCount, cellUv);
    fragColor = vec4(mix(bgCol, fgCol, alpha), 1.0);
    return;
  }

  vec3 bgCol = vec3(5.0, 7.0, 12.0) / 255.0;
  float aspectRatio = (u_grid.x * u_cellAspect) / max(1.0, u_grid.y);
  float uvY = 1.0 - (centerUv.y * 2.0);
  float uvX = (centerUv.x * 2.0 - 1.0) * aspectRatio;
  vec3 rd = normalize(vec3(uvX, uvY, 1.55));

  float camY = u_scene == 4 ? 0.55 : 0.0;
  float camZ = u_scene == 4 ? -3.4 : -3.1;

  float t = 0.0;
  bool hit = false;
  if (u_scene != 4) {
    float boundSq = 1.55 * 1.55;
    float bProj = -(rd.y * camY + rd.z * camZ);
    float origSq = camY * camY + camZ * camZ;
    float dSq = origSq - bProj * bProj;
    if (dSq > boundSq) {
      fragColor = vec4(bgCol, 1.0);
      return;
    }
    t = max(0.0, bProj - sqrt(boundSq - dSq));
  }

  float rotA = radians(u_yawDeg) + (u_autoSpin > 0.5 ? u_time * 1.15 : 0.0);
  float rotB = radians(u_pitchDeg) + (u_autoSpin > 0.5 ? u_time * 0.72 : 0.0);
  float cosA = cos(rotA); float sinA = sin(rotA);
  float cosB = cos(rotB); float sinB = sin(rotB);

  for (int step = 0; step < 30; step++) {
    vec3 p = vec3(rd.x * t, camY + rd.y * t, camZ + rd.z * t);
    float d = evalSdf(p, cosA, sinA, cosB, sinB);
    if (d < 0.011) {
      hit = true;
      break;
    }
    t += d;
    if (t > 8.0) break;
  }

  if (!hit) {
    fragColor = vec4(bgCol, 1.0);
    return;
  }

  vec3 hp = vec3(rd.x * t, camY + rd.y * t, camZ + rd.z * t);
  vec3 n = calcNormal(hp, cosA, sinA, cosB, sinB);
  float diff = max(0.0, dot(n, lightDir));
  vec3 hv = normalize(lightDir + vec3(0.0, 0.0, -1.0));
  float spec = pow(max(0.0, dot(n, hv)), 24.0) * u_specular;
  float shade = clamp(0.08 + diff * 0.78 + spec * 0.65, 0.0, 1.0);

  int glyphIdx = int(min(float(u_glyphCount - 1), max(1.0, round(shade * float(u_glyphCount - 1)))));
  vec3 fgCol = vec3(
    clamp(((0.5 + 0.5 * n.x) * (110.0 + shade * 145.0) + spec * 75.0) / 255.0, 35.0 / 255.0, 1.0),
    clamp(((0.5 + 0.5 * n.y) * (120.0 + shade * 135.0) + spec * 75.0) / 255.0, 55.0 / 255.0, 1.0),
    clamp(((0.5 + 0.5 * -n.z) * (135.0 + shade * 120.0) + spec * 85.0) / 255.0, 75.0 / 255.0, 1.0)
  );
  float alpha = sampleGlyph(u_atlasTex, glyphIdx, u_glyphCount, cellUv);
  fragColor = vec4(mix(bgCol, fgCol, alpha), 1.0);
}`;

const PALETTE_ARRAYS: Record<Exclude<PalettePreset, "full">, number[]> = {
  gameboy: [15, 56, 15, 48, 98, 48, 139, 172, 15, 155, 188, 15],
  "amber-crt": [16, 10, 4, 76, 42, 8, 172, 98, 14, 255, 176, 36, 255, 228, 148],
  cyberpunk: [14, 12, 32, 52, 24, 96, 224, 48, 138, 48, 216, 244, 248, 240, 168],
  "mono-bw": [8, 8, 8, 72, 72, 72, 156, 156, 156, 244, 244, 244],
  retro16: [
    12, 14, 20, 44, 48, 64, 118, 126, 142, 238, 242, 246, 168, 42, 54, 232, 118, 58, 244, 204, 86, 64, 148, 76,
    128, 212, 112, 36, 98, 188, 82, 184, 238, 142, 74, 182, 226, 122, 194, 128, 76, 48, 212, 158, 114, 38, 142, 146,
  ],
};

// Pre-padded 16-entry Float32Array palettes to eliminate per-frame GC allocations
const PADDED_PALETTES: Record<Exclude<PalettePreset, "full">, { data: Float32Array; len: number }> = (
  Object.keys(PALETTE_ARRAYS) as Array<Exclude<PalettePreset, "full">>
).reduce(
  (acc, key) => {
    const src = PALETTE_ARRAYS[key];
    const data = new Float32Array(16 * 3);
    data.set(src);
    acc[key] = { data, len: src.length / 3 };
    return acc;
  },
  {} as Record<Exclude<PalettePreset, "full">, { data: Float32Array; len: number }>,
);

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("Failed to allocate WebGL2 shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(sh) || "Unknown shader error";
    gl.deleteShader(sh);
    throw new Error(info);
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error("Failed to create WebGL2 program");
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || "Unknown link error";
    gl.deleteProgram(prog);
    throw new Error(info);
  }
  return prog;
}

export class WebGLAsciiRenderer {
  private gl: WebGL2RenderingContext;
  private quadVao: WebGLVertexArrayObject;
  private quadVbo: WebGLBuffer;
  private srcTex: WebGLTexture;
  private atlasTex: WebGLTexture;

  // Dual-FBO ping-pong for multi-pass Beacon / Dot-Matrix + Global Color Grading
  private stageFboA: WebGLFramebuffer;
  private stageTexA: WebGLTexture;
  private stageFboB: WebGLFramebuffer;
  private stageTexB: WebGLTexture;
  private fboW = 0;
  private fboH = 0;

  private lineArtProg: WebGLProgram;
  private trueColorProg: WebGLProgram;
  private dotMatrixProg: WebGLProgram;
  private dotCompositeProg: WebGLProgram;
  private beaconCellProg: WebGLProgram;
  private beaconTrailProg: WebGLProgram;
  private colorGradeProg: WebGLProgram;
  private sdf3dProg: WebGLProgram;

  private atlasCanvas: HTMLCanvasElement;
  private atlasCtx: CanvasRenderingContext2D;
  private atlasCacheKey = "";
  private atlasGlyphCount = 1;

  private uniformCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private lastStaticSource: TexImageSource | null = null;
  private lastVideoEl: HTMLVideoElement | null = null;
  private lastVideoTime = -1;
  private srcW = 1;
  private srcH = 1;

  private constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;

    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) throw new Error("WebGL2 VAO/VBO unavailable");
    this.quadVao = vao;
    this.quadVbo = vbo;

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.lineArtProg = linkProgram(gl, FULLSCREEN_VS, LINE_ART_FS);
    this.trueColorProg = linkProgram(gl, FULLSCREEN_VS, TRUECOLOR_FS);
    this.dotMatrixProg = linkProgram(gl, FULLSCREEN_VS, DOT_MATRIX_FS);
    this.dotCompositeProg = linkProgram(gl, FULLSCREEN_VS, DOT_BLOOM_COMPOSITE_FS);
    this.beaconCellProg = linkProgram(gl, FULLSCREEN_VS, BEACON_CELL_FS);
    this.beaconTrailProg = linkProgram(gl, FULLSCREEN_VS, BEACON_TRAIL_BLOOM_FS);
    this.colorGradeProg = linkProgram(gl, FULLSCREEN_VS, COLOR_GRADE_FS);
    this.sdf3dProg = linkProgram(gl, FULLSCREEN_VS, SDF_3D_FS);

    const srcTex = gl.createTexture();
    const atlasTex = gl.createTexture();
    const stageFboA = gl.createFramebuffer();
    const stageTexA = gl.createTexture();
    const stageFboB = gl.createFramebuffer();
    const stageTexB = gl.createTexture();
    if (!srcTex || !atlasTex || !stageFboA || !stageTexA || !stageFboB || !stageTexB) {
      throw new Error("WebGL2 texture/FBO allocation failed");
    }
    this.srcTex = srcTex;
    this.atlasTex = atlasTex;
    this.stageFboA = stageFboA;
    this.stageTexA = stageTexA;
    this.stageFboB = stageFboB;
    this.stageTexB = stageTexB;

    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

    gl.bindTexture(gl.TEXTURE_2D, atlasTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    for (const tex of [stageTexA, stageTexB]) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }

    this.atlasCanvas = document.createElement("canvas");
    const actx = this.atlasCanvas.getContext("2d");
    if (!actx) throw new Error("2D context unavailable for glyph atlas");
    this.atlasCtx = actx;
  }

  static tryCreate(canvas: HTMLCanvasElement): WebGLAsciiRenderer | null {
    try {
      const gl = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        preserveDrawingBuffer: true,
        powerPreference: "high-performance",
      });
      if (!gl) return null;
      return new WebGLAsciiRenderer(gl);
    } catch (err) {
      console.error("[WebGLAsciiRenderer init failed]", err);
      return null;
    }
  }

  invalidateStaticSource(): void {
    this.lastStaticSource = null;
    this.lastVideoEl = null;
    this.lastVideoTime = -1;
  }

  private u(prog: WebGLProgram, name: string): WebGLUniformLocation | null {
    let map = this.uniformCache.get(prog);
    if (!map) {
      map = new Map();
      this.uniformCache.set(prog, map);
    }
    if (map.has(name)) return map.get(name)!;
    const loc = this.gl.getUniformLocation(prog, name);
    map.set(name, loc);
    return loc;
  }

  private ensureAtlas(glyphs: string, fs: number, charW: number, charH: number): void {
    const key = `${fs}:${charW}:${charH}:${glyphs}`;
    if (key === this.atlasCacheKey) return;

    const count = Math.max(1, glyphs.length);
    const width = count * charW;
    if (this.atlasCanvas.width !== width || this.atlasCanvas.height !== charH) {
      this.atlasCanvas.width = width;
      this.atlasCanvas.height = charH;
    }

    const ctx = this.atlasCtx;
    ctx.clearRect(0, 0, width, charH);
    ctx.font = `600 ${fs}px "JetBrains Mono", "Cascadia Mono", Consolas, monospace`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffffff";
    for (let i = 0; i < count; i++) {
      const ch = glyphs[i]!;
      if (ch !== " ") ctx.fillText(ch, i * charW + charW * 0.5, charH * 0.52);
    }

    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlasCanvas);
    this.atlasCacheKey = key;
    this.atlasGlyphCount = count;
  }

  private uploadSourceTexture(
    source: TexImageSource,
    w: number,
    h: number,
    isVideo: boolean,
    isLiveStream: boolean,
  ): void {
    if (!isVideo && source === this.lastStaticSource && w === this.srcW && h === this.srcH) {
      return;
    }
    if (isVideo && !isLiveStream && typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement) {
      const vt = source.currentTime;
      if (source === this.lastVideoEl && vt === this.lastVideoTime && w === this.srcW && h === this.srcH) {
        return;
      }
      this.lastVideoEl = source;
      this.lastVideoTime = vt;
    }
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.srcW = w;
    this.srcH = h;
    if (!isVideo) {
      this.lastStaticSource = source;
      this.lastVideoEl = null;
      this.lastVideoTime = -1;
    }
  }

  private setCommonUniforms(
    prog: WebGLProgram,
    cols: number,
    rows: number,
    cfg: StudioConfig["common"],
    splitFrac: number,
  ): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.uniform1i(this.u(prog, "u_srcTex"), 0);
    gl.uniform2f(this.u(prog, "u_srcSize"), this.srcW, this.srcH);
    gl.uniform2f(this.u(prog, "u_grid"), cols, rows);
    gl.uniform1f(this.u(prog, "u_invGamma"), 1 / clamp(cfg.gamma, 0.2, 4.0));
    gl.uniform1f(this.u(prog, "u_contrast"), clamp(cfg.contrast, 0.1, 4.0));
    gl.uniform1f(this.u(prog, "u_brightness"), clamp(cfg.brightness, -1.0, 1.0));
    gl.uniform1f(this.u(prog, "u_saturation"), clamp(cfg.saturation, 0.0, 3.0));
    gl.uniform1f(this.u(prog, "u_invert"), cfg.invert ? 1.0 : 0.0);
    gl.uniform1f(this.u(prog, "u_splitPos"), splitFrac);
  }

  private ensureStageFbos(w: number, h: number): void {
    if (this.fboW === w && this.fboH === h) return;
    const gl = this.gl;

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.stageTexA);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.stageFboA);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.stageTexA, 0);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.stageTexB);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.stageFboB);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.stageTexB, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.fboW = w;
    this.fboH = h;
  }

  private runColorGradePass(
    sourceStageTex: WebGLTexture,
    targetW: number,
    targetH: number,
    cg: StudioConfig["colorGrade"],
    splitFrac: number,
  ): void {
    const gl = this.gl;
    const p = this.colorGradeProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, targetW, targetH);
    gl.useProgram(p);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, sourceStageTex);

    const [tr, tg, tb] = hexToRgb01(cg.tintHex);
    gl.uniform1i(this.u(p, "u_srcTex"), 0);
    gl.uniform1i(this.u(p, "u_stageTex"), 2);
    gl.uniform1i(this.u(p, "u_preset"), FILTER_PRESET_INDEX[cg.preset] ?? 0);
    gl.uniform3f(this.u(p, "u_tintRgb"), tr, tg, tb);
    gl.uniform1f(this.u(p, "u_tintOpacity"), clamp(cg.tintOpacity, 0, 1));
    gl.uniform1i(this.u(p, "u_tintBlend"), TINT_BLEND_INDEX[cg.tintBlend] ?? 0);
    gl.uniform1f(this.u(p, "u_vibrance"), clamp(cg.vibrance, -1, 1));
    gl.uniform1f(this.u(p, "u_hueRad"), (cg.hueDeg * Math.PI) / 180);
    gl.uniform1i(this.u(p, "u_gradientMap"), GRADIENT_MAP_INDEX[cg.gradientMap] ?? 0);
    gl.uniform1f(this.u(p, "u_grayscale"), clamp(cg.grayscale, 0, 1));
    gl.uniform1f(this.u(p, "u_splitPos"), splitFrac);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  render(
    canvas: HTMLCanvasElement,
    cfg: StudioConfig,
    kind: SourceKind,
    sourceEl: TexImageSource | null,
    srcW: number,
    srcH: number,
    timeSec: number,
    splitFrac = -1,
    outputScale = 1,
    isLiveStream = false,
  ): { cols: number; rows: number } | null {
    const isProceduralSdf = cfg.mode === "sdf-3d" && (kind === "procedural-3d" || cfg.sdf3d.scene !== "relief");
    if (!isProceduralSdf) {
      if (!sourceEl || srcW <= 0 || srcH <= 0) return null;
      this.uploadSourceTexture(sourceEl, srcW, srcH, kind === "video", isLiveStream);
    }

    const gl = this.gl;
    gl.bindVertexArray(this.quadVao);
    const activeSplit = !isProceduralSdf ? splitFrac : -1;
    const needGrade = isColorGradeActive(cfg.colorGrade);
    const safeScale = clamp(outputScale, 1, 2);

    // ---- MODE 5: BEACON (Luminous Pixel/Micro-Glyph + Directional Light Tail + Bloom) ----
    if (cfg.mode === "beacon") {
      const { cols, rows } = computeGridDimensions(srcW, srcH, cfg.common.columns, cfg.common.cellAspect);
      const rawPitch = Math.max(4, Math.round(cfg.common.fontSizePx * 0.78 * safeScale));
      const maxDim = Math.max(cols * rawPitch, rows * rawPitch);
      const pitch = maxDim > 3840 ? Math.max(4, Math.floor((rawPitch * 3840) / maxDim)) : rawPitch;
      const targetW = cols * pitch;
      const targetH = rows * pitch;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      this.ensureStageFbos(targetW, targetH);
      const bc = cfg.beacon;

      // Pass 1A: Luminous pixel/micro-glyph cells -> stageFboA
      this.ensureAtlas(" .:+×", Math.max(8, Math.round(pitch * 0.88)), pitch, pitch);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.stageFboA);
      gl.viewport(0, 0, targetW, targetH);
      const cp = this.beaconCellProg;
      gl.useProgram(cp);
      this.setCommonUniforms(cp, cols, rows, cfg.common, -1);
      gl.uniform1i(this.u(cp, "u_atlasTex"), 1);
      gl.uniform1i(this.u(cp, "u_glyphCount"), this.atlasGlyphCount);
      gl.uniform1f(this.u(cp, "u_pitch"), pitch);
      gl.uniform1f(this.u(cp, "u_spacing"), clamp(bc.spacing, 0, 0.45));
      gl.uniform1f(this.u(cp, "u_coverage"), clamp(bc.coverage, 0.1, 1.0));
      gl.uniform1i(this.u(cp, "u_colorSource"), bc.colorSource === "white" ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Pass 1B: Backdrop + Directional Light Tail + Multi-Ring Bloom -> stageFboB (if grading) or Screen
      gl.bindFramebuffer(gl.FRAMEBUFFER, needGrade ? this.stageFboB : null);
      gl.viewport(0, 0, targetW, targetH);
      const tp = this.beaconTrailProg;
      gl.useProgram(tp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.stageTexA);
      gl.uniform1i(this.u(tp, "u_srcTex"), 0);
      gl.uniform1i(this.u(tp, "u_cellTex"), 2);
      gl.uniform2f(this.u(tp, "u_res"), targetW, targetH);
      gl.uniform1f(this.u(tp, "u_pitch"), pitch);
      gl.uniform1i(this.u(tp, "u_backdropMode"), bc.backdropMode === "blurred-image" ? 1 : 0);
      gl.uniform1f(this.u(tp, "u_backdropSoftness"), clamp(bc.backdropSoftness, 0, 24));
      gl.uniform1f(this.u(tp, "u_backdropOpacity"), clamp(bc.backdropOpacity, 0, 1));
      gl.uniform1f(this.u(tp, "u_tail"), clamp(bc.tail, 0, 1));
      gl.uniform1f(this.u(tp, "u_glow"), clamp(bc.glow, 0, 1.5));
      gl.uniform1f(this.u(tp, "u_glowRadius"), clamp(bc.glowRadius, 0.2, 2.0));
      gl.uniform1f(this.u(tp, "u_glowFade"), clamp(bc.glowFade, 0.05, 0.95));
      gl.uniform1f(this.u(tp, "u_directionRad"), (bc.directionDeg * Math.PI) / 180);
      gl.uniform1f(this.u(tp, "u_autoDirection"), bc.autoDirection ? 1.0 : 0.0);
      gl.uniform1f(this.u(tp, "u_splitPos"), needGrade ? -1 : activeSplit);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      if (needGrade) {
        this.runColorGradePass(this.stageTexB, targetW, targetH, cfg.colorGrade, activeSplit);
      }
      return { cols, rows };
    }

    // ---- MODE 3: DOT-MATRIX ----
    if (cfg.mode === "dot-matrix") {
      const { cols, rows } = computeGridDimensions(srcW, srcH, cfg.common.columns, cfg.common.cellAspect);
      const rawPitch = Math.max(4, Math.round(cfg.common.fontSizePx * 0.72 * safeScale));
      const maxDim = Math.max(cols * rawPitch, rows * rawPitch);
      const pitch = maxDim > 3840 ? Math.max(4, Math.floor((rawPitch * 3840) / maxDim)) : rawPitch;
      const targetW = cols * pitch;
      const targetH = rows * pitch;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const dm = cfg.dotMatrix;
      const needDotPost = dm.bloom > 0.02 || dm.scanlines > 0.02 || (!needGrade && activeSplit > 0);
      if (needDotPost || needGrade) {
        this.ensureStageFbos(targetW, targetH);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.stageFboA);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      gl.viewport(0, 0, targetW, targetH);
      const dp = this.dotMatrixProg;
      gl.useProgram(dp);
      this.setCommonUniforms(dp, cols, rows, cfg.common, -1);

      const shapeCode = dm.shape === "circle" ? 0 : dm.shape === "rounded" ? 1 : 2;
      const ditherCode = dm.ditherMode === "bayer4" ? 0 : dm.ditherMode === "bayer8" ? 1 : 2;
      gl.uniform1i(this.u(dp, "u_shape"), shapeCode);
      gl.uniform1f(this.u(dp, "u_dotScale"), clamp(dm.dotScale, 0.35, 1.05));
      gl.uniform1f(this.u(dp, "u_pitch"), pitch);
      gl.uniform1i(this.u(dp, "u_ditherMode"), ditherCode);
      gl.uniform1f(this.u(dp, "u_ditherStrength"), clamp(dm.ditherStrength, 0, 2));
      gl.uniform1f(this.u(dp, "u_colorLevels"), clamp(Math.round(dm.colorLevels), 2, 32));
      gl.uniform1i(this.u(dp, "u_isGameboy"), dm.palette === "gameboy" ? 1 : 0);

      if (dm.palette === "full") {
        gl.uniform1i(this.u(dp, "u_usePalette"), 0);
        gl.uniform1i(this.u(dp, "u_paletteLen"), 0);
      } else {
        const pal = PADDED_PALETTES[dm.palette];
        gl.uniform1i(this.u(dp, "u_usePalette"), 1);
        gl.uniform1i(this.u(dp, "u_paletteLen"), pal.len);
        gl.uniform3fv(this.u(dp, "u_palette"), pal.data);
      }

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      if (needDotPost) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, needGrade ? this.stageFboB : null);
        gl.viewport(0, 0, targetW, targetH);
        const bp = this.dotCompositeProg;
        gl.useProgram(bp);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.stageTexA);
        gl.uniform1i(this.u(bp, "u_srcTex"), 0);
        gl.uniform1i(this.u(bp, "u_dotTex"), 2);
        gl.uniform2f(this.u(bp, "u_res"), targetW, targetH);
        gl.uniform1f(this.u(bp, "u_bloom"), clamp(dm.bloom, 0, 2));
        gl.uniform1f(this.u(bp, "u_scanlines"), clamp(dm.scanlines, 0, 0.8));
        gl.uniform1f(this.u(bp, "u_pitch"), pitch);
        gl.uniform1f(this.u(bp, "u_splitPos"), needGrade ? -1 : activeSplit);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        if (needGrade) {
          this.runColorGradePass(this.stageTexB, targetW, targetH, cfg.colorGrade, activeSplit);
        }
      } else if (needGrade) {
        this.runColorGradePass(this.stageTexA, targetW, targetH, cfg.colorGrade, activeSplit);
      }
      return { cols, rows };
    }

    // ---- TEXT-GRID MODES: LINE-ART, TRUECOLOR ANSI, SDF 3D ----
    let cols: number;
    let rows: number;
    if (isProceduralSdf) {
      cols = clamp(Math.round(cfg.common.columns), 24, 240);
      rows = clamp(Math.round(Math.max(18, Math.round(cfg.common.columns * 0.48))), 16, 180);
    } else {
      ({ cols, rows } = computeGridDimensions(srcW, srcH, cfg.common.columns, cfg.common.cellAspect));
    }

    let fs = Math.max(7, Math.min(48, Math.round(cfg.common.fontSizePx * safeScale)));
    let charH = Math.max(8, Math.round(fs * 1.12));
    let charW = Math.max(4, Math.round(charH * cfg.common.cellAspect));
    const maxDim = Math.max(cols * charW, rows * charH);
    if (maxDim > 3840) {
      const shrink = 3840 / maxDim;
      fs = Math.max(7, Math.floor(fs * shrink));
      charH = Math.max(8, Math.round(fs * 1.12));
      charW = Math.max(4, Math.round(charH * cfg.common.cellAspect));
    }

    const targetW = cols * charW;
    const targetH = rows * charH;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    if (needGrade) {
      this.ensureStageFbos(targetW, targetH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.stageFboA);
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.viewport(0, 0, targetW, targetH);
    const passSplit = needGrade ? -1 : activeSplit;

    if (cfg.mode === "line-art") {
      const la = cfg.lineArt;
      const glyphs = la.glyphStyle === "unicode" ? " .,:│─╱╲┼" : " .,:|-/\\+";
      this.ensureAtlas(glyphs, fs, charW, charH);
      const lp = this.lineArtProg;
      gl.useProgram(lp);
      this.setCommonUniforms(lp, cols, rows, cfg.common, passSplit);
      gl.uniform1i(this.u(lp, "u_atlasTex"), 1);
      gl.uniform1i(this.u(lp, "u_glyphCount"), this.atlasGlyphCount);
      gl.uniform1f(this.u(lp, "u_edgeThreshold"), clamp(la.edgeThreshold, 0.02, 0.95));
      gl.uniform1f(this.u(lp, "u_detailFill"), clamp(la.detailFill, 0, 0.6));
      const themeCode =
        la.theme === "terminal-dark"
          ? 0
          : la.theme === "color-edge"
            ? 1
            : la.theme === "blueprint"
              ? 2
              : la.theme === "ink-paper"
                ? 3
                : 4;
      gl.uniform1i(this.u(lp, "u_theme"), themeCode);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else if (cfg.mode === "truecolor-ansi") {
      const tc = cfg.trueColorAnsi;
      const glyphs = CHARACTER_RAMPS[tc.ramp] || CHARACTER_RAMPS.dense;
      this.ensureAtlas(glyphs, fs, charW, charH);
      const tcp = this.trueColorProg;
      gl.useProgram(tcp);
      this.setCommonUniforms(tcp, cols, rows, cfg.common, passSplit);
      gl.uniform1i(this.u(tcp, "u_atlasTex"), 1);
      gl.uniform1i(this.u(tcp, "u_glyphCount"), this.atlasGlyphCount);
      const modeCode =
        tc.colorMode === "fg-bg"
          ? 0
          : tc.colorMode === "fg"
            ? 1
            : tc.colorMode === "mono-green"
              ? 2
              : tc.colorMode === "mono-amber"
                ? 3
                : 4;
      gl.uniform1i(this.u(tcp, "u_colorMode"), modeCode);
      gl.uniform1f(this.u(tcp, "u_bgOpacity"), clamp(tc.bgOpacity, 0, 1));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } else {
      const s3 = cfg.sdf3d;
      const glyphs = CHARACTER_RAMPS[s3.ramp] || CHARACTER_RAMPS.donut;
      this.ensureAtlas(glyphs, fs, charW, charH);
      const sp = this.sdf3dProg;
      gl.useProgram(sp);
      this.setCommonUniforms(sp, cols, rows, cfg.common, passSplit);
      gl.uniform1i(this.u(sp, "u_atlasTex"), 1);
      gl.uniform1i(this.u(sp, "u_glyphCount"), this.atlasGlyphCount);
      const sceneCode =
        !isProceduralSdf && s3.scene === "relief"
          ? 0
          : s3.scene === "metaballs"
            ? 2
            : s3.scene === "cube"
              ? 3
              : s3.scene === "terrain"
                ? 4
                : 1;
      gl.uniform1i(this.u(sp, "u_scene"), sceneCode);
      gl.uniform1f(this.u(sp, "u_time"), timeSec);
      gl.uniform1f(this.u(sp, "u_autoSpin"), s3.autoSpin ? 1.0 : 0.0);
      gl.uniform1f(this.u(sp, "u_yawDeg"), s3.yawDeg);
      gl.uniform1f(this.u(sp, "u_pitchDeg"), s3.pitchDeg);
      gl.uniform1f(this.u(sp, "u_lightAzDeg"), s3.lightAzimuthDeg);
      gl.uniform1f(this.u(sp, "u_lightElDeg"), s3.lightElevationDeg);
      gl.uniform1f(this.u(sp, "u_reliefDepth"), clamp(s3.reliefDepth, 0.2, 8.0));
      gl.uniform1f(this.u(sp, "u_specular"), clamp(s3.specular, 0, 2.0));
      gl.uniform1i(this.u(sp, "u_useSourceColor"), s3.useSourceColor ? 1 : 0);
      gl.uniform1f(this.u(sp, "u_cellAspect"), cfg.common.cellAspect);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    if (needGrade) {
      this.runColorGradePass(this.stageTexA, targetW, targetH, cfg.colorGrade, activeSplit);
    }
    return { cols, rows };
  }

  dispose(): void {
    this.uniformCache.clear();
    const gl = this.gl;
    gl.deleteProgram(this.lineArtProg);
    gl.deleteProgram(this.trueColorProg);
    gl.deleteProgram(this.dotMatrixProg);
    gl.deleteProgram(this.dotCompositeProg);
    gl.deleteProgram(this.beaconCellProg);
    gl.deleteProgram(this.beaconTrailProg);
    gl.deleteProgram(this.colorGradeProg);
    gl.deleteProgram(this.sdf3dProg);
    gl.deleteTexture(this.srcTex);
    gl.deleteTexture(this.atlasTex);
    gl.deleteTexture(this.stageTexA);
    gl.deleteTexture(this.stageTexB);
    gl.deleteFramebuffer(this.stageFboA);
    gl.deleteFramebuffer(this.stageFboB);
    gl.deleteBuffer(this.quadVbo);
    gl.deleteVertexArray(this.quadVao);
  }
}
