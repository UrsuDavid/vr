import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PlacedItem, Product, RoomConfig, Selection } from '../types';
import { getProduct } from '../data/catalog';
import { materials } from '../engine/Materials';
import { disposeObject } from '../engine/geometry';
import { BUILDERS } from './builders';
import { REAL_PRODUCT_BUILDERS } from './realModels';

/**
 * Manages live 3D instances of placed catalog products in the scene.
 *
 * - Builds procedural furniture at exact real-world dimensions (size * scale),
 *   so PBR textures stay true to physical scale without UV stretching.
 * - Also supports external glTF/GLB models whenever a catalog entry defines
 *   `product.model`, auto-normalising scale and origin and recolouring meshes
 *   whose name/material includes "primary" or "accent".
 * - Provides surface-stacking height queries (for lamps/vases on tables) and
 *   wall-snapping helpers (for artwork, mirrors and curtains).
 */

interface Entry {
  uid: string;
  group: THREE.Group;
  product: Product;
  visualKey: string;
  /** Cached local bounding box after build. */
  localBox: THREE.Box3;
}

export class ProductManager {
  readonly root = new THREE.Group();
  private readonly entries = new Map<string, Entry>();
  private readonly loader = new GLTFLoader();
  private readonly gltfCache = new Map<string, Promise<THREE.Group>>();
  private readonly selectionHelper: THREE.Group;
  private readonly selectionBox: THREE.LineSegments;
  private readonly selectionFloorRing: THREE.Mesh;

  private readonly contactShadowMat: THREE.MeshBasicMaterial;

  constructor() {
    this.root.name = 'PlacedProducts';
    this.contactShadowMat = this.createContactShadowMaterial();

    // Architectural selection outline + floor footprint indicator
    this.selectionHelper = new THREE.Group();
    this.selectionHelper.visible = false;
    this.selectionHelper.renderOrder = 10;

    const unitEdges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    const lineMat = new THREE.LineBasicMaterial({
      color: '#d99a4e',
      transparent: true,
      opacity: 0.85,
      depthTest: true,
    });
    this.selectionBox = new THREE.LineSegments(unitEdges, lineMat);
    this.selectionBox.raycast = () => {};
    this.selectionHelper.add(this.selectionBox);

    const ringGeo = new THREE.RingGeometry(0.46, 0.5, 64);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#d99a4e',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectionFloorRing = new THREE.Mesh(ringGeo, ringMat);
    this.selectionFloorRing.position.y = 0.008;
    this.selectionFloorRing.raycast = () => {};
    this.selectionHelper.add(this.selectionFloorRing);

    this.root.add(this.selectionHelper);
  }

  private createContactShadowMaterial(): THREE.MeshBasicMaterial {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size * 0.49);
      grad.addColorStop(0, 'rgba(15, 12, 9, 0.42)');
      grad.addColorStop(0.55, 'rgba(15, 12, 9, 0.18)');
      grad.addColorStop(1, 'rgba(15, 12, 9, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }

  private addContactShadow(parent: THREE.Group, product: Product, w: number, d: number): void {
    if (product.placement !== 'floor' || product.builder === 'rug') return;
    const pad = 1.24;
    const geo = new THREE.PlaneGeometry(w * pad, d * pad);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, this.contactShadowMat);
    mesh.position.y = 0.003;
    mesh.raycast = () => {};
    mesh.renderOrder = 1;
    parent.add(mesh);
  }

  /** Reconcile 3D objects against the current items list. */
  sync(items: PlacedItem[], selection: Selection): void {
    const alive = new Set<string>();

    for (const item of items) {
      alive.add(item.uid);
      const product = getProduct(item.productId);
      if (!product) continue;

      const visualKey = [
        item.productId,
        item.sizeIndex,
        item.scale[0].toFixed(3),
        item.scale[1].toFixed(3),
        item.scale[2].toFixed(3),
        item.color.toLowerCase(),
        item.material,
        item.accentColor.toLowerCase(),
        item.accentMaterial,
      ].join('|');

      let entry = this.entries.get(item.uid);
      if (!entry) {
        const group = new THREE.Group();
        group.name = `item:${item.uid}`;
        group.userData = {
          selectable: 'item',
          uid: item.uid,
          productId: item.productId,
          placement: product.placement,
        };
        this.root.add(group);
        entry = { uid: item.uid, group, product, visualKey: '', localBox: new THREE.Box3() };
        this.entries.set(item.uid, entry);
      }

      if (entry.visualKey !== visualKey) {
        entry.visualKey = visualKey;
        this.rebuildItemVisual(entry, item);
      }

      entry.group.position.set(item.position[0], item.position[1], item.position[2]);
      entry.group.rotation.set(0, item.rotationY, 0);
    }

    // Remove deleted items
    for (const [uid, entry] of this.entries) {
      if (!alive.has(uid)) {
        this.root.remove(entry.group);
        disposeObject(entry.group);
        this.entries.delete(uid);
      }
    }

    this.updateSelectionVisual(selection);
  }

  private rebuildItemVisual(entry: Entry, item: PlacedItem): void {
    while (entry.group.children.length > 0) {
      const c = entry.group.children[0];
      entry.group.remove(c);
      disposeObject(c);
    }

    const product = entry.product;
    const size = product.sizes[item.sizeIndex] ?? product.sizes[0];
    const w = Math.max(0.05, size.w * item.scale[0]);
    const h = Math.max(0.01, size.h * item.scale[1]);
    const d = Math.max(0.02, size.d * item.scale[2]);

    const defaultPhotoHex = product.colors[0]?.hex.toLowerCase();
    const usePhotoTex = Boolean(product.photoTexture) && item.color.toLowerCase() === defaultPhotoHex;
    const primary = usePhotoTex
      ? materials.photoProduct(item.material, product.photoTexture!, item.color)
      : materials.product(item.material, item.color);
    const accent = materials.product(item.accentMaterial, item.accentColor);

    if (product.model) {
      const expectedKey = entry.visualKey;
      void this.loadGLTF(product.model)
        .then((template) => {
          if (entry.visualKey !== expectedKey || !this.entries.has(entry.uid)) return;
          const clone = template.clone(true);
          this.fitModel(clone, product, w, h, d, primary, accent);
          this.tagSelectable(clone, entry.uid, product);
          entry.group.add(clone);
          entry.localBox.setFromObject(clone);
        })
        .catch(() => {
          if (entry.visualKey !== expectedKey || !this.entries.has(entry.uid)) return;
          this.attachProcedural(entry, product, w, d, h, primary, accent, item.color, item.accentColor);
        });
      return;
    }

    this.attachProcedural(entry, product, w, d, h, primary, accent, item.color, item.accentColor);
  }

  private attachProcedural(
    entry: Entry,
    product: Product,
    w: number,
    d: number,
    h: number,
    primary: THREE.MeshPhysicalMaterial,
    accent: THREE.MeshPhysicalMaterial,
    primaryHex: string,
    accentHex: string,
  ): void {
    const builder = REAL_PRODUCT_BUILDERS[product.id] ?? BUILDERS[product.builder];
    const built = builder({
      product,
      w,
      d,
      h,
      primary,
      accent,
      primaryHex,
      accentHex,
    });
    this.tagSelectable(built, entry.uid, product);
    entry.group.add(built);
    this.addContactShadow(entry.group, product, w, d);
    entry.localBox.setFromObject(built);
  }

  private tagSelectable(obj: THREE.Object3D, uid: string, product: Product): void {
    obj.traverse((o) => {
      o.userData.selectable = 'item';
      o.userData.uid = uid;
      o.userData.productId = product.id;
      o.userData.placement = product.placement;
      if (product.builder === 'rug') {
        o.userData.isWalkable = true;
      }
    });
  }

  private loadGLTF(url: string): Promise<THREE.Group> {
    let promise = this.gltfCache.get(url);
    if (!promise) {
      promise = new Promise((resolve, reject) => {
        this.loader.load(
          url,
          (gltf) => resolve(gltf.scene),
          undefined,
          (err) => reject(err),
        );
      });
      this.gltfCache.set(url, promise);
    }
    return promise;
  }

  private fitModel(
    model: THREE.Group,
    product: Product,
    w: number,
    h: number,
    d: number,
    primary: THREE.MeshPhysicalMaterial,
    accent: THREE.MeshPhysicalMaterial,
  ): void {
    const box = new THREE.Box3().setFromObject(model);
    const sz = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const sx = sz.x > 0.0001 ? w / sz.x : 1;
    const sy = sz.y > 0.0001 ? h / sz.y : 1;
    const szz = sz.z > 0.0001 ? d / sz.z : 1;
    model.scale.set(sx, sy, szz);

    if (product.placement === 'ceiling') {
      model.position.set(-center.x * sx, -box.max.y * sy, -center.z * szz);
    } else if (product.placement === 'wall') {
      model.position.set(-center.x * sx, -center.y * sy, -box.min.z * szz);
    } else {
      model.position.set(-center.x * sx, -box.min.y * sy, -center.z * szz);
    }

    model.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        const name = `${o.name} ${Array.isArray(o.material) ? '' : o.material?.name ?? ''}`.toLowerCase();
        if (name.includes('accent')) o.material = accent;
        else if (name.includes('primary')) o.material = primary;
      }
    });
  }

  updateSelectionVisual(selection: Selection): void {
    if (!selection || selection.kind !== 'item') {
      this.selectionHelper.visible = false;
      return;
    }
    const entry = this.entries.get(selection.uid);
    if (!entry) {
      this.selectionHelper.visible = false;
      return;
    }
    entry.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(entry.group);
    if (box.isEmpty()) {
      this.selectionHelper.visible = false;
      return;
    }
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const pad = 0.03;
    this.selectionBox.position.copy(center);
    this.selectionBox.scale.set(size.x + pad, size.y + pad, size.z + pad);

    const radius = Math.max(size.x, size.z) * 0.58 + 0.06;
    this.selectionFloorRing.position.set(center.x, 0.008, center.z);
    this.selectionFloorRing.scale.set(radius * 2, 1, radius * 2);
    this.selectionFloorRing.visible = entry.product.placement !== 'wall';
    this.selectionHelper.visible = true;
  }

  /** All raycastable product groups. */
  getPickables(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const e of this.entries.values()) out.push(e.group);
    return out;
  }

  /** Rugs are walkable/teleportable in addition to the room floor. */
  getWalkableSurfaces(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const e of this.entries.values()) {
      if (e.product.builder === 'rug') out.push(e.group);
    }
    return out;
  }

  getEntryObject(uid: string): THREE.Group | undefined {
    return this.entries.get(uid)?.group;
  }

  /**
   * Computes the top surface Y at (x, z) among furniture tables/storage so small
   * items (table lamps, vases) can be placed cleanly on top of surfaces.
   */
  findSupportHeight(x: number, z: number, excludeUid?: string): number {
    let bestY = 0;
    const box = new THREE.Box3();
    for (const entry of this.entries.values()) {
      if (entry.uid === excludeUid) continue;
      const b = entry.product.builder;
      if (
        b !== 'coffeeTable' &&
        b !== 'diningTable' &&
        b !== 'sideTable' &&
        b !== 'consoleTable' &&
        b !== 'desk' &&
        b !== 'sideboard' &&
        b !== 'fireplace'
      ) {
        continue;
      }
      entry.group.updateMatrixWorld(true);
      box.setFromObject(entry.group);
      if (x >= box.min.x + 0.05 && x <= box.max.x - 0.05 && z >= box.min.z + 0.05 && z <= box.max.z - 0.05) {
        if (box.max.y > bestY) bestY = box.max.y;
      }
    }
    return bestY;
  }

  /**
   * Snaps a world point to the nearest wall of the room, returning the flush
   * wall position and inward-facing rotationY for wall-mounted items.
   */
  snapToNearestWall(
    point: THREE.Vector3,
    room: RoomConfig,
    defaultY: number,
  ): { position: [number, number, number]; rotationY: number } {
    const hw = room.width / 2;
    const hd = room.depth / 2;
    const margin = 0.012;
    const y = THREE.MathUtils.clamp(point.y || defaultY, 0.5, room.height - 0.35);

    const candidates: Array<{ dist: number; pos: [number, number, number]; rot: number }> = [
      { dist: Math.abs(point.z - -hd), pos: [THREE.MathUtils.clamp(point.x, -hw + 0.4, hw - 0.4), y, -hd + margin], rot: 0 },
      { dist: Math.abs(point.z - hd), pos: [THREE.MathUtils.clamp(point.x, -hw + 0.4, hw - 0.4), y, hd - margin], rot: Math.PI },
      { dist: Math.abs(point.x - -hw), pos: [-hw + margin, y, THREE.MathUtils.clamp(point.z, -hd + 0.4, hd - 0.4)], rot: Math.PI / 2 },
      { dist: Math.abs(point.x - hw), pos: [hw - margin, y, THREE.MathUtils.clamp(point.z, -hd + 0.4, hd - 0.4)], rot: -Math.PI / 2 },
    ];
    candidates.sort((a, b) => a.dist - b.dist);
    return { position: candidates[0].pos, rotationY: candidates[0].rot };
  }
}
