import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { Product } from '../types';
import { materials } from '../engine/Materials';
import {
  box,
  cylinder,
  hashString,
  lathe,
  makeMesh,
  mergeInto,
  place,
  rng,
  roundedBox,
} from '../engine/geometry';

/**
 * Procedural 1:1 scale product builders.
 *
 * Conventions:
 *  - Units are metres. Every product is constructed at its exact final size so
 *    metric PBR textures keep true real-world scale.
 *  - Local +Z is the front, +Y is up.
 *  - floor / surface: origin at footprint centre on y = 0.
 *  - wall: origin on wall surface at vertical centre, extending toward +Z.
 *  - ceiling: origin at ceiling attachment point, hanging toward -Y.
 */

export interface BuildInput {
  product: Product;
  w: number;
  d: number;
  h: number;
  primary: THREE.MeshPhysicalMaterial;
  accent: THREE.MeshPhysicalMaterial;
  primaryHex: string;
  accentHex: string;
}

type Builder = (i: BuildInput) => THREE.Group;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------------------
// Lamp glow registry: toggled & colour-shifted by StudioEnvironment.
// ---------------------------------------------------------------------------

export const glowMaterials = new Set<THREE.MeshStandardMaterial>();

function doubleSided(mat: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial {
  return materials.custom(`${mat.name}|ds`, () => {
    const m = mat.clone();
    m.side = THREE.DoubleSide;
    return m;
  });
}

function shadeMaterial(mat: THREE.MeshPhysicalMaterial): THREE.MeshPhysicalMaterial {
  return materials.custom(`${mat.name}|shade`, () => {
    const m = mat.clone();
    m.side = THREE.DoubleSide;
    m.emissive = new THREE.Color('#ffd9a8').multiply(new THREE.Color(mat.color).lerp(new THREE.Color(1, 1, 1), 0.6));
    m.emissiveIntensity = 0;
    glowMaterials.add(m);
    return m;
  });
}

function bulbMaterial(): THREE.MeshStandardMaterial {
  return materials.custom('bulb', () => {
    const m = new THREE.MeshStandardMaterial({
      name: 'bulb',
      color: '#fff6e8',
      emissive: '#ffe2b8',
      emissiveIntensity: 0,
      roughness: 0.18,
    });
    glowMaterials.add(m);
    return m;
  });
}

function opalGlassMaterial(): THREE.MeshPhysicalMaterial {
  return materials.custom('opal-glass', () => {
    const m = new THREE.MeshPhysicalMaterial({
      name: 'bulb',
      color: '#fff8ee',
      emissive: '#ffe2b5',
      emissiveIntensity: 0,
      roughness: 0.22,
      transmission: 0.1,
      clearcoat: 0.6,
      clearcoatRoughness: 0.12,
    });
    glowMaterials.add(m);
    return m;
  });
}

function lampLight(group: THREE.Object3D, x: number, y: number, z: number, strength: number): void {
  const light = new THREE.PointLight('#ffd7a6', 0, 8, 1.9);
  light.position.set(x, y, z);
  light.castShadow = false;
  light.userData.lampLight = true;
  light.userData.strength = strength;
  group.add(light);
}

const fixed = {
  mattress: () => materials.product('fabric', '#f4f1ec'),
  duvet: () => materials.product('linen', '#ece6dc'),
  pillow: () => materials.product('linen', '#f6f3ee'),
  cord: () => materials.product('fabric', '#1e1e1e'),
  soil: () => materials.product('terracotta', '#3b2a1e'),
  bark: () => materials.product('oak', '#6f5a48'),
  plinth: () => materials.paint('#1c1c1c', 0.7),
  darkSteel: () => materials.custom('dark-steel', () => new THREE.MeshStandardMaterial({ color: '#1b1b1d', metalness: 0.75, roughness: 0.42 })),
  mirror: () =>
    materials.custom('mirror-glass', () => new THREE.MeshStandardMaterial({ color: '#eef1f2', metalness: 1, roughness: 0.015 })),
  books: () =>
    materials.custom('books', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 })),
};

function throwPillowMaterial(primaryHex: string, accentHex: string): THREE.MeshPhysicalMaterial {
  const base = new THREE.Color(primaryHex);
  const acc = new THREE.Color(accentHex);
  const hsl = { h: 0, s: 0, l: 0 };
  base.getHSL(hsl);
  const isNeutralAccent = acc.r > 0.9 && acc.g > 0.9 && acc.b > 0.9;
  const col = isNeutralAccent
    ? new THREE.Color().setHSL((hsl.h + 0.04) % 1, clamp(hsl.s + 0.12, 0.12, 0.45), clamp(hsl.l > 0.55 ? hsl.l - 0.2 : hsl.l + 0.22, 0.25, 0.85))
    : acc.clone().lerp(new THREE.Color('#e6dfd3'), 0.35);
  return materials.product('linen', `#${col.getHexString()}`);
}

// ---------------------------------------------------------------------------
// Seating
// ---------------------------------------------------------------------------

function sofaLike(i: BuildInput, single: boolean): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const style = i.product.style;
  const plush = style === 'plush';
  const low = style === 'low';
  const g = new THREE.Group();

  const legH = low ? 0.05 : plush ? 0.08 : 0.14;
  const armW = clamp(plush ? 0.22 : low ? 0.2 : 0.16, 0.08, w * 0.22);
  const baseH = low ? 0.18 : 0.17;
  const cushionH = low ? 0.17 : 0.16;
  const seatTop = legH + baseH + cushionH;
  const armTop = Math.min(h, low ? seatTop + 0.14 : plush ? 0.66 : 0.62);
  const backD = plush ? 0.24 : 0.19;
  const r = plush ? 0.085 : 0.045;

  if (low) {
    g.add(place(box(w - 0.12, legH, d - 0.12, fixed.plinth()), 0, legH / 2, 0));
  } else {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = cylinder(0.015, 0.022, legH, accent, 16);
        leg.rotation.z = sx * 0.06;
        leg.rotation.x = -sz * 0.05;
        g.add(place(leg, sx * (w / 2 - 0.08), legH / 2, sz * (d / 2 - 0.08)));
      }
    }
  }

  g.add(place(roundedBox(w, baseH, d, r * 0.6, primary), 0, legH + baseH / 2, 0));

  const armH = armTop - legH;
  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(armW, armH, d, r * 1.2, primary, 4), sx * (w / 2 - armW / 2), legH + armH / 2, 0));
  }

  const innerW = Math.max(0.3, w - 2 * armW);
  const backH = h - legH;
  g.add(place(roundedBox(innerW + 0.02, backH, backD, r, primary, 4), 0, legH + backH / 2, -d / 2 + backD / 2));

  const n = single ? 1 : clamp(Math.round(innerW / 0.68), 1, 4);
  const cw = innerW / n;
  const cd = d - backD - 0.015;
  for (let k = 0; k < n; k++) {
    const x = -innerW / 2 + cw * (k + 0.5);
    const seat = roundedBox(cw - 0.012, cushionH, cd, Math.min(0.068, cushionH / 2.1), primary, 4);
    g.add(place(seat, x, legH + baseH + cushionH / 2, -d / 2 + backD + cd / 2));

    const bch = Math.max(0.16, h - seatTop - (low ? 0.02 : 0.05));
    const bcd = low ? 0.22 : plush ? 0.2 : 0.17;
    const back = roundedBox(cw - 0.02, bch, bcd, Math.min(0.082, bcd / 2.1), primary, 4);
    place(back, x, seatTop + bch / 2 - 0.01, -d / 2 + backD + bcd / 2 - 0.03);
    back.rotation.x = -0.12;
    g.add(back);
  }

  // Designer accent throw pillows + draped wool throw blanket on multi-seat sofas
  if (!single && innerW > 1.1) {
    const pMat = throwPillowMaterial(i.primaryHex, i.accentHex);
    for (const sx of [-1, 1]) {
      const pil = roundedBox(0.38, 0.36, 0.13, 0.06, pMat, 4);
      place(pil, sx * (innerW / 2 - 0.22), seatTop + 0.17, -d / 2 + backD + 0.18);
      pil.rotation.set(-0.22, -sx * 0.42, sx * 0.08);
      g.add(pil);
    }
    // Draped wool throw over the right arm
    const throwMat = materials.product('wool', i.accentHex === '#ffffff' ? '#c9b8a0' : i.accentHex);
    const armX = w / 2 - armW / 2;
    g.add(place(roundedBox(armW + 0.03, 0.025, 0.46, 0.01, throwMat, 2), armX, armTop + 0.01, 0.08));
    g.add(place(roundedBox(0.024, armH * 0.72, 0.44, 0.01, throwMat, 2), w / 2 + 0.012, armTop - armH * 0.36, 0.08));
    g.add(place(roundedBox(0.022, armH * 0.48, 0.42, 0.01, throwMat, 2), armX - armW / 2 - 0.008, armTop - armH * 0.24, 0.08));
  }
  return g;
}

function sectionalSofa(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const chaiseSide = i.product.style === 'left' ? -1 : 1;
  const g = new THREE.Group();

  const legH = 0.08;
  const baseH = 0.17;
  const cushionH = 0.16;
  const seatTop = legH + baseH + cushionH;
  const mainD = Math.min(1.0, d * 0.58);
  const chaiseW = Math.min(1.05, w * 0.36);
  const armW = 0.18;
  const backD = 0.21;
  const armTop = Math.min(h, seatTop + 0.22);
  const r = 0.055;

  // Main sofa spine along -Z
  const mainZ = -d / 2 + mainD / 2;
  g.add(place(box(w - 0.16, legH, mainD - 0.14, fixed.plinth()), 0, legH / 2, mainZ));
  g.add(place(roundedBox(w, baseH, mainD, 0.03, primary), 0, legH + baseH / 2, mainZ));

  // Chaise extension forward toward +Z on chaiseSide
  const chaiseExtD = d - mainD;
  const chaiseX = chaiseSide * (w / 2 - chaiseW / 2);
  const chaiseZ = mainZ + mainD / 2 + chaiseExtD / 2;
  g.add(place(box(chaiseW - 0.14, legH, chaiseExtD - 0.08, fixed.plinth()), chaiseX, legH / 2, chaiseZ));
  g.add(place(roundedBox(chaiseW, baseH, chaiseExtD + 0.06, 0.03, primary), chaiseX, legH + baseH / 2, chaiseZ - 0.03));

  // Outer arms
  const armH = armTop - legH;
  for (const sx of [-1, 1]) {
    const aDepth = sx === chaiseSide ? mainD * 1.15 : mainD;
    const aZ = -d / 2 + aDepth / 2;
    g.add(place(roundedBox(armW, armH, aDepth, 0.065, primary, 4), sx * (w / 2 - armW / 2), legH + armH / 2, aZ));
  }

  // Full backrest
  const innerW = Math.max(0.6, w - 2 * armW);
  const backH = h - legH;
  g.add(place(roundedBox(innerW + 0.04, backH, backD, r, primary, 4), 0, legH + backH / 2, -d / 2 + backD / 2));

  // Main cushions (non-chaise side) + long chaise cushion
  const chaiseInnerW = chaiseW - armW;
  const restW = Math.max(0.6, innerW - chaiseInnerW);
  const restCount = clamp(Math.round(restW / 0.72), 1, 3);
  const cw = restW / restCount;
  const cd = mainD - backD - 0.015;
  const restStart = chaiseSide === 1 ? -innerW / 2 : -innerW / 2 + chaiseInnerW;

  for (let k = 0; k < restCount; k++) {
    const x = restStart + cw * (k + 0.5);
    g.add(place(roundedBox(cw - 0.012, cushionH, cd, 0.065, primary, 4), x, legH + baseH + cushionH / 2, -d / 2 + backD + cd / 2));
    const bch = Math.max(0.18, h - seatTop - 0.04);
    const back = roundedBox(cw - 0.02, bch, 0.19, 0.075, primary, 4);
    place(back, x, seatTop + bch / 2 - 0.01, -d / 2 + backD + 0.08);
    back.rotation.x = -0.12;
    g.add(back);
  }

  // Chaise seat + back cushion
  const chCenterX = chaiseSide * (innerW / 2 - chaiseInnerW / 2);
  const chSeatD = d - backD - 0.015;
  g.add(place(roundedBox(chaiseInnerW - 0.012, cushionH, chSeatD, 0.068, primary, 4), chCenterX, legH + baseH + cushionH / 2, -d / 2 + backD + chSeatD / 2));
  const chBch = Math.max(0.18, h - seatTop - 0.04);
  const chBack = roundedBox(chaiseInnerW - 0.02, chBch, 0.19, 0.075, primary, 4);
  place(chBack, chCenterX, seatTop + chBch / 2 - 0.01, -d / 2 + backD + 0.08);
  chBack.rotation.x = -0.12;
  g.add(chBack);

  // Throw pillows
  const pMat = throwPillowMaterial(i.primaryHex, i.accentHex);
  for (const sx of [-1, 1]) {
    const pil = roundedBox(0.4, 0.38, 0.14, 0.065, pMat, 4);
    place(pil, sx * (innerW / 2 - 0.24), seatTop + 0.18, -d / 2 + backD + 0.2);
    pil.rotation.set(-0.2, -sx * 0.44, sx * 0.07);
    g.add(pil);
  }

  // Subtle corner feet accent trim
  for (const [fx, fz] of [
    [-w / 2 + 0.1, -d / 2 + 0.1],
    [w / 2 - 0.1, -d / 2 + 0.1],
    [chaiseX - chaiseW / 2 + 0.1, d / 2 - 0.1],
    [chaiseX + chaiseW / 2 - 0.1, d / 2 - 0.1],
  ]) {
    g.add(place(cylinder(0.016, 0.016, legH, accent, 12), fx, legH / 2, fz));
  }

  return g;
}

function ottoman(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const baseH = 0.045;
  const r = Math.min(w, d) / 2;

  if (i.product.style === 'round') {
    g.add(place(cylinder(r * 0.86, r * 0.88, baseH, accent, 48), 0, baseH / 2, 0));
    const bodyH = h - baseH;
    g.add(
      lathe(
        [
          [0, baseH],
          [r * 0.92, baseH],
          [r, baseH + bodyH * 0.22],
          [r, baseH + bodyH * 0.78],
          [r * 0.92, h - 0.02],
          [r * 0.7, h],
          [0, h - 0.006],
        ],
        primary,
        64,
      ),
    );
  } else {
    g.add(place(box(w - 0.08, baseH, d - 0.08, accent), 0, baseH / 2, 0));
    g.add(place(roundedBox(w, h - baseH, d, Math.min(0.11, (h - baseH) * 0.45), primary, 5), 0, baseH + (h - baseH) / 2, 0));
  }
  return g;
}

function diningChair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const cane = i.product.style === 'cane';
  const g = new THREE.Group();
  const seatH = 0.46;
  const inset = 0.035;
  for (const sx of [-1, 1]) {
    g.add(place(cylinder(0.014, 0.018, seatH, accent, 14), sx * (w / 2 - inset), seatH / 2, d / 2 - inset));
    const back = cylinder(0.014, 0.018, h, accent, 14);
    place(back, sx * (w / 2 - inset), h / 2, -d / 2 + inset);
    back.rotation.x = -0.05;
    g.add(back);
  }
  for (const sx of [-1, 1]) {
    const s = cylinder(0.008, 0.008, d - 2 * inset, accent, 10);
    s.rotation.x = Math.PI / 2;
    g.add(place(s, sx * (w / 2 - inset), 0.16, 0));
  }
  const fs = cylinder(0.008, 0.008, w - 2 * inset, accent, 10);
  fs.rotation.z = Math.PI / 2;
  g.add(place(fs, 0, 0.2, d / 2 - inset));

  g.add(place(roundedBox(w, 0.035, d, 0.012, accent), 0, seatH, 0));
  if (cane) {
    g.add(place(roundedBox(w - 0.06, 0.012, d - 0.06, 0.004, primary), 0, seatH + 0.02, 0));
    const back = roundedBox(w - 0.05, 0.26, 0.018, 0.006, primary);
    place(back, 0, h - 0.17, -d / 2 + inset);
    back.rotation.x = -0.08;
    g.add(back);
    const rail = roundedBox(w - 0.02, 0.04, 0.03, 0.01, accent);
    place(rail, 0, h - 0.03, -d / 2 + inset - 0.005);
    g.add(rail);
  } else {
    g.add(place(roundedBox(w - 0.02, 0.06, d - 0.03, 0.025, primary, 4), 0, seatH + 0.045, 0.005));
    const back = roundedBox(w - 0.01, 0.13, 0.03, 0.012, accent);
    place(back, 0, h - 0.08, -d / 2 + inset);
    back.rotation.x = -0.1;
    g.add(back);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

function coffeeTable(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const t = 0.04;
  if (i.product.style === 'round') {
    const r = w / 2;
    g.add(place(cylinder(r, r, t, primary, 72), 0, h - t / 2, 0));
    g.add(place(lathe([[0, 0], [r * 0.36, 0], [r * 0.3, 0.03], [r * 0.2, (h - t) * 0.5], [r * 0.3, h - t - 0.005], [0, h - t]], accent, 64), 0, 0, 0));
    return g;
  }
  g.add(place(roundedBox(w, t, d, 0.01, primary), 0, h - t / 2, 0));
  g.add(place(roundedBox(w - 0.16, 0.022, d - 0.14, 0.005, primary), 0, 0.12, 0));
  const brassTip = materials.product('brass', '#c9a45c');
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * (w / 2 - 0.07);
      const lz = sz * (d / 2 - 0.06);
      g.add(place(cylinder(0.022, 0.015, h - t, accent, 16), lx, (h - t) / 2, lz));
      g.add(place(cylinder(0.016, 0.0145, 0.055, brassTip, 14), lx, 0.0275, lz));
    }
  }
  return g;
}

function diningTable(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const t = 0.04;
  g.add(place(roundedBox(w, t, d, 0.008, primary), 0, h - t / 2, 0));
  g.add(place(box(w - 0.18, 0.08, d - 0.18, accent), 0, h - t - 0.04, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(roundedBox(0.07, h - t, 0.07, 0.008, accent), sx * (w / 2 - 0.09), (h - t) / 2, sz * (d / 2 - 0.09)));
    }
  }
  return g;
}

function sideTable(i: BuildInput): THREE.Group {
  const { w, h, primary, accent } = i;
  const g = new THREE.Group();
  const r = w / 2;
  g.add(place(cylinder(r, r, 0.025, primary, 56), 0, h - 0.0125, 0));
  g.add(place(cylinder(0.018, 0.018, h - 0.025, accent, 16), 0, (h - 0.025) / 2, 0));
  g.add(place(cylinder(r * 0.6, r * 0.64, 0.016, accent, 48), 0, 0.008, 0));
  return g;
}

function consoleTable(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const t = 0.042;
  g.add(place(roundedBox(w, t, d, 0.01, primary), 0, h - t / 2, 0));
  g.add(place(roundedBox(w - 0.18, 0.024, d - 0.08, 0.006, primary), 0, 0.2, 0));
  // Architectural fluted pillar legs
  const legR = Math.min(0.09, d * 0.28);
  for (const sx of [-1, 1]) {
    g.add(place(cylinder(legR, legR, h - t, accent, 24), sx * (w / 2 - legR - 0.12), (h - t) / 2, 0));
  }
  return g;
}

function desk(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const t = 0.03;
  g.add(place(roundedBox(w, t, d, 0.006, primary), 0, h - t / 2, 0));
  g.add(place(roundedBox(w * 0.38, 0.075, d - 0.06, 0.004, primary), w * 0.22, h - t - 0.0375, 0.01));
  g.add(place(box(w * 0.12, 0.012, 0.01, accent), w * 0.22, h - t - 0.0375, d / 2 - 0.015));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(box(0.03, h - t, 0.03, accent), sx * (w / 2 - 0.04), (h - t) / 2, sz * (d / 2 - 0.04)));
    }
    g.add(place(box(0.03, 0.03, d - 0.08, accent), sx * (w / 2 - 0.04), 0.06, 0));
  }
  return g;
}

// ---------------------------------------------------------------------------
// Bedroom
// ---------------------------------------------------------------------------

function bed(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.07;
  const frameH = 0.27;
  const headD = 0.1;
  const frameTop = legH + frameH;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(cylinder(0.022, 0.026, legH, accent, 14), sx * (w / 2 - 0.08), legH / 2, sz * (d / 2 - 0.1) + headD / 2));
    }
  }
  g.add(place(roundedBox(w, frameH, d - headD, 0.035, primary, 4), 0, legH + frameH / 2, headD / 2));
  const headH = h - legH;
  g.add(place(roundedBox(w + 0.04, headH, headD, 0.045, primary, 4), 0, legH + headH / 2, -d / 2 + headD / 2));
  const channels = Math.max(3, Math.round(w / 0.3));
  const cw = (w + 0.02) / channels;
  for (let k = 0; k < channels; k++) {
    const c = roundedBox(cw - 0.01, headH - 0.12, 0.04, 0.02, primary, 3);
    g.add(place(c, -w / 2 + cw * (k + 0.5) - 0.01, legH + headH / 2 + 0.02, -d / 2 + headD + 0.01));
  }

  const mattressD = d - headD - 0.06;
  const mattressH = 0.24;
  const mattressY = frameTop - 0.05 + mattressH / 2;
  const mattressTop = mattressY + mattressH / 2;
  g.add(place(roundedBox(w - 0.06, mattressH, mattressD, 0.05, fixed.mattress(), 4), 0, mattressY, headD / 2));

  const duvetD = mattressD * 0.7;
  g.add(place(roundedBox(w, 0.07, duvetD, 0.035, fixed.duvet(), 4), 0, mattressTop + 0.02, d / 2 - duvetD / 2 - 0.02));
  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(0.04, 0.26, duvetD, 0.018, fixed.duvet()), sx * (w / 2), mattressTop - 0.1, d / 2 - duvetD / 2 - 0.02));
  }
  g.add(place(roundedBox(w + 0.06, 0.035, 0.5, 0.015, materials.product('wool', i.accentHex === '#ffffff' ? '#b9a58b' : i.accentHex)), 0, mattressTop + 0.06, d / 2 - 0.4));

  const pillows = w > 1.75 ? 3 : 2;
  const pw = Math.min(0.62, (w - 0.12) / pillows);
  for (let k = 0; k < pillows; k++) {
    const p = roundedBox(pw - 0.03, 0.14, 0.42, 0.065, fixed.pillow(), 4);
    place(p, -((pillows - 1) * pw) / 2 + k * pw, mattressTop + 0.09, -d / 2 + headD + 0.3);
    p.rotation.x = -0.45;
    g.add(p);
  }
  return g;
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const BOOK_COLORS = ['#7a2e2e', '#2e4a6b', '#c9b48a', '#3d5a40', '#e8e1d3', '#8c6d46', '#262626', '#a8553a', '#5b5f7a', '#d2c2a2'];

function bookshelf(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const t = 0.025;
  const plinth = 0.06;
  for (const sx of [-1, 1]) g.add(place(box(t, h, d, primary), sx * (w / 2 - t / 2), h / 2, 0));
  const levels = 5;
  const gap = (h - plinth - t) / levels;
  for (let k = 0; k <= levels; k++) {
    g.add(place(box(w - 2 * t, t, d, primary), 0, plinth + t / 2 + k * gap, 0));
  }
  g.add(place(box(w - 2 * t, h - plinth, 0.008, primary), 0, plinth + (h - plinth) / 2, -d / 2 + 0.004));

  const rand = rng(hashString(i.product.id) + Math.round(w * 100));
  const geos: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  for (let k = 0; k < levels; k++) {
    const base = plinth + t + k * gap;
    let x = -w / 2 + t + 0.01;
    const end = w / 2 - t - 0.01;
    while (x < end - 0.03) {
      if (rand() < 0.12) {
        x += 0.06 + rand() * 0.12;
        continue;
      }
      const bw = 0.018 + rand() * 0.03;
      if (x + bw > end) break;
      const bh = Math.min(gap - 0.03, 0.17 + rand() * 0.12);
      const bd = d * (0.62 + rand() * 0.2);
      const geo = new THREE.BoxGeometry(bw, bh, bd);
      const lean = rand() < 0.06 ? 0.18 : 0;
      geo.translate(0, bh / 2, 0);
      geo.rotateZ(-lean);
      geo.translate(x + bw / 2, base, -d / 2 + 0.01 + bd / 2);
      col.set(BOOK_COLORS[Math.floor(rand() * BOOK_COLORS.length)]);
      const shade = 0.75 + rand() * 0.3;
      const colors = new Float32Array(geo.getAttribute('position').count * 3);
      for (let c = 0; c < colors.length; c += 3) {
        colors[c] = col.r * shade;
        colors[c + 1] = col.g * shade;
        colors[c + 2] = col.b * shade;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geos.push(geo);
      x += bw + 0.002;
    }
  }
  if (geos.length) g.add(mergeInto(geos, fixed.books()));
  return g;
}

function sideboard(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const low = i.product.style === 'low';
  const g = new THREE.Group();
  const legH = low ? 0.05 : 0.15;
  const bodyH = h - legH;
  g.add(place(roundedBox(w, bodyH, d - 0.02, 0.008, primary), 0, legH + bodyH / 2, -0.01));
  const doors = Math.max(2, Math.round(w / (low ? 0.6 : 0.42)));
  const dw = (w - 0.03) / doors;
  const frontH = bodyH - 0.04;
  for (let k = 0; k < doors; k++) {
    const x = -w / 2 + 0.015 + dw * (k + 0.5);
    g.add(place(roundedBox(dw - 0.006, frontH, 0.02, 0.003, primary), x, legH + bodyH / 2, d / 2 - 0.01));
    if (!low) {
      const flutes: THREE.BufferGeometry[] = [];
      const count = Math.max(6, Math.round(dw / 0.03));
      const fw = (dw - 0.03) / count;
      for (let f = 0; f < count; f++) {
        const cg = new THREE.CylinderGeometry(fw / 2, fw / 2, frontH - 0.04, 10, 1, true, -Math.PI / 2, Math.PI);
        cg.translate(x - (dw - 0.03) / 2 + fw * (f + 0.5), legH + bodyH / 2, d / 2);
        flutes.push(cg);
      }
      g.add(mergeInto(flutes, primary));
      const pull = cylinder(0.008, 0.008, 0.12, accent, 12);
      g.add(place(pull, x + (k % 2 === 0 ? dw / 2 - 0.035 : -dw / 2 + 0.035), legH + bodyH / 2, d / 2 + 0.028));
    }
  }
  if (low) {
    g.add(place(box(w - 0.1, legH, d - 0.1, fixed.plinth()), 0, legH / 2, 0));
  } else {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        g.add(place(cylinder(0.014, 0.02, legH, accent, 14), sx * (w / 2 - 0.07), legH / 2, sz * (d / 2 - 0.07)));
      }
    }
  }
  return g;
}

// ---------------------------------------------------------------------------
// Lighting
// ---------------------------------------------------------------------------

function floorLamp(i: BuildInput): THREE.Group {
  const { w, h, primary, accent } = i;
  const g = new THREE.Group();
  const shadeH = 0.32;
  const rb = Math.min(0.22, w / 2);
  g.add(place(cylinder(rb * 0.68, rb * 0.72, 0.025, accent, 48), 0, 0.0125, 0));
  const poleH = h - shadeH * 0.6;
  g.add(place(cylinder(0.011, 0.011, poleH, accent, 16), 0, poleH / 2, 0));
  g.add(place(cylinder(rb * 0.78, rb, shadeH, shadeMaterial(primary), 56, true), 0, h - shadeH / 2, 0));
  const bulb = makeMesh(new THREE.SphereGeometry(0.035, 16, 12), bulbMaterial(), false);
  g.add(place(bulb, 0, h - shadeH * 0.55, 0));
  lampLight(g, 0, h - shadeH * 0.55, 0, 1);
  return g;
}

function pendantLamp(i: BuildInput): THREE.Group {
  const { w, h, primary, accent } = i;
  const g = new THREE.Group();
  const shadeH = w * 0.45;
  const r = w / 2;
  g.add(place(cylinder(0.06, 0.06, 0.025, accent, 32), 0, -0.0125, 0));
  const cordLen = Math.max(0.05, h - shadeH - 0.025);
  g.add(place(cylinder(0.0035, 0.0035, cordLen, fixed.cord(), 8), 0, -0.025 - cordLen / 2, 0));
  const top = -0.025 - cordLen;
  const pts: Array<[number, number]> = [];
  for (let k = 0; k <= 16; k++) {
    const t = k / 16;
    pts.push([0.025 + (r - 0.025) * Math.sin((t * Math.PI) / 2), -shadeH * (1 - Math.cos((t * Math.PI) / 2))]);
  }
  pts.push([r - 0.004, -shadeH - 0.004]);
  const shade = lathe(pts, doubleSided(primary), 64);
  g.add(place(shade, 0, top, 0));
  g.add(place(makeMesh(new THREE.SphereGeometry(0.045, 16, 12), bulbMaterial(), false), 0, top - shadeH * 0.7, 0));
  lampLight(g, 0, top - shadeH * 0.9, 0, 1.4);
  return g;
}

function chandelier(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const canopy = cylinder(0.08, 0.08, 0.03, primary, 32);
  g.add(place(canopy, 0, -0.015, 0));

  const stemH = Math.max(0.25, h * 0.72);
  g.add(place(cylinder(0.01, 0.01, stemH, primary, 14), 0, -0.03 - stemH / 2, 0));

  const hubY = -0.03 - stemH;
  g.add(place(makeMesh(new THREE.SphereGeometry(0.036, 18, 14), primary), 0, hubY, 0));

  // Sculptural branching brass arms with glowing frosted opal glass globes
  const globeMat = opalGlassMaterial();
  const armCount = 6;
  const spanX = w * 0.44;
  const spanZ = Math.max(0.24, d * 0.44);
  for (let k = 0; k < armCount; k++) {
    const angle = (k / armCount) * Math.PI * 2 + 0.35;
    const gx = Math.cos(angle) * spanX;
    const gz = Math.sin(angle) * spanZ;
    const gy = hubY + (k % 2 === 0 ? -0.1 : 0.06);

    const p0 = new THREE.Vector3(0, hubY, 0);
    const p1 = new THREE.Vector3(gx, gy, gz);
    const dir = p1.clone().sub(p0);
    const len = dir.length();
    const rod = cylinder(0.007, 0.007, len, primary, 10);
    rod.position.copy(p0).addScaledVector(dir, 0.5);
    rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.add(rod);

    const globe = makeMesh(new THREE.SphereGeometry(0.072, 24, 18), globeMat, false);
    g.add(place(globe, gx, gy, gz));
  }

  lampLight(g, 0, hubY - 0.1, 0, 1.85);
  return g;
}

function tableLamp(i: BuildInput): THREE.Group {
  const { w, h, primary, accent } = i;
  const g = new THREE.Group();
  const baseH = h * 0.55;
  const br = w * 0.32;
  g.add(
    lathe(
      [
        [0, 0],
        [br * 0.55, 0],
        [br * 0.9, baseH * 0.15],
        [br, baseH * 0.42],
        [br * 0.75, baseH * 0.75],
        [br * 0.3, baseH * 0.95],
        [br * 0.25, baseH],
        [0, baseH],
      ],
      primary,
      48,
    ),
  );
  const stem = cylinder(0.008, 0.008, h * 0.12, materials.product('brass', '#c9a45c'), 10);
  g.add(place(stem, 0, baseH + h * 0.06, 0));
  const shadeH = h * 0.38;
  g.add(place(cylinder(w * 0.32, w / 2, shadeH, shadeMaterial(accent), 48, true), 0, h - shadeH / 2, 0));
  g.add(place(makeMesh(new THREE.SphereGeometry(0.03, 14, 10), bulbMaterial(), false), 0, h - shadeH * 0.6, 0));
  lampLight(g, 0, h - shadeH * 0.6, 0, 0.65);
  return g;
}

// ---------------------------------------------------------------------------
// Hearth & Entertainment
// ---------------------------------------------------------------------------

function fireplace(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();

  // Architectural monolithic hearth surround + recessed dark steel firebox
  const hearthH = 0.14;
  const openW = w * 0.7;
  const openH = Math.max(0.28, h * 0.44);
  const openBottom = hearthH + 0.08;
  const sideW = (w - openW) / 2;

  // Base plinth
  g.add(place(roundedBox(w, hearthH, d, 0.01, primary), 0, hearthH / 2, 0));
  // Back wall
  g.add(place(box(w, h - hearthH, d * 0.36, primary), 0, hearthH + (h - hearthH) / 2, -d / 2 + d * 0.18));
  // Left & right piers
  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(sideW, h - hearthH, d * 0.88, 0.01, primary), sx * (w / 2 - sideW / 2), hearthH + (h - hearthH) / 2, 0));
  }
  // Upper lintel / mantel
  const topH = Math.max(0.14, h - (openBottom + openH));
  g.add(place(roundedBox(openW + 0.02, topH, d * 0.88, 0.01, primary), 0, openBottom + openH + topH / 2, 0));

  // Inner recessed dark steel firebox liner & metallic burner tray
  g.add(place(box(openW, 0.08, d * 0.56, fixed.darkSteel()), 0, hearthH + 0.04, 0.02));
  g.add(place(box(openW - 0.02, openH, 0.02, fixed.darkSteel()), 0, openBottom + openH / 2, -d * 0.14));
  // Metallic accent trim frame around firebox opening
  g.add(place(box(openW + 0.03, 0.016, 0.02, accent), 0, openBottom + openH - 0.008, d * 0.43));
  g.add(place(box(openW + 0.03, 0.016, 0.02, accent), 0, openBottom + 0.008, d * 0.43));

  // Glowing ember strip + animated multi-layered flames
  const emberMat = materials.custom('fire-embers', () =>
    new THREE.MeshStandardMaterial({ color: '#ff6a1a', emissive: '#ff4e00', emissiveIntensity: 3.4, roughness: 0.6 }),
  );
  g.add(place(box(openW * 0.78, 0.026, 0.08, emberMat), 0, openBottom + 0.015, 0.04));

  const flameOuterMat = materials.custom('flame-outer', () =>
    new THREE.MeshBasicMaterial({ color: '#ff7b1c', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const flameInnerMat = materials.custom('flame-inner', () =>
    new THREE.MeshBasicMaterial({ color: '#ffe48a', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
  );

  const flameCount = Math.max(5, Math.round(openW / 0.14));
  for (let k = 0; k < flameCount; k++) {
    const fx = -openW * 0.34 + (openW * 0.68 * k) / Math.max(1, flameCount - 1);
    const fh = 0.12 + ((k * 37) % 10) * 0.008;
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.034, fh, 7), flameOuterMat);
    outer.geometry.translate(0, fh / 2, 0);
    outer.position.set(fx, openBottom + 0.022, 0.04 + ((k % 3) - 1) * 0.012);
    outer.userData.flameMesh = true;
    outer.userData.phase = k * 1.3;
    g.add(outer);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.018, fh * 0.62, 6), flameInnerMat);
    inner.geometry.translate(0, (fh * 0.62) / 2, 0);
    inner.position.set(fx, openBottom + 0.024, 0.045);
    inner.userData.flameMesh = true;
    inner.userData.phase = k * 1.9 + 0.7;
    g.add(inner);
  }

  // Tempered glass hearth wind-guard
  const guard = makeMesh(new THREE.BoxGeometry(openW * 0.88, 0.14, 0.008), materials.product('glass', '#ffffff'), false);
  g.add(place(guard, 0, openBottom + 0.07, d * 0.32));

  // Warm flickering fire PointLight
  const fireLight = new THREE.PointLight('#ff8c38', 4.5, 7.5, 1.85);
  fireLight.position.set(0, openBottom + 0.16, d * 0.45);
  fireLight.castShadow = false;
  fireLight.userData.fireLight = true;
  fireLight.userData.baseIntensity = 4.5;
  g.add(fireLight);

  return g;
}

function frameTv(i: BuildInput): THREE.Group {
  const { w, d, h, accent, primaryHex } = i;
  const g = new THREE.Group();
  const bezel = 0.026;
  const depth = Math.max(0.028, d);

  // Slim architectural outer frame (customizable wood/brass/black bezel)
  g.add(place(box(w, bezel, depth, accent), 0, h / 2 - bezel / 2, depth / 2));
  g.add(place(box(w, bezel, depth, accent), 0, -h / 2 + bezel / 2, depth / 2));
  g.add(place(box(bezel, h - 2 * bezel, depth, accent), w / 2 - bezel / 2, 0, depth / 2));
  g.add(place(box(bezel, h - 2 * bezel, depth, accent), -w / 2 + bezel / 2, 0, depth / 2));

  // Dark backing chassis
  g.add(place(box(w - bezel, h - bezel, depth * 0.65, fixed.darkSteel()), 0, 0, depth * 0.33));

  // Matte Gallery OLED screen displaying a luminous architectural landscape tuned to primaryHex
  const tex = artTexture(primaryHex, w / h, hashString(i.product.id) + 17);
  const screenMat = materials.custom(`tv-screen|${tex.uuid}`, () =>
    new THREE.MeshPhysicalMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.48,
      roughness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.06,
    }),
  );
  const screen = makeMesh(new THREE.PlaneGeometry(w - bezel * 2, h - bezel * 2), screenMat, false);
  g.add(place(screen, 0, 0, depth * 0.88));

  return g;
}

// ---------------------------------------------------------------------------
// Soft furnishings, mirrors & greenery
// ---------------------------------------------------------------------------

function rug(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const border = Math.min(0.09, Math.min(w, d) * 0.06);
  let outer: THREE.Mesh;
  let inner: THREE.Mesh;
  if (i.product.style === 'round') {
    outer = cylinder(w / 2, w / 2, h, accent, 96);
    inner = cylinder(w / 2 - border, w / 2 - border, h, primary, 96);
  } else {
    outer = roundedBox(w, h, d, 0.004, accent, 2);
    inner = roundedBox(w - border * 2, h, d - border * 2, 0.003, primary, 2);
  }
  outer.castShadow = false;
  inner.castShadow = false;
  g.add(place(outer, 0, h / 2, 0));
  g.add(place(inner, 0, h / 2 + 0.0015, 0));
  return g;
}

function leafGeometry(len: number, width: number, cup: number, fiddle: boolean): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  if (fiddle) {
    s.bezierCurveTo(width * 0.45, len * 0.15, width * 0.65, len * 0.75, width * 0.2, len);
    s.bezierCurveTo(width * 0.05, len * 1.03, -width * 0.05, len * 1.03, -width * 0.2, len);
    s.bezierCurveTo(-width * 0.65, len * 0.75, -width * 0.45, len * 0.15, 0, 0);
  } else {
    s.bezierCurveTo(width * 0.5, len * 0.25, width * 0.5, len * 0.7, 0, len);
    s.bezierCurveTo(-width * 0.5, len * 0.7, -width * 0.5, len * 0.25, 0, 0);
  }
  const geo = new THREE.ShapeGeometry(s, 6);
  const pos = geo.getAttribute('position');
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k);
    const y = pos.getY(k);
    const nx = x / (width * 0.5);
    pos.setZ(k, -cup * nx * nx * width + Math.sin((y / len) * Math.PI) * len * 0.08);
  }
  geo.computeVertexNormals();
  return geo;
}

function leafMaterial(hex: string): THREE.MeshPhysicalMaterial {
  return materials.custom(`leaf|${hex}`, () =>
    new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: 0.44,
      side: THREE.DoubleSide,
      sheen: 0.32,
      sheenColor: new THREE.Color('#bcd6a0'),
      sheenRoughness: 0.48,
      clearcoat: 0.14,
      clearcoatRoughness: 0.35,
    }),
  );
}

function plant(i: BuildInput): THREE.Group {
  const { w, h, primary } = i;
  const style = i.product.style ?? 'fiddle';
  const g = new THREE.Group();
  const rand = rng(hashString(i.product.id) + Math.round(h * 100));
  const potH = style === 'snake' ? h * 0.34 : style === 'monstera' ? h * 0.28 : h * 0.24;
  const potR = Math.min(0.24, w * (style === 'snake' ? 0.42 : 0.32));
  g.add(
    lathe(
      [
        [0, 0],
        [potR * 0.78, 0],
        [potR * 0.92, potH * 0.4],
        [potR, potH],
        [potR * 0.93, potH],
        [potR * 0.9, potH * 0.88],
        [0, potH * 0.88],
      ],
      primary,
      56,
    ),
  );
  g.add(place(cylinder(potR * 0.9, potR * 0.9, 0.01, fixed.soil(), 32), 0, potH * 0.88 + 0.005, 0));
  const soilY = potH * 0.88;

  const leaves: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();

  if (style === 'snake') {
    const blades = 11 + Math.floor(rand() * 4);
    for (let k = 0; k < blades; k++) {
      const len = (h - potH) * (0.55 + rand() * 0.5);
      const geo = leafGeometry(len, 0.06 + rand() * 0.02, 0.25, false);
      const a = rand() * Math.PI * 2;
      const rr = rand() * potR * 0.6;
      e.set((rand() - 0.5) * 0.25, a, (rand() - 0.5) * 0.25);
      q.setFromEuler(e);
      p.set(Math.cos(a) * rr, soilY, Math.sin(a) * rr);
      m.compose(p, q, sc);
      geo.applyMatrix4(m);
      leaves.push(geo);
    }
    g.add(mergeInto(leaves, leafMaterial('#3e5c37')));
    return g;
  }

  if (style === 'monstera') {
    const stems = 14;
    for (let k = 0; k < stems; k++) {
      const a = k * 2.399963 + rand() * 0.35;
      const t = k / stems;
      const stemH = (h - soilY) * (0.38 + t * 0.52);
      const tilt = 0.28 + (1 - t) * 0.45;
      const st = cylinder(0.005, 0.008, stemH, leafMaterial('#2c5228'), 6);
      st.position.set(Math.cos(a) * Math.sin(tilt) * stemH * 0.45, soilY + Math.cos(tilt) * stemH * 0.5, Math.sin(a) * Math.sin(tilt) * stemH * 0.45);
      st.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt);
      g.add(st);

      const leafLen = 0.22 + (1 - t * 0.3) * 0.14;
      const geo = leafGeometry(leafLen, leafLen * 0.9, 0.16, true);
      e.set(-(0.65 + rand() * 0.55), -a + Math.PI / 2, (rand() - 0.5) * 0.3, 'YXZ');
      q.setFromEuler(e);
      p.set(Math.cos(a) * Math.sin(tilt) * stemH * 0.9, soilY + Math.cos(tilt) * stemH, Math.sin(a) * Math.sin(tilt) * stemH * 0.9);
      m.compose(p, q, sc);
      geo.applyMatrix4(m);
      leaves.push(geo);
    }
    g.add(mergeInto(leaves, leafMaterial('#295829')));
    return g;
  }

  const olive = style === 'olive';
  const trunkH = (h - soilY) * (olive ? 0.55 : 0.75);
  const trunk = cylinder(olive ? 0.018 : 0.012, olive ? 0.03 : 0.018, trunkH, fixed.bark(), 10);
  g.add(place(trunk, 0, soilY + trunkH / 2, 0));

  const count = olive ? 420 : 34;
  const crownBottom = soilY + trunkH * (olive ? 0.82 : 0.35);
  const crownTop = h;
  const crownR = w * 0.46;
  for (let k = 0; k < count; k++) {
    const t = olive ? rand() : k / count;
    const y = crownBottom + (crownTop - crownBottom) * t;
    const a = k * 2.399963 + rand() * 0.4;
    const spread = olive
      ? crownR * Math.sqrt(rand()) * Math.sin(Math.PI * clamp(t, 0.08, 0.95))
      : crownR * (0.25 + 0.75 * (1 - t) * 0.8) * (0.4 + rand() * 0.6);
    const len = olive ? 0.08 + rand() * 0.045 : 0.2 + rand() * 0.1 * (1 - t);
    const geo = leafGeometry(len, olive ? len * 0.28 : len * 0.72, olive ? 0.12 : 0.18, !olive);
    e.set(-(0.5 + rand() * 0.6), -a + Math.PI / 2, (rand() - 0.5) * 0.4, 'YXZ');
    q.setFromEuler(e);
    const spreadScale = olive ? 0.88 : 0.52;
    p.set(Math.cos(a) * spread * spreadScale, y, Math.sin(a) * spread * spreadScale);
    m.compose(p, q, sc);
    geo.applyMatrix4(m);
    leaves.push(geo);
  }
  g.add(mergeInto(leaves, leafMaterial(olive ? '#7b8a68' : '#2f5a2a')));
  if (!olive) {
    for (let k = 0; k < 3; k++) {
      const st = cylinder(0.006, 0.009, trunkH * 0.4, fixed.bark(), 8);
      const a = rand() * Math.PI * 2;
      st.rotation.set(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
      g.add(place(st, Math.sin(a) * 0.05, soilY + trunkH * (0.6 + k * 0.12), Math.cos(a) * 0.05));
    }
  }
  return g;
}

// ---- Wall art & Frame TV abstract artwork generator ----

function artTexture(hex: string, aspect: number, seed: number): THREE.Texture {
  const key = `${hex}|${aspect.toFixed(2)}|${seed}`;
  const mat = materials.custom(`art|${key}`, () => {
    const W = 512;
    const H = Math.round(512 / Math.max(0.4, aspect));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const base = new THREE.Color(hex);
      const hsl = { h: 0, s: 0, l: 0 };
      base.getHSL(hsl);
      const tone = (dh: number, s: number, l: number): string =>
        `#${new THREE.Color().setHSL((hsl.h + dh + 1) % 1, s, l).getHexString()}`;
      const rand = rng(seed);
      ctx.fillStyle = tone(0.02, 0.18, 0.92);
      ctx.fillRect(0, 0, W, H);
      const bands = 3 + Math.floor(rand() * 3);
      for (let k = 0; k < bands; k++) {
        const y = H * (0.45 + (k / bands) * 0.55);
        ctx.fillStyle = tone((rand() - 0.5) * 0.08, clamp(hsl.s * 0.8, 0.15, 0.6), clamp(hsl.l * (0.6 + k * 0.15), 0.2, 0.75));
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= W; x += 16) {
          ctx.lineTo(x, y + Math.sin((x / W) * Math.PI * (1 + rand())) * H * 0.04);
        }
        ctx.lineTo(W, H);
        ctx.lineTo(0, H);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = tone(0.5, clamp(hsl.s, 0.3, 0.7), 0.6);
      ctx.beginPath();
      ctx.arc(W * (0.3 + rand() * 0.4), H * (0.25 + rand() * 0.12), W * (0.12 + rand() * 0.06), 0, Math.PI * 2);
      ctx.fill();
      for (let k = 0; k < 1800; k++) {
        ctx.fillStyle = `rgba(255,255,255,${rand() * 0.05})`;
        ctx.fillRect(rand() * W, rand() * H, 2 + rand() * 18, 1);
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  });
  return mat.map as THREE.Texture;
}

function wallArt(i: BuildInput): THREE.Group {
  const { w, d, h, accent, primaryHex } = i;
  const g = new THREE.Group();
  const f = 0.03;
  const seed = hashString(i.product.id);
  const tex = artTexture(primaryHex, w / h, seed);
  const canvasMat = materials.custom(`art-mat|${tex.uuid}`, () => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88 }));
  g.add(place(box(w - 2 * f - 0.012, h - 2 * f - 0.012, d * 0.6, canvasMat), 0, 0, d * 0.3));
  g.add(place(box(w, f, d, accent), 0, h / 2 - f / 2, d / 2));
  g.add(place(box(w, f, d, accent), 0, -h / 2 + f / 2, d / 2));
  g.add(place(box(f, h - 2 * f, d, accent), w / 2 - f / 2, 0, d / 2));
  g.add(place(box(f, h - 2 * f, d, accent), -w / 2 + f / 2, 0, d / 2));
  return g;
}

function attachMirrorSurface(g: THREE.Group, geo: THREE.BufferGeometry, z: number, yOffset = 0): void {
  // Fast zero-overhead PBR mirror active by default; real-time Reflector is opt-in via Settings
  const live = new Reflector(geo.clone(), {
    clipBias: 0.003,
    textureWidth: 384,
    textureHeight: 384,
    color: 0xd8dcd8,
  });
  live.position.set(0, yOffset, z);
  live.userData.liveMirror = true;
  live.visible = false;
  g.add(live);

  const fallback = makeMesh(geo, fixed.mirror(), false);
  fallback.position.set(0, yOffset, z);
  fallback.userData.fallbackMirror = true;
  fallback.visible = true;
  g.add(fallback);
}

function mirror(i: BuildInput): THREE.Group {
  const { w, d, h, accent } = i;
  const g = new THREE.Group();
  if (i.product.style === 'round') {
    const frame = cylinder(w / 2, w / 2, d, accent, 96);
    frame.rotation.x = Math.PI / 2;
    g.add(place(frame, 0, 0, d / 2));
    attachMirrorSurface(g, new THREE.CircleGeometry(w / 2 - 0.018, 96), d + 0.002);
  } else if (i.product.style === 'arch') {
    // Full-length leaning arched floor mirror (origin at floor y = 0)
    const r = w / 2;
    const straightH = Math.max(0.2, h - r);
    const outerShape = new THREE.Shape();
    outerShape.moveTo(-r, 0);
    outerShape.lineTo(r, 0);
    outerShape.lineTo(r, straightH);
    outerShape.absarc(0, straightH, r, 0, Math.PI, false);
    outerShape.closePath();

    const frameGeo = new THREE.ExtrudeGeometry(outerShape, { depth: d, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    const frame = makeMesh(frameGeo, accent);
    frame.rotation.x = -0.07; // subtle leaning angle
    frame.position.set(0, 0, -d / 2);
    g.add(frame);

    const inset = 0.026;
    const innerR = Math.max(0.05, r - inset);
    const innerShape = new THREE.Shape();
    innerShape.moveTo(-innerR, inset);
    innerShape.lineTo(innerR, inset);
    innerShape.lineTo(innerR, straightH);
    innerShape.absarc(0, straightH, innerR, 0, Math.PI, false);
    innerShape.closePath();

    const glassGroup = new THREE.Group();
    glassGroup.rotation.x = -0.07;
    glassGroup.position.set(0, 0, -d / 2);
    attachMirrorSurface(glassGroup, new THREE.ShapeGeometry(innerShape, 36), d + 0.005);
    g.add(glassGroup);
  } else {
    g.add(place(roundedBox(w, h, d, 0.01, accent), 0, 0, d / 2));
    attachMirrorSurface(g, new THREE.PlaneGeometry(w - 0.04, h - 0.04), d + 0.002);
  }
  return g;
}

function curtains(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const rod = cylinder(0.012, 0.012, w + 0.1, accent, 16);
  rod.rotation.z = Math.PI / 2;
  g.add(place(rod, 0, h / 2 - 0.03, d * 0.7));
  for (const sx of [-1, 1]) {
    g.add(place(cylinder(0.022, 0.022, 0.03, accent, 16), sx * (w / 2 + 0.05), h / 2 - 0.03, d * 0.7));
  }
  const panelW = w * 0.24;
  const panelH = h - 0.06;
  const folds = Math.max(4, Math.round(panelW / 0.1));
  const mat = doubleSided(primary);
  for (const sx of [-1, 1]) {
    const geo = new THREE.PlaneGeometry(panelW, panelH, folds * 8, 12);
    const pos = geo.getAttribute('position');
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k);
      const y = pos.getY(k);
      const flare = 1 + (0.5 - y / panelH) * 0.25;
      pos.setX(k, x * flare);
      pos.setZ(k, Math.sin((x / panelW) * Math.PI * 2 * folds) * 0.035 * flare);
    }
    geo.computeVertexNormals();
    const mesh = makeMesh(geo, mat);
    g.add(place(mesh, sx * (w / 2 - panelW / 2), -0.03, d * 0.45));
  }
  return g;
}

function vase(i: BuildInput): THREE.Group {
  const { w, h, primary } = i;
  const g = new THREE.Group();
  const r = w / 2;
  g.add(
    lathe(
      [
        [0, 0],
        [r * 0.55, 0],
        [r * 0.85, h * 0.15],
        [r, h * 0.42],
        [r * 0.7, h * 0.72],
        [r * 0.38, h * 0.86],
        [r * 0.42, h * 0.97],
        [r * 0.47, h],
        [r * 0.4, h],
        [r * 0.32, h * 0.88],
      ],
      doubleSided(primary),
      56,
    ),
  );
  return g;
}

// ---------------------------------------------------------------------------
// Outdoor Terrace & Garden Furniture
// ---------------------------------------------------------------------------

function outdoorLounger(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const frameY = 0.28;
  const slatCount = 12;

  // Tapered timber/metal legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(roundedBox(0.05, frameY, 0.05, 0.008, accent), sx * (w / 2 - 0.06), frameY / 2, sz * (d / 2 - 0.14)));
    }
    // Side rails
    g.add(place(roundedBox(0.045, 0.06, d, 0.008, accent), sx * (w / 2 - 0.03), frameY, 0));
  }
  // Slatted deck
  for (let k = 0; k < slatCount; k++) {
    const z = -d / 2 + 0.08 + ((d - 0.16) * k) / (slatCount - 1);
    g.add(place(box(w - 0.08, 0.018, 0.09, accent), 0, frameY + 0.015, z));
  }

  // Cushioned lower mattress
  const flatLen = d * 0.62;
  const cushH = 0.095;
  g.add(place(roundedBox(w - 0.04, cushH, flatLen, 0.038, primary, 4), 0, frameY + 0.03 + cushH / 2, d / 2 - flatLen / 2 - 0.02));

  // Reclined backrest cushion + frame
  const backLen = d * 0.36;
  const backGroup = new THREE.Group();
  backGroup.position.set(0, frameY + 0.03, d / 2 - flatLen - 0.02);
  backGroup.rotation.x = Math.min(0.68, Math.max(0.35, (h - frameY) / backLen));
  backGroup.add(place(roundedBox(w - 0.04, cushH, backLen, 0.038, primary, 4), 0, cushH / 2, -backLen / 2));
  backGroup.add(place(roundedBox(w - 0.06, 0.024, backLen, 0.006, accent), 0, -0.012, -backLen / 2));
  // Headrest bolster
  const bolster = cylinder(0.065, 0.065, w * 0.68, primary, 20);
  bolster.rotation.z = Math.PI / 2;
  backGroup.add(place(bolster, 0, cushH + 0.045, -backLen * 0.78));
  g.add(backGroup);

  return g;
}

function firePit(i: BuildInput): THREE.Group {
  const { w, h, primary, accent } = i;
  const g = new THREE.Group();
  const r = w / 2;

  // Sculpted stone bowl
  g.add(
    lathe(
      [
        [0, 0],
        [r * 0.56, 0],
        [r * 0.78, h * 0.25],
        [r, h * 0.85],
        [r * 0.96, h],
        [r * 0.72, h],
        [r * 0.66, h * 0.62],
        [0, h * 0.62],
      ],
      primary,
      48,
    ),
  );

  // Inner metallic burner ring & volcanic stones
  const bowlY = h * 0.65;
  g.add(place(cylinder(r * 0.62, r * 0.62, 0.04, fixed.darkSteel(), 32), 0, bowlY, 0));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.64, 0.012, 10, 48), accent);
  rim.rotation.x = Math.PI / 2;
  g.add(place(rim, 0, h - 0.006, 0));

  const emberMat = materials.custom('fire-embers', () =>
    new THREE.MeshStandardMaterial({ color: '#ff6a1a', emissive: '#ff4e00', emissiveIntensity: 3.4, roughness: 0.6 }),
  );
  g.add(place(cylinder(r * 0.34, r * 0.38, 0.03, emberMat, 24), 0, bowlY + 0.025, 0));

  // Charred crossed logs
  for (let k = 0; k < 3; k++) {
    const log = cylinder(0.028, 0.032, r * 0.7, fixed.bark(), 8);
    log.rotation.set(Math.PI / 2 - 0.28, (k * Math.PI * 2) / 3, 0.15);
    g.add(place(log, Math.cos(k * 2.1) * 0.06, bowlY + 0.06, Math.sin(k * 2.1) * 0.06));
  }

  const flameOuterMat = materials.custom('flame-outer', () =>
    new THREE.MeshBasicMaterial({ color: '#ff7b1c', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const flameInnerMat = materials.custom('flame-inner', () =>
    new THREE.MeshBasicMaterial({ color: '#ffe48a', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const rad = k === 0 ? 0 : r * 0.16;
    const fh = 0.18 + (k % 3) * 0.04;
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.045, fh, 7), flameOuterMat);
    outer.geometry.translate(0, fh / 2, 0);
    outer.position.set(Math.cos(a) * rad, bowlY + 0.04, Math.sin(a) * rad);
    outer.userData.flameMesh = true;
    outer.userData.phase = k * 1.4;
    g.add(outer);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.022, fh * 0.6, 6), flameInnerMat);
    inner.geometry.translate(0, (fh * 0.6) / 2, 0);
    inner.position.set(Math.cos(a) * rad, bowlY + 0.042, Math.sin(a) * rad);
    inner.userData.flameMesh = true;
    inner.userData.phase = k * 2.1 + 0.5;
    g.add(inner);
  }

  const fireLight = new THREE.PointLight('#ff8c38', 4.8, 9, 1.8);
  fireLight.position.set(0, h + 0.25, 0);
  fireLight.castShadow = false;
  fireLight.userData.fireLight = true;
  fireLight.userData.baseIntensity = 4.8;
  g.add(fireLight);

  return g;
}

function patioUmbrella(i: BuildInput): THREE.Group {
  const { w, h, primary, accent } = i;
  const g = new THREE.Group();
  const r = w / 2;

  // Weighted architectural stone base
  g.add(place(cylinder(0.26, 0.29, 0.075, fixed.darkSteel(), 32), 0, 0.0375, 0));
  // Central timber/metal mast
  g.add(place(cylinder(0.022, 0.024, h - 0.06, accent, 16), 0, (h - 0.06) / 2, 0));
  // Octagonal linen canopy
  const canopyH = 0.42;
  const canopyGeo = new THREE.ConeGeometry(r, canopyH, 8, 1, true);
  const canopy = makeMesh(canopyGeo, doubleSided(primary));
  g.add(place(canopy, 0, h - canopyH / 2, 0));
  // Valance trim skirt
  const skirt = cylinder(r, r * 1.01, 0.09, doubleSided(primary), 8, true);
  g.add(place(skirt, 0, h - canopyH - 0.045, 0));
  // Finial cap
  g.add(place(cylinder(0.012, 0.04, 0.08, accent, 12), 0, h + 0.03, 0));

  return g;
}

export const BUILDERS: Record<Product['builder'], Builder> = {
  sofa: (i) => sofaLike(i, false),
  sectionalSofa,
  armchair: (i) => sofaLike(i, true),
  ottoman,
  coffeeTable,
  diningTable,
  diningChair,
  sideTable,
  consoleTable,
  desk,
  bed,
  bookshelf,
  sideboard,
  floorLamp,
  pendantLamp,
  chandelier,
  tableLamp,
  rug,
  plant,
  wallArt,
  mirror,
  curtains,
  vase,
  fireplace,
  frameTv,
  outdoorLounger,
  firePit,
  patioUmbrella,
};
