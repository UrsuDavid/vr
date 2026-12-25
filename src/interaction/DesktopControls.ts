import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { StudioEngine } from '../engine/StudioEngine';
import type { Store } from '../state/Store';
import { getProduct } from '../data/catalog';
import { TeleportVisual } from './TeleportVisual';

/**
 * AAA-grade movement, camera, teleportation, drag-placement & 3D Tape Measure controller:
 *  - Smooth velocity inertia (exponential acceleration & damping) in Walk & Fly modes
 *  - Shift to Sprint, gentle natural head-bob (disabled in Reduced Motion)
 *  - Seamless indoor-to-terrace-to-garden walking and teleportation
 *  - Three camera modes: 'walk' (eye-level), 'fly' (6-DOF free drone), 'orbit' (cutaway)
 *  - Three tools: 'select' (pick/drag), 'teleport' (click or drag-to-aim), 'measure' (2-point 3D tape measure)
 *  - Bulletproof bug prevention: clears stuck keys on window blur, clamps grazing drag rays,
 *    and supports both left- and right-mouse drag look cleanly.
 */

export type CameraMode = 'walk' | 'fly' | 'orbit';
export type InteractionTool = 'select' | 'teleport' | 'measure';
export type ViewPresetId = 'eye' | 'corner' | 'window' | 'top' | 'terrace';

export interface MeasureState {
  start: THREE.Vector3 | null;
  end: THREE.Vector3 | null;
  distanceMeters: number;
}

export class DesktopControls {
  cameraMode: CameraMode = 'walk';
  tool: InteractionTool = 'select';
  eyeHeight = 1.68;
  snapToGrid = false;
  immersiveFps = false;

  readonly teleportVisual = new TeleportVisual();
  readonly measureGroup = new THREE.Group();
  readonly measureState: MeasureState = { start: null, end: null, distanceMeters: 0 };

  private readonly orbit: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly keys = new Set<string>();
  private readonly dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly dragOffset = new THREE.Vector3();
  private readonly hitPoint = new THREE.Vector3();

  // Smooth inertial motion state
  private yaw = -0.58;
  private pitch = -0.14;
  private readonly camPos = new THREE.Vector3(-1.45, 1.62, 2.05);
  private readonly velocity = new THREE.Vector3();
  private walkBobPhase = 0;

  private glideTargetPos: THREE.Vector3 | null = null;
  private glideTargetYaw: number | null = null;
  private glideTargetPitch: number | null = null;

  // Pointer & drag state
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

  // Tape measure 3D visuals
  private readonly measureLine: THREE.Line;
  private readonly measureDotA: THREE.Mesh;
  private readonly measureDotB: THREE.Mesh;

  private readonly listeners = new Set<() => void>();
  private readonly dom: HTMLElement;

  constructor(private readonly engine: StudioEngine, private readonly store: Store) {
    this.dom = engine.renderer.domElement;
    this.engine.scene.add(this.teleportVisual.root);

    // 3D Tape Measure visualizers
    this.measureGroup.name = 'MeasureTool';
    const dotGeo = new THREE.SphereGeometry(0.032, 16, 12);
    const dotMat = new THREE.MeshBasicMaterial({ color: '#eab46d', depthTest: false });
    this.measureDotA = new THREE.Mesh(dotGeo, dotMat);
    this.measureDotB = new THREE.Mesh(dotGeo, dotMat);
    this.measureDotA.renderOrder = 20;
    this.measureDotB.renderOrder = 20;
    this.measureDotA.visible = false;
    this.measureDotB.visible = false;
    this.measureDotA.raycast = () => {};
    this.measureDotB.raycast = () => {};

    const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const lineMat = new THREE.LineBasicMaterial({ color: '#eab46d', depthTest: false });
    this.measureLine = new THREE.Line(lineGeo, lineMat);
    this.measureLine.renderOrder = 19;
    this.measureLine.visible = false;
    this.measureLine.raycast = () => {};

    this.measureGroup.add(this.measureLine, this.measureDotA, this.measureDotB);
    this.engine.scene.add(this.measureGroup);

    this.orbit = new OrbitControls(this.engine.camera, this.dom);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.maxPolarAngle = Math.PI * 0.498;
    this.orbit.minDistance = 0.8;
    this.orbit.maxDistance = 24;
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
    if (mode !== 'walk' && this.immersiveFps) {
      this.exitFirstPersonVR();
    }
    this.applyCameraMode(mode, false);
    this.notify();
  }

  /**
   * Enter true First-Person Immersive VR Preview:
   *  - Standing 1.68 m eye-level camera inside the room
   *  - Requests Pointer Lock for natural 360° head-turn mouse-look (with graceful fallback)
   *  - Optional real-time Stereoscopic VR Goggles side-by-side rendering
   */
  enterFirstPersonVR(stereo = false): void {
    this.immersiveFps = true;
    this.eyeHeight = 1.68;
    if (this.cameraMode !== 'walk') {
      this.applyCameraMode('walk', false);
    } else {
      this.camPos.y = this.eyeHeight;
      this.syncFpsCamera();
    }
    this.setTool('select');
    this.engine.setStereoPreview(stereo);
    try {
      this.dom.requestPointerLock?.();
    } catch {
      // Fallback: drag-look works if browser blocks pointer lock
    }
    this.notify();
  }

  exitFirstPersonVR(): void {
    if (!this.immersiveFps && !this.engine.stereoPreview) return;
    this.immersiveFps = false;
    this.engine.setStereoPreview(false);
    if (document.pointerLockElement === this.dom) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore
      }
    }
    this.notify();
  }

  toggleStereoPreview(): void {
    this.engine.setStereoPreview(!this.engine.stereoPreview);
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
    if (tool !== 'measure') {
      this.clearMeasure();
    }
    this.dom.style.cursor = tool === 'select' ? 'default' : 'crosshair';
    this.notify();
  }

  clearMeasure(): void {
    this.measureState.start = null;
    this.measureState.end = null;
    this.measureState.distanceMeters = 0;
    this.measureDotA.visible = false;
    this.measureDotB.visible = false;
    this.measureLine.visible = false;
    this.notify();
  }

  private updateMeasureVisuals(): void {
    const { start, end } = this.measureState;
    if (!start) {
      this.measureDotA.visible = false;
      this.measureDotB.visible = false;
      this.measureLine.visible = false;
      return;
    }
    this.measureDotA.visible = true;
    this.measureDotA.position.copy(start);
    if (end) {
      this.measureDotB.visible = true;
      this.measureDotB.position.copy(end);
      const pos = this.measureLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      pos.setXYZ(0, start.x, start.y, start.z);
      pos.setXYZ(1, end.x, end.y, end.z);
      pos.needsUpdate = true;
      this.measureLine.visible = true;
      this.measureState.distanceMeters = start.distanceTo(end);
    } else {
      this.measureDotB.visible = false;
      this.measureLine.visible = false;
      this.measureState.distanceMeters = 0;
    }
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
    this.velocity.set(0, 0, 0);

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
      this.cameraMode = 'walk';
      this.orbit.enabled = false;
      const from = new THREE.Vector3(hw + 2.6, this.eyeHeight, hd * 0.25);
      const look = new THREE.Vector3(-0.6, 1.2, -0.3);
      this.glideToPose(from, look);
      this.notify();
      return;
    }

    this.cameraMode = 'walk';
    this.orbit.enabled = false;
    let from: THREE.Vector3;
    let look: THREE.Vector3;

    if (preset === 'corner') {
      from = new THREE.Vector3(-hw + 0.55, this.eyeHeight, hd - 0.55);
      look = new THREE.Vector3(hw * 0.25, 1.15, -hd * 0.35);
    } else if (preset === 'window') {
      from = new THREE.Vector3(-hw * 0.35, this.eyeHeight, 0.35);
      look = new THREE.Vector3(hw + 3.5, 1.28, -0.2);
    } else {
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
    this.velocity.set(0, 0, 0);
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
    this.velocity.set(0, 0, 0);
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
          const [cx, cz] = this.engine.clampWalkable(curPos.x, curPos.z, 0.4);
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

  private syncFpsCamera(bobOffset = 0): void {
    this.engine.cameraRig.position.set(0, 0, 0);
    this.engine.cameraRig.rotation.set(0, 0, 0);
    this.engine.camera.position.set(this.camPos.x, this.camPos.y + bobOffset, this.camPos.z);
    this.engine.camera.rotation.order = 'YXZ';
    this.engine.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  /** Smoothly teleport the viewer to any indoor, terrace, or garden point (x, z). */
  teleportTo(x: number, z: number, facingYaw?: number): void {
    const [cx, cz] = this.engine.clampWalkable(x, z, 0.35);
    this.velocity.set(0, 0, 0);

    if (this.cameraMode === 'orbit') {
      const curPos = this.engine.camera.position.clone();
      this.camPos.copy(curPos);
      const dir = new THREE.Vector3();
      this.engine.camera.getWorldDirection(dir);
      this.yaw = Math.atan2(-dir.x, -dir.z);
      this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -0.85, 0.85));

      this.cameraMode = 'walk';
      this.orbit.enabled = false;
      const targetYaw =
        facingYaw !== undefined
          ? facingYaw
          : Math.atan2(cx * 0.6, cz * 0.6);

      if (this.engine.settings.data.reducedMotion) {
        this.camPos.set(cx, this.eyeHeight, cz);
        this.yaw = targetYaw;
        this.pitch = -0.06;
        this.syncFpsCamera();
      } else {
        this.glideTargetPos = new THREE.Vector3(cx, this.eyeHeight, cz);
        this.glideTargetYaw = targetYaw;
        this.glideTargetPitch = -0.06;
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

  getSpawnPoint(placement: 'floor' | 'wall' | 'ceiling' | 'surface', outdoor = false): {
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

    if (outdoor) {
      // Place outdoor furniture cleanly on the cedar terrace if camera is indoors, or in front of camera if outside
      const target = camPos.x > room.width / 2 ? camPos.clone().addScaledVector(camDir, 2.2) : new THREE.Vector3(room.width / 2 + 2.0, 0, 0);
      const [cx, cz] = this.engine.clampWalkable(target.x, target.z, 0.5);
      return { position: [cx, 0, cz], rotationY: Math.atan2(-camDir.x, -camDir.z) };
    }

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

  private raycastAnySurface(): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc, this.engine.camera);
    const targets: THREE.Object3D[] = [
      ...this.engine.products.getPickables(),
      ...this.engine.room.wallMeshes,
      ...this.engine.getTeleportTargets(),
    ];
    const hits = this.raycaster.intersectObjects(targets, true);
    return hits.length > 0 ? hits[0].point.clone() : null;
  }

  private raycastFloorPlane(y = 0): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc, this.engine.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, out) ? out : null;
  }

  private findOwningUid(obj: THREE.Object3D | null): string | undefined {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (typeof cur.userData?.uid === 'string' && cur.userData.uid.length > 0) {
        return cur.userData.uid;
      }
      cur = cur.parent;
    }
    return undefined;
  }

  private raycastSelectable(fromCenter = false):
    | { kind: 'item'; uid: string; point: THREE.Vector3 }
    | { kind: 'wall'; index: number; point: THREE.Vector3 }
    | null {
    if (fromCenter) {
      this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.engine.camera);
    } else {
      this.raycaster.setFromCamera(this.ndc, this.engine.camera);
    }
    const itemHits = this.raycaster.intersectObjects(this.engine.products.getPickables(), true);
    for (const hit of itemHits) {
      if (!hit.object.visible) continue;
      const uid = this.findOwningUid(hit.object);
      if (uid) return { kind: 'item', uid, point: hit.point.clone() };
    }
    const wallHits = this.raycaster.intersectObjects(this.engine.room.wallMeshes, false);
    for (const hit of wallHits) {
      if (!hit.object.visible) continue;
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
    this.dom.addEventListener('contextmenu', (e) => {
      if (this.cameraMode !== 'orbit') e.preventDefault();
    });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    // Bug fix: clear pressed keys if browser tab loses focus so movement never gets stuck
    window.addEventListener('blur', this.onWindowBlur);
  }

  private onWindowBlur = (): void => {
    this.keys.clear();
    this.pointerDown = false;
    this.looking = false;
    this.draggingItemUid = null;
    this.aimingTeleportPoint = null;
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (this.engine.renderer.xr.isPresenting) return;

    // In First-Person Pointer-Lock mode: Left-click inspects item at center gaze reticle, Right-click teleports
    if (document.pointerLockElement === this.dom) {
      if (e.button === 0) {
        const picked = this.raycastSelectable(true);
        if (picked?.kind === 'item') {
          this.store.setSelection({ kind: 'item', uid: picked.uid });
        } else if (picked?.kind === 'wall') {
          this.store.setSelection({ kind: 'wall', index: picked.index });
        } else {
          this.store.setSelection(null);
        }
      } else if (e.button === 2) {
        this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.engine.camera);
        const hits = this.raycaster.intersectObjects(this.engine.getTeleportTargets(), true);
        if (hits.length > 0) {
          this.teleportTo(hits[0].point.x, hits[0].point.z);
        }
      }
      return;
    }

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

    // Measure tool click
    if (e.button === 0 && this.tool === 'measure') {
      const pt = this.raycastAnySurface();
      if (pt) {
        if (!this.measureState.start || this.measureState.end) {
          this.measureState.start = pt;
          this.measureState.end = null;
        } else {
          this.measureState.end = pt;
        }
        this.updateMeasureVisuals();
        this.notify();
      }
      return;
    }

    // Teleport mode or Shift+click: lock landing spot so user can optionally drag to aim landing direction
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

    // Genuine First-Person VR head-look when Pointer Lock is active (no button hold needed!)
    if (document.pointerLockElement === this.dom) {
      this.glideTargetYaw = null;
      this.glideTargetPitch = null;
      const sensitivity = 0.0026 * this.engine.settings.data.lookSensitivity;
      this.yaw -= e.movementX * sensitivity;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sensitivity, -1.42, 1.42);
      this.syncFpsCamera();
      return;
    }

    this.updateNDC(e);

    if (this.pointerDown) {
      const dx = e.clientX - this.pointerStartX;
      const dy = e.clientY - this.pointerStartY;
      if (Math.hypot(dx, dy) > 4) this.pointerMoved = true;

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
      if (this.tool === 'measure') {
        if (this.measureState.start && !this.measureState.end) {
          const pt = this.raycastAnySurface();
          if (pt) {
            this.measureDotB.visible = true;
            this.measureDotB.position.copy(pt);
            const pos = this.measureLine.geometry.getAttribute('position') as THREE.BufferAttribute;
            pos.setXYZ(0, this.measureState.start.x, this.measureState.start.y, this.measureState.start.z);
            pos.setXYZ(1, pt.x, pt.y, pt.z);
            pos.needsUpdate = true;
            this.measureLine.visible = true;
            this.measureState.distanceMeters = this.measureState.start.distanceTo(pt);
            this.notify();
          }
        }
        this.dom.style.cursor = 'crosshair';
        return;
      }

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
        if (this.hitPoint.distanceTo(this.engine.camera.position) > 28) return;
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
      // Prevent crazy jumps if user looks almost parallel to the floor plane
      if (this.hitPoint.distanceTo(this.engine.camera.position) > 28) return;
      const rawX = this.snapCoord(this.hitPoint.x + this.dragOffset.x);
      const rawZ = this.snapCoord(this.hitPoint.z + this.dragOffset.z);
      const [cx, cz] =
        prod.category === 'Outdoor'
          ? this.engine.clampWalkable(rawX, rawZ, 0.25)
          : this.engine.clampWalkable(rawX, rawZ, 0.22);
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
    this.dom.style.cursor = this.tool === 'select' ? 'default' : 'crosshair';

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
    if (this.engine.renderer.xr.isPresenting || this.tool === 'measure') return;
    this.updateNDC(e);
    const pt = this.raycastFloor();
    if (pt) this.teleportTo(pt.x, pt.z);
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.engine.renderer.xr.isPresenting || this.cameraMode === 'orbit') return;
    const step = -Math.sign(e.deltaY) * 0.42;
    this.glideTargetPos = null;
    if (this.cameraMode === 'fly') {
      const dir = new THREE.Vector3();
      this.engine.camera.getWorldDirection(dir);
      this.camPos.addScaledVector(dir, step);
      this.camPos.y = THREE.MathUtils.clamp(this.camPos.y, 0.2, 20);
    } else {
      const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const [cx, cz] = this.engine.clampWalkable(this.camPos.x + forward.x * step, this.camPos.z + forward.z * step, 0.35);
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
      if (this.immersiveFps) {
        this.exitFirstPersonVR();
        return;
      }
      if (this.tool === 'measure') {
        this.setTool('select');
        return;
      }
      this.store.setSelection(null);
      this.setTool('select');
      return;
    }
    if (code === 'KeyF') {
      if (this.immersiveFps) this.exitFirstPersonVR();
      else this.enterFirstPersonVR(false);
      return;
    }
    if (code === 'KeyG' && this.immersiveFps) {
      this.toggleStereoPreview();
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
      const alpha = 1 - Math.exp(-dt * 10);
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

    // Compute desired velocity with smooth acceleration/deceleration & Shift sprint
    const forward =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const strafe =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const vertical =
      (this.keys.has('Space') || (this.cameraMode === 'fly' && this.keys.has('KeyE')) ? 1 : 0) -
      (this.keys.has('KeyC') || (this.cameraMode === 'fly' && this.keys.has('KeyQ')) ? 1 : 0);
    const sprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1.65 : 1.0;

    const targetVel = new THREE.Vector3();
    const speedMul = this.engine.settings.data.walkSpeed * sprint;

    if (forward !== 0 || strafe !== 0 || vertical !== 0) {
      this.glideTargetPos = null;
      this.glideTargetYaw = null;
      this.glideTargetPitch = null;

      if (this.cameraMode === 'fly') {
        const lookDir = new THREE.Vector3();
        this.engine.camera.getWorldDirection(lookDir);
        const rightVec = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
        targetVel.addScaledVector(lookDir, forward).addScaledVector(rightVec, strafe);
        targetVel.y += vertical;
        if (targetVel.lengthSq() > 0.0001) {
          targetVel.normalize().multiplyScalar(3.6 * speedMul);
        }
      } else {
        const fwdX = -Math.sin(this.yaw);
        const fwdZ = -Math.cos(this.yaw);
        const rightX = Math.cos(this.yaw);
        const rightZ = -Math.sin(this.yaw);
        targetVel.set(fwdX * forward + rightX * strafe, 0, fwdZ * forward + rightZ * strafe);
        if (targetVel.lengthSq() > 0.0001) {
          targetVel.normalize().multiplyScalar(2.8 * speedMul);
        }
        if (vertical !== 0) {
          this.eyeHeight = THREE.MathUtils.clamp(this.eyeHeight + vertical * 1.15 * dt, 0.75, 2.5);
          this.camPos.y = this.eyeHeight;
        }
      }
    }

    // Exponential velocity smoothing (silky start & stop!)
    const accel = targetVel.lengthSq() > 0.001 ? 12 : 14;
    const damp = 1 - Math.exp(-dt * accel);
    this.velocity.lerp(targetVel, damp);

    const speedNow = this.velocity.length();
    if (speedNow > 0.015) {
      if (this.cameraMode === 'fly') {
        this.camPos.addScaledVector(this.velocity, dt);
        this.camPos.y = THREE.MathUtils.clamp(this.camPos.y, 0.2, 22);
        this.syncFpsCamera(0);
      } else {
        const [cx, cz] = this.engine.clampWalkable(
          this.camPos.x + this.velocity.x * dt,
          this.camPos.z + this.velocity.z * dt,
          0.35,
        );
        this.camPos.set(cx, this.eyeHeight, cz);
        let bob = 0;
        if (!this.engine.settings.data.reducedMotion) {
          this.walkBobPhase += dt * (4.2 + speedNow * 1.5);
          bob = Math.sin(this.walkBobPhase) * Math.min(0.018, speedNow * 0.006);
        }
        this.syncFpsCamera(bob);
      }
    } else if (vertical !== 0 && this.cameraMode === 'walk') {
      this.syncFpsCamera(0);
    }

    if (this.teleportVisual.reticle.visible) {
      const p = this.teleportVisual.reticle.position;
      this.teleportVisual.showReticle(p.x, p.y, p.z, true, now / 1000, this.aimingTeleportYaw);
    }
  }
}
