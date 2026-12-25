import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import type { StudioEngine } from '../engine/StudioEngine';
import type { Store } from '../state/Store';
import type { SettingsStore } from '../state/Settings';
import { getProduct } from '../data/catalog';
import { TeleportVisual } from './TeleportVisual';
import { VRPanel } from '../ui/VRPanel';

/**
 * Full WebXR VR controller & locomotion system (Meta Quest, Pico, PC VR).
 *
 * Controls inside VR:
 *  - Left thumbstick: smooth walking & strafing relative to headset direction
 *  - Right thumbstick forward (or Left Squeeze): parabolic teleport arc; release to teleport
 *  - Right thumbstick left / right: 30° comfort snap-turn
 *  - Trigger (either hand):
 *      * Point at 3D VRPanel to click UI controls
 *      * Point at furniture to select & grab-drag smoothly across floor/surfaces/walls
 *      * Point at any wall to select it for colour/finish editing
 *  - B / Y / Menu button (or Right Squeeze): toggle the floating 3D VRPanel in front of you
 */

interface ControllerSlot {
  index: number;
  ray: THREE.XRTargetRaySpace;
  grip: THREE.XRGripSpace;
  laser: THREE.Line;
  laserMat: THREE.LineBasicMaterial;
  source: XRInputSource | null;
  selecting: boolean;
  squeezing: boolean;
  grabbedUid: string | null;
  grabPlane: THREE.Plane;
  grabOffset: THREE.Vector3;
}

export class VRControls {
  readonly panel: VRPanel;
  readonly teleportVisual = new TeleportVisual();

  private readonly controllers: ControllerSlot[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly tempMatrix = new THREE.Matrix4();
  private readonly rayOrigin = new THREE.Vector3();
  private readonly rayDir = new THREE.Vector3();
  private readonly hitPoint = new THREE.Vector3();

  private teleportActive = false;
  private teleportCandidate: THREE.Vector3 | null = null;
  private snapTurnReady = true;
  private menuButtonHeld = false;

  constructor(private readonly engine: StudioEngine, private readonly store: Store, settings: SettingsStore) {
    this.panel = new VRPanel(store, settings);
    this.engine.scene.add(this.panel.root);
    this.engine.scene.add(this.teleportVisual.root);

    this.panel.onSpawn((product) => {
      const camPos = new THREE.Vector3();
      const camDir = new THREE.Vector3();
      this.engine.camera.getWorldPosition(camPos);
      this.engine.camera.getWorldDirection(camDir);
      camDir.y = 0;
      if (camDir.lengthSq() < 0.001) camDir.set(0, 0, -1);
      camDir.normalize();

      const room = this.store.design.room;
      const [cx, cz] = this.engine.clampInsideRoom(camPos.x + camDir.x * 1.7, camPos.z + camDir.z * 1.7, 0.55);
      if (product.placement === 'ceiling') {
        this.store.addProduct(product, [cx, room.height, cz], 0);
      } else if (product.placement === 'wall') {
        const snapped = this.engine.products.snapToNearestWall(new THREE.Vector3(cx, 1.55, cz), room, 1.55);
        this.store.addProduct(product, snapped.position, snapped.rotationY);
      } else if (product.placement === 'surface') {
        const y = this.engine.products.findSupportHeight(cx, cz);
        this.store.addProduct(product, [cx, y, cz], 0);
      } else {
        this.store.addProduct(product, [cx, 0, cz], Math.atan2(-camDir.x, -camDir.z));
      }
    });

    const modelFactory = new XRControllerModelFactory();

    for (let i = 0; i < 2; i++) {
      const ray = this.engine.renderer.xr.getController(i);
      const grip = this.engine.renderer.xr.getControllerGrip(i);

      // Visual laser beam
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, -4.5),
      ]);
      const laserMat = new THREE.LineBasicMaterial({
        color: '#f2ece1',
        transparent: true,
        opacity: 0.72,
      });
      const laser = new THREE.Line(geo, laserMat);
      laser.name = `laser-${i}`;
      ray.add(laser);

      // Attach official XR controller model with subtle glowing pointer tip
      grip.add(modelFactory.createControllerModel(grip));
      const tip = new THREE.Mesh(
        new THREE.SphereGeometry(0.009, 10, 8),
        new THREE.MeshBasicMaterial({ color: '#e3a857' }),
      );
      ray.add(tip);

      this.engine.cameraRig.add(ray);
      this.engine.cameraRig.add(grip);

      const slot: ControllerSlot = {
        index: i,
        ray,
        grip,
        laser,
        laserMat,
        source: null,
        selecting: false,
        squeezing: false,
        grabbedUid: null,
        grabPlane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
        grabOffset: new THREE.Vector3(),
      };
      this.controllers.push(slot);

      ray.addEventListener('connected', (ev: { data?: XRInputSource }) => {
        slot.source = ev.data ?? null;
        laser.visible = true;
      });
      ray.addEventListener('disconnected', () => {
        slot.source = null;
        slot.selecting = false;
        slot.squeezing = false;
        slot.grabbedUid = null;
        laser.visible = false;
      });
      ray.addEventListener('selectstart', () => this.onSelectStart(slot));
      ray.addEventListener('selectend', () => this.onSelectEnd(slot));
      ray.addEventListener('squeezestart', () => this.onSqueezeStart(slot));
      ray.addEventListener('squeezeend', () => this.onSqueezeEnd(slot));
    }

    this.engine.renderer.xr.addEventListener('sessionstart', () => {
      // Position the VR rig cleanly inside the room at floor level
      const room = this.store.design.room;
      const [rx, rz] = this.engine.clampInsideRoom(-room.width * 0.2, room.depth * 0.34, 0.55);
      this.engine.cameraRig.position.set(rx, 0, rz);
      this.engine.cameraRig.rotation.set(0, 0, 0);
      this.engine.camera.position.set(0, 0, 0);
      this.engine.camera.rotation.set(0, 0, 0);
      // Open the floating menu briefly on entry after headset pose settles
      window.setTimeout(() => {
        if (this.engine.renderer.xr.isPresenting) {
          this.panel.placeInFrontOf(this.engine.camera);
        }
      }, 650);
    });

    this.engine.renderer.xr.addEventListener('sessionend', () => {
      this.panel.root.visible = false;
      this.teleportVisual.hide();
      this.teleportActive = false;
      this.teleportCandidate = null;
    });

    this.engine.onFrame((dt, now) => this.update(dt, now));
  }

  private getSlotRay(slot: ControllerSlot): void {
    this.tempMatrix.identity().extractRotation(slot.ray.matrixWorld);
    this.rayOrigin.setFromMatrixPosition(slot.ray.matrixWorld);
    this.rayDir.set(0, 0, -1).applyMatrix4(this.tempMatrix).normalize();
    this.raycaster.set(this.rayOrigin, this.rayDir);
    this.raycaster.near = 0.02;
    this.raycaster.far = 15;
  }

  private onSelectStart(slot: ControllerSlot): void {
    slot.selecting = true;
    this.getSlotRay(slot);

    // 1. Check in-VR 3D panel first
    if (this.panel.root.visible) {
      const uiHits = this.raycaster.intersectObject(this.panel.screenMesh, false);
      if (uiHits.length > 0 && uiHits[0].uv) {
        this.panel.clickUV(uiHits[0].uv);
        return;
      }
    }

    // 2. Check furniture items
    const itemHits = this.raycaster.intersectObjects(this.engine.products.getPickables(), true);
    if (itemHits.length > 0) {
      const uid = itemHits[0].object.userData.uid as string | undefined;
      const item = uid ? this.store.getItem(uid) : undefined;
      const prod = item ? getProduct(item.productId) : undefined;
      if (uid && item && prod) {
        this.store.setSelection({ kind: 'item', uid });
        this.store.checkpoint();
        slot.grabbedUid = uid;
        if (prod.placement === 'ceiling') {
          slot.grabPlane.set(new THREE.Vector3(0, 1, 0), -this.store.design.room.height);
        } else {
          slot.grabPlane.set(new THREE.Vector3(0, 1, 0), -item.position[1]);
        }
        if (this.raycaster.ray.intersectPlane(slot.grabPlane, this.hitPoint)) {
          slot.grabOffset.set(item.position[0] - this.hitPoint.x, 0, item.position[2] - this.hitPoint.z);
        } else {
          slot.grabOffset.set(0, 0, 0);
        }
        return;
      }
    }

    // 3. Check walls
    const wallHits = this.raycaster.intersectObjects(this.engine.room.wallMeshes, false);
    if (wallHits.length > 0) {
      const idx = wallHits[0].object.userData.wallIndex as number | undefined;
      if (typeof idx === 'number') {
        this.store.setSelection({ kind: 'wall', index: idx });
      }
    }
  }

  private onSelectEnd(slot: ControllerSlot): void {
    slot.selecting = false;
    slot.grabbedUid = null;
  }

  private onSqueezeStart(slot: ControllerSlot): void {
    slot.squeezing = true;
    const handed = slot.source?.handedness;
    if (handed === 'right') {
      // Right grip toggles the floating architectural control tablet
      this.panel.toggle(this.engine.camera);
    }
  }

  private onSqueezeEnd(slot: ControllerSlot): void {
    slot.squeezing = false;
  }

  private findHand(handedness: 'left' | 'right'): ControllerSlot | undefined {
    return this.controllers.find((c) => c.source?.handedness === handedness);
  }

  private executeTeleport(dest: THREE.Vector3): void {
    const [tx, tz] = this.engine.clampWalkable(dest.x, dest.z, 0.35);
    this.engine.teleportWithBlink(() => {
      const xrCam = this.engine.renderer.xr.getCamera();
      const headWorld = new THREE.Vector3();
      xrCam.getWorldPosition(headWorld);
      const dx = tx - headWorld.x;
      const dz = tz - headWorld.z;
      this.engine.cameraRig.position.x += dx;
      this.engine.cameraRig.position.z += dz;
    });
  }

  private snapTurn(angleRad: number): void {
    // Rotate the rig around the user's current head position so turning feels natural
    const xrCam = this.engine.renderer.xr.getCamera();
    const headBefore = new THREE.Vector3();
    xrCam.getWorldPosition(headBefore);

    this.engine.cameraRig.rotation.y += angleRad;
    this.engine.cameraRig.updateMatrixWorld(true);

    const headAfter = new THREE.Vector3();
    xrCam.getWorldPosition(headAfter);
    this.engine.cameraRig.position.x += headBefore.x - headAfter.x;
    this.engine.cameraRig.position.z += headBefore.z - headAfter.z;
  }

  private update(dt: number, now: number): void {
    if (!this.engine.renderer.xr.isPresenting) return;

    const timeSec = now / 1000;
    const left = this.findHand('left') ?? this.controllers[0];
    const right = this.findHand('right') ?? this.controllers[1];

    // 1. Check B/Y menu button on either controller to toggle VRPanel
    let menuPressed = false;
    for (const slot of this.controllers) {
      const btns = slot.source?.gamepad?.buttons;
      if (btns && ((btns[4] && btns[4].pressed) || (btns[5] && btns[5].pressed))) {
        menuPressed = true;
      }
    }
    if (menuPressed && !this.menuButtonHeld) {
      this.panel.toggle(this.engine.camera);
    }
    this.menuButtonHeld = menuPressed;

    // 2. Smooth walking with Left thumbstick (axes 2,3 on Quest/OpenXR; fallback 0,1)
    const leftAxes = left?.source?.gamepad?.axes;
    if (leftAxes && leftAxes.length >= 2) {
      const sx = Math.abs(leftAxes[2] ?? leftAxes[0] ?? 0) > 0.16 ? (leftAxes[2] ?? leftAxes[0] ?? 0) : 0;
      const sy = Math.abs(leftAxes[3] ?? leftAxes[1] ?? 0) > 0.16 ? (leftAxes[3] ?? leftAxes[1] ?? 0) : 0;
      if (sx !== 0 || sy !== 0) {
        const xrCam = this.engine.renderer.xr.getCamera();
        const fwd = new THREE.Vector3();
        xrCam.getWorldDirection(fwd);
        fwd.y = 0;
        if (fwd.lengthSq() > 0.0001) fwd.normalize();
        const rightVec = new THREE.Vector3(-fwd.z, 0, fwd.x);
        const speed = 2.2 * this.engine.settings.data.walkSpeed;
        const moveX = (rightVec.x * sx - fwd.x * sy) * speed * dt;
        const moveZ = (rightVec.z * sx - fwd.z * sy) * speed * dt;

        const head = new THREE.Vector3();
        xrCam.getWorldPosition(head);
        const [clampedX, clampedZ] = this.engine.clampWalkable(head.x + moveX, head.z + moveZ, 0.35);
        this.engine.cameraRig.position.x += clampedX - head.x;
        this.engine.cameraRig.position.z += clampedZ - head.z;
      }
    }

    // 3. Right thumbstick: snap-turn or smooth-turn (L/R) OR parabolic teleport aim (push forward)
    const rightAxes = right?.source?.gamepad?.axes;
    const rx = rightAxes ? (rightAxes[2] ?? rightAxes[0] ?? 0) : 0;
    const ry = rightAxes ? (rightAxes[3] ?? rightAxes[1] ?? 0) : 0;

    const grabbedSlot = this.controllers.find((c) => c.grabbedUid !== null);
    if (grabbedSlot && grabbedSlot.grabbedUid && Math.abs(rx) > 0.2) {
      const item = this.store.getItem(grabbedSlot.grabbedUid);
      if (item) {
        this.store.updateItem(item.uid, { rotationY: item.rotationY - rx * dt * 2.1 }, false);
      }
    } else {
      const snapDeg = this.engine.settings.data.vrSnapAngle;
      if (snapDeg === 0) {
        if (Math.abs(rx) > 0.2) this.snapTurn(-rx * dt * 1.9);
      } else if (Math.abs(rx) > 0.65 && this.snapTurnReady) {
        const rad = THREE.MathUtils.degToRad(snapDeg);
        this.snapTurn(rx > 0 ? -rad : rad);
        this.snapTurnReady = false;
      } else if (Math.abs(rx) < 0.25) {
        this.snapTurnReady = true;
      }
    }

    const aimingTeleport = !grabbedSlot && (ry < -0.55 || Boolean(left?.squeezing));
    const aimSlot = left?.squeezing ? left : right;
    if (aimingTeleport && aimSlot) {
      this.teleportActive = true;
      this.getSlotRay(aimSlot);
      this.teleportCandidate = this.teleportVisual.traceParabolicArc(
        this.rayOrigin,
        this.rayDir,
        this.engine.getTeleportTargets(),
        this.raycaster,
        timeSec,
      );
    } else if (this.teleportActive) {
      this.teleportActive = false;
      if (this.teleportCandidate) {
        this.executeTeleport(this.teleportCandidate);
      }
      this.teleportCandidate = null;
      this.teleportVisual.hide();
    }

    // 4. Update grabbed item dragging & laser hover visuals
    let panelHovered = false;
    for (const slot of this.controllers) {
      if (!slot.source) continue;
      this.getSlotRay(slot);

      if (slot.grabbedUid) {
        this.updateGrabbedItem(slot);
        slot.laserMat.color.set('#e3a857');
        continue;
      }

      if (this.panel.root.visible) {
        const uiHits = this.raycaster.intersectObject(this.panel.screenMesh, false);
        if (uiHits.length > 0 && uiHits[0].uv) {
          this.panel.hoverUV(uiHits[0].uv);
          panelHovered = true;
          slot.laserMat.color.set('#e3a857');
          continue;
        }
      }

      const itemHits = this.raycaster.intersectObjects(this.engine.products.getPickables(), true);
      slot.laserMat.color.set(itemHits.length > 0 ? '#e3a857' : '#f2ece1');
    }
    if (!panelHovered && this.panel.root.visible) {
      this.panel.hoverUV(null);
    }
  }

  private updateGrabbedItem(slot: ControllerSlot): void {
    const uid = slot.grabbedUid;
    if (!uid) return;
    const item = this.store.getItem(uid);
    const prod = item ? getProduct(item.productId) : undefined;
    if (!item || !prod) return;

    const room = this.store.design.room;

    if (prod.placement === 'wall') {
      const wallHits = this.raycaster.intersectObjects(this.engine.room.wallMeshes, false);
      if (wallHits.length > 0) {
        const snapped = this.engine.products.snapToNearestWall(wallHits[0].point, room, item.position[1]);
        this.store.updateItem(uid, { position: snapped.position, rotationY: snapped.rotationY }, false);
      }
      return;
    }

    if (prod.placement === 'ceiling') {
      if (this.raycaster.ray.intersectPlane(slot.grabPlane, this.hitPoint)) {
        const [cx, cz] = this.engine.clampInsideRoom(
          this.hitPoint.x + slot.grabOffset.x,
          this.hitPoint.z + slot.grabOffset.z,
          0.35,
        );
        this.store.updateItem(uid, { position: [cx, room.height, cz] }, false);
      }
      return;
    }

    if (this.raycaster.ray.intersectPlane(slot.grabPlane, this.hitPoint)) {
      const [cx, cz] = this.engine.clampInsideRoom(
        this.hitPoint.x + slot.grabOffset.x,
        this.hitPoint.z + slot.grabOffset.z,
        0.22,
      );
      const y = prod.placement === 'surface' ? this.engine.products.findSupportHeight(cx, cz, uid) : 0;
      this.store.updateItem(uid, { position: [cx, y, cz] }, false);
    }
  }
}
