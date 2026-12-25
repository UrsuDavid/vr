---
title: VR & Desktop Controls
tags:
  - vr
  - controls
  - webxr
---

# VR & Desktop Controls

Back to [Home](Home.md) · Related: [Architecture](Architecture.md)

## WebXR VR Controls (`src/interaction/VRControls.ts`)

Tested target headsets: **Meta Quest**, **Pico**, and **PC VR** (using `local-floor` reference space).

| Input | Action |
| --- | --- |
| **Left thumbstick** | Smooth walking & strafing relative to headset heading |
| **Right thumbstick forward** / **Left Grip** | Show parabolic teleport arc; release to teleport with comfort blink |
| **Right thumbstick left / right** | 30° comfort snap-turn (or rotate held item) |
| **Trigger (either hand)** | Select & drag furniture across floor/surfaces/walls/ceiling; select walls; interact with `VRPanel` |
| **B / Y / Menu / Right Grip** | Toggle and summon the floating 3D `VRPanel` tablet |

## Desktop Controls (`src/interaction/DesktopControls.ts`)

| Mode / Input | Action |
| --- | --- |
| **Walk mode** | `WASD` / Arrow keys to walk at eye height (`1.62m`), drag empty space to look around |
| **Orbit mode** | Drag to orbit around the room; scroll out for automatic cutaway walls |
| **Teleport** | Switch to Teleport tool, or `Shift+Click` / **Double-Click** the floor |
| **Item editing** | Click & drag to move, `R` / `Q` / `E` to rotate, `Delete` to remove, `Ctrl/Cmd+D` to duplicate, `Ctrl/Cmd+Z` to undo |

## Testing on Meta Quest / Pico

WebXR requires HTTPS or `localhost`:

1. **USB debugging via ADB**:
   ```bash
   npm run dev
   adb reverse tcp:5173 tcp:5173
   ```
   Open `http://localhost:5173` in the headset browser and click **Enter VR**.
2. **Static HTTPS deploy**:
   Run `npm run build` and deploy `dist/` to GitHub Pages, Vercel, Netlify, or Cloudflare Pages.
