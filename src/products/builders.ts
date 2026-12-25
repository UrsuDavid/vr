import * as THREE from 'three';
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
 * Procedural product builders.
 *
 * Conventions for every builder:
 *  - Units are metres. The object is built at its final size (no scaling), so
 *    textures keep their real-world scale.
 *  - Local +Z is the "front" of the product, +Y is up.
 *  - floor / surface products: origin at the centre of the footprint on the
 *    ground (y = 0).
 *  - wall products: origin on the wall surface at the vertical centre, the
 *    object extends towards +Z.
 *  - ceiling products: origin at the ceiling attachment point, the object
 *    hangs towards -Y.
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
// Lamp glow registry: the scene toggles these when lights are switched.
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
    const m = new THREE.MeshStandardMaterial({ color: '#fff6e8', emissive: '#ffe2b8', emissiveIntensity: 0, roughness: 0.2 });
    glowMaterials.add(m);
    return m;
  });
}

function lampLight(group: THREE.Object3D, x: number, y: number, z: number, strength: number): void {
  const light = new THREE.PointLight('#ffd7a6', 0, 7, 2);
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
  mirror: () =>
    materials.custom('mirror-glass', () => new THREE.MeshStandardMaterial({ color: '#f2f4f5', metalness: 1, roughness: 0.02 })),
  books: () =>
    materials.custom('books', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 })),
};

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
        const leg = cylinder(0.016, 0.022, legH, accent, 16);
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
    const seat = roundedBox(cw - 0.012, cushionH, cd, Math.min(0.065, cushionH / 2.1), primary, 4);
    g.add(place(seat, x, legH + baseH + cushionH / 2, -d / 2 + backD + cd / 2));

    const bch = Math.max(0.16, h - seatTop - (low ? 0.02 : 0.05));
    const bcd = low ? 0.22 : plush ? 0.2 : 0.17;
    const back = roundedBox(cw - 0.02, bch, bcd, Math.min(0.08, bcd / 2.1), primary, 4);
    place(back, x, seatTop + bch / 2 - 0.01, -d / 2 + backD + bcd / 2 - 0.03);
    back.rotation.x = -0.12;
    g.add(back);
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
  // stretchers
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
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(cylinder(0.022, 0.015, h - t, accent, 16), sx * (w / 2 - 0.07), (h - t) / 2, sz * (d / 2 - 0.06)));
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
  // channel tufting on the headboard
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
  g.add(place(roundedBox(w + 0.0, 0.07, duvetD, 0.035, fixed.duvet(), 4), 0, mattressTop + 0.02, d / 2 - duvetD / 2 - 0.02));
  // duvet overhang on the sides
  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(0.04, 0.26, duvetD, 0.018, fixed.duvet()), sx * (w / 2 - 0.0), mattressTop - 0.1, d / 2 - duvetD / 2 - 0.02));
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

  // Styled books merged into a single draw call with vertex colours.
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
      // fluted front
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
  lampLight(g, 0, h - shadeH * 0.6, 0, 0.6);
  return g;
}

// ---------------------------------------------------------------------------
// Soft furnishings & decor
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
    // cup across the leaf and arch along it
    pos.setZ(k, -cup * nx * nx * width + Math.sin((y / len) * Math.PI) * len * 0.08);
  }
  geo.computeVertexNormals();
  return geo;
}

function leafMaterial(hex: string): THREE.MeshPhysicalMaterial {
  return materials.custom(`leaf|${hex}`, () =>
    new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: 0.48,
      side: THREE.DoubleSide,
      sheen: 0.3,
      sheenColor: new THREE.Color('#bcd6a0'),
      sheenRoughness: 0.5,
    }),
  );
}

function plant(i: BuildInput): THREE.Group {
  const { w, h, primary } = i;
  const style = i.product.style ?? 'fiddle';
  const g = new THREE.Group();
  const rand = rng(hashString(i.product.id) + Math.round(h * 100));
  const potH = style === 'snake' ? h * 0.34 : h * 0.24;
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

  const olive = style === 'olive';
  const trunkH = (h - soilY) * (olive ? 0.55 : 0.75);
  const trunk = cylinder(olive ? 0.018 : 0.012, olive ? 0.03 : 0.018, trunkH, fixed.bark(), 10);
  g.add(place(trunk, 0, soilY + trunkH / 2, 0));

  const count = olive ? 420 : 34;
  const crownBottom = soilY + trunkH * (olive ? 0.85 : 0.35);
  const crownTop = h;
  const crownR = w * 0.46;
  for (let k = 0; k < count; k++) {
    const t = olive ? rand() : k / count;
    const y = crownBottom + (crownTop - crownBottom) * t;
    const a = k * 2.399963 + rand() * 0.4; // golden angle phyllotaxis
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
    // a few side stems for the fiddle leaf
    for (let k = 0; k < 3; k++) {
      const st = cylinder(0.006, 0.009, trunkH * 0.4, fixed.bark(), 8);
      const a = rand() * Math.PI * 2;
      st.rotation.set(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
      g.add(place(st, Math.sin(a) * 0.05, soilY + trunkH * (0.6 + k * 0.12), Math.cos(a) * 0.05));
    }
  }
  return g;
}

// ---- Wall art: abstract canvas whose palette follows the chosen colour ----

function artTexture(hex: string, aspect: number, seed: number): THREE.Texture {
  const key = `${hex}|${aspect.toFixed(2)}|${seed}`;
  const mat = materials.custom(`art|${key}`, () => {
    const W = 512;
    const H = Math.round(512 / aspect);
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
      // horizon bands
      const bands = 3 + Math.floor(rand() * 3);
      for (let k = 0; k < bands; k++) {
        const y = H * (0.45 + (k / bands) * 0.55);
        ctx.fillStyle = tone((rand() - 0.5) * 0.08, clamp(hsl.s * 0.8, 0.15, 0.6), clamp(hsl.l * (0.6 + k * 0.15), 0.2, 0.75));
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= W; x += 16) {
          ctx.lineTo(x, y + Math.sin(x / W * Math.PI * (1 + rand())) * H * 0.04);
        }
        ctx.lineTo(W, H);
        ctx.lineTo(0, H);
        ctx.closePath();
        ctx.fill();
      }
      // sun / moon disc
      ctx.fillStyle = tone(0.5, clamp(hsl.s, 0.3, 0.7), 0.6);
      ctx.beginPath();
      ctx.arc(W * (0.3 + rand() * 0.4), H * (0.25 + rand() * 0.12), W * (0.12 + rand() * 0.06), 0, Math.PI * 2);
      ctx.fill();
      // brush texture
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

function mirror(i: BuildInput): THREE.Group {
  const { w, d, h, accent } = i;
  const g = new THREE.Group();
  if (i.product.style === 'round') {
    const frame = cylinder(w / 2, w / 2, d, accent, 96);
    frame.rotation.x = Math.PI / 2;
    g.add(place(frame, 0, 0, d / 2));
    const glass = makeMesh(new THREE.CircleGeometry(w / 2 - 0.018, 96), fixed.mirror(), false);
    g.add(place(glass, 0, 0, d + 0.001));
  } else {
    g.add(place(roundedBox(w, h, d, 0.01, accent), 0, 0, d / 2));
    const glass = makeMesh(new THREE.PlaneGeometry(w - 0.04, h - 0.04), fixed.mirror(), false);
    g.add(place(glass, 0, 0, d + 0.001));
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
    g.add(place(mesh, sx * (w / 2 - panelW / 2), -0.03 - 0.0, d * 0.45));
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

export const BUILDERS: Record<Product['builder'], Builder> = {
  sofa: (i) => sofaLike(i, false),
  armchair: (i) => sofaLike(i, true),
  coffeeTable,
  diningTable,
  diningChair,
  sideTable,
  desk,
  bed,
  bookshelf,
  sideboard,
  floorLamp,
  pendantLamp,
  tableLamp,
  rug,
  plant,
  wallArt,
  mirror,
  curtains,
  vase,
};
