import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { RoomConfig } from '../types';
import { glowMaterials } from '../products/builders';

/**
 * Physical daylight, sky dome, PMREM image-based lighting, interior artificial
 * lighting (Kelvin temperature), and exterior terrace / garden scenery visible
 * through the room's architectural windows.
 */

export function kelvinToColor(kelvin: number, out = new THREE.Color()): THREE.Color {
  // Tanner Helland approximation, clamped to 1800K..10000K.
  const t = Math.min(10000, Math.max(1800, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const c = (v: number) => Math.min(255, Math.max(0, v)) / 255;
  return out.setRGB(c(r), c(g), c(b), THREE.SRGBColorSpace);
}

export class StudioEnvironment {
  readonly root = new THREE.Group();
  readonly sky: Sky;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fillLights: THREE.PointLight[] = [];
  readonly exterior = new THREE.Group();

  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly sunDir = new THREE.Vector3();
  private lastRoomKey = '';

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene) {
    this.root.name = 'StudioEnvironment';
    this.scene.add(this.root);

    // Physical sky dome
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    const u = this.sky.material.uniforms;
    u.rayleigh.value = 1.6;
    u.mieCoefficient.value = 0.0045;
    u.mieDirectionalG.value = 0.82;
    if (u.cloudCoverage) u.cloudCoverage.value = 0.36;
    if (u.cloudDensity) u.cloudDensity.value = 0.38;
    this.root.add(this.sky);

    // Image-based reflections via RoomEnvironment so metals, glass, marble and clearcoat wood gleam naturally.
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this.envRT = this.pmrem.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;

    // Sun directional light casting shadows through the East panoramic window
    this.sun = new THREE.DirectionalLight('#fff5e6', 3.4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 35;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.025;
    this.root.add(this.sun);
    this.root.add(this.sun.target);

    // Sky-to-floor ambient bounce
    this.hemi = new THREE.HemisphereLight('#d6e6ff', '#8f7d6a', 0.65);
    this.root.add(this.hemi);

    // Two subtle ceiling bounce lights (4 spots visually, 2 real lights for VR framerate headroom)
    for (let i = 0; i < 2; i++) {
      const p = new THREE.PointLight('#ffe0b5', 0, 14, 1.7);
      p.castShadow = false;
      this.fillLights.push(p);
      this.root.add(p);
    }

    this.root.add(this.exterior);
  }

  /** Build/rebuild exterior terrace, lawn and distant architectural trees outside the windows. */
  private rebuildExterior(room: RoomConfig): void {
    const key = `${room.width.toFixed(2)}|${room.depth.toFixed(2)}`;
    if (key === this.lastRoomKey) return;
    this.lastRoomKey = key;

    while (this.exterior.children.length > 0) {
      const child = this.exterior.children[0];
      this.exterior.remove(child);
      child.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
    }

    const hw = room.width / 2;
    const hd = room.depth / 2;

    // Ground meadow outside
    const groundMat = new THREE.MeshStandardMaterial({ color: '#586c48', roughness: 0.95 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.14;
    ground.receiveShadow = true;
    this.exterior.add(ground);

    // Timber terrace deck outside the East (+X) panoramic window
    const deckW = 3.2;
    const deckD = room.depth + 2.4;
    const deckMat = new THREE.MeshStandardMaterial({ color: '#8f7053', roughness: 0.72 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.12, deckD), deckMat);
    deck.position.set(hw + deckW / 2 + 0.14, -0.07, 0);
    deck.receiveShadow = true;
    this.exterior.add(deck);

    // Minimalist terrace glass balustrade + slim dark posts
    const postMat = new THREE.MeshStandardMaterial({ color: '#2b2c2e', metalness: 0.7, roughness: 0.35 });
    const railX = hw + deckW + 0.08;
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, deckD), postMat);
    topRail.position.set(railX, 1.0, 0);
    this.exterior.add(topRail);
    const posts = Math.max(3, Math.round(deckD / 1.8));
    for (let i = 0; i <= posts; i++) {
      const z = -deckD / 2 + (deckD * i) / posts;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.0, 0.04), postMat);
      post.position.set(railX, 0.5, z);
      this.exterior.add(post);
    }
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#dce9ef',
      roughness: 0.05,
      metalness: 0.05,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const balustrade = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.92, deckD - 0.08), glassMat);
    balustrade.position.set(railX, 0.5, 0);
    this.exterior.add(balustrade);

    // Exterior garden shrubs & sculpted architectural trees beyond the terrace
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5c4738', roughness: 0.9 });
    const foliageA = new THREE.MeshStandardMaterial({ color: '#4d6a42', roughness: 0.82 });
    const foliageB = new THREE.MeshStandardMaterial({ color: '#617a4d', roughness: 0.85 });

    const treeCoords: Array<[number, number, number]> = [
      [hw + 6.5, -hd * 0.7, 1.15],
      [hw + 8.5, 0.4, 1.35],
      [hw + 6.2, hd * 0.85, 0.95],
      [hw + 12.5, -2.5, 1.5],
      [hw + 14.0, 3.2, 1.4],
      [-hw - 8, -hd - 6, 1.2],
      [0.5, -hd - 7.5, 1.25],
    ];
    for (let idx = 0; idx < treeCoords.length; idx++) {
      const [tx, tz, sc] = treeCoords[idx];
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * sc, 0.14 * sc, 2.1 * sc, 10), trunkMat);
      trunk.position.y = 1.05 * sc;
      trunk.castShadow = true;
      tree.add(trunk);

      const crownMat = idx % 2 === 0 ? foliageA : foliageB;
      const puffs: Array<[number, number, number, number]> = [
        [0, 2.55, 0, 1.15],
        [-0.55, 2.25, 0.4, 0.8],
        [0.55, 2.35, -0.35, 0.85],
        [0.1, 3.15, 0.2, 0.78],
      ];
      for (const [px, py, pz, r] of puffs) {
        const sphere = new THREE.Mesh(new THREE.IcosahedronGeometry(r * sc, 2), crownMat);
        sphere.position.set(px * sc, py * sc, pz * sc);
        sphere.castShadow = true;
        tree.add(sphere);
      }
      tree.position.set(tx, -0.14, tz);
      this.exterior.add(tree);
    }

    // Low hedge along garden border
    const hedge = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.15, deckD + 8), foliageA);
    hedge.position.set(hw + 5.2, 0.43, 0);
    hedge.receiveShadow = true;
    this.exterior.add(hedge);
  }

  /** Synchronise sun, sky, exposure, IBL intensity, ceiling lights and placed lamps. */
  update(room: RoomConfig, sceneRoot: THREE.Object3D): void {
    this.rebuildExterior(room);

    // Shadow frustum scales with room size
    const extent = Math.max(room.width, room.depth) * 0.85 + 2;
    this.sun.shadow.camera.left = -extent;
    this.sun.shadow.camera.right = extent;
    this.sun.shadow.camera.top = extent;
    this.sun.shadow.camera.bottom = -extent;
    this.sun.shadow.camera.updateProjectionMatrix();

    // Solar elevation & azimuth from timeOfDay (6 = sunrise, 12 = noon, 19 = sunset)
    // Oriented so morning through late afternoon sends dramatic sunbeams through the East (+X) window.
    const t = ((room.timeOfDay % 24) + 24) % 24;
    const dayPhase = (t - 6) / 13; // 0 at 06:00, 1 at 19:00
    const elevRad = Math.sin(dayPhase * Math.PI) * THREE.MathUtils.degToRad(58);
    const clampedElev = Math.max(-0.22, elevRad);
    // Azimuth sweeps gently from ENE to SSE across the East window
    const azimRad = THREE.MathUtils.lerp(THREE.MathUtils.degToRad(18), THREE.MathUtils.degToRad(130), Math.min(1, Math.max(0, dayPhase)));

    const phi = Math.PI / 2 - clampedElev;
    this.sunDir.setFromSphericalCoords(1, phi, azimRad);
    // Ensure East (+X) faces the sun during daylight
    const sunX = Math.abs(Math.sin(phi) * Math.sin(azimRad));
    const sunY = Math.cos(phi);
    const sunZ = Math.sin(phi) * Math.cos(azimRad);
    this.sunDir.set(sunX, sunY, sunZ).normalize();

    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.sun.position.copy(this.sunDir).multiplyScalar(16);
    this.sun.target.position.set(0, 0.6, 0);
    this.sun.target.updateMatrixWorld();

    // Smooth daylight factor 0 (night) .. 1 (bright day)
    const daylight = THREE.MathUtils.smoothstep(clampedElev, -0.05, 0.25);
    const golden = 1 - THREE.MathUtils.smoothstep(clampedElev, 0.05, 0.45);

    // Sun colour warms dramatically at sunrise / golden hour
    const sunCol = new THREE.Color('#fff9f0').lerp(new THREE.Color('#ff9d52'), golden * 0.85);
    this.sun.color.copy(sunCol);
    this.sun.intensity = daylight * (3.6 - golden * 1.1);

    // Sky/ground hemisphere light
    const skyCol = new THREE.Color('#192238').lerp(new THREE.Color('#cfe2ff'), daylight);
    const groundCol = new THREE.Color('#1c1816').lerp(new THREE.Color('#a08c75'), daylight);
    this.hemi.color.copy(skyCol);
    this.hemi.groundColor.copy(groundCol);
    this.hemi.intensity = 0.14 + daylight * 0.72 + (room.lightsOn ? 0.18 : 0);

    // Artificial lights (Kelvin colour)
    const lampColor = kelvinToColor(room.lightKelvin);
    const lampFactor = room.lightsOn ? 1 : 0;
    const ceilingY = room.height - 0.15;
    const span = room.width * 0.22;
    this.fillLights[0].position.set(-span, ceilingY, -room.depth * 0.1);
    this.fillLights[1].position.set(span, ceilingY, room.depth * 0.12);
    const fillIntensity = lampFactor * (daylight < 0.4 ? 8.5 : 4.2);
    for (const fl of this.fillLights) {
      fl.color.copy(lampColor);
      fl.intensity = fillIntensity;
    }

    // Update emissive glow on lamp shades, bulbs & ceiling downlights
    for (const m of glowMaterials) {
      if (m.name === 'bulb') {
        m.emissive.copy(lampColor);
        m.emissiveIntensity = lampFactor * 3.2;
      } else {
        m.emissiveIntensity = lampFactor * 0.75;
      }
    }

    // Update all placed product point lights
    sceneRoot.traverse((o) => {
      if (o instanceof THREE.PointLight && o.userData.lampLight) {
        const strength = typeof o.userData.strength === 'number' ? o.userData.strength : 1;
        o.color.copy(lampColor);
        o.intensity = lampFactor * strength * (daylight < 0.4 ? 5.5 : 2.8);
      }
    });

    // Environment reflection intensity adapts smoothly to daylight + lamps
    this.scene.environmentIntensity = 0.18 + daylight * 0.46 + lampFactor * 0.22;

    // Renderer tone mapping exposure
    this.renderer.toneMappingExposure = room.exposure;
  }

  dispose(): void {
    this.sky.dispose();
    this.envRT.dispose();
    this.pmrem.dispose();
  }
}
