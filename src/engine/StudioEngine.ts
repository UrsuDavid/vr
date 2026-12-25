import * as THREE from 'three';
import type { RoomConfig } from '../types';
import { StudioEnvironment } from './Environment';
import { ArchitecturalRoom } from './Room';
import { ProductManager } from '../products/ProductManager';
import { setTextureAnisotropy } from './Textures';
import type { Store } from '../state/Store';

/**
 * Core WebGL + WebXR rendering engine.
 *
 * Uses AgX tone mapping and PCFShadowMap for photographic indoor colour and
 * smooth sunbeam shadows. Wraps the camera in `cameraRig` so VR teleportation,
 * walking, and snap-turning work seamlessly without fighting XR head tracking.
 */

export class StudioEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Parent rig moved during VR teleportation & locomotion. */
  readonly cameraRig: THREE.Group;
  readonly environment: StudioEnvironment;
  readonly room: ArchitecturalRoom;
  readonly products: ProductManager;

  /** Brief comfort blink overlay when teleporting in VR (or desktop). */
  private readonly blinkMesh: THREE.Mesh;
  private blinkAlpha = 0;
  private blinkDir: 'in' | 'out' | 'idle' = 'idle';
  private pendingTeleport: (() => void) | null = null;

  private readonly frameCallbacks = new Set<(dt: number, now: number) => void>();
  private lastTime = performance.now();

  constructor(container: HTMLElement, private readonly store: Store) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = store.design.room.exposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');

    setTextureAnisotropy(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#dfe6ef');

    this.camera = new THREE.PerspectiveCamera(
      52,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.05,
      5000,
    );

    this.cameraRig = new THREE.Group();
    this.cameraRig.name = 'CameraRig';
    this.cameraRig.add(this.camera);
    this.scene.add(this.cameraRig);

    // Subtle comfort fade sphere attached to the camera for crisp VR teleport transitions
    const blinkMat = new THREE.MeshBasicMaterial({
      color: '#0e0e10',
      transparent: true,
      opacity: 0,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
    });
    this.blinkMesh = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), blinkMat);
    this.blinkMesh.renderOrder = 999;
    this.blinkMesh.visible = false;
    this.blinkMesh.raycast = () => {};
    this.camera.add(this.blinkMesh);

    this.environment = new StudioEnvironment(this.renderer, this.scene);
    this.room = new ArchitecturalRoom();
    this.scene.add(this.room.root);

    this.products = new ProductManager();
    this.scene.add(this.products.root);

    this.syncAll();

    this.store.subscribe((kind) => {
      if (kind === 'all') {
        this.syncAll();
      } else if (kind === 'room') {
        this.syncRoom();
      } else if (kind === 'items') {
        this.syncItems();
      } else if (kind === 'selection') {
        this.products.updateSelectionVisual(this.store.selection);
      }
    });

    window.addEventListener('resize', this.handleResize);
    this.renderer.setAnimationLoop(this.tick);
  }

  private syncRoom(): void {
    this.room.update(this.store.design.room);
    this.environment.update(this.store.design.room, this.products.root);
  }

  private syncItems(): void {
    this.products.sync(this.store.design.items, this.store.selection);
    // Ensure newly placed lamps receive current light state
    this.environment.update(this.store.design.room, this.products.root);
  }

  private syncAll(): void {
    this.room.update(this.store.design.room);
    this.products.sync(this.store.design.items, this.store.selection);
    this.environment.update(this.store.design.room, this.products.root);
  }

  onFrame(cb: (dt: number, now: number) => void): () => void {
    this.frameCallbacks.add(cb);
    return () => this.frameCallbacks.delete(cb);
  }

  /**
   * Perform a comfort-blink teleport (used in VR and Walk teleport mode).
   * Fades smoothly to dark in 90ms, executes the move, then fades back in.
   */
  teleportWithBlink(applyMove: () => void): void {
    if (!this.renderer.xr.isPresenting) {
      applyMove();
      return;
    }
    this.pendingTeleport = applyMove;
    this.blinkDir = 'in';
    this.blinkMesh.visible = true;
  }

  /** Clamp a floor position to stay comfortably inside the current room bounds. */
  clampInsideRoom(x: number, z: number, margin = 0.35, room: RoomConfig = this.store.design.room): [number, number] {
    const hw = Math.max(0.2, room.width / 2 - margin);
    const hd = Math.max(0.2, room.depth / 2 - margin);
    return [THREE.MathUtils.clamp(x, -hw, hw), THREE.MathUtils.clamp(z, -hd, hd)];
  }

  /** All floor + rug meshes valid as teleport destinations. */
  getTeleportTargets(): THREE.Object3D[] {
    return [...this.room.floorMeshes, ...this.products.getWalkableSurfaces()];
  }

  private updateBlink(dt: number): void {
    if (this.blinkDir === 'idle') return;
    const speed = 11; // ~90ms half-blink
    if (this.blinkDir === 'in') {
      this.blinkAlpha = Math.min(1, this.blinkAlpha + dt * speed);
      if (this.blinkAlpha >= 1) {
        this.pendingTeleport?.();
        this.pendingTeleport = null;
        this.blinkDir = 'out';
      }
    } else {
      this.blinkAlpha = Math.max(0, this.blinkAlpha - dt * speed);
      if (this.blinkAlpha <= 0) {
        this.blinkDir = 'idle';
        this.blinkMesh.visible = false;
      }
    }
    (this.blinkMesh.material as THREE.MeshBasicMaterial).opacity = this.blinkAlpha * 0.92;
  }

  private handleResize = (): void => {
    const parent = this.renderer.domElement.parentElement;
    const w = parent?.clientWidth || window.innerWidth;
    const h = parent?.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private readonly tempCamPos = new THREE.Vector3();

  private tick = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    this.updateBlink(dt);
    for (const cb of this.frameCallbacks) cb(dt, now);
    this.camera.getWorldPosition(this.tempCamPos);
    this.room.updateCutaway(this.tempCamPos, this.store.design.room);
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.setAnimationLoop(null);
    this.environment.dispose();
    this.renderer.dispose();
  }
}
