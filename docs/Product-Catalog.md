---
title: Product Catalog
tags:
  - catalog
  - 3d
  - architecture
---

# Product Catalog Guide

Back to [Home](Home.md) · Related: [Architecture](Architecture.md)

The catalog lives in `src/data/catalog.json` and is validated at startup by `parseCatalog()` in `src/data/catalog.ts`.

## Supported Categories (`ProductCategory`)

`Sofas`, `Chairs`, `Tables`, `Beds`, `Storage`, `Lighting`, `Rugs`, `Decor`, `Plants`

## Product Schema

Each entry in `products` requires:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | `string` | Unique identifier |
| `brand` | `string` | Manufacturer / brand label |
| `name` | `string` | Display name |
| `category` | `ProductCategory` | One of the 9 categories above |
| `builder` | `BuilderKind` | Procedural fallback builder (`sofa`, `armchair`, `coffeeTable`, `bed`, etc.) |
| `style` | `string?` | Optional procedural style variant (e.g. `"round"`, `"snake"`) |
| `description` | `string` | Short catalog copy |
| `price` / `currency` | `number` / `string` | Base price & ISO currency code |
| `placement` | `'floor' \| 'wall' \| 'ceiling' \| 'surface'` | Controls snapping and elevation behavior |
| `sizes` | `SizeOption[]` | Real-world dimensions in metres (`w`, `d`, `h`) + optional per-size `price` |
| `colors` / `accentColors` | `string \| ColorOption[]` | Inline `{ name, hex }` array or shared palette name from `palettes` |
| `materials` / `accentMaterials` | `MaterialKind[]` | Allowed PBR presets (`boucle`, `velvet`, `linen`, `leather`, `oak`, `walnut`, `marble`, `travertine`, `brass`, etc.) |
| `model` | `string?` | Optional URL to a `.glb` / `.gltf` file (e.g. `"/models/my-sofa.glb"`) |
| `url` | `string?` | Optional external product page |

## Adding Custom glTF / GLB Models

1. Place the `.glb` asset under `public/models/` (served at `/models/<file>.glb`).
2. Add `"model": "/models/<file>.glb"` to the product entry in `src/data/catalog.json`.
3. `ProductManager` automatically normalizes the model's origin and scales it to the chosen `SizeOption` real-world dimensions.
4. Name meshes or materials with `primary` or `accent` so user color and material selections dynamically recolor the 3D asset in both desktop and VR modes.
