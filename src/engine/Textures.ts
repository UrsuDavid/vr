import * as THREE from 'three';

/**
 * Procedural, tileable PBR texture generation.
 *
 * Every texture set contains an albedo map (sRGB), a tangent-space normal map
 * derived from a height field, and a roughness map. Geometry in this project
 * uses metric UVs (1 UV unit = 1 metre), so each set declares how many metres a
 * single tile covers and the texture repeat is derived from that.
 *
 * Textures are generated lazily and cached, so only surfaces actually used by
 * the scene cost CPU time.
 */

export interface TextureSet {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  /** Size of one tile in metres. */
  tile: number;
}

// ---------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------

function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 982451653)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function hash1(n: number, seed = 0): number {
  return hash2(n, n * 7 + 3, seed);
}

const fade = (t: number): number => t * t * (3 - 2 * t);
const wrap = (a: number, n: number): number => ((a % n) + n) % n;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const fract = (v: number): number => v - Math.floor(v);

/** Periodic value noise in [0,1]. */
function valueNoise(x: number, y: number, px: number, py: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = fade(x - xi);
  const yf = fade(y - yi);
  const x0 = wrap(xi, px);
  const x1 = wrap(xi + 1, px);
  const y0 = wrap(yi, py);
  const y1 = wrap(yi + 1, py);
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return lerp(lerp(a, b, xf), lerp(c, d, xf), yf);
}

/**
 * Tileable fractal noise. `u`,`v` are in [0,1); `fx`,`fy` are base frequencies
 * (integers, so the result tiles seamlessly).
 */
function fbm(u: number, v: number, fx: number, fy: number, octaves: number, seed: number, gain = 0.5): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let mul = 1;
  for (let o = 0; o < octaves; o++) {
    const px = fx * mul;
    const py = fy * mul;
    sum += amp * valueNoise(u * px, v * py, px, py, seed + o * 131);
    norm += amp;
    amp *= gain;
    mul *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------
// Raster helpers
// ---------------------------------------------------------------------------

interface Pixel {
  r: number;
  g: number;
  b: number;
  /** Height 0..1 used for normal map generation. */
  h: number;
  /** Roughness 0..1. */
  rough: number;
}

type PixelFn = (u: number, v: number, px: Pixel) => void;

interface RasterOptions {
  size: number;
  tile: number;
  normalStrength: number;
}

function makeDataTexture(data: Uint8Array, size: number, srgb: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function raster(opts: RasterOptions, fn: PixelFn): TextureSet {
  const { size, tile, normalStrength } = opts;
  const n = size * size;
  const albedo = new Uint8Array(n * 4);
  const rough = new Uint8Array(n * 4);
  const height = new Float32Array(n);
  const px: Pixel = { r: 1, g: 1, b: 1, h: 0.5, rough: 0.8 };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      px.r = 1;
      px.g = 1;
      px.b = 1;
      px.h = 0.5;
      px.rough = 0.8;
      fn(u, v, px);
      const i = y * size + x;
      const o = i * 4;
      albedo[o] = Math.round(clamp01(px.r) * 255);
      albedo[o + 1] = Math.round(clamp01(px.g) * 255);
      albedo[o + 2] = Math.round(clamp01(px.b) * 255);
      albedo[o + 3] = 255;
      const r = Math.round(clamp01(px.rough) * 255);
      rough[o] = r;
      rough[o + 1] = r;
      rough[o + 2] = r;
      rough[o + 3] = 255;
      height[i] = px.h;
    }
  }

  // Height -> tangent space normal (OpenGL convention, wraps for tiling).
  const normal = new Uint8Array(n * 4);
  const s = normalStrength * size / 256;
  for (let y = 0; y < size; y++) {
    const yu = wrap(y - 1, size) * size;
    const yd = wrap(y + 1, size) * size;
    const yc = y * size;
    for (let x = 0; x < size; x++) {
      const xl = wrap(x - 1, size);
      const xr = wrap(x + 1, size);
      const dx = (height[yc + xr] - height[yc + xl]) * s;
      const dy = (height[yd + x] - height[yu + x]) * s;
      let nx = -dx;
      let ny = -dy;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const o = (yc + x) * 4;
      normal[o] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[o + 3] = 255;
    }
  }

  return {
    map: makeDataTexture(albedo, size, true),
    normalMap: makeDataTexture(normal, size, false),
    roughnessMap: makeDataTexture(rough, size, false),
    tile,
  };
}

function setGrey(px: Pixel, g: number): void {
  px.r = g;
  px.g = g;
  px.b = g;
}

type RGB = [number, number, number];

function setMix(px: Pixel, a: RGB, b: RGB, t: number): void {
  px.r = lerp(a[0], b[0], t);
  px.g = lerp(a[1], b[1], t);
  px.b = lerp(a[2], b[2], t);
}

// ---------------------------------------------------------------------------
// Wood
// ---------------------------------------------------------------------------

interface WoodTone {
  light: RGB;
  dark: RGB;
}

export const WOOD_TONES: Record<'oak' | 'walnut' | 'ash', WoodTone> = {
  oak: { light: [0.82, 0.66, 0.47], dark: [0.6, 0.42, 0.26] },
  walnut: { light: [0.47, 0.32, 0.21], dark: [0.24, 0.14, 0.085] },
  ash: { light: [0.9, 0.83, 0.72], dark: [0.72, 0.6, 0.47] },
};

/**
 * Wood grain at local plank coordinates (metres). `along` follows the grain.
 * Returns darkness 0..1.
 */
function woodGrain(along: number, across: number, seed: number): number {
  const s = seed * 17.31;
  // Low frequency warp so the annual rings meander.
  const warp = valueNoise(along * 1.3 + s, across * 6 + s, 4096, 4096, seed) * 2.2;
  const rings = fract((across * 38 + warp + Math.sin(along * 2.1 + s) * 0.35) * 1.0);
  const ring = Math.pow(Math.abs(rings * 2 - 1), 6);
  // Fine pores stretched along the grain.
  const pores = valueNoise(along * 18 + s, across * 900, 1 << 20, 1 << 20, seed + 7);
  const streak = valueNoise(along * 0.8 + s, across * 160, 1 << 20, 1 << 20, seed + 3);
  return clamp01(ring * 0.55 + streak * 0.35 + (pores > 0.82 ? 0.25 : 0));
}

function woodSet(tone: WoodTone, seed: number): TextureSet {
  return raster({ size: 512, tile: 0.9, normalStrength: 1.6 }, (u, v, px) => {
    const warp = fbm(u, v, 2, 2, 4, seed) * 0.085;
    const rings = fract(v * 28 + warp * 32 + fbm(u, v, 3, 1, 3, seed + 4) * 1.6);
    const ring = Math.pow(Math.abs(rings * 2 - 1), 5);
    const streak = fbm(u, v, 4, 112, 3, seed + 9);
    const pores = valueNoise(u * 160, v * 512, 160, 512, seed + 2);
    const poreDepth = pores > 0.84 ? (pores - 0.84) * 2.2 : 0;
    const t = clamp01(ring * 0.52 + streak * 0.42 + poreDepth * 0.35);
    setMix(px, tone.light, tone.dark, t);
    px.h = 1 - t * 0.58 - poreDepth * 0.4;
    px.rough = 0.46 + t * 0.22 + poreDepth * 0.2;
  });
}

function planksSet(tone: WoodTone, seed: number): TextureSet {
  const span = 2.4;
  const rows = 12;
  const plankLen = 1.2;
  const gap = 0.0025;
  return raster({ size: 512, tile: span, normalStrength: 2.0 }, (u, v, px) => {
    const row = Math.floor(v * rows);
    const across = fract(v * rows) * (span / rows);
    const offset = hash1(row, seed) * span;
    const alongRaw = wrap(u * span + offset, span);
    const plank = Math.floor(alongRaw / plankLen);
    const along = alongRaw - plank * plankLen;
    const id = row * 31 + plank;
    const tone2 = hash1(id, seed + 5);
    const t = woodGrain(along + tone2 * 13, across + tone2 * 5, id + seed);
    const shade = 0.88 + tone2 * 0.2;
    setMix(px, tone.light, tone.dark, t);
    px.r *= shade;
    px.g *= shade;
    px.b *= shade;
    px.rough = 0.42 + t * 0.2 + tone2 * 0.08;
    px.h = 1 - t * 0.35;
    const edge = Math.min(across, span / rows - across, along, plankLen - along);
    if (edge < gap) {
      const k = edge / gap;
      px.r *= 0.35 + 0.65 * k;
      px.g *= 0.35 + 0.65 * k;
      px.b *= 0.35 + 0.65 * k;
      px.h = k * 0.6;
      px.rough = 0.9;
    }
  });
}

function chevronSet(tone: WoodTone, seed: number): TextureSet {
  const span = 1.2;
  const stripW = 0.15;
  const plankL = 0.6;
  const gap = 0.0022;
  return raster({ size: 512, tile: span, normalStrength: 2.0 }, (u, v, px) => {
    const x = u * span;
    const y = v * span;
    const strip = Math.floor(x / stripW);
    const xm = x - strip * stripW;
    const slant = strip % 2 === 0 ? xm : stripW - xm;
    const yv = wrap(y + slant, span);
    const j = Math.floor(yv / plankL);
    const along = yv - j * plankL;
    const id = strip * 13 + j * 7;
    const tone2 = hash1(id, seed + 1);
    const t = woodGrain(along * 1.4 + tone2 * 9, xm + tone2 * 3, id + seed);
    const shade = 0.86 + tone2 * 0.22;
    setMix(px, tone.light, tone.dark, t);
    px.r *= shade;
    px.g *= shade;
    px.b *= shade;
    px.rough = 0.4 + t * 0.2;
    px.h = 1 - t * 0.35;
    const edgeAlong = Math.min(along, plankL - along) * 0.7071;
    const edge = Math.min(xm, stripW - xm, edgeAlong);
    if (edge < gap) {
      const k = edge / gap;
      px.r *= 0.35 + 0.65 * k;
      px.g *= 0.35 + 0.65 * k;
      px.b *= 0.35 + 0.65 * k;
      px.h = k * 0.6;
      px.rough = 0.9;
    }
  });
}

// ---------------------------------------------------------------------------
// Textiles
// ---------------------------------------------------------------------------

function weaveSet(threads: number, tile: number, slub: number, seed: number): TextureSet {
  return raster({ size: 512, tile, normalStrength: 3.6 }, (u, v, px) => {
    const tx = u * threads;
    const ty = v * threads;
    const cx = Math.floor(tx);
    const cy = Math.floor(ty);
    const over = (cx + cy) & 1;
    const thick = 1 - slub * valueNoise(over ? ty * 0.25 : tx * 0.25, over ? cx : cy, threads, threads, seed);
    const fx = fract(tx);
    const fy = fract(ty);
    const prof = over ? Math.sin(Math.PI * fy) : Math.sin(Math.PI * fx);
    const cross = over ? Math.sin(Math.PI * fx) : Math.sin(Math.PI * fy);
    const fibre = valueNoise(u * threads * 4, v * threads * 4, threads * 4, threads * 4, seed + 1);
    const mottle = fbm(u, v, 3, 3, 3, seed + 19);
    const h = Math.pow(Math.max(prof, 0), 0.65) * (0.78 + 0.22 * cross) * thick;
    px.h = h * 0.82 + fibre * 0.18;
    const melange = over ? 0.035 : -0.025;
    setGrey(px, 0.77 + h * 0.19 + fibre * 0.05 + melange + (mottle - 0.5) * 0.06 - slub * 0.05 * (1 - thick));
    px.rough = 0.85 + fibre * 0.11;
  });
}

function velvetSet(seed: number): TextureSet {
  return raster({ size: 512, tile: 0.45, normalStrength: 1.15 }, (u, v, px) => {
    const n = fbm(u, v, 8, 8, 4, seed);
    const crush = fbm(u, v, 3, 2, 4, seed + 3);
    const pile = valueNoise(u * 128, v * 128, 128, 128, seed + 11);
    setGrey(px, 0.82 + n * 0.1 + crush * 0.08 + (pile - 0.5) * 0.04);
    px.h = n * 0.7 + pile * 0.3;
    px.rough = 0.52 + crush * 0.22;
  });
}

function boucleSet(seed: number): TextureSet {
  return raster({ size: 512, tile: 0.1, normalStrength: 5.8 }, (u, v, px) => {
    const a = fbm(u, v, 18, 18, 4, seed);
    const b = valueNoise(u * 56, v * 56, 56, 56, seed + 5);
    const curls = valueNoise(u * 112, v * 112, 112, 112, seed + 13);
    const loops = Math.pow(Math.max(a * 0.9, b), 1.65) * 0.78 + curls * 0.22;
    setGrey(px, 0.72 + loops * 0.28);
    px.h = loops;
    px.rough = 0.97;
  });
}

function leatherSet(seed: number): TextureSet {
  return raster({ size: 256, tile: 0.2, normalStrength: 2.2 }, (u, v, px) => {
    const n = fbm(u, v, 24, 24, 4, seed);
    const ridge = 1 - Math.abs(n * 2 - 1);
    const crease = Math.pow(ridge, 6);
    const wear = fbm(u, v, 2, 2, 3, seed + 2);
    setGrey(px, 0.9 - crease * 0.18 + wear * 0.08);
    px.h = 1 - crease;
    px.rough = 0.42 + crease * 0.2 - wear * 0.08;
  });
}

function woolSet(tile: number, freq: number, seed: number): TextureSet {
  return raster({ size: 256, tile, normalStrength: 3.5 }, (u, v, px) => {
    const n = fbm(u, v, freq, freq, 3, seed);
    const tuft = valueNoise(u * freq * 3, v * freq * 3, freq * 3, freq * 3, seed + 8);
    const h = n * 0.6 + tuft * 0.4;
    setGrey(px, 0.76 + h * 0.24);
    px.h = h;
    px.rough = 0.97;
  });
}

function rattanSet(seed: number): TextureSet {
  return raster({ size: 256, tile: 0.08, normalStrength: 4 }, (u, v, px) => {
    const n = 8;
    const a = fract((u + v) * n);
    const b = fract((u - v + 1) * n);
    const cell = (Math.floor((u + v) * n) + Math.floor((u - v + 1) * n)) & 1;
    const prof = cell ? Math.sin(Math.PI * a) : Math.sin(Math.PI * b);
    const fibre = valueNoise(u * 64, v * 64, 64, 64, seed);
    const hole = Math.min(a, 1 - a, b, 1 - b) < 0.06;
    setMix(px, [0.86, 0.74, 0.55], [0.62, 0.48, 0.3], 1 - prof * 0.7 - fibre * 0.2);
    px.h = hole ? 0 : prof;
    px.rough = 0.7;
    if (hole) {
      px.r *= 0.25;
      px.g *= 0.25;
      px.b *= 0.25;
    }
  });
}

// ---------------------------------------------------------------------------
// Stone, ceramics, metal
// ---------------------------------------------------------------------------

function marbleSet(seed: number): TextureSet {
  return raster({ size: 512, tile: 1.2, normalStrength: 0.4 }, (u, v, px) => {
    const t = fbm(u, v, 3, 3, 5, seed);
    const t2 = fbm(u, v, 6, 6, 4, seed + 11);
    const vein = Math.abs(Math.sin((u * 2 + v * 1 + t * 3.2) * Math.PI * 2));
    const vein2 = Math.abs(Math.sin((u * 1 - v * 3 + t2 * 4) * Math.PI * 2));
    const dark = Math.pow(1 - vein, 14) * 0.55 + Math.pow(1 - vein2, 30) * 0.3;
    const cloud = fbm(u, v, 4, 4, 3, seed + 3) * 0.06;
    setMix(px, [0.95, 0.945, 0.935], [0.46, 0.47, 0.5], clamp01(dark + cloud));
    px.h = 1 - dark * 0.3;
    px.rough = 0.1 + dark * 0.12;
  });
}

function travertineSet(seed: number): TextureSet {
  return raster({ size: 512, tile: 0.75, normalStrength: 2.8 }, (u, v, px) => {
    const warp = fbm(u, v, 2, 4, 3, seed + 9) * 0.06;
    const band = fbm(u, fract(v + warp), 2, 18, 4, seed);
    const fineBand = fbm(u, v, 4, 36, 3, seed + 17);
    const pits = valueNoise(u * 48, v * 144, 48, 144, seed + 4);
    const pit = pits > 0.87 ? (pits - 0.87) * 7.6 : 0;
    const base: RGB = [0.93, 0.88, 0.79];
    const deep: RGB = [0.74, 0.65, 0.53];
    setMix(px, base, deep, clamp01(band * 0.58 + fineBand * 0.24 + pit * 0.65));
    px.h = 1 - pit * 0.9 - fineBand * 0.12;
    px.rough = 0.42 + pit * 0.45 + band * 0.12;
  });
}

function speckleSet(tile: number, rough: number, speck: number, seed: number): TextureSet {
  return raster({ size: 256, tile, normalStrength: 0.6 }, (u, v, px) => {
    const n = fbm(u, v, 4, 4, 4, seed);
    const s = valueNoise(u * 96, v * 96, 96, 96, seed + 2);
    setGrey(px, 0.93 + n * 0.06 - (s > 0.9 ? speck : 0));
    px.h = n;
    px.rough = rough + n * 0.08;
  });
}

function brushedMetalSet(seed: number): TextureSet {
  return raster({ size: 256, tile: 0.3, normalStrength: 0.5 }, (u, v, px) => {
    const n = valueNoise(u * 2, v * 256, 2, 256, seed) * 0.6 + valueNoise(u * 8, v * 512, 8, 512, seed + 1) * 0.4;
    setGrey(px, 0.92 + n * 0.08);
    px.h = n;
    px.rough = 0.28 + n * 0.12;
  });
}

function concreteSet(seed: number): TextureSet {
  return raster({ size: 256, tile: 2, normalStrength: 1 }, (u, v, px) => {
    const n = fbm(u, v, 4, 4, 5, seed);
    const blot = fbm(u, v, 2, 2, 3, seed + 6);
    const s = valueNoise(u * 256, v * 256, 256, 256, seed + 3);
    const g = 0.6 + n * 0.14 + blot * 0.08 - (s > 0.93 ? 0.12 : 0);
    px.r = g;
    px.g = g * 0.99;
    px.b = g * 0.97;
    px.h = n;
    px.rough = 0.55 + n * 0.25;
  });
}

function tilesSet(seed: number): TextureSet {
  const span = 1.2;
  const count = 2;
  const grout = 0.003;
  return raster({ size: 512, tile: span, normalStrength: 2 }, (u, v, px) => {
    const tx = u * count;
    const ty = v * count;
    const id = Math.floor(tx) + Math.floor(ty) * 7;
    const lx = fract(tx) * (span / count);
    const ly = fract(ty) * (span / count);
    const edge = Math.min(lx, ly, span / count - lx, span / count - ly);
    const varn = hash1(id, seed) * 0.05;
    const n = fbm(u, v, 8, 8, 4, seed + id);
    const g = 0.86 - varn + n * 0.05;
    px.r = g;
    px.g = g * 0.985;
    px.b = g * 0.96;
    px.h = 1;
    px.rough = 0.22 + n * 0.1;
    if (edge < grout) {
      setGrey(px, 0.7);
      px.h = 0.2;
      px.rough = 0.95;
    }
  });
}

// ---------------------------------------------------------------------------
// Walls
// ---------------------------------------------------------------------------

function paintSet(seed: number): TextureSet {
  return raster({ size: 256, tile: 0.6, normalStrength: 0.6 }, (u, v, px) => {
    const stipple = valueNoise(u * 96, v * 96, 96, 96, seed) * 0.5 + fbm(u, v, 24, 24, 2, seed + 1) * 0.5;
    setGrey(px, 0.975 + stipple * 0.025);
    px.h = stipple;
    px.rough = 0.82 + stipple * 0.08;
  });
}

function plasterSet(seed: number): TextureSet {
  return raster({ size: 256, tile: 2.2, normalStrength: 1.2 }, (u, v, px) => {
    const cloud = fbm(u, v, 3, 3, 5, seed);
    const trowel = fbm(u, v, 10, 6, 3, seed + 4);
    setGrey(px, 0.84 + cloud * 0.16);
    px.h = cloud * 0.6 + trowel * 0.4;
    px.rough = 0.7 + trowel * 0.2;
  });
}

function wallpaperSet(seed: number): TextureSet {
  return raster({ size: 256, tile: 0.64, normalStrength: 0.8 }, (u, v, px) => {
    const stripes = 8;
    const s = fract(u * stripes);
    const band = s < 0.5 ? 1 : 0.9;
    const pin = Math.abs(s - 0.5) < 0.015 || s < 0.015 ? 0.86 : 1;
    const paper = valueNoise(u * 128, v * 128, 128, 128, seed) * 0.03;
    setGrey(px, band * pin - paper);
    px.h = band;
    px.rough = 0.78;
  });
}

function brickSet(seed: number): TextureSet {
  const spanW = 0.9;
  const cols = 4;
  const rows = 12;
  const mortar = 0.01;
  return raster({ size: 512, tile: spanW, normalStrength: 3.6 }, (u, v, px) => {
    const row = Math.floor(v * rows);
    const shift = row % 2 === 0 ? 0 : 0.5;
    const bx = u * cols + shift;
    const col = Math.floor(bx);
    const lx = fract(bx) * (spanW / cols);
    const ly = fract(v * rows) * (spanW / rows);
    const id = wrap(col, cols) + row * 17;
    const tone = hash1(id, seed);
    const n = fbm(u, v, 24, 24, 3, seed + id);
    const edge = Math.min(lx, ly, spanW / cols - lx, spanW / rows - ly);
    if (edge < mortar) {
      setGrey(px, 0.92 + n * 0.05);
      px.h = 0.15 + n * 0.1;
      px.rough = 0.95;
      return;
    }
    const k = Math.min(1, (edge - mortar) / 0.004);
    setMix(px, [0.86, 0.8, 0.76], [0.62, 0.55, 0.5], clamp01(tone * 0.7 + n * 0.4));
    px.h = 0.4 + 0.6 * k - n * 0.15;
    px.rough = 0.85 + n * 0.1;
  });
}

function panellingSet(seed: number): TextureSet {
  return raster({ size: 256, tile: 0.6, normalStrength: 2.8 }, (u, v, px) => {
    const boards = 4;
    const s = fract(u * boards);
    const groove = Math.min(s, 1 - s) * (0.6 / boards);
    const g = valueNoise(u * 16, v * 256, 16, 256, seed) * 0.03;
    setGrey(px, 0.97 - g);
    px.h = groove < 0.004 ? groove / 0.004 : 1;
    if (groove < 0.004) setGrey(px, 0.7 + (groove / 0.004) * 0.25);
    px.rough = 0.55;
  });
}

function suedeSet(seed: number): TextureSet {
  return raster({ size: 512, tile: 0.35, normalStrength: 1.4 }, (u, v, px) => {
    const brush = fbm(u, v, 4, 2, 4, seed);
    const nap = fbm(u, v, 14, 14, 3, seed + 5);
    const micro = valueNoise(u * 192, v * 192, 192, 192, seed + 13);
    // Keep mean brightness near 0.94 so suede colors match exact photo hexes without darkening
    setGrey(px, 0.87 + brush * 0.08 + nap * 0.05 + (micro - 0.5) * 0.04);
    px.h = nap * 0.55 + micro * 0.45;
    px.rough = 0.82 + brush * 0.12 + micro * 0.04;
  });
}

// ---------------------------------------------------------------------------
// Registry with lazy caching
// ---------------------------------------------------------------------------

export type TextureKey =
  | 'fabric'
  | 'suede'
  | 'linen'
  | 'velvet'
  | 'boucle'
  | 'leather'
  | 'wool'
  | 'carpet'
  | 'rattan'
  | 'oak'
  | 'walnut'
  | 'ash'
  | 'marble'
  | 'travertine'
  | 'ceramic'
  | 'terracotta'
  | 'brushed'
  | 'lacquer'
  | 'concrete'
  | 'tiles'
  | 'oakPlanks'
  | 'walnutPlanks'
  | 'chevron'
  | 'paint'
  | 'plaster'
  | 'wallpaper'
  | 'brick'
  | 'panelling';

const FACTORIES: Record<TextureKey, () => TextureSet> = {
  fabric: () => weaveSet(48, 0.12, 0.25, 11),
  suede: () => suedeSet(19),
  linen: () => weaveSet(64, 0.1, 0.6, 12),
  velvet: () => velvetSet(13),
  boucle: () => boucleSet(14),
  leather: () => leatherSet(15),
  wool: () => woolSet(0.12, 24, 16),
  carpet: () => woolSet(0.3, 48, 17),
  rattan: () => rattanSet(18),
  oak: () => woodSet(WOOD_TONES.oak, 21),
  walnut: () => woodSet(WOOD_TONES.walnut, 22),
  ash: () => woodSet(WOOD_TONES.ash, 23),
  marble: () => marbleSet(31),
  travertine: () => travertineSet(32),
  ceramic: () => speckleSet(0.25, 0.18, 0.08, 33),
  terracotta: () => speckleSet(0.25, 0.75, 0.15, 34),
  brushed: () => brushedMetalSet(35),
  lacquer: () => speckleSet(1, 0.25, 0, 36),
  concrete: () => concreteSet(41),
  tiles: () => tilesSet(42),
  oakPlanks: () => planksSet(WOOD_TONES.oak, 43),
  walnutPlanks: () => planksSet(WOOD_TONES.walnut, 44),
  chevron: () => chevronSet(WOOD_TONES.oak, 45),
  paint: () => paintSet(51),
  plaster: () => plasterSet(52),
  wallpaper: () => wallpaperSet(53),
  brick: () => brickSet(54),
  panelling: () => panellingSet(55),
};

const cache = new Map<TextureKey, TextureSet>();

export function getTextureSet(key: TextureKey): TextureSet {
  let set = cache.get(key);
  if (!set) {
    set = FACTORIES[key]();
    const rep = 1 / set.tile;
    set.map.repeat.set(rep, rep);
    set.normalMap.repeat.set(rep, rep);
    set.roughnessMap.repeat.set(rep, rep);
    cache.set(key, set);
  }
  return set;
}

export function setTextureAnisotropy(value: number): void {
  for (const set of cache.values()) {
    set.map.anisotropy = value;
    set.normalMap.anisotropy = value;
    set.roughnessMap.anisotropy = value;
  }
}
