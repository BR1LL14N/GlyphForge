<p align="center">
  <img src="./public/glyphforge-icon.png" width="120" height="120" alt="GlyphForge icon" />
</p>

<h1 align="center">GlyphForge</h1>

<p align="center">
  <strong>GPU-accelerated ASCII Art, Luminous Beacon Shader, Pixel Dot-Matrix, and 3D Raymarched Workbench for Photos, Videos, Live Webcam &amp; Procedural 3D.</strong>
</p>

<p align="center">
  <a href="https://github.com/BR1LL14N/GlyphForge/actions"><img src="https://img.shields.io/github/actions/workflow/status/BR1LL14N/GlyphForge/ci.yml?label=CI&style=flat-square" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/WebGL2-Dual--FBO_Pipeline-e5a00d?style=flat-square" alt="WebGL2 Dual-FBO" />
  <img src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=white" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/FastAPI-FFmpeg_Bridge-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI FFmpeg Bridge" />
</p>

<p align="center">
  <img src="./docs/screenshots/glyphforge-beacon.png" alt="GlyphForge — Beacon Luminous Shader, Directional Light Tail & Angle Dial" width="100%" />
</p>

---

## Overview

**GlyphForge** is an open-source, browser-based darkroom workbench that transforms photos, videos, live webcam feeds, and real-time procedural 3D scenes into **five customizable ASCII & raster shader styles** with a unified **Global Color Grading** pass.

Live rendering runs on a **WebGL2 Dual-FBO shader pipeline** with cached uniform locations, deduplicated video frame uploads, and a cached monospace glyph atlas — hitting **120+ FPS** on high-refresh-rate displays across 1080p/vertical video inputs while maintaining deterministic CPU fallbacks for `.txt` / 24-bit `.ans` terminal export and automated unit testing.

---

## Visual Modes & Interface Showcase

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/glyphforge-color-grading.png" alt="Beacon Matrix Green and Global Color Grading Tab" />
      <p align="center"><sub><strong>Beacon + Global Color Grading</strong> — White luminous cells tinted live with Matrix Green Overlay &amp; quick swatches</sub></p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/glyphforge-anime-dotmatrix.jpg" alt="Real-time 9:16 Video Dot-Matrix at 127 FPS" />
      <p align="center"><sub><strong>LED Dot-Matrix on 9:16 Video (127 FPS)</strong> — Ordered Bayer dithering, quantized LED cells &amp; real-time color grading</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/glyphforge-dotmatrix.png" alt="LED Dot-Matrix with GPU Split-Compare Slider" />
      <p align="center"><sub><strong>GPU Split-Compare</strong> — Interactive live <code>Original | ASCII</code> divider directly on the WebGL2 canvas</sub></p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/glyphforge-3d.png" alt="Procedural 3D SDF Donut Raymarcher and Custom Presets" />
      <p align="center"><sub><strong>3D Shader (SDF Raymarcher)</strong> — Real-time raymarched 3D scenes with direct canvas orbit &amp; custom presets</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/glyphforge-bw.png" alt="Monochrome Black and White ASCII Mode" />
      <p align="center"><sub><strong>Monochrome B&amp;W &amp; TrueColor ANSI</strong> — High-contrast terminal ramps with 24-bit ANSI export</sub></p>
    </td>
    <td width="50%">
      <img src="./docs/screenshots/glyphforge-export.png" alt="Multi-Format 1x/2x Export Modal" />
      <p align="center"><sub><strong>1&times; / 2&times; High-Res Export</strong> — Native GPU-scaled PNG, JPG, TXT, ANSI, and deterministic MP4/GIF output</sub></p>
    </td>
  </tr>
</table>

<details>
  <summary><strong>View Responsive Mobile Layout (&le; 880px)</strong></summary>
  <p align="center">
    <img src="./docs/screenshots/glyphforge-mobile.png" alt="Responsive Mobile Docked Layout" width="260" />
  </p>
</details>

---

## 5 GPU-Accelerated Rendering Engines

| Mode | Algorithm & Visual Style | Key Parameters |
| :--- | :--- | :--- |
| **1. Line-Art / Structural ASCII** | 3×3 Sobel gradient edge detection mapping contour angles to directional glyphs (`\| - / \ +` or Unicode `│ ─ ╱ ╲ ┼`), junction detection, and subtle fill shading | Edge threshold, detail fill, ASCII/Unicode glyph style, themes (`terminal-dark`, `mono-bw`, `color-edge`, `blueprint`, `ink-paper`) |
| **2. TrueColor ANSI & Monochrome** | Luminance-to-glyph ramp mapping with 24-bit RGB foreground/background colors, CRT phosphor presets, and Monochrome Black & White (`mono-bw`) | Density ramps (`dense`, `standard`, `minimal`, `blocks`), color mode (`fg-bg`, `fg`, `mono-bw`, `mono-green`, `mono-amber`), cell background opacity |
| **3. Pixel-Grid / Dot-Matrix** | Ordered Bayer dithering (`4×4` / `8×8`), quantized RGB & retro/halftone B&W palettes, SDF LED circles / rounded tiles / crisp pixels, FBO bloom glow, and CRT scanlines | Pixel shape, palette (`full`, `mono-bw`, `retro16`, `cyberpunk`, `amber-crt`, `gameboy`), dither mode & strength, color levels, dot scale, bloom, scanlines |
| **4. Beacon *(New)*** | Two-pass WebGL2 shader: **Pass 1A** renders threshold-gated glowing LED squares + sparkling micro-glyphs (` .:+×`) on clean dark backgrounds; **Pass 1B** adds blurred/solid backdrop, adaptive directional light trails, and dual-ring radial bloom | Backdrop (`blurred-image` / `solid`), softness, opacity, spacing, coverage gate, tail length, glow, glow radius, glow fade, interactive `0°–360°` **Angle Dial**, auto-direction, color source (`source` / `white`) |
| **5. 3D Shader (SDF & Relief)** | **Photo/Video 3D Relief:** Gaussian-smoothed heightfield normals + Blinn-Phong specular.<br>**Procedural 3D SDF:** Real-time raymarched `torus` (`donut.c` style), `metaballs`, `cube`, and `terrain` | 3D scene selector, auto-spin, yaw/pitch rotation (direct drag), light azimuth, relief depth, specular highlight, source color toggle |

---

## Global Color Grading & Post-Processing

Available from the dedicated **`Warna` (Color)** tab in the inspector and applied live at full frame rate across **all 5 rendering modes** via the unified Stage 2 WebGL2 FBO pass (automatically bypassed with zero GPU cost when neutral):

- **9 One-Click Filter Presets:** `None`, `B&W`, `Cyber`, `Matrix`, `Sepia`, `Warm`, `Cool`, `Vintage`, `Fade`
- **Real-Time Tint & Blend:** Custom hex color picker, **8 instant swatches** (Cyan, Matrix Green, Neon Violet, Amber, Crimson, Ice Sky, Mint, Pure White), `Tint Opacity` (`0–100%`), and 4 blend modes (`Overlay`, `Screen`, `Multiply`, `Color`)
- **Color Adjustments & Gradient Maps:** `Vibrance`, `Hue Shift` (`-180°` to `+180°`), `Grayscale`, `Invert`, and 5 three-stop `Gradient Maps` (`Cyber Cyan`, `Neon Violet`, `Matrix Emerald`, `Amber Fire`, `Mono Silver`)

---

## Key Features & Performance Architecture

- **Optimized WebGL2 Dual-FBO Engine (`webglRenderer.ts`):**
  - **O(1) Uniform Caching:** Uniform locations are resolved once per shader program and cached in memory — zero `gl.getUniformLocation()` calls inside the render loop.
  - **Video Upload Deduplication:** Tracks `video.currentTime` so `texImage2D` and `generateMipmap` only execute when a new video frame actually arrives (eliminating ~75% redundant GPU uploads on 120–144Hz monitors playing 24–30 FPS clips).
  - **Zero Per-Frame Palette GC:** Pre-allocated `Float32Array` palette buffers and adaptive tap counts at `2×`/4K resolutions.
  - **Smart Bypass & Decoupled RAF:** Stage 2 color grading is skipped whenever neutral; continuous `requestAnimationFrame` loops are decoupled from slider changes, and `localStorage` persistence is debounced (`280 ms` with `beforeunload` flush).
- **Direct Canvas Interaction:** Drag on the canvas to orbit **3D Shader** angles, drag the **`ASLI | ASCII` split divider**, use the tactile **`0°–360°` Angle Dial** for Beacon trails, and zoom/pan (`Fit`, `100%`, `200%`).
- **7 Built-In Presets + Custom Preset Manager:** Includes `Beacon Cyan Trail`, `Beacon Matrix Green`, `LED Dot-Matrix`, `Terminal TrueColor`, `ASCII Hitam Putih`, `Blueprint Line-Art`, and `Shader Relief 3D`, plus custom preset saving and `.json` import/export.
- **Live Webcam & High-Res Multi-Format Export:**
  - **Browser-native:** Native GPU-scaled **`1×` / `2×` (up to 4K)** `.png` and `.jpg` snapshots, plain `.txt`, 24-bit `.ans` terminal files, one-click clipboard copy, and `.webm` recording.
  - **Optional FFmpeg Bridge (`server/app.py`):** Deterministic frame-by-frame encoding (`/api/export/frames`) for constant-FPS `.mp4` (with `With audio` / `Silent` toggle) and palette-optimized `.gif`, plus automatic transcoding of `.mkv`/`.avi`/HEVC inputs.

---

## Project Structure

```text
GlyphForge/
├── .github/workflows/
│   └── ci.yml                      # Automated frontend (tsc/Vitest/build) & backend CI
├── docs/
│   └── screenshots/                # Documentation UI & mode showcase screenshots
├── public/
│   └── glyphforge-icon.png         # Project icon & browser favicon
├── server/
│   ├── app.py                      # FastAPI + FFmpeg bridge (/api/health, /api/export/video, /api/export/frames, /api/transcode-input)
│   └── test_server.py              # Backend API tests (FastAPI TestClient)
├── src/
│   ├── engine/
│   │   ├── types.ts                # StudioConfig, BeaconSettings, ColorGradeSettings & data contracts
│   │   ├── sampler.ts              # Frame downsampler, color adjustments & reusable buffer pool
│   │   ├── lineArt.ts              # CPU Mode 1 generator (Sobel + directional glyphs)
│   │   ├── trueColorAnsi.ts        # CPU Mode 2 generator & coalesced 24-bit ANSI encoder
│   │   ├── dotMatrix.ts            # CPU Mode 3 Bayer quantizer & Canvas2D renderer
│   │   ├── beacon.ts               # CPU Mode 4 Beacon threshold/micro-glyph/trail fallback
│   │   ├── colorGrade.ts           # Unified Color Grading helpers & Canvas2D fallback
│   │   ├── sdf3d.ts                # CPU Mode 5 relief shader & 3D SDF raymarcher
│   │   ├── canvasText.ts           # Glyph alpha-atlas Canvas2D fallback renderer
│   │   ├── webglRenderer.ts        # WebGL2 Dual-FBO GPU renderer (all 5 modes + Color Grading)
│   │   ├── storage.ts              # Backward-compatible localStorage & JSON preset manager
│   │   └── engine.test.ts          # Vitest engine, Beacon, ColorGrade & storage test suite
│   ├── components/
│   │   ├── MediaSidebar.tsx        # Media dropzone, Ctrl+V paste, webcam, 3D scenes & presets
│   │   ├── PreviewStage.tsx        # Viewport HUD, GPU split-compare, zoom/pan & transport bar
│   │   ├── InspectorPanel.tsx      # Tabbed Efek/Warna inspector, AngleDial & tint swatches
│   │   └── ExportDialog.tsx        # Native <dialog> modal with 1×/2× scale, PNG/JPG/TXT/ANS/MP4/GIF
│   ├── App.tsx                     # Workbench orchestration, decoupled RAF & export pipeline
│   ├── main.tsx                    # React 19 entry point
│   └── styles.css                  # Optical Darkroom Graphite design system
├── .gitignore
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
- **Python** `3.10+` and **FFmpeg / FFprobe** *(optional — only needed for deterministic `.mp4`/`.gif` export and exotic video codec transcoding)*

### Installation

```bash
git clone https://github.com/BR1LL14N/GlyphForge.git
cd GlyphForge

# Install frontend dependencies
npm install
```

*(Optional — enable the FastAPI + FFmpeg video export bridge):*

```bash
python -m venv .venv
```

- **Windows (PowerShell):**
  ```powershell
  .venv\Scripts\Activate.ps1
  pip install -r requirements.txt
  ```
- **macOS / Linux:**
  ```bash
  source .venv/bin/activate
  pip install -r requirements.txt
  ```

### Running Locally

**1. Start the Frontend Workbench (standalone):**
```bash
npm run dev
```
Open **`http://localhost:5175`** in any WebGL2-capable browser.

**2. Start the Optional FFmpeg Export Bridge (second terminal):**
```bash
uvicorn server.app:app --host 127.0.0.1 --port 8765 --reload
```
Vite automatically proxies `/api/*` requests to `http://127.0.0.1:8765`.

---

## Verification & Testing

```bash
# TypeScript strict check
npm run typecheck

# Engine, Beacon, ColorGrade & storage unit tests (Vitest)
npm test

# Production build
npm run build

# Backend API tests (unittest or pytest)
python -m unittest server/test_server.py -v
```

---

## Contributing

Contributions, bug reports, and new shader mode or preset ideas are welcome!

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Keep both WebGL2 shaders and CPU fallback/tests in sync, and ensure `npm run typecheck`, `npm test`, `npm run build`, and `server/test_server.py` all pass cleanly.
3. Open a Pull Request describing your changes and include before/after screenshots for visual changes.
