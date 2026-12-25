import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { StudioEngine } from '../engine/StudioEngine';
import type { Store } from '../state/Store';
import { getProduct } from '../data/catalog';
import { TeleportVisual } from './TeleportVisual';

/**
 * Desktop & touch interaction controller.
 *
 * Supports:
 *  - Two camera perspectives:
 *      * 'walk'  — standing eye-level walkthrough (WASD / arrows walk, drag to
 *                  look around, click-to-teleport on the floor or rugs).
 *      * 'orbit' — architectural orbit view around the room (drag to orbit,
 *                  scroll to zoom out into automatic dollhouse cutaway).
 *  - Two interaction tools:
 *      * 'select'   — click any product or wall to edit; drag a product smoothly
 *                     across floor, table surfaces, walls or ceiling. Double-click
 *                     (or Shift+click) the floor to teleport anytime.
 *      * 'teleport' — hover shows luminous floor landing reticle; click teleports
 *                     smoothly to that exact spot in the room.
 */

export type CameraMode = 'walk' | 'orbit';
export type InteractionTool = 'select' | 'teleport';

const EYE_HEIGHT = 1.62;

export class DesktopControls {
  cameraMode: CameraMode = 'walk';
  tool: InteractionTool = 'select';

  readonly teleportVisual = new TeleportVisual();
  private readonly orbit: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly keys = new Set<string>();
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly dragOffset = new THREE.Vector3();
  private readonly hitPoint = new THREE.Vector3();

  // Walk-mode yaw/pitch and smooth teleport glide target
  private yaw = -0.58;
  private pitch = -0.14;
  private readonly walkPos = new THREE.Vector3(-1.45, EYE_HEIGHT, 2.05);
  private glideTarget: THREE.Vector3 | null = null;

  // Pointer state
  private pointerDown = false;
  private pointerButton = 0;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerMoved = false;
  private looking = false;
  private draggingItemUid: string | null = null;
  private dragCheckpointTaken = false;

  private readonly listeners = new Set<() => void>();
  private readonly dom: HTMLElement;

  constructor(private readonly engine: StudioEngine, private readonly store: Store) {
    this.dom = engine.renderer.domElement;
    this.engine.scene.add(this.teleportVisual.root);

    this.orbit = new OrbitControls(this.engine.camera, this.dom);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    this.orbit.minDistance = 0.9;
    this.orbit.maxDistance = 14;
    this.orbit.target.set(0, 0.9, -0.35);

    this.applyCameraMode('walk', true);
    this.bindEvents();
    this.engine.onFrame((dt, now) => this.update(dt, now));
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  setCameraMode(mode: CameraMode): void {
    if (mode === this.cameraMode) return;
    this.applyCameraMode(mode, false);
    this.notify();
  }

  setTool(tool: InteractionTool): void {
    if (tool === this.tool) return;
    this.tool = tool;
    if (tool !== 'teleport') this.teleportVisual.hide();
    this.dom.style.cursor = tool === 'teleport' ? 'crosshair' : 'default';
    this.notify();
  }

  /** Reset camera nicely inside the room (called on preset changes). */
  resetView(): void {
    const room = this.store.design.room;
    const x = -Math.min(1.6, room.width * 0.25);
    const z = Math.min(2.15, room.depth * 0.39);
    this.walkPos.set(x, EYE_HEIGHT, z);
    this.glideTarget = null;
    this.engine.cameraRig.position.set(0, 0, 0);
    this.engine.cameraRig.rotation.set(0, 0, 0);

    // Point camera towards center-east living zone
    const look = new THREE.Vector3(0.2, 1.08, -0.45);
    const dir = look.clone().sub(this.walkPos).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9));

    if (this.cameraMode === 'walk') {
      this.syncWalkCamera();
    } else {
      this.engine.camera.position.set(-room.width * 0.58, room.height * 1.15, room.depth * 0.72);
      this.orbit.target.set(0, 0.85, -0.2);
      this.orbit.update();
    }
  }

  private applyCameraMode(mode: CameraMode, initial: boolean): void {
    this.cameraMode = mode;
    this.glideTarget = null;
    this.orbit.enabled = mode === 'orbit';

    if (mode === 'walk') {
      if (initial) {
        this.resetView();
      } else {
        // Transition smoothly from current orbit camera into standing eye height inside room
        const [cx, cz] = this.engine.clampInsideRoom(this.engine.camera.position.x, this.engine.camera.position.z, 0.45);
        this.walkPos.set(cx, EYE_HEIGHT, cz);
        const dir = new THREE.Vector3();
        this.engine.camera.getWorldDirection(dir);
        this.yaw = Math.atan2(-dir.x, -dir.z);
        this.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.85, 0.85)), -1.1, 1.1);
        this.syncWalkCamera();
      }
    } else {
      const room = this.store.design.room;
      this.engine.cameraRig.position.set(0, 0, 0);
      this.engine.cameraRig.rotation.set(0, 0, 0);
      this.engine.camera.position.set(-room.width * 0.62, room.height * 1.12, room.depth * 0.74);
      this.orbit.target.set(0, 0.85, -0.2);
      this.orbit.update();
    }
  }

  private syncWalkCamera(): void {
    this.engine.cameraRig.position.set(0, 0, 0);
    this.engine.cameraRig.rotation.set(0, 0, 0);
    this.engine.camera.position.copy(this.walkPos);
    this.engine.camera.rotation.order = 'YXZ';
    this.engine.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  /** Smoothly teleport the desktop viewer to a floor point (switches to walk mode if in orbit). */
  teleportTo(x: number, z: number): void {
    const [cx, cz] = this.engine.clampInsideRoom(x, z, 0.35);
    if (this.cameraMode !== 'walk') {
      // Face toward the room center when teleporting in from orbit view
      const toCenter = new THREE.Vector3(-cx * 0.6, 1.1 - EYE_HEIGHT, -cz * 0.6).normalize();
      this.yaw = Math.atan2(-toCenter.x, -toCenter.z);
      this.pitch = -0.1;
      this.walkPos.set(cx, EYE_HEIGHT, cz);
      this.cameraMode = 'walk';
      this.orbit.enabled = false;
      this.syncWalkCamera();
      this.notify();
      return;
    }
    this.glideTarget = new THREE.Vector3(cx, EYE_HEIGHT, cz);
  }

  /** Compute a good spawn position in front of the user's current view. */
  getSpawnPoint(placement: 'floor' | 'wall' | 'ceiling' | 'surface'): {
    position: [number, number, number];
    rotationY: number;
  } {
    const room = this.store.design.room;
    const camPos = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    this.engine.camera.getWorldPosition(camPos);
    this.engine.camera.getWorldDirection(camDir);
    camDir.y = 0;
    if (camDir.lengthSq() < 0.001) camDir.set(0, 0, -1);
    camDir.normalize();

    const target = camPos.clone().addScaledVector(camDir, 2.0);
    const [cx, cz] = this.engine.clampInsideRoom(target.x, target.z, 0.55);

    if (placement === 'ceiling') {
      return { position: [cx, room.height, cz], rotationY: 0 };
    }
    if (placement === 'wall') {
      const p = new THREE.Vector3(cx, Math.min(1.6, room.height * 0.56), cz);
      return this.engine.products.snapToNearestWall(p, room, 1.6);
    }
    if (placement === 'surface') {
      const y = this.engine.products.findSupportHeight(cx, cz);
      return { position: [cx, y, cz], rotationY: 0 };
    }
    // Face the user when placed on the floor
    const rotY = Math.atan2(-camDir.x, -camDir.z);
    return { position: [cx, 0, cz], rotationY: rotY };
  }

  private updateNDC(e: PointerEvent | MouseEvent): void {
    const rect = this.dom.getBoundingClientRect();
    this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private raycastFloor(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc, this.engine.camera);
    const hits = this.raycaster.intersectObjects(this.engine.getTeleportTargets(), true);
    return hits.length > 0 ? hits[0].point.clone() : null;
  }

  private raycastSelectable():
    | { kind: 'item'; uid: string; point: THREE.Vector3 }
    | { kind: 'wall'; index: number; point: THREE.Vector3 }
    | null {
    this.raycaster.setFromCamera(this.ndc, this.engine.camera);
    const itemHits = this.raycaster.intersectObjects(this.engine.products.getPickables(), true);
    if (itemHits.length > 0) {
      const hit = itemHits[0];
      const uid = hit.object.userData.uid as string | undefined;
      if (uid) return { kind: 'item', uid, point: hit.point.clone() };
    }
    const wallHits = this.raycaster.intersectObjects(this.engine.room.wallMeshes, false);
    if (wallHits.length > 0) {
      const hit = wallHits[0];
      const index = hit.object.userData.wallIndex as number | undefined;
      if (typeof index === 'number') return { kind: 'wall', index, point: hit.point.clone() };
    }
    return null;
  }

  private bindEvents(): void {
    this.dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.dom.addEventListener('dblclick', this.onDoubleClick);
    this.dom.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.engine.renderer.xr.isPresenting) return;
    this.pointerDown = true;
    this.pointerButton = e.button;
    this.pointerStartX = e.clientX;
    this.pointerStartY = e.clientY;
    this.pointerMoved = false;
    this.draggingItemUid = null;
    this.dragCheckpointTaken = false;
    this.looking = false;

    this.updateNDC(e);

    // Teleport mode or Shift+click teleports straight away on release (or click)
    if (e.button === 0 && (this.tool === 'teleport' || e.shiftKey)) {
      return;
    }

    // Check if grabbing a product in select mode
    if (e.button === 0 && this.tool === 'select') {
      const picked = this.raycastSelectable();
      if (picked && picked.kind === 'item') {
        const item = this.store.getItem(picked.uid);
        const prod = item ? getProduct(item.productId) : undefined;
        if (item && prod) {
          this.store.setSelection({ kind: 'item', uid: picked.uid });
          this.draggingItemUid = picked.uid;
          this.orbit.enabled = false;
          if (prod.placement === 'floor' || prod.placement === 'surface') {
            this.dragPlane.set(new THREE.Vector3(0, 1, 0), -item.position[1]);
            this.raycaster.setFromCamera(this.ndc, this.engine.camera);
            if (this.raycaster.ray.intersectPlane(this.dragPlane, this.hitPoint)) {
              this.dragOffset.set(item.position[0] - this.hitPoint.x, 0, item.position[2] - this.hitPoint.z);
            } else {
              this.dragOffset.set(0, 0, 0);
            }
          } else if (prod.placement === 'ceiling') {
            this.dragPlane.set(new THREE.Vector3(0, 1, 0), -this.store.design.room.height);
            this.raycaster.setFromCamera(this.ndc, this.engine.camera);
            if (this.raycaster.ray.intersectPlane(this.dragPlane, this.hitPoint)) {
              this.dragOffset.set(item.position[0] - this.hitPoint.x, 0, item.position[2] - this.hitPoint.z);
            } else {
              this.dragOffset.set(0, 0, 0);
            }
          }
          this.dom.style.cursor = 'grabbing';
          return;
        }
      }
    }

    if (this.cameraMode === 'walk') {
      this.looking = true;
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.engine.renderer.xr.isPresenting) return;
    this.updateNDC(e);

    if (this.pointerDown) {
      const dx = e.clientX - this.pointerStartX;
      const dy = e.clientY - this.pointerStartY;
      if (Math.hypot(dx, dy) > 4) this.pointerMoved = true;

      if (this.draggingItemUid && this.pointerMoved) {
        this.dragItem(this.draggingItemUid);
        return;
      }

      if (this.looking && this.cameraMode === 'walk') {
        const sensitivity = 0.0042;
        this.yaw -= e.movementX * sensitivity;
        this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sensitivity, -1.25, 1.25);
        this.syncWalkCamera();
        return;
      }
    }

    // Hover feedback when not dragging
    if (!this.pointerDown && e.target === this.dom) {
      if (this.tool === 'teleport' || e.shiftKey) {
        const pt = this.raycastFloor();
        if (pt) {
          this.teleportVisual.showReticle(pt.x, pt.y, pt.z, true, performance.now() / 1000);
          this.dom.style.cursor = 'pointer';
        } else {
          this.teleportVisual.hide();
          this.dom.style.cursor = 'crosshair';
        }
      } else {
        this.teleportVisual.hide();
        const picked = this.raycastSelectable();
        this.dom.style.cursor = picked?.kind === 'item' ? 'grab' : picked?.kind === 'wall' ? 'pointer' : 'default';
      }
    }
  };

  private dragItem(uid: string): void {
    const item = this.store.getItem(uid);
    const prod = item ? getProduct(item.productId) : undefined;
    if (!item || !prod) return;

    if (!this.dragCheckpointTaken) {
      this.store.checkpoint();
      this.dragCheckpointTaken = true;
    }

    const room = this.store.design.room;
    this.raycaster.setFromCamera(this.ndc, this.engine.camera);

    if (prod.placement === 'wall') {
      const wallHits = this.raycaster.intersectObjects(this.engine.room.wallMeshes, false);
      if (wallHits.length > 0) {
        const snapped = this.engine.products.snapToNearestWall(wallHits[0].point, room, item.position[1]);
        this.store.updateItem(uid, { position: snapped.position, rotationY: snapped.rotationY }, false);
      }
      return;
    }

    if (prod.placement === 'ceiling') {
      if (this.raycaster.ray.intersectPlane(this.dragPlane, this.hitPoint)) {
        const [cx, cz] = this.engine.clampInsideRoom(
          this.hitPoint.x + this.dragOffset.x,
          this.hitPoint.z + this.dragOffset.z,
          0.35,
        );
        this.store.updateItem(uid, { position: [cx, room.height, cz] }, false);
      }
      return;
    }

    // Floor or surface item
    if (this.raycaster.ray.intersectPlane(this.dragPlane, this.hitPoint)) {
      const [cx, cz] = this.engine.clampInsideRoom(
        this.hitPoint.x + this.dragOffset.x,
        this.hitPoint.z + this.dragOffset.z,
        0.22,
      );
      const y = prod.placement === 'surface' ? this.engine.products.findSupportHeight(cx, cz, uid) : 0;
      this.store.updateItem(uid, { position: [cx, y, cz] }, false);
    }
  }

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.pointerDown) return;
    const wasMoved = this.pointerMoved;
    const wasDragging = this.draggingItemUid !== null;
    this.pointerDown = false;
    this.looking = false;
    this.draggingItemUid = null;
    this.dragCheckpointTaken = false;
    this.orbit.enabled = this.cameraMode === 'orbit';
    this.dom.style.cursor = this.tool === 'teleport' ? 'crosshair' : 'default';

    if (this.engine.renderer.xr.isPresenting || wasMoved || wasDragging || e.target !== this.dom) return;

    this.updateNDC(e);
    if (this.pointerButton === 0 && (this.tool === 'teleport' || e.shiftKey)) {
      const pt = this.raycastFloor();
      if (pt) this.teleportTo(pt.x, pt.z);
      return;
    }

    if (this.pointerButton === 0 && this.tool === 'select') {
      const picked = this.raycastSelectable();
      if (picked?.kind === 'item') {
        this.store.setSelection({ kind: 'item', uid: picked.uid });
      } else if (picked?.kind === 'wall') {
        this.store.setSelection({ kind: 'wall', index: picked.index });
      } else {
        this.store.setSelection(null);
      }
    }
  };

  private onDoubleClick = (e: MouseEvent): void => {
    if (this.engine.renderer.xr.isPresenting) return;
    this.updateNDC(e);
    const pt = this.raycastFloor();
    if (pt) this.teleportTo(pt.x, pt.z);
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.engine.renderer.xr.isPresenting || this.cameraMode !== 'walk') return;
    // Gentle forward/backward step on scroll in walk mode
    const step = -Math.sign(e.deltaY) * 0.35;
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const [cx, cz] = this.engine.clampInsideRoom(this.walkPos.x + forward.x * step, this.walkPos.z + forward.z * step, 0.35);
    this.walkPos.set(cx, EYE_HEIGHT, cz);
    this.glideTarget = null;
    this.syncWalkCamera();
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.engine.renderer.xr.isPresenting) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    const code = e.code;
    this.keys.add(code);

    const mod = e.metaKey || e.ctrlKey;
    if (mod && code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) this.store.redo();
      else this.store.undo();
      return;
    }
    if (mod && code === 'KeyY') {
      e.preventDefault();
      this.store.redo();
      return;
    }
    if (mod && code === 'KeyD') {
      const sel = this.store.getSelectedItem();
      if (sel) {
        e.preventDefault();
        this.store.duplicateItem(sel.uid);
      }
      return;
    }

    if (code === 'Escape') {
      this.store.setSelection(null);
      this.setTool('select');
      return;
    }
    if (code === 'KeyT') {
      this.setTool(this.tool === 'teleport' ? 'select' : 'teleport');
      return;
    }
    if (code === 'KeyV') {
      this.setCameraMode(this.cameraMode === 'walk' ? 'orbit' : 'walk');
      return;
    }

    const sel = this.store.getSelectedItem();
    if (!sel) return;

    if (code === 'Delete' || code === 'Backspace') {
      e.preventDefault();
      this.store.removeItem(sel.uid);
      return;
    }
    if (code === 'KeyR') {
      const delta = e.shiftKey ? -Math.PI / 12 : Math.PI / 12;
      this.store.updateItem(sel.uid, { rotationY: sel.rotationY + delta });
    } else if (code === 'KeyQ') {
      this.store.updateItem(sel.uid, { rotationY: sel.rotationY + Math.PI / 12 });
    } else if (code === 'KeyE') {
      this.store.updateItem(sel.uid, { rotationY: sel.rotationY - Math.PI / 12 });
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private update(dt: number, now: number): void {
    if (this.engine.renderer.xr.isPresenting) return;

    if (this.cameraMode === 'orbit') {
      this.orbit.update();
      return;
    }

    // Smooth teleport glide in desktop walk mode
    if (this.glideTarget) {
      const alpha = 1 - Math.exp(-dt * 10);
      this.walkPos.lerp(this.glideTarget, alpha);
      if (this.walkPos.distanceTo(this.glideTarget) < 0.015) {
        this.walkPos.copy(this.glideTarget);
        this.glideTarget = null;
      }
      this.syncWalkCamera();
    }

    // WASD / Arrow walking
    const forward = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const strafe = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);

    if (forward !== 0 || strafe !== 0) {
      this.glideTarget = null;
      const speed = 2.6;
      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);
      const rightX = Math.cos(this.yaw);
      const rightZ = -Math.sin(this.yaw);
      let vx = fwdX * forward + rightX * strafe;
      let vz = fwdZ * forward + rightZ * strafe;
      const len = Math.hypot(vx, vz) || 1;
      vx = (vx / len) * speed * dt;
      vz = (vz / len) * speed * dt;
      const [cx, cz] = this.engine.clampInsideRoom(this.walkPos.x + vx, this.walkPos.z + vz, 0.35);
      this.walkPos.set(cx, EYE_HEIGHT, cz);
      this.syncWalkCamera();
    }

    // Keep teleport reticle pulse animated while hovered
    if (this.teleportVisual.reticle.visible) {
      const p = this.teleportVisual.reticle.position;
      this.teleportVisual.showReticle(p.x, p.y, p.z, true, now / 1000);
    }
  }
}
