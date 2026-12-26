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

function buildProductMesh(productId: string, sizeIndex = 0): THREE.Group {
  const product = getProduct(productId);
  assert.ok(product, `product ${productId} must exist in catalog`);
  const builder = REAL_PRODUCT_BUILDERS[productId];
  assert.ok(builder, `product ${productId} must have a bespoke builder in REAL_PRODUCT_BUILDERS`);
  const size = product.sizes[sizeIndex] ?? product.sizes[0];
  const primaryHex = product.colors[0]?.hex ?? '#e6e3dd';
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

test('every Moldovan product with a store photo has a bespoke 3D builder', () => {
  const mdProducts = getProductsForCountry('MD').filter((p) => Boolean(p.image));
  const missing = mdProducts.filter((p) => !REAL_PRODUCT_BUILDERS[p.id]).map((p) => p.id);
  assert.deepEqual(missing, [], `Missing bespoke builders for MD products: ${missing.join(', ')}`);
});

test('every photoTexture referenced in catalog.json exists in public/ and key MD products define one', () => {
  const mdProducts = getProductsForCountry('MD');
  for (const p of mdProducts) {
    if (p.photoTexture) {
      const diskPath = path.join(PUBLIC_DIR, p.photoTexture.replace(/^\.\//, ''));
      assert.ok(fs.existsSync(diskPath), `Missing texture file on disk for ${p.id}: ${diskPath}`);
    }
  }
  for (const requiredId of ['md-tandem-soft-bed', 'md-jysk-hellerup-sectional']) {
    const prod = getProduct(requiredId);
    assert.ok(prod?.photoTexture, `${requiredId} must define photoTexture`);
    const diskPath = path.join(PUBLIC_DIR, prod.photoTexture.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(diskPath), `Missing texture file on disk for ${requiredId}: ${diskPath}`);
  }
  for (const extraTex of [
    'textures/real/md-tandem-soft-duvet.jpg',
    'textures/real/md-tandem-soft-pillow-sq.jpg',
    'textures/real/md-tandem-soft-pillow-lumbar.jpg',
  ]) {
    assert.ok(fs.existsSync(path.join(PUBLIC_DIR, extraTex)), `Missing TANDEM SOFT pattern texture: ${extraTex}`);
  }
});

test('all room presets use photo-exact color and default material so photo textures activate', () => {
  const mismatches: string[] = [];
  for (const preset of PRESETS) {
    const design = preset.create();
    for (const item of design.items) {
      const product = getProduct(item.productId);
      if (!product) continue;
      const needsPhotoMatch = Boolean(product.photoTexture) || product.id === 'md-jysk-odon-rug';
      if (!needsPhotoMatch) continue;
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

test('jyskOdonRug preserves full [0..1] UVs so the rug photo maps edge-to-edge without blank clamping', () => {
  const group = buildProductMesh('md-jysk-odon-rug', 1);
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
    assert.ok(minU >= -0.001 && maxU <= 1.001, `expected U in [0,1], got [${minU}, ${maxU}]`);
    assert.ok(minV >= -0.001 && maxV <= 1.001, `expected V in [0,1], got [${minV}, ${maxV}]`);
  });
  assert.ok(foundMesh, 'jyskOdonRug must contain a mesh');
});

test('tandemSoftBed matches photo anatomy: 8 headboard channel panels, 4 dark feet, diamond duvet + cuff, 5 pillows', () => {
  const group = buildProductMesh('md-tandem-soft-bed', 0);
  const byRole = new Map<string, number>();
  group.traverse((obj) => {
    const role = obj.userData?.partRole as string | undefined;
    if (role) byRole.set(role, (byRole.get(role) ?? 0) + 1);
  });
  assert.equal(byRole.get('headboard-panel'), 8, 'headboard must have 8 asymmetric vertical panels matching photo');
  assert.equal(byRole.get('bed-foot'), 4, 'bed must have 4 dark corner feet');
  assert.ok((byRole.get('duvet-pattern') ?? 0) >= 1, 'bed must have patterned diamond jacquard duvet');
  assert.ok((byRole.get('duvet-cuff') ?? 0) >= 1, 'bed must have horizontal folded top cuff layer');
  assert.equal(byRole.get('pillow-euro'), 2, 'bed must have 2 white back euro pillows');
  assert.equal(byRole.get('pillow-square'), 2, 'bed must have 2 charcoal geometric square pillows');
  assert.equal(byRole.get('pillow-lumbar'), 1, 'bed must have 1 chevron center lumbar pillow');
});

test('jyskLimfjordenBed uses recessed wood grooves, never darkMetal bars, on its oak frame', () => {
  const group = buildProductMesh('md-jysk-limfjorden-bed', 0);
  let darkMetalMeshes = 0;
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mat = obj.material as THREE.MeshStandardMaterial;
      if (mat.color && mat.color.getHexString() === '1b1b1d' && mat.metalness > 0.5) {
        darkMetalMeshes++;
      }
    }
  });
  assert.equal(darkMetalMeshes, 0, 'LIMFJORDEN oak frame must not render black metal bars');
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
