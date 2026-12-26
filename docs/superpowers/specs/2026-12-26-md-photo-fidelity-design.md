# Moldovan Catalog 1:1 Photo-to-3D Fidelity Design

**Date:** 2026-12-26
**Branch:** `fix/md-photo-fidelity`

## Intent & Why

Every Moldovan store item shown in Atelier VR (JYSK Moldova, TANDEM Chișinău, Fabrica Confort, Ambianța) must look indistinguishable in silhouette, structure, color, pattern, and surface finish on the 3D canvas (left) from its official product photo in the Inspector (right).

Root-cause investigation surfaced four concrete defects:
1. **Stale room presets (`src/state/Store.ts`)**: `Bedroom`, `Penthouse`, and `Dining` presets still hardcoded old pre-photo hex colors and wrong materials (for example `bed_main` used beige `#d8cbb5` `boucle` instead of ivory `#e6e3dd` `suede`, and `bed_rug` / `ph_rug` used `#ebe4d6` instead of `#cec7b8`), silently disabling `photoProduct` and the real ODON rug photo texture.
2. **ODON rug UV overwrite (`src/products/realModels.ts` + `src/engine/geometry.ts`)**: `jyskOdonRug` called `makeMesh(new THREE.BoxGeometry(...))`, which ran `applyMetricUV()` and overwrote `[0..1]` box UVs with centered metric coordinates `[-w/2..w/2]`. With default `ClampToEdgeWrapping`, 75% of the rug rendered blank cream.
3. **Mismatched bespoke 3D geometry & missing real patterns (`src/products/realModels.ts`)**:
   - `md-tandem-soft-bed` (explicitly flagged by the user) had 4 wide bubbly headboard slabs, a plain untextured grey/brown duvet box, and 2 small floating pill pillows instead of the photo's crisp matte ivory frame with asymmetric 8-panel vertical seam rhythm (`border | thin | 4 center | thin | border`), 4 low tapered dark feet, dark charcoal geometric concentric-diamond jacquard bedspread with horizontal folded top cuff, and 5 layered pillows (2 white back euro shams, 2 charcoal geometric-band square pillows, 1 silver/charcoal chevron lumbar pillow).
   - `md-jysk-balka-sofa` had bulky rectangular arms instead of slim curved sculpted arms and slightly thicker oak plinth/cushion proportions.
   - `md-jysk-udsbjerg-armchair`, `md-jysk-adslev-chair`, and `md-jysk-pebringe-chair` used detached boxy side planks instead of seamless curved wrap-around tub shells (and PEBRINGE protruded waffle blocks instead of smooth diamond-quilted velvet).
   - `md-jysk-hvilsted-armchair` used boxy wingback ears and a flat square footstool instead of a sculpted fluffy sherpa wingback silhouette + puffy oval sherpa ottoman.
   - `md-jysk-limfjorden-bed` drew black metal strips (`darkMetal`) as wood seams instead of recessed oak plank grooves and lacked the photo's crisp cobalt-navy wrinkled duvet + light-blue cuff.
   - `md-jysk-hellerup-sectional` and `md-jysk-alan-plant` (ANDERSEN hanging pothos plant) lacked bespoke builders entirely.
   - `md-jysk-kristof-lamp` used woven `linen` on its smooth matte-white painted dome.
4. **Seamed/shadowed photo swatches (`public/textures/real/*.jpg`) & warm lighting color cast**:
   - Six swatches (`adslev`, `udsbjerg`, `jungen`, `limfjorden`, `daugbjerg`, `pebringe`) captured diagonal seams, dark borders, or lighting gradients that tiled visibly.
   - `Bedroom` preset used `timeOfDay: 16.8` + `lightKelvin: 2700`, tinting charcoal textiles brown.

## Approaches Considered

1. **AI Image-to-3D GLB generation (Tripo3D / Meshy / Banana)**: Highest organic polygon detail, but requires paid external API keys (`GEMINI_API_KEY` absent per `banana doctor.py`), adds multi-MB downloads, and breaks live color/material/size customization.
2. **Procedural high-craft Three.js builders + real-photo surface/pattern textures (Chosen)**: Rebuilds exact silhouettes, continuous curved shells, authentic multi-layer bedding/pillows, and extracts clean seamless lighting-normalized textures (plus direct jacquard/pillow crops from the 1.18 MB TANDEM SOFT photo) directly into `public/textures/real/`. Zero new runtime dependencies, preserves 60 FPS and full live color/material/size editing.

## Goals, Non-Goals & Constraints

- **Goals**: 1:1 visual parity between 3D canvas and Inspector photo for `Pat tapițat SOFT` and every Moldovan catalog item; zero broken UVs or tiled borders; automated TDD verification suite; clean UI craft fixes (topbar overflow + tactile feedback).
- **Non-Goals**: No new npm packages; no paid Banana API calls without explicit approval; no rewriting non-MD generic builders unless needed.
- **Constraints**: `npm run build` (`tsc --noEmit && vite build`) exit 0; on-demand shadow baking preserved; 60 FPS target; bump `STORAGE_KEY` (`v5`) and `sw.js` cache (`atelier-vr-v4`) so live browsers immediately receive the updated presets and textures.
