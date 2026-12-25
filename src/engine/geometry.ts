import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Geometry helpers shared by the room and the product builders.
 * All helpers produce metric UVs (1 UV unit = 1 metre) using box projection so
 * that procedural textures keep a constant real-world scale on every object.
 */

export function applyMetricUV(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const az = Math.abs(nor.getZ(i));
    let u: number;
    let v: number;
    if (ax >= ay && ax >= az) {
      u = z;
      v = y;
    } else if (ay >= az) {
      u = x;
      v = z;
    } else {
      u = x;
      v = y;
    }
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

export function makeMesh(geo: THREE.BufferGeometry, mat: THREE.Material, shadows = true): THREE.Mesh {
  applyMetricUV(geo);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadows;
  m.receiveShadow = true;
  return m;
}

export function roundedBox(w: number, h: number, d: number, radius: number, mat: THREE.Material, segments = 3): THREE.Mesh {
  const ww = Math.max(w, 0.002);
  const hh = Math.max(h, 0.002);
  const dd = Math.max(d, 0.002);
  const r = Math.max(0.0005, Math.min(radius, ww / 2 - 0.0005, hh / 2 - 0.0005, dd / 2 - 0.0005));
  return makeMesh(new RoundedBoxGeometry(ww, hh, dd, segments, r), mat);
}

export function box(w: number, h: number, d: number, mat: THREE.Material): THREE.Mesh {
  return makeMesh(new THREE.BoxGeometry(Math.max(w, 0.001), Math.max(h, 0.001), Math.max(d, 0.001)), mat);
}

export function cylinder(rTop: number, rBottom: number, h: number, mat: THREE.Material, segments = 32, open = false): THREE.Mesh {
  return makeMesh(new THREE.CylinderGeometry(rTop, rBottom, Math.max(h, 0.001), segments, 1, open), mat);
}

export function lathe(points: Array<[number, number]>, mat: THREE.Material, segments = 48): THREE.Mesh {
  const pts = points.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y));
  return makeMesh(new THREE.LatheGeometry(pts, segments), mat);
}

export function place<T extends THREE.Object3D>(obj: T, x: number, y: number, z: number): T {
  obj.position.set(x, y, z);
  return obj;
}

/** Merge many geometries (after applying their transforms) into one draw call. */
export function mergeInto(geos: THREE.BufferGeometry[], mat: THREE.Material, shadows = true): THREE.Mesh {
  const prepared = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of prepared) {
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'color') g.deleteAttribute(name);
    }
  }
  const merged = mergeGeometries(prepared, false);
  for (const g of geos) g.dispose();
  for (const g of prepared) g.dispose();
  if (!merged) throw new Error('mergeInto: incompatible geometries');
  return makeMesh(merged, mat, shadows);
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Dispose geometries (and any Reflector render targets) of an object tree. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const maybeReflector = o as THREE.Object3D & { isReflector?: boolean; dispose?: () => void };
    if (maybeReflector.isReflector && typeof maybeReflector.dispose === 'function') {
      maybeReflector.dispose();
    }
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });
}
