<p align="center">
  <img src="./public/glyphforge-icon.png" width="128" height="128" alt="GlyphForge icon" />
</p>

<h1 align="center">GlyphForge</h1>

<p align="center">
  <strong>GPU-accelerated ASCII Art, Pixel Dot-Matrix, and 3D Raymarched Shader Workbench for Photos, Videos, and Procedural 3D.</strong>
</p>

<p align="center">
  <img src="./docs/screenshots/glyphforge-dotmatrix.png" alt="GlyphForge — LED Dot-Matrix & GPU Split-Compare" width="100%" />
</p>

---

## Overview

**GlyphForge** converts images, videos, and real-time procedural 3D scenes into four customizable ASCII and raster art styles inside a matte darkroom studio interface. Live rendering runs on **WebGL2 fragment shaders** with zero-copy video texture uploads and a cached monospace glyph atlas, keeping playback smooth across 1080p+ inputs while preserving CPU generators for on-demand `.txt` and 24-bit `.ans` terminal export.

---

## Visual Modes Showcase

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/glyphforge-bw.png" alt="Monochrome Black and White ASCII Mode" />
      <p align="center"><sub><strong>Monochrome B&amp;W ASCII</strong> — High-contrast grayscale dense terminal characters</sub></p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/glyphforge-3d.png" alt="Procedural 3D SDF Donut Raymarcher" />
      <p align="center"><sub><strong>3D Shader (SDF Raymarcher)</strong> — Real-time procedural 3D ASCII running on GPU</sub></p>
    </td>
  </tr>
</table>

---

## Rendering Engines

| Mode | Algorithm & Capabilities | Key Parameters |
| :--- | :--- | :--- |
| **1. Line-Art / Structural ASCII** | 3×3 Sobel gradient edge detection mapping contour angles to directional glyphs (`\| - / \ +` or Unicode `│ ─ ╱ ╲ ┼`), junction detection, and subtle fill shading | Edge threshold, detail fill, ASCII/Unicode glyph style, themes (`terminal-dark`, `mono-bw`, `color-edge`, `blueprint`, `ink-paper`) |
| **2. TrueColor ANSI & Monochrome** | Luminance-to-glyph ramp mapping with 24-bit RGB foreground/background colors, CRT phosphor presets, and Monochrome Black & White (`mono-bw`) | Density ramps (`dense`, `standard`, `minimal`, `blocks`), color mode (`fg-bg`, `fg`, `mono-bw`, `mono-green`, `mono-amber`), cell background opacity |
| **3. Pixel-Grid / Dot-Matrix** | Ordered Bayer dithering (`4×4` / `8×8`), quantized RGB & retro/halftone B&W palettes, SDF LED circles / rounded tiles / crisp pixels, FBO bloom glow, and CRT scanlines | Pixel shape, palette (`full`, `mono-bw`, `retro16`, `cyberpunk`, `amber-crt`, `gameboy`), dither mode & strength, color levels, dot scale, bloom, scanlines |
| **4. 3D Shader (SDF & Relief)** | **Photo/Video 3D Relief:** Gaussian-smoothed heightfield normals + Blinn-Phong specular.<br>**Procedural 3D SDF:** Real-time raymarched `torus` (`donut.c` style), `metaballs`, `cube`, and `terrain` | 3D scene selector, auto-spin, yaw/pitch rotation, light azimuth, relief depth, specular highlight, source color toggle |

---

## Key Features

- **WebGL2 GPU Pipeline + Canvas2D Fallback:** Uploads photo/video frames directly via `texImage2D` with mipmap filtering and executes all four shaders + multi-tap bloom + split-screen comparison directly on the GPU (`preserveDrawingBuffer: true` for instant snapshots and stream capture).
- **GPU Split-Screen Compare:** Interactive divider revealing original source footage beside the live ASCII render with zero Canvas2D overhead.
- **One-Click Monochrome (`ASCII Hitam Putih`) & Presets:** Curated workspace presets including high-contrast grayscale B&W ASCII, LED Dot-Matrix, Terminal TrueColor, Blueprint Line-Art, and 3D Shader Relief.
- **Clipboard & Multi-Format Export:**
  - **Browser-native:** `.png` frame snapshot, plain `.txt`, 24-bit `.ans` terminal sequences, clipboard copy, and `.webm` capture.
  - **Optional FFmpeg Bridge:** `.mp4` (H.264 with optional original audio muxing) and palette-optimized animated `.gif`, plus automatic transcoding of exotic containers/codecs (`.mkv`, `.avi`, HEVC) into browser-playable H.264.

---

## Project Structure

```text
GlyphForge/
├── docs/
│   └── screenshots/                # UI showcase screenshots for documentation
├── public/
│   └── glyphforge-icon.png         # 512×512 project icon & browser favicon
├── server/
│   ├── app.py                      # FastAPI + FFmpeg bridge (/api/health, /api/export/video, /api/transcode-input)
│   └── test_server.py              # Backend unit tests (FastAPI TestClient)
├── src/
│   ├── engine/
│   │   ├── types.ts                # Studio configuration, presets, and data contracts
│   │   ├── sampler.ts              # Frame downsampler, color adjustments & buffer pool
│   │   ├── lineArt.ts              # CPU Mode 1 generator (Sobel + directional glyphs)
│   │   ├── trueColorAnsi.ts        # CPU Mode 2 generator & coalesced ANSI escape encoder
│   │   ├── dotMatrix.ts            # CPU Mode 3 Bayer quantizer & subpixel Canvas2D renderer
│   │   ├── sdf3d.ts                # CPU Mode 4 relief shader & 3D SDF raymarcher
│   │   ├── canvasText.ts           # Glyph alpha-atlas Canvas2D fallback renderer
│   │   ├── webglRenderer.ts        # Primary WebGL2 GPU shader renderer & glyph atlas
│   │   └── engine.test.ts          # Vitest engine unit suite
│   ├── components/
│   │   ├── MediaSidebar.tsx        # Media dropzone, Ctrl+V paste, procedural 3D & presets
│   │   ├── PreviewStage.tsx        # Viewport HUD, GPU split-compare slider & video transport
│   │   ├── InspectorPanel.tsx      # Mode matrix, precision range sliders & parameter inspector
│   │   └── ExportDialog.tsx        # Native <dialog> export modal with light-dismiss & animations
│   ├── App.tsx                     # Workbench state, RAF loop & export orchestration
│   ├── main.tsx                    # React 19 entry point
│   └── styles.css                  # Optical Darkroom Graphite theme & top-layer CSS transitions
├── .gitignore                      # Excludes node_modules, .venv, dist, caches, env & temp logs
├── index.html
├── package.json
├── requirements.txt                # Python dependencies for the FastAPI + FFmpeg export bridge
├── tsconfig.json
└── vite.config.ts
```

---

## Getting Started

### Prerequisites

- **Node.js** `20+` and **npm**
- **Python** `3.10+` and **FFmpeg / FFprobe** (optional — only needed for `.mp4`/`.gif` export and server-side video codec transcoding)

### Installation

```bash
git clone https://github.com/BR1LL14N/GlyphForge.git
cd GlyphForge

# Install frontend dependencies
npm install

# (Optional) Create Python virtual environment and install backend dependencies
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate
pip install -r requirements.txt
```

### Running Locally

**1. Frontend Workbench (standalone):**
```bash
npm run dev
```
Open `http://localhost:5175` in a WebGL2-capable browser.

**2. Optional FFmpeg Export Bridge (second terminal):**
```bash
uvicorn server.app:app --host 127.0.0.1 --port 8765
```
Vite automatically proxies `/api/*` requests to `http://127.0.0.1:8765`.

---

## Verification & Testing

```bash
# TypeScript strict check
npm run typecheck

# Engine unit tests (Vitest)
npm test

# Production bundle
npm run build

# Backend API tests
python -m unittest server/test_server.py -v
```
