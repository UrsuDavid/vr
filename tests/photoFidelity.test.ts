import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

// Minimal DOM stub only for Three.js TextureLoader image creation inside Node tests.
if (typeof globalThis.document === 'undefined') {
  (globalThis as unknown as Record<string, unknown>).document = {
    createElementNS: (_ns: string, tag: string) => ({
      tagName: tag,
      addEventListener: () => {},
      removeEventListener: () => {},
      style: {},
    }),
    createElement: (tag: string) => ({
      tagName: tag,
      width: 512,
      height: 512,
      getContext: () => null,
      addEventListener: () => {},
      removeEventListener: () => {},
      style: {},
    }),
  };
}

import { getProduct, getProductsForCountry } from '../src/data/catalog.ts';
import { REAL_PRODUCT_BUILDERS } from '../src/products/realModels.ts';
import { PRESETS } from '../src/state/Store.ts';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

function buildProductMesh(productId: string, sizeIndex = 0, primaryHexOverride?: string): THREE.Group {
  const product = getProduct(productId);
  assert.ok(product, `product ${productId} must exist in catalog`);
  const builder = REAL_PRODUCT_BUILDERS[productId];
  assert.ok(builder, `product ${productId} must have a bespoke builder in REAL_PRODUCT_BUILDERS`);
  const size = product.sizes[sizeIndex] ?? product.sizes[0];
  const primaryHex = primaryHexOverride ?? product.colors[0]?.hex ?? '#e6e3dd';
  const accentHex = product.accentColors[0]?.hex ?? '#2a292b';
  return builder({
    product,
    w: size.w,
    d: size.d,
    h: size.h,
    primary: new THREE.MeshPhysicalMaterial({ name: 'test-primary', color: primaryHex }),
    accent: new THREE.MeshPhysicalMaterial({ name: 'test-accent', color: accentHex }),
    primaryHex,
    accentHex,
  });
}

function countMeshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) count++;
  });
  return count;
}

test('every Moldovan product with a store photo has a bespoke 3D builder', () => {
  const mdProducts = getProductsForCountry('MD').filter((p) => Boolean(p.image));
  const missing = mdProducts.filter((p) => !REAL_PRODUCT_BUILDERS[p.id]).map((p) => p.id);
  assert.deepEqual(missing, [], `Missing bespoke builders for MD products: ${missing.join(', ')}`);
});

test('every texture referenced in catalog.json and realModels.ts exists in public/', () => {
  const mdProducts = getProductsForCountry('MD');
  for (const p of mdProducts) {
    if (p.photoTexture) {
      const diskPath = path.join(PUBLIC_DIR, p.photoTexture.replace(/^\.\//, ''));
      assert.ok(fs.existsSync(diskPath), `Missing texture file on disk for ${p.id}: ${diskPath}`);
    }
  }
  const srcText = fs.readFileSync(path.resolve(process.cwd(), 'src/products/realModels.ts'), 'utf8');
  const texMatches = [...srcText.matchAll(/['"](\.\/textures\/[^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(texMatches.length >= 5, 'expected realModels.ts to reference real photo textures');
  for (const rel of texMatches) {
    const diskPath = path.join(PUBLIC_DIR, rel.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(diskPath), `Missing texture referenced in realModels.ts: ${rel}`);
  }
});

test('all room presets use photo-exact color and default material for every MD product', () => {
  const mismatches: string[] = [];
  for (const preset of PRESETS) {
    const design = preset.create();
    for (const item of design.items) {
      const product = getProduct(item.productId);
      if (!product || !product.id.startsWith('md-')) continue;
      if (!product.photoTexture && product.id !== 'md-jysk-odon-rug' && product.id !== 'md-jysk-kristof-lamp' && product.id !== 'md-jysk-alan-plant') {
        continue;
      }
      const expectedHex = product.colors[0]?.hex.toLowerCase();
      const expectedMat = product.materials[0];
      if (item.color.toLowerCase() !== expectedHex) {
        mismatches.push(`${preset.id}:${item.uid}(${item.productId}) color ${item.color} !== ${expectedHex}`);
      }
      if (item.material !== expectedMat) {
        mismatches.push(`${preset.id}:${item.uid}(${item.productId}) material ${item.material} !== ${expectedMat}`);
      }
    }
  }
  assert.deepEqual(mismatches, [], `Preset items with stale non-photo color/material:\n${mismatches.join('\n')}`);
});

test('jyskOdonRug preserves full [0..1] UVs at both 135x190 and 200x300 sizes', () => {
  for (const sizeIndex of [0, 1]) {
    const group = buildProductMesh('md-jysk-odon-rug', sizeIndex);
    let foundMesh = false;
    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      foundMesh = true;
      const uv = obj.geometry.getAttribute('uv');
      assert.ok(uv, 'rug geometry must have UVs');
      let minU = Infinity;
      let maxU = -Infinity;
      let minV = Infinity;
      let maxV = -Infinity;
      for (let k = 0; k < uv.count; k++) {
        minU = Math.min(minU, uv.getX(k));
        maxU = Math.max(maxU, uv.getX(k));
        minV = Math.min(minV, uv.getY(k));
        maxV = Math.max(maxV, uv.getY(k));
      }
      assert.ok(minU >= -0.001 && maxU <= 1.001, `size ${sizeIndex}: expected U in [0,1], got [${minU}, ${maxU}]`);
      assert.ok(minV >= -0.001 && maxV <= 1.001, `size ${sizeIndex}: expected V in [0,1], got [${minV}, ${maxV}]`);
    });
    assert.ok(foundMesh, `jyskOdonRug size ${sizeIndex} must contain a mesh`);
  }
});

test('tandemSoftBed matches photo anatomy at both 160x200 and 180x200 and adapts seam color when recolored', () => {
  for (const sizeIndex of [0, 1]) {
    const group = buildProductMesh('md-tandem-soft-bed', sizeIndex);
    const byRole = new Map<string, number>();
    group.traverse((obj) => {
      const role = obj.userData?.partRole as string | undefined;
      if (role) byRole.set(role, (byRole.get(role) ?? 0) + 1);
    });
    assert.equal(byRole.get('headboard-panel'), 8, `size ${sizeIndex}: headboard must have 8 asymmetric vertical panels`);
    assert.equal(byRole.get('bed-foot'), 4, `size ${sizeIndex}: bed must have 4 dark corner feet`);
    assert.ok((byRole.get('duvet-pattern') ?? 0) >= 1, `size ${sizeIndex}: bed must have patterned diamond duvet`);
    assert.ok((byRole.get('duvet-cuff') ?? 0) >= 1, `size ${sizeIndex}: bed must have folded top cuff`);
    assert.equal(byRole.get('pillow-euro'), 2, `size ${sizeIndex}: bed must have 2 white euro pillows`);
    assert.equal(byRole.get('pillow-square'), 2, `size ${sizeIndex}: bed must have 2 charcoal geometric square pillows`);
    assert.equal(byRole.get('pillow-lumbar'), 1, `size ${sizeIndex}: bed must have 1 chevron center lumbar pillow`);
  }

  // Review Focus #1: recoloring to dark anthracite must darken the headboard seams too (never bright cream stripes!)
  const darkBed = buildProductMesh('md-tandem-soft-bed', 0, '#4a4b4e');
  let checkedSeams = 0;
  darkBed.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.userData?.partRole === 'headboard-seam') {
      checkedSeams++;
      const mat = obj.material as THREE.MeshStandardMaterial;
      const lum = mat.color.r * 0.2126 + mat.color.g * 0.7152 + mat.color.b * 0.0722;
      assert.ok(lum < 0.2, `recolored dark bed seam must be dark, got luminance ${lum.toFixed(3)}`);
    }
  });
  assert.equal(checkedSeams, 7, 'tandemSoftBed must tag all 7 headboard seam grooves and derive their color from primaryHex');
});

test('jyskLimfjordenBed uses recessed wood grooves (never darkMetal) and adapts groove color when recolored', () => {
  const group = buildProductMesh('md-jysk-limfjorden-bed', 0, '#4a4b4e');
  let darkMetalMeshes = 0;
  let warmBrownGroovesOnDark = 0;
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mat = obj.material as THREE.MeshStandardMaterial;
    if (mat.color && mat.color.getHexString() === '1b1b1d' && mat.metalness > 0.5) {
      darkMetalMeshes++;
    }
    if (mat.color && mat.color.getHexString() === '6e5237') {
      warmBrownGroovesOnDark++;
    }
  });
  assert.equal(darkMetalMeshes, 0, 'LIMFJORDEN oak frame must not render black metal bars');
  assert.equal(warmBrownGroovesOnDark, 0, 'LIMFJORDEN groove tone must adapt to primaryHex, never hardcode #6e5237');
});

test('jyskKristofLamp stem connects directly inside dome with zero floating air gap', () => {
  const group = buildProductMesh('md-jysk-kristof-lamp', 0);
  group.updateMatrixWorld(true);
  let stemTop = -Infinity;
  let domeBottom = Infinity;
  group.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const box = new THREE.Box3().setFromObject(obj);
    if (obj.userData?.partRole === 'lamp-stem') stemTop = Math.max(stemTop, box.max.y);
    if (obj.userData?.partRole === 'lamp-dome') domeBottom = Math.min(domeBottom, box.min.y);
  });
  assert.ok(Number.isFinite(stemTop) && Number.isFinite(domeBottom), 'lamp must tag lamp-stem and lamp-dome');
  assert.ok(stemTop >= domeBottom + 0.02, `lamp stem top (${stemTop.toFixed(3)}m) must enter dome bottom (${domeBottom.toFixed(3)}m)`);
});

test('curved tub chairs (UDSBJERG, ADSLEV, PEBRINGE) use low-draw-call continuous shells and continuous PEBRINGE quilting', () => {
  for (const id of ['md-jysk-udsbjerg-armchair', 'md-jysk-adslev-chair', 'md-jysk-pebringe-chair']) {
    const g = buildProductMesh(id, 0);
    const meshes = countMeshes(g);
    assert.ok(meshes <= 16, `${id} should use <= 16 meshes for 60 FPS (got ${meshes})`);
  }

  const peb = buildProductMesh('md-jysk-pebringe-chair', 0);
  peb.updateMatrixWorld(true);
  let shellMaxY = -Infinity;
  let quiltMaxY = -Infinity;
  let quiltUSpan = 0;
  peb.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const b = new THREE.Box3().setFromObject(obj);
    if (obj.userData?.partRole === 'tub-shell') shellMaxY = Math.max(shellMaxY, b.max.y);
    if (obj.userData?.partRole === 'pebringe-quilt-back') {
      quiltMaxY = Math.max(quiltMaxY, b.max.y);
      const uv = obj.geometry.getAttribute('uv');
      let minU = Infinity;
      let maxU = -Infinity;
      for (let k = 0; k < uv.count; k++) {
        minU = Math.min(minU, uv.getX(k));
        maxU = Math.max(maxU, uv.getX(k));
      }
      quiltUSpan = maxU - minU;
    }
  });
  assert.ok(quiltUSpan >= 0.4, `PEBRINGE quilted inner liner must span continuous U >= 0.4, got ${quiltUSpan.toFixed(3)}`);
  assert.ok(quiltMaxY <= shellMaxY + 0.005, `PEBRINGE quilt liner (${quiltMaxY.toFixed(3)}) must not poke above shell (${shellMaxY.toFixed(3)})`);
});

test('jyskHellerupSofa bounding-box depth matches catalog footprint within 10%', () => {
  const prod = getProduct('md-jysk-hellerup-sectional')!;
  const group = buildProductMesh('md-jysk-hellerup-sectional', 0);
  group.updateMatrixWorld(true);
  const sz = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  const ratio = sz.z / prod.sizes[0].d;
  assert.ok(ratio >= 0.9 && ratio <= 1.1, `HELLERUP 3D depth (${sz.z.toFixed(2)}m) must match catalog d (${prod.sizes[0].d}m)`);
});

test('jyskAndersenPlant batches draw calls (<= 8 meshes) and scales cleanly to catalog height', () => {
  const prod = getProduct('md-jysk-alan-plant')!;
  const group = buildProductMesh('md-jysk-alan-plant', 1);
  group.updateMatrixWorld(true);
  const meshes = countMeshes(group);
  assert.ok(meshes <= 8, `jyskAndersenPlant should batch into <= 8 draw calls, got ${meshes}`);
  const sz = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  assert.ok(sz.y >= prod.sizes[1].h * 0.72, `jyskAndersenPlant height (${sz.y.toFixed(2)}m) must scale near catalog h (${prod.sizes[1].h}m)`);
});

test('Bedroom preset uses neutral daylight so charcoal bedding does not tint brown', () => {
  const bedroom = PRESETS.find((p) => p.id === 'bedroom');
  assert.ok(bedroom, 'bedroom preset must exist');
  const design = bedroom.create();
  assert.ok(design.room.lightKelvin >= 3400, `expected Bedroom lightKelvin >= 3400, got ${design.room.lightKelvin}`);
  assert.ok(
    design.room.timeOfDay >= 9.5 && design.room.timeOfDay <= 14.5,
    `expected neutral daytime timeOfDay (9.5..14.5), got ${design.room.timeOfDay}`,
  );
});
