# Atelier VR — WebXR Interior Design Studio

**Live Browser & VR Preview:** https://ursudavid.github.io/vr/

A high-performance WebXR + Three.js + TypeScript interior design studio where users teleport into their home at true 1:1 scale, showcase products from company catalogs, and freely customize every product's color, material, size, placement, wall colors/finishes, floor materials, room dimensions, and physical daylight.

## Features

- **Smooth 60 FPS Photorealistic PBR Rendering**: On-demand shadow baking, AgX tone mapping, Window Portal `RectAreaLight` sky reflections, dynamic sky-synced PMREM environment reflections, volumetric sunbeams, architectural corner AO, recessed LED ceiling cove lighting, baked furniture contact shadows, and optional Ultra Bloom + Real-Time Planar Mirrors.
- **Main Menu, Settings & Accessibility**:
  - **Country & Region** (12 countries including Moldova, Romania, US, UK, Germany, France, Italy, Spain, Sweden, Japan, Canada, Australia) with automatic currency conversion and Metric/Imperial unit formatting.
  - **6 Languages**: English, Română, Français, Deutsch, Español, Italiano.
  - **Display & Graphics**: Brightness, Viewport Aspect Ratio (`Auto`, `16:9`, `21:9`, `4:3`, `1:1`), Graphics Quality (`Performance`, `Balanced 60 FPS`, `High`, `Ultra + Bloom`), Resolution Scale, Camera Lens FOV, and Live FPS Counter.
  - **Accessibility**: UI Text Scale (`90%–130%`), High Contrast mode, Reduced Motion (instant teleports & static sky), Color Vision filters (`Protanopia`, `Deuteranopia`, `Tritanopia`), VR Snap-Turn angle & Comfort Blink.
- **True WebXR VR + Desktop Experience**:
  - **In VR (Meta Quest / Pico / PC VR)**:
    - **Left thumbstick**: smooth walking & strafing relative to headset heading.
    - **Right thumbstick forward** (or **Left Grip**): parabolic teleport arc with floor landing reticle and comfort blink.
    - **Right thumbstick left / right**: 30° comfort snap-turn (or smooth rotation of a held item).
    - **Trigger**: select & drag furniture across floors, table surfaces, walls, or ceiling; select any wall; click buttons on the floating **3D VR Tablet**.
    - **B / Y / Right Grip**: toggle and summon the floating **3D VR Tablet** (browse catalog, spawn products, recolor/resize, edit walls/floors/room dimensions, daylight & lamps, switch room presets, undo/redo).
  - **On Desktop**:
    - **Walk mode** (standing eye-level): `WASD` / Arrow keys to walk, drag empty space to look around, **Teleport** tool (or `Shift+Click` / **Double-Click** the floor) to teleport smoothly.
    - **Orbit mode**: drag to orbit, scroll to zoom out for automatic cutaway walls.
    - **Click & drag** furniture across floor, table surfaces, walls, or ceiling; `R` / `Q` / `E` to rotate; `Delete` to remove; `Ctrl/Cmd+D` to duplicate; `Ctrl/Cmd+Z` to undo.
- **Extensible Company Product Catalog (`src/data/catalog.json`)**:
  - Ships with 28 curated products across 9 categories (`Sofas`, `Chairs`, `Tables`, `Beds`, `Storage`, `Lighting`, `Rugs`, `Decor`, `Plants`) with sizes, prices, color palettes, and material options.
  - Supports external **glTF / GLB** 3D models via the optional `"model": "/models/my-sofa.glb"` property on any catalog product. Models are automatically scaled to the selected real-world dimensions, and meshes/materials named with `"primary"` or `"accent"` dynamically respond to user color and material choices.

## Running Locally

```bash
npm install
npm run dev
```

Type-check and build for production:

```bash
npm run typecheck
npm run build
```

## Testing on Meta Quest / Pico

WebXR requires a secure context (`https://` or `localhost`):

1. **USB development**: connect your headset, run `npm run dev`, and forward the port with:
   ```bash
   adb reverse tcp:5173 tcp:5173
   ```
   Then open `http://localhost:5173` in the headset browser and tap **Enter VR**.
2. **Static HTTPS deploy**: run `npm run build` and host the `dist/` folder on any HTTPS static host (GitHub Pages, Netlify, Cloudflare Pages, Vercel).

## Obsidian Knowledge Base

This repository is pre-configured as an [Obsidian](https://obsidian.md) vault (start at [docs/Home.md](docs/Home.md)):

- Shared vault config in `.obsidian/` excludes `node_modules/`, `dist/`, `src/`, and `scripts/`, saves new notes to `docs/`, saves attachments to `docs/Assets/`, uses GitHub-compatible relative Markdown links, and wires Daily Notes (`docs/Journal/`) & Templates (`docs/Templates/`).
- Local Obsidian UI state, caches, and plugin binaries/secrets are gitignored in `.gitignore`.

To connect Obsidian with automatic GitHub sync on your computer:

```bash
git pull
npm run obsidian:setup
```

Then open Obsidian → **Open folder as vault** → select this repository root (`vr/`), and click **Trust author and enable plugins** so the pre-configured **Git** plugin activates (scoped via `autoCommitGlobMode: "include"` to only commit `docs/**`, `README.md`, and shared `.obsidian/*.json` config files, never in-progress code under `src/`).

