---
title: Architecture
tags:
  - architecture
  - engine
---

# Architecture

Back to [Home](Home.md) · Visual view: [Architecture Canvas](Architecture.canvas)

Atelier VR is structured as a unidirectional reactive application: UI and input controllers mutate a single central `Store`, which notifies the 3D `StudioEngine` and UI layers to reconcile the scene.

## High-Level Data Flow

```mermaid
flowchart TD
    Main["src/main.ts"] --> Store["Store (src/state/Store.ts)"]
    Main --> Engine["StudioEngine (src/engine/StudioEngine.ts)"]
    Main --> DesktopCtrl["DesktopControls"]
    Main --> VRCtrl["VRControls"]
    Main --> DesktopUI["DesktopUI"]

    Store -- "subscribe('all' | 'room' | 'items' | 'selection')" --> Engine
    Store -- "updates UI & tablet" --> DesktopUI
    Store -- "updates 3D tablet" --> VRPanel["VRPanel (3D Diegetic UI)"]

    Engine --> Room["ArchitecturalRoom"]
    Engine --> Env["StudioEnvironment"]
    Engine --> PM["ProductManager"]

    PM --> Builders["Procedural Builders"]
    PM --> GLTF["GLTFLoader (.glb / .gltf)"]
    PM --> Materials["PBR Materials & Procedural Textures"]
    Catalog["src/data/catalog.json"] --> PM
    Catalog --> Store
```

## Module Map

### Entry Point
- `src/main.ts` — mounts `#viewport` and `#ui-root`, instantiates `Store`, `StudioEngine`, `DesktopControls`, `VRControls`, and `DesktopUI`, and exposes `window.__studio` for debugging.
- `src/types.ts` — shared plain JSON-serializable domain types (`Product`, `PlacedItem`, `RoomConfig`, `Design`, `Selection`, `MaterialKind`, `BuilderKind`, `WallFinish`, `FloorKind`).

### State & Persistence (`src/state/`)
- `Store.ts` — holds the active `Design`, current `Selection`, 60-step undo/redo history, curated room presets (such as *Scandinavian Living Room*), and `localStorage` / JSON import-export persistence.

### 3D Engine (`src/engine/`)
- `StudioEngine.ts` — WebGL + WebXR renderer using `AgXToneMapping`, `PCFShadowMap`, `local-floor` XR reference space, a `cameraRig` group for VR locomotion/teleporting without fighting head tracking, and a comfort-blink sphere for teleport transitions.
- `Room.ts` (`ArchitecturalRoom`) — builds the 4 configurable walls (North `-Z`, East `+X` with panoramic window, South `+Z`, West `-X`), floor, ceiling, and trim. Interior wall planes use `FrontSide` so orbiting outside automatically creates a cutaway dollhouse view while `shadowSide = DoubleSide` preserves crisp window sunbeams.
- `Environment.ts` (`StudioEnvironment`) — physical `Sky` dome, directional sunlight driven by `timeOfDay`, `RoomEnvironment` PMREM reflections, Kelvin-to-RGB artificial lighting (`kelvinToColor`), and exterior terrace scenery.
- `Materials.ts` & `Textures.ts` & `geometry.ts` — procedural tileable PBR maps (albedo/normal/roughness), metric UV helpers, and geometry disposal utilities.

### Products & Catalog (`src/products/`, `src/data/`)
- `ProductManager.ts` — reconciles `PlacedItem[]` into live `THREE.Group` instances using a visual cache key, supports procedural builders (`builders.ts`) and cached `GLTFLoader` models, and handles floor/surface/wall snapping and selection outlines.
- See [Product Catalog](Product-Catalog.md) for catalog schema and glTF authoring rules.

### Interaction & UI (`src/interaction/`, `src/ui/`)
- `VRControls.ts` & `VRPanel.ts` — WebXR controller laser pointers, locomotion, parabolic teleportation (`TeleportVisual.ts`), item grabbing, and the floating 3D canvas-rendered tablet UI.
- `DesktopControls.ts` & `DesktopUI.ts` — Walk & Orbit camera modes, click/drag placement, keyboard shortcuts, and full desktop sidebar inspector.
- See [VR & Desktop Controls](VR-Controls.md) for full bindings and headset testing.
