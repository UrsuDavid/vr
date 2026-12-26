import * as THREE from 'three';
import type { FloorKind, MaterialKind, WallFinish } from '../types';
import { getTextureSet, type TextureKey } from './Textures';

/**
 * Physically based material presets for products and architecture.
 * Materials are cached per (preset, colour) so recolouring a product never
 * allocates duplicates and identical items share GPU programs.
 */

interface PresetSpec {
  tex?: TextureKey;
  normal?: number;
  roughness?: number;
  metalness?: number;
  sheen?: number;
  sheenRoughness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  glass?: boolean;
  envIntensity?: number;
}

const PRODUCT_PRESETS: Record<MaterialKind, PresetSpec> = {
  fabric: { tex: 'fabric', normal: 1.15, sheen: 0.72, sheenRoughness: 0.72, envIntensity: 0.5 },
  suede: { tex: 'suede', normal: 0.95, sheen: 0.9, sheenRoughness: 0.52, envIntensity: 0.42 },
  linen: { tex: 'linen', normal: 1.05, sheen: 0.45, sheenRoughness: 0.82, envIntensity: 0.45 },
  velvet: { tex: 'velvet', normal: 0.55, sheen: 1, sheenRoughness: 0.28, envIntensity: 0.62 },
  boucle: { tex: 'boucle', normal: 1.45, sheen: 0.65, sheenRoughness: 0.88, envIntensity: 0.42 },
  leather: { tex: 'leather', normal: 0.72, clearcoat: 0.32, clearcoatRoughness: 0.38, envIntensity: 0.92 },
  wool: { tex: 'wool', normal: 1.2, sheen: 0.5, sheenRoughness: 0.9, envIntensity: 0.38 },
  oak: { tex: 'oak', normal: 0.52, clearcoat: 0.14, clearcoatRoughness: 0.44, envIntensity: 0.76 },
  walnut: { tex: 'walnut', normal: 0.52, clearcoat: 0.2, clearcoatRoughness: 0.36, envIntensity: 0.88 },
  ash: { tex: 'ash', normal: 0.45, clearcoat: 0.1, clearcoatRoughness: 0.46, envIntensity: 0.7 },
  lacquer: { tex: 'lacquer', normal: 0.08, clearcoat: 1, clearcoatRoughness: 0.05, envIntensity: 1.15 },
  marble: { tex: 'marble', normal: 0.28, clearcoat: 0.82, clearcoatRoughness: 0.04, envIntensity: 1.12 },
  travertine: { tex: 'travertine', normal: 0.95, envIntensity: 0.6 },
  ceramic: { tex: 'ceramic', normal: 0.2, clearcoat: 0.9, clearcoatRoughness: 0.08, envIntensity: 1.05 },
  terracotta: { tex: 'terracotta', normal: 0.65, envIntensity: 0.45 },
  metal: { tex: 'brushed', normal: 0.16, metalness: 1, envIntensity: 1.25 },
  brass: { tex: 'brushed', normal: 0.14, metalness: 1, clearcoat: 0.32, clearcoatRoughness: 0.18, envIntensity: 1.35 },
  chrome: { roughness: 0.04, metalness: 1, envIntensity: 1.4 },
  glass: { glass: true, roughness: 0.03, envIntensity: 1.3 },
  rattan: { tex: 'rattan', normal: 1, envIntensity: 0.5 },
};

const FLOOR_TEXTURES: Record<FloorKind, TextureKey> = {
  oakPlanks: 'oakPlanks',
  walnutPlanks: 'walnutPlanks',
  chevron: 'chevron',
  marble: 'marble',
  concrete: 'concrete',
  tiles: 'tiles',
  carpet: 'carpet',
};

const FLOOR_COAT: Record<FloorKind, { clearcoat: number; clearcoatRoughness: number; normal: number }> = {
  oakPlanks: { clearcoat: 0.35, clearcoatRoughness: 0.22, normal: 0.5 },
  walnutPlanks: { clearcoat: 0.4, clearcoatRoughness: 0.2, normal: 0.5 },
  chevron: { clearcoat: 0.4, clearcoatRoughness: 0.18, normal: 0.5 },
  marble: { clearcoat: 0.8, clearcoatRoughness: 0.03, normal: 0.2 },
  concrete: { clearcoat: 0.25, clearcoatRoughness: 0.3, normal: 0.6 },
  tiles: { clearcoat: 0.5, clearcoatRoughness: 0.08, normal: 0.6 },
  carpet: { clearcoat: 0, clearcoatRoughness: 1, normal: 1.2 },
};

const WALL_TEXTURES: Record<WallFinish, TextureKey> = {
  paint: 'paint',
  plaster: 'plaster',
  wallpaper: 'wallpaper',
  brick: 'brick',
  panelling: 'panelling',
};

const WALL_NORMAL: Record<WallFinish, number> = {
  paint: 0.25,
  plaster: 0.6,
  wallpaper: 0.3,
  brick: 1.2,
  panelling: 0.8,
};

export class MaterialLibrary {
  private readonly cache = new Map<string, THREE.Material>();
  private readonly texLoader = new THREE.TextureLoader();

  /** Material for a product surface in a given colour. */
  product(kind: MaterialKind, hex: string): THREE.MeshPhysicalMaterial {
    const key = `p|${kind}|${hex.toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit) return hit as THREE.MeshPhysicalMaterial;

    const spec = PRODUCT_PRESETS[kind];
    const color = new THREE.Color(hex);
    const mat = new THREE.MeshPhysicalMaterial({
      name: key,
      color,
      roughness: spec.roughness ?? 1,
      metalness: spec.metalness ?? 0,
      envMapIntensity: spec.envIntensity ?? 0.85,
    });
    if (spec.tex) {
      const set = getTextureSet(spec.tex);
      mat.map = set.map;
      mat.normalMap = set.normalMap;
      mat.roughnessMap = set.roughnessMap;
      const n = spec.normal ?? 1;
      mat.normalScale.set(n, n);
    }
    if (spec.sheen) {
      mat.sheen = spec.sheen;
      mat.sheenRoughness = spec.sheenRoughness ?? 0.5;
      mat.sheenColor = color.clone().lerp(new THREE.Color(1, 1, 1), 0.35);
    }
    if (spec.clearcoat) {
      mat.clearcoat = spec.clearcoat;
      mat.clearcoatRoughness = spec.clearcoatRoughness ?? 0.1;
    }
    if (spec.glass) {
      mat.transparent = true;
      mat.opacity = 0.28;
      mat.depthWrite = false;
      mat.ior = 1.5;
      mat.specularIntensity = 1;
      mat.side = THREE.DoubleSide;
    }
    this.cache.set(key, mat);
    return mat;
  }

  /**
   * True 1:1 photo-sampled PBR material: wraps the seamless real-photo swatch
   * cropped directly from the retailer's official product photograph onto the
   * 3D mesh with full 512px tactile normal, roughness, and textile sheen maps.
   */
  photoProduct(kind: MaterialKind, photoUrl: string, fallbackHex: string, repeatPerMeter = 2.2): THREE.MeshPhysicalMaterial {
    const key = `photo|${kind}|${photoUrl}|${repeatPerMeter}`;
    const hit = this.cache.get(key);
    if (hit) return hit as THREE.MeshPhysicalMaterial;

    const spec = PRODUCT_PRESETS[kind];
    const mat = new THREE.MeshPhysicalMaterial({
      name: key,
      color: new THREE.Color('#ffffff'),
      roughness: spec.roughness ?? 1,
      metalness: spec.metalness ?? 0,
      envMapIntensity: spec.envIntensity ?? 0.8,
    });

    if (spec.tex) {
      const set = getTextureSet(spec.tex);
      mat.normalMap = set.normalMap;
      mat.roughnessMap = set.roughnessMap;
      const n = (spec.normal ?? 1) * 0.72;
      mat.normalScale.set(n, n);
    }
    if (spec.sheen) {
      mat.sheen = spec.sheen;
      mat.sheenRoughness = spec.sheenRoughness ?? 0.5;
      mat.sheenColor = new THREE.Color(fallbackHex).lerp(new THREE.Color(1, 1, 1), 0.32);
    }
    if (spec.clearcoat) {
      mat.clearcoat = spec.clearcoat;
      mat.clearcoatRoughness = spec.clearcoatRoughness ?? 0.1;
    }

    const tex = this.texLoader.load(photoUrl, () => {
      mat.needsUpdate = true;
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatPerMeter, repeatPerMeter);
    tex.anisotropy = 8;
    mat.map = tex;

    this.cache.set(key, mat);
    return mat;
  }

  wall(finish: WallFinish, hex: string): THREE.MeshStandardMaterial {
    const key = `w|${finish}|${hex.toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit) return hit as THREE.MeshStandardMaterial;
    const set = getTextureSet(WALL_TEXTURES[finish]);
    const n = WALL_NORMAL[finish];
    const mat = new THREE.MeshStandardMaterial({
      name: key,
      color: new THREE.Color(hex),
      map: set.map,
      normalMap: set.normalMap,
      normalScale: new THREE.Vector2(n, n),
      roughnessMap: set.roughnessMap,
      roughness: 1,
      metalness: 0,
    });
    this.cache.set(key, mat);
    return mat;
  }

  floor(kind: FloorKind, tint: string): THREE.MeshPhysicalMaterial {
    const key = `f|${kind}|${tint.toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit) return hit as THREE.MeshPhysicalMaterial;
    const set = getTextureSet(FLOOR_TEXTURES[kind]);
    const coat = FLOOR_COAT[kind];
    const mat = new THREE.MeshPhysicalMaterial({
      name: key,
      color: new THREE.Color(tint),
      map: set.map,
      normalMap: set.normalMap,
      normalScale: new THREE.Vector2(coat.normal, coat.normal),
      roughnessMap: set.roughnessMap,
      roughness: 1,
      metalness: 0,
      clearcoat: coat.clearcoat,
      clearcoatRoughness: coat.clearcoatRoughness,
    });
    if (kind === 'carpet') {
      mat.sheen = 0.5;
      mat.sheenRoughness = 0.9;
      mat.sheenColor = new THREE.Color(tint).lerp(new THREE.Color(1, 1, 1), 0.3);
    }
    this.cache.set(key, mat);
    return mat;
  }

  /** Untextured painted surfaces (ceiling, trims, frames). */
  paint(hex: string, roughness = 0.6): THREE.MeshStandardMaterial {
    const key = `s|${hex.toLowerCase()}|${roughness}`;
    const hit = this.cache.get(key);
    if (hit) return hit as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({ name: key, color: new THREE.Color(hex), roughness, metalness: 0 });
    this.cache.set(key, mat);
    return mat;
  }

  /** Generic cached material created on demand. */
  custom<T extends THREE.Material>(key: string, factory: () => T): T {
    const hit = this.cache.get(`c|${key}`);
    if (hit) return hit as T;
    const mat = factory();
    this.cache.set(`c|${key}`, mat);
    return mat;
  }
}

export const materials = new MaterialLibrary();
