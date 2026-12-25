import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import type { GraphicsQuality, RoomConfig } from '../types';
import { glowMaterials } from '../products/builders';

/**
 * Ultra-realistic, heavily optimized environment & terrain engine:
 *  - Physical Sky with gently drifting volumetric clouds & atmospheric distance haze
 *  - Dynamic sky-synced PMREM reflection probe
 *  - High-resolution on-demand PCF sunlight shadows + Window Portal RectAreaLight
 *  - Soft volumetric sunbeam light shafts
 *  - Rich architectural exterior world (using InstancedMesh for near-zero draw calls):
 *      * Sculpted undulating terrain with vertex-colored meadow, slopes & distant mountain ridge
 *      * Architectural cedar terrace deck with pergola, warm LED edge lighting & concrete planters
 *      * Reflective garden infinity pool with animated gentle water shimmer
 *      * Stepping-stone garden walkway with evening bollard path lights
 *      * Instanced forest of cypresses, broadleaf trees, shrubs & architectural boulders
 *      * Walkable & teleportable terrace + garden lawn surfaces
 */

let rectAreaInitialised = false;

export function kelvinToColor(kelvin: number, out = new THREE.Color()): THREE.Color {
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

function createSunbeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color('#ffe5be') },
      uOpacity: { value: 0.08 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        float along = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float across = sin(vUv.x * 3.14159265);
        across = pow(max(across, 0.0), 1.6);
        float facing = pow(abs(dot(vNormalView, vViewDir)), 0.45);
        float alpha = along * across * facing * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

/** Deterministic terrain height function: flat around house/terrace/garden, rising into rolling hills in the distance. */
function terrainHeight(x: number, z: number, flatRadius: number): number {
  const dist = Math.hypot(x - 4, z);
  const blend = THREE.MathUtils.smoothstep(dist, flatRadius, flatRadius + 24);
  if (blend <= 0.0001) return -0.14;
  const h1 = Math.sin(x * 0.045 + 0.6) * Math.cos(z * 0.04 - 0.3) * 4.2;
  const h2 = Math.sin(x * 0.11 - z * 0.08) * 1.45;
  const ridge = THREE.MathUtils.smoothstep(dist, 42, 96) * (6.5 + Math.sin(Math.atan2(z, x) * 5.0) * 3.2);
  return -0.14 + blend * Math.max(0, h1 + h2 + 2.6 + ridge);
}

export class StudioEnvironment {
  readonly root = new THREE.Group();
  readonly sky: Sky;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly windowAreaLight: THREE.RectAreaLight;
  readonly fillLights: THREE.PointLight[] = [];
  readonly exterior = new THREE.Group();
  readonly sunbeams = new THREE.Group();
  /** Exterior walkable/teleportable meshes (terrace deck + flat garden lawn). */
  readonly walkableExterior: THREE.Object3D[] = [];

  sunbeamsEnabled = true;
  brightnessMultiplier = 1.0;
  reducedMotion = false;

  private readonly pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly sunDir = new THREE.Vector3();
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly deckGlowMat: THREE.MeshStandardMaterial;
  private readonly waterMat: THREE.MeshPhysicalMaterial;
  private lastRoomKey = '';
  private lastEnvBucket = '';
  private lastDaylight = 1;
  private cachedFireLights: THREE.PointLight[] = [];
  private cachedFlames: THREE.Mesh[] = [];

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene) {
    if (!rectAreaInitialised) {
      RectAreaLightUniformsLib.init();
      rectAreaInitialised = true;
    }

    this.root.name = 'StudioEnvironment';
    this.scene.add(this.root);

    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    const u = this.sky.material.uniforms;
    u.rayleigh.value = 1.75;
    u.mieCoefficient.value = 0.005;
    u.mieDirectionalG.value = 0.84;
    if (u.cloudCoverage) u.cloudCoverage.value = 0.42;
    if (u.cloudDensity) u.cloudDensity.value = 0.44;
    if (u.cloudScale) u.cloudScale.value = 0.00024;
    this.root.add(this.sky);

    this.scene.fog = new THREE.FogExp2('#d8e2ec', 0.0068);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    this.sun = new THREE.DirectionalLight('#fff5e6', 3.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 42;
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.022;
    this.sun.shadow.radius = 2.0;
    this.root.add(this.sun);
    this.root.add(this.sun.target);

    this.windowAreaLight = new THREE.RectAreaLight('#dceaff', 2.4, 3.2, 2.2);
    this.windowAreaLight.lookAt(0, 1.2, 0);
    this.root.add(this.windowAreaLight);

    this.hemi = new THREE.HemisphereLight('#d6e6ff', '#8f7d6a', 0.6);
    this.root.add(this.hemi);

    for (let i = 0; i < 2; i++) {
      const p = new THREE.PointLight('#ffe0b5', 0, 15, 1.65);
      p.castShadow = false;
      this.fillLights.push(p);
      this.root.add(p);
    }

    this.deckGlowMat = new THREE.MeshStandardMaterial({
      color: '#ffdfad',
      emissive: '#ffbd69',
      emissiveIntensity: 0,
      roughness: 0.3,
    });

    this.waterMat = new THREE.MeshPhysicalMaterial({
      color: '#2c6d7d',
      roughness: 0.06,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.88,
    });

    this.beamMat = createSunbeamMaterial();
    this.root.add(this.sunbeams);
    this.root.add(this.exterior);
  }

  setQuality(quality: GraphicsQuality): void {
    const mapSize = quality === 'ultra' ? 2048 : quality === 'high' ? 1536 : 1024;
    if (this.sun.shadow.mapSize.x !== mapSize) {
      this.sun.shadow.mapSize.set(mapSize, mapSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.sun.shadow.radius = quality === 'ultra' ? 2.8 : quality === 'high' ? 2.2 : 1.6;
    this.windowAreaLight.visible = quality !== 'performance';
  }

  private rebuildEnvironmentMap(daylight: number, golden: number, lightsOn: boolean, lampColor: THREE.Color): void {
    const bucket = `${Math.round(daylight * 5)}|${Math.round(golden * 4)}|${lightsOn ? 1 : 0}|${lampColor.getHexString()}`;
    if (bucket === this.lastEnvBucket) return;
    this.lastEnvBucket = bucket;

    const envScene = new THREE.Scene();
    const bgCol = new THREE.Color('#131926')
      .lerp(new THREE.Color('#bdd4ee'), daylight)
      .lerp(new THREE.Color('#f4a668'), golden * daylight * 0.55);
    envScene.background = bgCol;

    const wallCol = new THREE.Color('#272320')
      .lerp(new THREE.Color('#d8d0c4'), daylight * 0.85)
      .lerp(lampColor, lightsOn ? 0.35 : 0);
    const floorCol = new THREE.Color('#1d1814').lerp(new THREE.Color('#8e765c'), daylight * 0.7 + (lightsOn ? 0.25 : 0));

    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(10, 6, 10),
      new THREE.MeshBasicMaterial({ color: wallCol, side: THREE.BackSide }),
    );
    envScene.add(shell);

    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ color: floorCol }),
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -2.98;
    envScene.add(floorMesh);

    const winCol = new THREE.Color('#1a2640')
      .lerp(new THREE.Color('#ffffff'), daylight)
      .lerp(new THREE.Color('#ffbd78'), golden * daylight * 0.65);
    const winIntensity = 0.4 + daylight * 4.8;
    const winPanel = new THREE.Mesh(
      new THREE.PlaneGeometry(5.5, 4.0),
      new THREE.MeshBasicMaterial({ color: winCol.clone().multiplyScalar(winIntensity) }),
    );
    winPanel.rotation.y = -Math.PI / 2;
    winPanel.position.set(4.95, 0.2, 0);
    envScene.add(winPanel);

    if (lightsOn) {
      const bulbMat = new THREE.MeshBasicMaterial({ color: lampColor.clone().multiplyScalar(3.8) });
      for (const [bx, bz] of [
        [-2.2, -1.6],
        [2.2, -1.6],
        [-2.2, 1.6],
        [2.2, 1.6],
      ]) {
        const panel = new THREE.Mesh(new THREE.CircleGeometry(0.9, 16), bulbMat);
        panel.rotation.x = Math.PI / 2;
        panel.position.set(bx, 2.95, bz);
        envScene.add(panel);
      }
    }

    const nextRT = this.pmrem.fromScene(envScene, 0.04);
    if (this.envRT) this.envRT.dispose();
    this.envRT = nextRT;
    this.scene.environment = nextRT.texture;

    envScene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }

  /** Build/rebuild sculpted terrain, terrace, reflective infinity pool, stepping stones & instanced forest. */
  private rebuildExterior(room: RoomConfig): void {
    const key = `${room.width.toFixed(2)}|${room.depth.toFixed(2)}|${room.height.toFixed(2)}`;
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
    this.walkableExterior.length = 0;

    const hw = room.width / 2;
    const hd = room.depth / 2;
    const H = room.height;
    const flatRadius = Math.max(room.width, room.depth) * 0.9 + 10;

    // 1. Sculpted undulating terrain mesh with smooth vertex coloring (meadow -> sunlit slope -> misty highland)
    const terrainSize = 240;
    const segs = 76;
    const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs);
    terrainGeo.rotateX(-Math.PI / 2);
    const pos = terrainGeo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const colLow = new THREE.Color('#4d6440');
    const colMid = new THREE.Color('#5d7549');
    const colHigh = new THREE.Color('#6a7b61');
    const colRock = new THREE.Color('#787b75');
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = terrainHeight(x, z, flatRadius);
      pos.setY(i, y);

      const grassVar = 0.5 + 0.5 * Math.sin(x * 0.19) * Math.cos(z * 0.17);
      tmp.copy(colLow).lerp(colMid, grassVar);
      if (y > 2.2) tmp.lerp(colHigh, THREE.MathUtils.clamp((y - 2.2) / 6.0, 0, 1));
      if (y > 7.5) tmp.lerp(colRock, THREE.MathUtils.clamp((y - 7.5) / 6.0, 0, 0.7));
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = true;
    this.exterior.add(terrain);
    this.walkableExterior.push(terrain);

    // 2. Architectural cedar terrace deck outside the East (+X) window
    const deckW = 3.8;
    const deckD = room.depth + 3.0;
    const plankMat = new THREE.MeshStandardMaterial({ color: '#866649', roughness: 0.66, metalness: 0.02 });
    const subDeck = new THREE.Mesh(
      new THREE.BoxGeometry(deckW, 0.12, deckD),
      new THREE.MeshStandardMaterial({ color: '#382c22', roughness: 0.9 }),
    );
    subDeck.position.set(hw + deckW / 2 + 0.14, -0.09, 0);
    subDeck.receiveShadow = true;
    this.exterior.add(subDeck);
    this.walkableExterior.push(subDeck);

    // Merged deck planks (single InstancedMesh draw call!)
    const plankCount = 16;
    const plankW = (deckW - 0.08) / plankCount;
    const plankInst = new THREE.InstancedMesh(new THREE.BoxGeometry(plankW - 0.014, 0.032, deckD), plankMat, plankCount);
    plankInst.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < plankCount; i++) {
      dummy.position.set(hw + 0.18 + plankW * (i + 0.5), -0.018, 0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      plankInst.setMatrixAt(i, dummy.matrix);
    }
    plankInst.instanceMatrix.needsUpdate = true;
    this.exterior.add(plankInst);
    this.walkableExterior.push(plankInst);

    // Warm evening terrace perimeter LED strip
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.016, deckD - 0.2), this.deckGlowMat);
    ledStrip.position.set(hw + deckW + 0.12, -0.01, 0);
    this.exterior.add(ledStrip);

    // 3. Minimalist charcoal pergola overhang + open walkway gap to the garden
    const metalMat = new THREE.MeshStandardMaterial({ color: '#242629', metalness: 0.72, roughness: 0.32 });
    const pergX = hw + deckW + 0.06;
    for (const pz of [-deckD / 2 + 0.18, deckD / 2 - 0.18]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.085, H + 0.15, 0.085), metalMat);
      col.position.set(pergX, H / 2 - 0.05, pz);
      col.castShadow = true;
      this.exterior.add(col);
    }
    const mainBeam = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, deckD), metalMat);
    mainBeam.position.set(pergX, H + 0.02, 0);
    mainBeam.castShadow = true;
    this.exterior.add(mainBeam);

    const louvers = Math.max(8, Math.round(deckD / 0.45));
    const slatInst = new THREE.InstancedMesh(new THREE.BoxGeometry(deckW + 0.1, 0.065, 0.035), metalMat, louvers + 1);
    slatInst.castShadow = true;
    for (let i = 0; i <= louvers; i++) {
      const lz = -deckD / 2 + 0.15 + ((deckD - 0.3) * i) / louvers;
      dummy.position.set(hw + deckW / 2 + 0.12, H + 0.01, lz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      slatInst.setMatrixAt(i, dummy.matrix);
    }
    slatInst.instanceMatrix.needsUpdate = true;
    this.exterior.add(slatInst);

    // Glass balustrade on north & south wings of terrace, leaving a 2.2m open stair opening in the center to walk into the garden!
    const gapHalf = 1.1;
    const wingLen = Math.max(0.4, deckD / 2 - gapHalf);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#dce9ef',
      roughness: 0.04,
      metalness: 0.06,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    for (const sign of [-1, 1]) {
      const wz = sign * (gapHalf + wingLen / 2);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.036, wingLen), metalMat);
      rail.position.set(pergX, 1.0, wz);
      this.exterior.add(rail);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.92, wingLen - 0.06), glassMat);
      pane.position.set(pergX, 0.5, wz);
      this.exterior.add(pane);
      for (const pz of [sign * gapHalf, sign * (deckD / 2 - 0.06)]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.038, 1.0, 0.038), metalMat);
        post.position.set(pergX, 0.5, pz);
        this.exterior.add(post);
      }
    }

    // 4. Reflective Garden Infinity Pool on the north-east lawn
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#c4beb3', roughness: 0.78 });
    const poolX = hw + deckW + 3.9;
    const poolZ = -hd * 0.45 - 1.2;
    const poolW = 4.2;
    const poolD = 5.4;
    const coping = new THREE.Mesh(new THREE.BoxGeometry(poolW + 0.5, 0.14, poolD + 0.5), stoneMat);
    coping.position.set(poolX, -0.09, poolZ);
    coping.receiveShadow = true;
    this.exterior.add(coping);

    const basin = new THREE.Mesh(
      new THREE.BoxGeometry(poolW, 0.06, poolD),
      new THREE.MeshStandardMaterial({ color: '#1b414c', roughness: 0.6 }),
    );
    basin.position.set(poolX, -0.04, poolZ);
    this.exterior.add(basin);

    const water = new THREE.Mesh(new THREE.PlaneGeometry(poolW - 0.04, poolD - 0.04), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(poolX, -0.005, poolZ);
    this.exterior.add(water);

    // 5. Stepping stone garden pathway & warm evening bollard lights leading from the terrace into the garden
    const stonesCount = 8;
    const stoneInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.75, 0.04, 1.15), stoneMat, stonesCount);
    stoneInst.receiveShadow = true;
    for (let i = 0; i < stonesCount; i++) {
      const sx = hw + deckW + 0.75 + i * 0.98;
      const sz = Math.sin(i * 0.45) * 0.45 + 0.35;
      dummy.position.set(sx, -0.125, sz);
      dummy.rotation.set(0, Math.cos(i * 0.45) * 0.12, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stoneInst.setMatrixAt(i, dummy.matrix);
    }
    stoneInst.instanceMatrix.needsUpdate = true;
    this.exterior.add(stoneInst);
    this.walkableExterior.push(stoneInst);

    // Low architectural pathway bollard lights (glow at Golden Hour / Night)
    const bollardCount = 4;
    for (let i = 0; i < bollardCount; i++) {
      const bx = hw + deckW + 1.4 + i * 2.0;
      const bz = i % 2 === 0 ? 1.25 : -0.35;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.46, 12), metalMat);
      post.position.set(bx, 0.09, bz);
      this.exterior.add(post);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.08, 12), this.deckGlowMat);
      lens.position.set(bx, 0.27, bz);
      this.exterior.add(lens);
    }

    // 6. Concrete terrace planter boxes
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#b4afa6', roughness: 0.85 });
    const grassMat = new THREE.MeshStandardMaterial({ color: '#567243', roughness: 0.78 });
    for (const pz of [-deckD / 2 + 0.65, deckD / 2 - 0.65]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.44, 1.15), concreteMat);
      box.position.set(hw + deckW - 0.35, 0.22, pz);
      box.castShadow = true;
      box.receiveShadow = true;
      this.exterior.add(box);
      for (let g = 0; g < 10; g++) {
        const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.5 + (g % 3) * 0.14, 6), grassMat);
        tuft.position.set(hw + deckW - 0.35 + ((g % 3) - 1) * 0.12, 0.62, pz - 0.42 + (g / 9) * 0.84);
        tuft.rotation.set(((g % 5) - 2) * 0.08, g * 0.7, ((g % 3) - 1) * 0.1);
        this.exterior.add(tuft);
      }
    }

    // 7. Instanced Forest & Garden Foliage (48+ trees & boulders in just 4 GPU draw calls!)
    this.buildInstancedLandscape(hw, hd, flatRadius);

    // 8. Rebuild volumetric sunbeams
    this.rebuildSunbeams(room);
  }

  private buildInstancedLandscape(hw: number, hd: number, flatRadius: number): void {
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#5a4536', roughness: 0.92 });
    const foliageA = new THREE.MeshStandardMaterial({ color: '#45643a', roughness: 0.82 });
    const foliageB = new THREE.MeshStandardMaterial({ color: '#5b7847', roughness: 0.84 });
    const boulderMat = new THREE.MeshStandardMaterial({ color: '#8b8880', roughness: 0.88 });

    // Generate deterministic tree coordinates distributed naturally across the garden & surrounding hills
    const broadleaf: Array<[number, number, number]> = [
      [hw + 10.5, 2.2, 1.3],
      [hw + 12.2, -4.5, 1.5],
      [hw + 15.5, 4.8, 1.45],
      [hw + 17.5, -1.2, 1.7],
      [hw + 9.2, 6.4, 1.15],
      [hw + 14.0, -9.5, 1.6],
      [-hw - 8.5, -hd - 6.0, 1.35],
      [-hw - 12.0, 4.5, 1.5],
      [1.2, -hd - 8.5, 1.3],
      [2.5, hd + 8.0, 1.4],
    ];
    // Ring of distant hillside trees
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2 + 0.18;
      const dist = 24 + ((i * 7) % 5) * 6.5;
      const tx = Math.cos(angle) * dist + 4;
      const tz = Math.sin(angle) * dist;
      const sc = 1.2 + ((i * 13) % 7) * 0.14;
      broadleaf.push([tx, tz, sc]);
    }

    const cypresses: Array<[number, number, number]> = [
      [hw + 7.2, hd + 2.8, 1.1],
      [hw + 11.4, hd + 1.4, 1.25],
      [hw + 11.8, -hd - 3.2, 1.3],
      [hw + 19.5, 7.5, 1.4],
      [hw + 21.0, -7.2, 1.5],
      [hw + 8.5, -hd - 4.8, 1.15],
      [-hw - 9.0, hd + 5.5, 1.35],
      [-hw - 6.5, -hd - 9.5, 1.25],
    ];

    const dummy = new THREE.Object3D();

    // Instanced broadleaf trunks
    const trunkInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.16, 2.2, 8), trunkMat, broadleaf.length);
    trunkInst.castShadow = true;
    // Instanced broadleaf foliage (3 puffs per tree)
    const crownInst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.0, 1), foliageA, broadleaf.length * 3);
    crownInst.castShadow = true;

    let ci = 0;
    for (let i = 0; i < broadleaf.length; i++) {
      const [tx, tz, sc] = broadleaf[i];
      const ty = terrainHeight(tx, tz, flatRadius);

      dummy.position.set(tx, ty + 1.05 * sc, tz);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      trunkInst.setMatrixAt(i, dummy.matrix);

      const offsets: Array<[number, number, number, number, number]> = [
        [0, 2.7, 0, 1.15, 0.85],
        [-0.55, 2.35, 0.35, 0.86, 0.78],
        [0.52, 2.45, -0.35, 0.88, 0.8],
      ];
      for (const [ox, oy, oz, rx, ry] of offsets) {
        dummy.position.set(tx + ox * sc, ty + oy * sc, tz + oz * sc);
        dummy.rotation.set(i * 0.4, ci * 0.9, 0);
        dummy.scale.set(rx * sc, ry * sc, rx * sc);
        dummy.updateMatrix();
        crownInst.setMatrixAt(ci++, dummy.matrix);
      }
    }
    trunkInst.instanceMatrix.needsUpdate = true;
    crownInst.instanceMatrix.needsUpdate = true;
    this.exterior.add(trunkInst, crownInst);

    // Instanced Mediterranean Cypress trees
    const cypInst = new THREE.InstancedMesh(new THREE.ConeGeometry(0.62, 4.2, 9), foliageB, cypresses.length);
    cypInst.castShadow = true;
    for (let i = 0; i < cypresses.length; i++) {
      const [tx, tz, sc] = cypresses[i];
      const ty = terrainHeight(tx, tz, flatRadius);
      dummy.position.set(tx, ty + 2.1 * sc, tz);
      dummy.rotation.set(0, i * 0.8, 0);
      dummy.scale.set(sc, sc, sc);
      dummy.updateMatrix();
      cypInst.setMatrixAt(i, dummy.matrix);
    }
    cypInst.instanceMatrix.needsUpdate = true;
    this.exterior.add(cypInst);

    // Architectural garden boulders along pool & lawn edge
    const boulders: Array<[number, number, number]> = [
      [hw + 6.4, 2.2, 0.55],
      [hw + 7.1, 2.7, 0.36],
      [hw + 10.6, -1.6, 0.65],
      [hw + 11.4, -2.2, 0.42],
      [hw + 8.8, 3.8, 0.48],
    ];
    const bInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.7, 1), boulderMat, boulders.length);
    bInst.receiveShadow = true;
    for (let i = 0; i < boulders.length; i++) {
      const [bx, bz, sc] = boulders[i];
      const by = terrainHeight(bx, bz, flatRadius);
      dummy.position.set(bx, by + sc * 0.28, bz);
      dummy.rotation.set(i * 0.7, i * 1.3, 0.2);
      dummy.scale.set(sc * 1.25, sc * 0.65, sc);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);
    }
    bInst.instanceMatrix.needsUpdate = true;
    this.exterior.add(bInst);
  }

  private rebuildSunbeams(room: RoomConfig): void {
    while (this.sunbeams.children.length > 0) {
      const c = this.sunbeams.children[0];
      this.sunbeams.remove(c);
      if (c instanceof THREE.Mesh) c.geometry.dispose();
    }

    const winW = Math.min(room.depth * 0.64, Math.max(1.4, room.depth - 1.3));
    const sillY = 0.22;
    const headY = Math.max(sillY + 1.2, room.height - 0.34);
    const winH = headY - sillY;
    const bays = winW >= 3.0 ? 3 : 2;
    const bayW = (winW / bays) * 0.78;
    const beamLen = Math.min(room.width * 0.82, 4.8);

    for (let b = 0; b < bays; b++) {
      const bz = -winW / 2 + (winW * (b + 0.5)) / bays;
      const anchor = new THREE.Group();
      anchor.position.set(room.width / 2 - 0.04, sillY + winH * 0.56, bz);

      const g1 = new THREE.PlaneGeometry(bayW, beamLen);
      g1.translate(0, -beamLen / 2, 0);
      const m1 = new THREE.Mesh(g1, this.beamMat);
      m1.raycast = () => {};
      m1.renderOrder = 4;

      const g2 = new THREE.PlaneGeometry(bayW * 0.9, beamLen);
      g2.translate(0, -beamLen / 2, 0);
      g2.rotateY(Math.PI / 2);
      const m2 = new THREE.Mesh(g2, this.beamMat);
      m2.raycast = () => {};
      m2.renderOrder = 4;

      anchor.add(m1, m2);
      this.sunbeams.add(anchor);
    }
  }

  update(room: RoomConfig, sceneRoot: THREE.Object3D): void {
    this.rebuildExterior(room);

    const extent = Math.max(room.width, room.depth) * 0.95 + 3.2;
    this.sun.shadow.camera.left = -extent;
    this.sun.shadow.camera.right = extent;
    this.sun.shadow.camera.top = extent;
    this.sun.shadow.camera.bottom = -extent;
    this.sun.shadow.camera.updateProjectionMatrix();

    const t = ((room.timeOfDay % 24) + 24) % 24;
    const dayPhase = (t - 6) / 13;
    const elevRad = Math.sin(dayPhase * Math.PI) * THREE.MathUtils.degToRad(56);
    const clampedElev = Math.max(-0.22, elevRad);
    const azimRad = THREE.MathUtils.lerp(
      THREE.MathUtils.degToRad(22),
      THREE.MathUtils.degToRad(132),
      Math.min(1, Math.max(0, dayPhase)),
    );

    const phi = Math.PI / 2 - clampedElev;
    const sunX = Math.abs(Math.sin(phi) * Math.sin(azimRad));
    const sunY = Math.cos(phi);
    const sunZ = Math.sin(phi) * Math.cos(azimRad);
    this.sunDir.set(sunX, sunY, sunZ).normalize();

    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.sun.position.copy(this.sunDir).multiplyScalar(18);
    this.sun.target.position.set(0, 0.6, 0);
    this.sun.target.updateMatrixWorld();

    const daylight = THREE.MathUtils.smoothstep(clampedElev, -0.05, 0.25);
    const golden = 1 - THREE.MathUtils.smoothstep(clampedElev, 0.05, 0.48);
    this.lastDaylight = daylight;

    const sunCol = new THREE.Color('#fff9f0').lerp(new THREE.Color('#ff9848'), golden * 0.88);
    this.sun.color.copy(sunCol);
    this.sun.intensity = daylight * (3.9 - golden * 1.0);

    const winW = Math.min(room.depth * 0.64, Math.max(1.4, room.depth - 1.3));
    const sillY = 0.22;
    const headY = Math.max(sillY + 1.2, room.height - 0.34);
    this.windowAreaLight.width = winW;
    this.windowAreaLight.height = headY - sillY;
    this.windowAreaLight.position.set(room.width / 2 - 0.03, (sillY + headY) / 2, 0);
    this.windowAreaLight.lookAt(0, (sillY + headY) / 2 - 0.15, 0);
    const portalCol = new THREE.Color('#d2e4ff')
      .lerp(new THREE.Color('#ffbe7c'), golden * 0.72)
      .lerp(new THREE.Color('#1d2a4a'), 1 - daylight);
    this.windowAreaLight.color.copy(portalCol);
    this.windowAreaLight.intensity = 0.25 + daylight * (2.6 - golden * 0.4);

    const beamDir = this.sunDir.clone().negate().normalize();
    const downAxis = new THREE.Vector3(0, -1, 0);
    const beamQuat = new THREE.Quaternion().setFromUnitVectors(downAxis, beamDir);
    for (const child of this.sunbeams.children) {
      child.quaternion.copy(beamQuat);
    }
    const beamVis = this.sunbeamsEnabled && daylight > 0.08 && this.sunDir.x > 0.12 && this.sunDir.y > 0.06;
    this.sunbeams.visible = beamVis;
    this.beamMat.uniforms.uColor.value.copy(sunCol);
    this.beamMat.uniforms.uOpacity.value = daylight * (0.048 + golden * 0.052);

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color
        .set('#141c2c')
        .lerp(new THREE.Color('#d4e0ec'), daylight)
        .lerp(new THREE.Color('#e8b88c'), golden * daylight * 0.55);
    }

    const skyCol = new THREE.Color('#182238').lerp(new THREE.Color('#d0e3ff'), daylight);
    const groundCol = new THREE.Color('#1c1816').lerp(new THREE.Color('#a48e76'), daylight);
    this.hemi.color.copy(skyCol);
    this.hemi.groundColor.copy(groundCol);
    this.hemi.intensity = 0.14 + daylight * 0.62 + (room.lightsOn ? 0.16 : 0);

    const lampColor = kelvinToColor(room.lightKelvin);
    const lampFactor = room.lightsOn ? 1 : 0;
    const ceilingY = room.height - 0.16;
    const span = room.width * 0.23;
    this.fillLights[0].position.set(-span, ceilingY, -room.depth * 0.1);
    this.fillLights[1].position.set(span, ceilingY, room.depth * 0.12);
    const fillIntensity = lampFactor * (daylight < 0.45 ? 9.5 : 4.2);
    for (const fl of this.fillLights) {
      fl.color.copy(lampColor);
      fl.intensity = fillIntensity;
    }

    this.deckGlowMat.emissiveIntensity = (1 - daylight * 0.72) * (room.lightsOn ? 2.6 : 1.0);
    this.waterMat.color.set('#183644').lerp(new THREE.Color('#2f7588'), daylight);

    for (const m of glowMaterials) {
      if (m.name === 'bulb') {
        m.emissive.copy(lampColor);
        m.emissiveIntensity = lampFactor * 3.8;
      } else if (m.name === 'ceiling-cove') {
        m.emissive.copy(lampColor);
        m.emissiveIntensity = lampFactor * (daylight < 0.45 ? 2.1 : 0.9);
      } else if (m.name === 'ceiling-downlight') {
        m.emissive.copy(lampColor);
        m.emissiveIntensity = lampFactor * 2.8;
      } else {
        m.emissiveIntensity = lampFactor * 0.85;
      }
    }

    this.cachedFireLights = [];
    this.cachedFlames = [];
    sceneRoot.traverse((o) => {
      if (o instanceof THREE.PointLight && o.userData.lampLight) {
        const strength = typeof o.userData.strength === 'number' ? o.userData.strength : 1;
        o.color.copy(lampColor);
        o.intensity = lampFactor * strength * (daylight < 0.45 ? 6.2 : 3.0);
      } else if (o instanceof THREE.PointLight && o.userData.fireLight) {
        o.userData.baseIntensity = daylight < 0.45 ? 6.5 : 3.4;
        this.cachedFireLights.push(o);
      } else if (o instanceof THREE.Mesh && o.userData.flameMesh) {
        this.cachedFlames.push(o);
      }
    });

    this.rebuildEnvironmentMap(daylight, golden, room.lightsOn, lampColor);
    this.scene.environmentIntensity = 0.24 + daylight * 0.44 + lampFactor * 0.24;
    this.renderer.toneMappingExposure = room.exposure * this.brightnessMultiplier;
  }

  animate(dt: number, nowMs: number): void {
    if (this.reducedMotion) return;

    const u = this.sky.material.uniforms;
    if (u.time) {
      u.time.value += dt * 0.35;
    }

    const t = nowMs * 0.001;
    // Gentle water pool shimmer
    this.waterMat.roughness = 0.055 + Math.sin(t * 1.4) * 0.015;

    if (this.cachedFireLights.length === 0 && this.cachedFlames.length === 0) return;
    for (let i = 0; i < this.cachedFireLights.length; i++) {
      const light = this.cachedFireLights[i];
      const base = typeof light.userData.baseIntensity === 'number' ? light.userData.baseIntensity : 4.2;
      const flicker = 0.88 + Math.sin(t * 7.3) * 0.06 + Math.sin(t * 13.7) * 0.05 + Math.cos(t * 19.1) * 0.03;
      light.intensity = base * flicker * (this.lastDaylight < 0.5 ? 1.15 : 0.9);
    }
    for (let i = 0; i < this.cachedFlames.length; i++) {
      const flame = this.cachedFlames[i];
      const phase = typeof flame.userData.phase === 'number' ? flame.userData.phase : 0;
      const sy = 0.85 + Math.sin(t * 9.5 + phase) * 0.16 + Math.cos(t * 16.2 + phase * 1.7) * 0.09;
      flame.scale.y = Math.max(0.5, sy);
      flame.scale.x = 0.92 + Math.cos(t * 8.1 + phase) * 0.08;
    }
  }

  dispose(): void {
    this.sky.dispose();
    this.envRT?.dispose();
    this.pmrem.dispose();
    this.beamMat.dispose();
    this.deckGlowMat.dispose();
    this.waterMat.dispose();
  }
}
