import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { StudioEngine } from '../engine/StudioEngine';
import type { Store } from '../state/Store';
import { getProduct } from '../data/catalog';
import { TeleportVisual } from './TeleportVisual';

/**
 * Full-freedom desktop & touch camera + teleportation + manipulation controller.
 *
 * Camera modes:
 *  - 'walk'  — Standing eye-level walkthrough inside the room (WASD / arrows walk,
 *              Space / C adjust eye height, drag to look 360°, click-or-drag floor
 *              to teleport & orient where you want to face).
 *  - 'fly'   — Free 6-DOF Drone camera anywhere inside or outside the house (WASD
 *              flies along 3D look direction, Space / E up, C / Shift down, drag look).
 *  - 'orbit' — Smooth architectural orbit / dollhouse cutaway (drag orbit, right-drag
 *              pan, scroll zoom).
 *
 * Instant Camera Presets:
 *  - 'eye'     — Standing eye-level living view
 *  - 'corner'  — Wide architectural diagonal showcase
 *  - 'window'  — Facing the panoramic window & terrace
 *  - 'top'     — Clean overhead architectural floorplan view
 *  - 'terrace' — Outside on the cedar terrace looking into the sunlit room
 */

export type CameraMode = 'walk' | 'fly' | 'orbit';
export type InteractionTool = 'select' | 'teleport';
export type ViewPresetId = 'eye' | 'corner' | 'window' | 'top' | 'terrace';

export class DesktopControls {
  cameraMode: CameraMode = 'walk';
  tool: InteractionTool = 'select';
  eyeHeight = 1.62;
  snapToGrid = false;

  readonly teleportVisual = new TeleportVisual();
  private readonly orbit: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly keys = new Set<string>();
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly dragOffset = new THREE.Vector3();
  private readonly hitPoint = new THREE.Vector3();

  // First-person / Free-fly pose & smooth glide target
  private yaw = -0.58;
  private pitch = -0.14;
  private readonly camPos = new THREE.Vector3(-1.45, 1.62, 2.05);
  private glideTargetPos: THREE.Vector3 | null = null;
  private glideTargetYaw: number | null = null;
  private glideTargetPitch: number | null = null;

  // Pointer & drag-aim teleport state
  private pointerDown = false;
  private pointerButton = 0;
  private pointerStartX = 0;
  private pointerStartY = 0;
  private pointerMoved = false;
  private looking = false;
  private draggingItemUid: string | null = null;
  private dragCheckpointTaken = false;
  private aimingTeleportPoint: THREE.Vector3 | null = null;
  private aimingTeleportYaw: number | undefined = undefined;

  private readonly listeners = new Set<() => void>();
  private readonly dom: HTMLElement;

  constructor(private readonly engine: StudioEngine, private readonly store: Store) {
    this.dom = engine.renderer.domElement;
    this.engine.scene.add(this.teleportVisual.root);

    this.orbit = new OrbitControls(this.engine.camera, this.dom);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.maxPolarAngle = Math.PI * 0.498;
    this.orbit.minDistance = 0.8;
    this.orbit.maxDistance = 18;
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
    if (tool !== 'teleport') {
      this.teleportVisual.hide();
      this.aimingTeleportPoint = null;
      this.aimingTeleportYaw = undefined;
    }
    this.dom.style.cursor = tool === 'teleport' ? 'crosshair' : 'default';
    this.notify();
  }

  setEyeHeight(heightM: number): void {
    this.eyeHeight = THREE.MathUtils.clamp(heightM, 0.75, 2.5);
    if (this.cameraMode === 'walk') {
      this.camPos.y = this.eyeHeight;
      if (this.glideTargetPos) this.glideTargetPos.y = this.eyeHeight;
      this.syncFpsCamera();
    }
    this.notify();
  }

  setSnapToGrid(enabled: boolean): void {
    this.snapToGrid = enabled;
    this.notify();
  }

  /** Jump smoothly to curated architectural camera angles. */
  applyViewPreset(preset: ViewPresetId): void {
    const room = this.store.design.room;
    const hw = room.width / 2;
    const hd = room.depth / 2;

    if (preset === 'top') {
      this.cameraMode = 'orbit';
      this.orbit.enabled = true;
      this.glideTargetPos = null;
      this.engine.cameraRig.position.set(0, 0, 0);
      this.engine.cameraRig.rotation.set(0, 0, 0);
      const lift = Math.max(room.width, room.depth) * 1.25 + 2.0;
      this.engine.camera.position.set(0, lift, 0.01);
      this.orbit.target.set(0, 0, 0);
      this.orbit.update();
      this.notify();
      return;
    }

    if (preset === 'terrace') {
      this.cameraMode = 'fly';
      this.orbit.enabled = false;
      const from = new THREE.Vector3(hw + 2.5, 1.68, hd * 0.25);
      const look = new THREE.Vector3(-0.6, 1.2, -0.3);
      this.glideToPose(from, look);
      this.notify();
      return;
    }

    // Interior eye-level views
    this.cameraMode = 'walk';
    this.orbit.enabled = false;
    let from: THREE.Vector3;
    let look: THREE.Vector3;

    if (preset === 'corner') {
      from = new THREE.Vector3(-hw + 0.55, this.eyeHeight, hd - 0.55);
      look = new THREE.Vector3(hw * 0.25, 1.15, -hd * 0.35);
    } else if (preset === 'window') {
      from = new THREE.Vector3(-hw * 0.35, this.eyeHeight, 0.35);
      look = new THREE.Vector3(hw + 2.5, 1.35, -0.15);
    } else {
      // 'eye'
      from = new THREE.Vector3(-Math.min(1.6, room.width * 0.25), this.eyeHeight, Math.min(2.15, room.depth * 0.39));
      look = new THREE.Vector3(0.2, 1.12, -0.45);
    }

    this.glideToPose(from, look);
    this.notify();
  }

  private glideToPose(from: THREE.Vector3, lookAt: THREE.Vector3): void {
    const dir = lookAt.clone().sub(from).normalize();
    const targetYaw = Math.atan2(-dir.x, -dir.z);
    const targetPitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.92, 0.92));
    if (this.engine.settings.data.reducedMotion) {
      this.camPos.copy(from);
      this.yaw = targetYaw;
      this.pitch = targetPitch;
      this.glideTargetPos = null;
      this.glideTargetYaw = null;
      this.glideTargetPitch = null;
      this.syncFpsCamera();
      return;
    }
    this.glideTargetPos = from.clone();
    this.glideTargetYaw = targetYaw;
    this.glideTargetPitch = targetPitch;
  }

  resetView(): void {
    const room = this.store.design.room;
    const x = -Math.min(1.6, room.width * 0.25);
    const z = Math.min(2.15, room.depth * 0.39);
    this.camPos.set(x, this.eyeHeight, z);
    this.glideTargetPos = null;
    this.glideTargetYaw = null;
    this.glideTargetPitch = null;
    this.engine.cameraRig.position.set(0, 0, 0);
    this.engine.cameraRig.rotation.set(0, 0, 0);

    const look = new THREE.Vector3(0.2, 1.12, -0.45);
    const dir = look.clone().sub(this.camPos).normalize();
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9));

    if (this.cameraMode === 'orbit') {
      this.engine.camera.position.set(-room.width * 0.58, room.height * 1.15, room.depth * 0.72);
      this.orbit.target.set(0, 0.85, -0.2);
      this.orbit.update();
    } else {
      this.syncFpsCamera();
    }
  }

  private applyCameraMode(mode: CameraMode, initial: boolean): void {
    this.cameraMode = mode;
    this.glideTargetPos = null;
    this.glideTargetYaw = null;
    this.glideTargetPitch = null;
    this.orbit.enabled = mode === 'orbit';

    if (mode === 'walk' || mode === 'fly') {
      if (initial) {
        this.resetView();
      } else {
        const curPos = this.engine.camera.position.clone();
        if (mode === 'walk') {
          const [cx, cz] = this.engine.clampInsideRoom(curPos.x, curPos.z, 0.42);
          this.camPos.set(cx, this.eyeHeight, cz);
        } else {
          this.camPos.copy(curPos);
        }
        const dir = new THREE.Vector3();
        this.engine.camera.getWorldDirection(dir);
        this.yaw = Math.atan2(-dir.x, -dir.z);
        this.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(dir.y, -0.9, 0.9)), -1.35, 1.35);
        this.syncFpsCamera();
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

  private syncFpsCamera(): void {
    this.engine.cameraRig.position.set(0, 0, 0);
    this.engine.cameraRig.rotation.set(0, 0, 0);
    this.engine.camera.position.copy(this.camPos);
    this.engine.camera.rotation.order = 'YXZ';
    this.engine.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  /** Smoothly teleport the viewer to (x, z) and optionally turn to face `facingYaw`. */
  teleportTo(x: number, z: number, facingYaw?: number): void {
    const [cx, cz] = this.engine.clampInsideRoom(x, z, 0.35);
    if (this.cameraMode === 'orbit') {
      const curPos = this.engine.camera.position.clone();
      this.camPos.copy(curPos);
      const dir = new THREE.Vector3();
      this.engine.camera.getWorldDirection(dir);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.85, 0.85));

      this.cameraMode = 'walk';
      this.orbit.enabled = false;
      this.glideTargetPos = new THREE.Vector3(cx, this.eyeHeight, cz);
      if (facingYaw !== undefined) {
        this.glideTargetYaw = facingYaw;
        this.glideTargetPitch = -0.06;
      } else {
        const toCenter = new THREE.Vector3(-cx * 0.6, 1.15 - this.eyeHeight, -cz * 0.6).normalize();
        this.glideTargetYaw = Math.atan2(-toCenter.x, -toCenter.z);
        this.glideTargetPitch = -0.08;
      }
      this.notify();
      return;
    }

    const targetY = this.cameraMode === 'walk' ? this.eyeHeight : Math.max(this.eyeHeight, this.camPos.y);
    if (this.engine.settings.data.reducedMotion) {
      this.camPos.set(cx, targetY, cz);
      if (facingYaw !== undefined) {
        this.yaw = facingYaw;
        this.pitch = -0.04;
      }
      this.glideTargetPos = null;
      this.glideTargetYaw = null;
      this.glideTargetPitch = null;
      this.syncFpsCamera();
      return;
    }
    this.glideTargetPos = new THREE.Vector3(cx, targetY, cz);
    if (facingYaw !== undefined) {
      this.glideTargetYaw = facingYaw;
      this.glideTargetPitch = -0.04;
    } else {
      this.glideTargetYaw = null;
      this.glideTargetPitch = null;
    }
  }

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

  private raycastFloorPlane(y = 0): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc, this.engine.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, out) ? out : null;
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
    this.aimingTeleportPoint = null;
    this.aimingTeleportYaw = undefined;

    this.updateNDC(e);

    // Teleport mode or Shift+click: lock landing spot so user can optionally drag to aim landing direction!
    if (e.button === 0 && (this.tool === 'teleport' || e.shiftKey)) {
      const pt = this.raycastFloor();
      if (pt) {
        this.aimingTeleportPoint = pt;
        this.orbit.enabled = false;
        this.teleportVisual.showReticle(pt.x, pt.y, pt.z, true, performance.now() / 1000);
      }
      return;
    }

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

    if (this.cameraMode === 'walk' || this.cameraMode === 'fly') {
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

      // Dragging during teleport aims the landing facing chevron!
      if (this.aimingTeleportPoint) {
        const aimPt = this.raycastFloorPlane(this.aimingTeleportPoint.y);
        if (aimPt) {
          const vx = aimPt.x - this.aimingTeleportPoint.x;
          const vz = aimPt.z - this.aimingTeleportPoint.z;
          if (Math.hypot(vx, vz) > 0.14) {
            this.aimingTeleportYaw = Math.atan2(-vx, -vz);
          } else {
            this.aimingTeleportYaw = undefined;
          }
          this.teleportVisual.showReticle(
            this.aimingTeleportPoint.x,
            this.aimingTeleportPoint.y,
            this.aimingTeleportPoint.z,
            true,
            performance.now() / 1000,
            this.aimingTeleportYaw,
          );
        }
        return;
      }

      if (this.draggingItemUid && this.pointerMoved) {
        this.dragItem(this.draggingItemUid);
        return;
      }

      if (this.looking && (this.cameraMode === 'walk' || this.cameraMode === 'fly')) {
        this.glideTargetYaw = null;
        this.glideTargetPitch = null;
        const sensitivity = 0.0042 * this.engine.settings.data.lookSensitivity;
        this.yaw -= e.movementX * sensitivity;
        this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sensitivity, -1.42, 1.42);
        this.syncFpsCamera();
        return;
      }
    }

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

  private snapCoord(v: number): number {
    return this.snapToGrid ? Math.round(v * 10) / 10 : v;
  }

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
          this.snapCoord(this.hitPoint.x + this.dragOffset.x),
          this.snapCoord(this.hitPoint.z + this.dragOffset.z),
          0.35,
        );
        this.store.updateItem(uid, { position: [cx, room.height, cz] }, false);
      }
      return;
    }

    if (this.raycaster.ray.intersectPlane(this.dragPlane, this.hitPoint)) {
      const [cx, cz] = this.engine.clampInsideRoom(
        this.snapCoord(this.hitPoint.x + this.dragOffset.x),
        this.snapCoord(this.hitPoint.z + this.dragOffset.z),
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
    const teleportPt = this.aimingTeleportPoint;
    const teleportYaw = this.aimingTeleportYaw;

    this.pointerDown = false;
    this.looking = false;
    this.draggingItemUid = null;
    this.dragCheckpointTaken = false;
    this.aimingTeleportPoint = null;
    this.aimingTeleportYaw = undefined;
    this.orbit.enabled = this.cameraMode === 'orbit';
    this.dom.style.cursor = this.tool === 'teleport' ? 'crosshair' : 'default';

    if (this.engine.renderer.xr.isPresenting) return;

    if (teleportPt) {
      this.teleportTo(teleportPt.x, teleportPt.z, teleportYaw);
      if (this.tool !== 'teleport') this.teleportVisual.hide();
      return;
    }

    if (wasMoved || wasDragging || e.target !== this.dom) return;

    this.updateNDC(e);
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
    if (this.engine.renderer.xr.isPresenting || this.cameraMode === 'orbit') return;
    const step = -Math.sign(e.deltaY) * 0.4;
    this.glideTargetPos = null;
    if (this.cameraMode === 'fly') {
      const dir = new THREE.Vector3();
      this.engine.camera.getWorldDirection(dir);
      this.camPos.addScaledVector(dir, step);
      this.camPos.y = THREE.MathUtils.clamp(this.camPos.y, 0.2, 16);
    } else {
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const [cx, cz] = this.engine.clampInsideRoom(this.camPos.x + forward.x * step, this.camPos.z + forward.z * step, 0.35);
      this.camPos.set(cx, this.eyeHeight, cz);
    }
    this.syncFpsCamera();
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
      const next: CameraMode = this.cameraMode === 'walk' ? 'fly' : this.cameraMode === 'fly' ? 'orbit' : 'walk';
      this.setCameraMode(next);
      return;
    }
    if (code === 'Digit1') {
      this.applyViewPreset('eye');
      return;
    }
    if (code === 'Digit2') {
      this.applyViewPreset('corner');
      return;
    }
    if (code === 'Digit3') {
      this.applyViewPreset('window');
      return;
    }
    if (code === 'Digit4') {
      this.applyViewPreset('top');
      return;
    }
    if (code === 'Digit5') {
      this.applyViewPreset('terrace');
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
    } else if (code === 'KeyQ' && this.cameraMode !== 'fly') {
      this.store.updateItem(sel.uid, { rotationY: sel.rotationY + Math.PI / 12 });
    } else if (code === 'KeyE' && this.cameraMode !== 'fly') {
      this.store.updateItem(sel.uid, { rotationY: sel.rotationY - Math.PI / 12 });
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
  }

  private update(dt: number, now: number): void {
    if (this.engine.renderer.xr.isPresenting) return;

    if (this.cameraMode === 'orbit') {
      this.orbit.update();
      return;
    }

    // Smooth teleport / camera preset glide
    if (this.glideTargetPos) {
      const alpha = 1 - Math.exp(-dt * 9.5);
      this.camPos.lerp(this.glideTargetPos, alpha);
      if (this.glideTargetYaw !== null) {
        this.yaw = this.lerpAngle(this.yaw, this.glideTargetYaw, alpha);
      }
      if (this.glideTargetPitch !== null) {
        this.pitch = THREE.MathUtils.lerp(this.pitch, this.glideTargetPitch, alpha);
      }
      const posDone = this.camPos.distanceTo(this.glideTargetPos) < 0.015;
      const yawDone = this.glideTargetYaw === null || Math.abs(this.lerpAngle(this.yaw, this.glideTargetYaw, 1) - this.yaw) < 0.01;
      if (posDone && yawDone) {
        this.camPos.copy(this.glideTargetPos);
        if (this.glideTargetYaw !== null) this.yaw = this.glideTargetYaw;
        if (this.glideTargetPitch !== null) this.pitch = this.glideTargetPitch;
        this.glideTargetPos = null;
        this.glideTargetYaw = null;
        this.glideTargetPitch = null;
      }
      this.syncFpsCamera();
    }

    // WASD / Arrow movement + vertical flight / crouch
    const forward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const strafe =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const vertical =
      (this.keys.has('Space') || (this.cameraMode === 'fly' && this.keys.has('KeyE')) ? 1 : 0) -
      (this.keys.has('KeyC') || (this.cameraMode === 'fly' && this.keys.has('KeyQ')) ? 1 : 0);

    if (forward !== 0 || strafe !== 0 || vertical !== 0) {
      this.glideTargetPos = null;
      this.glideTargetYaw = null;
      this.glideTargetPitch = null;

      const speedMul = this.engine.settings.data.walkSpeed;
      if (this.cameraMode === 'fly') {
        const speed = 3.4 * speedMul;
        const lookDir = new THREE.Vector3();
        this.engine.camera.getWorldDirection(lookDir);
        const rightVec = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
        const move = new THREE.Vector3();
        move.addScaledVector(lookDir, forward);
        move.addScaledVector(rightVec, strafe);
        move.y += vertical;
        if (move.lengthSq() > 0.0001) {
          move.normalize().multiplyScalar(speed * dt);
          this.camPos.add(move);
          this.camPos.y = THREE.MathUtils.clamp(this.camPos.y, 0.2, 16);
          this.syncFpsCamera();
        }
      } else {
        const speed = 2.7 * speedMul;
        const fwdX = -Math.sin(this.yaw);
        const fwdZ = -Math.cos(this.yaw);
        const rightX = Math.cos(this.yaw);
        const rightZ = -Math.sin(this.yaw);
        let vx = fwdX * forward + rightX * strafe;
        let vz = fwdZ * forward + rightZ * strafe;
        const len = Math.hypot(vx, vz) || 1;
        vx = (vx / len) * speed * dt;
        vz = (vz / len) * speed * dt;
        if (vertical !== 0) {
          this.eyeHeight = THREE.MathUtils.clamp(this.eyeHeight + vertical * 1.1 * dt, 0.75, 2.5);
        }
        const [cx, cz] = this.engine.clampInsideRoom(this.camPos.x + vx, this.camPos.z + vz, 0.35);
        this.camPos.set(cx, this.eyeHeight, cz);
        this.syncFpsCamera();
      }
    }

    if (this.teleportVisual.reticle.visible) {
      const p = this.teleportVisual.reticle.position;
      this.teleportVisual.showReticle(p.x, p.y, p.z, true, now / 1000, this.aimingTeleportYaw);
    }
  }
}
