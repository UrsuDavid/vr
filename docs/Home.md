---
title: Atelier VR — Vault Home
tags:
  - moc
  - index
---

# Atelier VR — Knowledge Base

Welcome to the Obsidian vault for **Atelier VR** (`UrsuDavid/vr`), a WebXR + Three.js + TypeScript interior design studio.

## Core Documentation

- [Project README](../README.md) — quick start, features, and Quest/Pico testing
- [Architecture](Architecture.md) — engine, state store, rendering, and interaction overview
- [Architecture Canvas](Architecture.canvas) — visual system map
- [Product Catalog](Product-Catalog.md) — `catalog.json` schema, procedural builders, materials, and glTF/GLB models
- [VR & Desktop Controls](VR-Controls.md) — Meta Quest / Pico controls, desktop Walk/Orbit modes, and headset testing
- [Roadmap](Roadmap.md) — tasks, ideas, and milestones

## Folders

- `docs/` — project documentation & specs (default folder for new notes)
- `docs/Journal/` — daily development logs (`Ctrl/Cmd+P` → **Daily notes: Open today's daily note**)
- `docs/Templates/` — reusable note templates ([Dev Log](Templates/Dev-Log.md), [Feature Spec](Templates/Feature-Spec.md))
- `docs/Assets/` — screenshots, diagrams, and attachments

## Git Sync Inside Obsidian

This repository is pre-configured to work as an Obsidian vault at the repo root:

1. Run `npm run obsidian:setup` once on your machine to install & pre-configure the **Obsidian Git** community plugin.
2. In Obsidian, choose **Open folder as vault** and select the `vr/` repository root.
3. Open **Settings → Community plugins** → **Turn on community plugins** and ensure **Git** is enabled.

> [!tip] Safe auto-sync for code repositories
> `npm run obsidian:setup` configures **Obsidian Git** with `autoCommitGlobMode: "include"` scoped only to `docs/**`, `README.md`, and shared `.obsidian/*.json` files—so automatic note backups will **never** commit half-finished code changes in `src/`.
