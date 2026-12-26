# MD Catalog 1:1 Photo-to-3D Fidelity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans with superpowers:test-driven-development and superpowers:verification-before-completion.

**Goal:** Make every Moldovan catalog 3D product match its official store photo in structure, proportions, color, pattern, and finish, starting with `Pat tapițat SOFT` and fixing every root cause across textures, geometry, presets, and UI craft.

**Architecture:** Extract lighting-normalized seamless textures and exact pattern crops (including TANDEM SOFT diamond jacquard bedspread and pillows) into `public/textures/real/`, rebuild mismatched procedural geometry in `src/products/realModels.ts`, align `src/data/catalog.json` and all presets in `src/state/Store.ts` to photo-exact defaults, fix topbar overflow and micro-interaction craft in `src/styles.css`, and pin every invariant with a zero-dependency Node test suite (`tests/photoFidelity.test.ts`).

**Tech Stack:** TypeScript 7, Three.js 0.188, Vite 8, Python 3 + Pillow (offline texture extraction), `node --test` + `tsx` (automated TDD tests).

**Spec:** `docs/superpowers/specs/2026-12-26-md-photo-fidelity-design.md`

## Global Constraints

- Zero new npm runtime or dev dependencies (Ponytail constraint).
- `npm run build` (`tsc --noEmit && vite build`) must exit 0.
- Keep `shadowMap.autoUpdate = false` and low draw calls for 60 FPS.
- Bump `STORAGE_KEY` to `vr-interior-studio.current.v5` and `public/sw.js` cache to `atelier-vr-v4`.
- Every texture URL in `catalog.json` and `realModels.ts` must resolve to an existing file in `public/textures/real/`.

## Review Focus

1. Switching a product's color away from `colors[0]` and back must still work without breaking cached materials or leaving stale photo maps.
2. Resizing `Pat tapițat SOFT` between `160 × 200 cm` and `180 × 200 cm` must keep headboard panels, bedspread wrap, and all 5 pillows proportionally centered without clipping into the headboard or frame.
3. ODON rug scaled to both `135 × 190 cm` and `200 × 300 cm` must map the entire `[0..1]` photo across the full rug top with zero blank clamping bands.
4. `ExtrudeGeometry` parts (`LUNDUM` table top/legs, `KONGERSLEV` mirror) must stay cleanly textured without stretched side UVs.
5. Clicking any sub-mesh (pillow, duvet, cushion, foot, leaf) in 3D or First-Person VR must still resolve `findOwningUid` to the parent product and show the matching Inspector card.

---

### Task 1: Automated TDD Suite (`tests/photoFidelity.test.ts`)

**Files:**
- Create: `tests/photoFidelity.test.ts`

**Interfaces:**
- Consumes: `src/data/catalog.ts` (`PRODUCTS`, `getProductsForCountry`), `src/products/realModels.ts` (`REAL_PRODUCT_BUILDERS`), `src/state/Store.ts` (`PRESETS`), `src/engine/Materials.ts`
- Produces: Executable test suite runnable via `npx tsx --test tests/photoFidelity.test.ts`

- [ ] **Step 1: Write failing tests covering all four root causes**
  - Test 1: Every MD product with a store `image` has a bespoke builder in `REAL_PRODUCT_BUILDERS` (fails RED for `md-jysk-hellerup-sectional` and `md-jysk-alan-plant`).
  - Test 2: Every MD upholstered/wood/stone product with a store photo (`tandem-soft`, `hellerup`, etc.) defines a `photoTexture` file that exists on disk in `public/`.
  - Test 3: Every item placed in `Living`, `Penthouse`, `Bedroom`, and `Dining` presets whose product has a `photoTexture` or `md-jysk-odon-rug` uses `product.colors[0].hex` and `product.materials[0]` (fails RED for Bedroom, Penthouse, Dining!).
  - Test 4: `jyskOdonRug` preserves `[0..1]` UVs on the top face (min U >= 0, max U <= 1, min V >= 0, max V <= 1 — fails RED because `makeMesh` overwrites with `-w/2..w/2`!).
  - Test 5: `tandemSoftBed` builds 8 headboard panel elements (matching asymmetric narrow-strip + 4-center seam layout), 4 dark feet, draped diamond-jacquard duvet + folded top cuff, and 5 pillows (2 white back shams + 2 charcoal geometric square + 1 chevron lumbar) (fails RED!).
  - Test 6: `jyskLimfjordenBed` uses zero `darkMetal` meshes on the oak frame/headboard (fails RED!).
- [ ] **Step 2: Run test to verify RED**
  - Run: `npx tsx --test tests/photoFidelity.test.ts`
  - Expected: Multiple assertions FAIL on the exact root causes above.

### Task 2: Extract Clean Seamless Real-Photo Textures & TANDEM SOFT Pattern Crops

**Files:**
- Create/Update: `public/textures/real/*.jpg`

- [ ] **Step 1: Write and run Python Pillow texture extractor**
  - Re-extract clean lighting-normalized seamless textures (flat illumination via Gaussian high-pass normalization so mirror edges never band) for `adslev`, `udsbjerg`, `balka`, `jungen`, `limfjorden`, `daugbjerg`, `pebringe`, `milano`.
  - Extract new real-photo textures for `md-tandem-soft-bed.jpg` (ivory upholstery), `md-tandem-soft-duvet.jpg` (real diamond-jacquard charcoal bedspread cropped directly from `md-tandem-soft-bed.webp`!), `md-tandem-soft-pillow-sq.jpg` (real charcoal geometric-band square pillow front crop), `md-tandem-soft-pillow-lumbar.jpg` (real silver/charcoal chevron lumbar pillow front crop), and `md-jysk-hellerup-sectional.jpg` (grey fabric).
- [ ] **Step 2: Visually inspect every generated texture in a contact sheet**
  - Verify zero seams, zero white background edges, zero black leg/shadow bars, and accurate colors matching the real photos.

### Task 3: Rebuild Mismatched 3D Models in `src/products/realModels.ts`

**Files:**
- Modify: `src/products/realModels.ts`
- Modify: `src/engine/Materials.ts` (if needed for clean pattern/uv texture material helper)

- [ ] **Step 1: Fix `jyskOdonRug` UV bug**
  - Create `new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rugMat)` directly (skipping `applyMetricUV` overwrite) and fix top/side UV mapping so the exact rug photo covers 100% of the rug cleanly with no white margins.
- [ ] **Step 2: Rebuild `tandemSoftBed` to match `md-tandem-soft-bed.webp` 1:1**
  - Crisp matte ivory upholstered frame (`#e6e3dd` / real photo texture) with clean soft bevels and 4 low tapered charcoal corner feet (`#262628`).
  - Headboard with exact 8-panel asymmetric channel rhythm: `[14% border | 4.5% thin strip | 4 × 15.75% wide center panels | 4.5% thin strip | 14% border]` with crisp subtle shadow seams and full back backing board so no gaps show through.
  - Fitted dark charcoal geometric diamond-jacquard bedspread (`md-tandem-soft-duvet.jpg`, properly UV-mapped on top & draped sides wrapping down into the ivory frame) + horizontal textured folded cuff layer across the upper third.
  - 5 layered upright plump pillows: 2 crisp white Euro back pillows + 2 charcoal geometric-band square pillows (`md-tandem-soft-pillow-sq.jpg`) + 1 front-center silver/charcoal chevron lumbar pillow (`md-tandem-soft-pillow-lumbar.jpg`).
- [ ] **Step 3: Upgrade remaining MD builders**
  - `jyskBalkaSofa`: slimmer sculpted curved side arms tapering smoothly into the thin beveled oak rail, softer 2-piece rounded seat + slightly reclined rounded back cushions, straight/gently tapered oak corner legs + thin matte-black center leg.
  - `jyskUdsbjergArmchair` & `jyskAdslevChair`: continuous sculpted wrap-around curved bucket shell (seamless C-curve back flowing into sloped flared arms, no detached floating arm planks) + crisp inner vertical channels + plush seat cushion.
  - `jyskPebringeChair`: smooth curved velvet scoop shell with flat velvet seat + clean diamond-quilted inner backrest (smooth velvet profile with diamond-quilted photo/normal texture instead of protruding waffle blocks) + 4 slender black legs.
  - `jyskHvilstedArmchair`: sculpted organic wingback chair silhouette (tapered flared high wings, softly curved plush arms & seat) + plump round-oval fluffy sherpa ottoman footstool on 4 splayed oak legs.
  - `jyskLimfjordenBed`: clean solid oak frame with horizontal plank footboard framed by wide corner posts (recessed darker oak grooves instead of black metal bars), recessed side storage drawers, white mattress, rich cobalt-navy draped duvet (`#1d3a68`) with pale-blue sheet fold + 2 plump navy pillows.
  - `tandemMilanoSectional`: 6 crisp continuous vertical padded ribs wrapping smoothly over the left outer arm, ultra-low architectural base, 3 plump loose slightly angled square back pillows + 1 bolster.
  - `confortMilanSectional`: signature chrome V-shaped corner legs, 3-section quilted seats, chunky stitched left arm, 2 flip-up headrests (left + chaise) with middle folded flat.
  - `jyskKristofLamp`: sleek matte painted dome (`lacquer`), circular base with small front touch button, slim stem.
  - Add `jyskHellerupSofa` (`md-jysk-hellerup-sectional`) with flared pillow-top rolled armrests, deep segmented grey cushions, dark espresso tapered legs.
  - Add `jyskAndersenPlant` (`md-jysk-alan-plant`) with matte black tapered pot and cascading trailing heart-shaped pothos ivy vines.

### Task 4: Sync Catalog Defaults, Room Presets, Cache Busting, and UI Craft Polish

**Files:**
- Modify: `src/data/catalog.json`
- Modify: `src/state/Store.ts`
- Modify: `public/sw.js`
- Modify: `src/styles.css`

- [ ] **Step 1: Update `catalog.json` defaults**
  - `md-tandem-soft-bed`: default material `suede`, `colors[0]` `#e6e3dd` ("Ivory Catifelat (Exact Photo)"), `photoTexture: "./textures/real/md-tandem-soft-bed.jpg"`.
  - `md-jysk-hellerup-sectional`: `colors[0]` exact photo hex + `photoTexture: "./textures/real/md-jysk-hellerup-sectional.jpg"`.
  - `md-jysk-kristof-lamp`: `materials: ["lacquer", "metal", "ceramic"]`, `colors[0]` `#ecebe6` ("Alb Mat (Exact Photo)").
  - `md-jysk-alan-plant`: `colors[0]` `#222422` ("Ghiveci Negru (Exact Photo)"), `materials: ["lacquer", "ceramic", "terracotta"]`.
- [ ] **Step 2: Align all presets in `src/state/Store.ts` & bump `STORAGE_KEY` to `v5`, `sw.js` to `atelier-vr-v4`**
  - Update Bedroom, Penthouse, and Dining presets so every MD item uses its exact `colors[0]` and `materials[0]` (activating real photo textures everywhere).
  - Tune Bedroom preset lighting (`timeOfDay: 11.2`, `lightKelvin: 3600`) to neutral natural gallery daylight matching the TANDEM SOFT photo so ivory looks ivory and charcoal looks crisp charcoal instead of brown.
- [ ] **Step 3: Apply UI Craft Audit polish in `src/styles.css` + run `impeccable detect`**
  - Fix topbar horizontal overflow clipping at 1280px, replace `transition: all` with explicit properties, add `:active { transform: scale(0.97) }` tactile feedback with custom `--ease-out`, gate hover animations with `@media (hover: hover) and (pointer: fine)`, respect `prefers-reduced-motion`, and add `tabular-nums` to prices/measurements.

### Task 5: Verify Tests, Build, Code Review, Visual Screenshots, and Deploy

- [ ] **Step 1: Run TDD suite + `npm run build` + `impeccable detect`**
  - Expected: 100% tests pass, `tsc --noEmit && vite build` exit 0.
- [ ] **Step 2: Dispatch fresh code reviewer subagent (`requesting-code-review`)**
  - Fix any Critical/Important findings.
- [ ] **Step 3: Live browser verification via browser subagent**
  - Capture screenshots side-by-side (3D left vs Inspector photo right) for:
    1. Bedroom preset -> click `Pat tapițat SOFT` (exact match to user's screenshot!)
    2. Living Chișinău preset -> click `Canapea BALKA` (verifying BALKA + ODON full rug + UDSBJERG + LUNDUM + LUNDEBORG)
    3. Penthouse preset -> click `Colțar MILANO` (verifying MILANO + HVILSTED)
    4. Dining preset -> click `Scaun PEBRINGE` (verifying JUNGEN + ADSLEV + PEBRINGE)
- [ ] **Step 4: Merge to `main`, push, deploy `gh-pages`, verify Pages status `built`**
