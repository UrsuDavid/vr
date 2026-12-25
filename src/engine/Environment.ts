import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import type { GraphicsQuality, RoomConfig } from '../types';
import { glowMaterials } from '../products/builders';

/**
 * Upgraded photorealistic environment & lighting engine:
 *  - Physical Sky with gently drifting volumetric clouds
 *  - Dynamic sky/interior-synced PMREM image-based lighting (reflections match Dawn / Noon / Sunset / Night)
 *  - High-resolution PCF directional sunlight streaming through the East panoramic window
 *  - Physically accurate Window Portal RectAreaLight casting realistic rectangular sky reflections across floors & furniture
 *  - Soft volumetric sunbeam light shafts aligned with the sun direction
 *  - Architectural timber terrace, overhead pergola, concrete planters, layered garden trees & rolling hills outside
 *  - Real-time fireplace flame shimmer & cloud drift animation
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
        // Soft taper along shaft length (vUv.y = 1 near window -> 0 into room)
        float along = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        // Soft edge fade across beam width
        float across = sin(vUv.x * 3.14159265);
        across = pow(max(across, 0.0), 1.6);
        // Gentle grazing-angle attenuation so beams never look like flat cards edge-on
        float facing = pow(abs(dot(vNormalView, vViewDir)), 0.45);
        float alpha = along * across * facing * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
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

  sunbeamsEnabled = true;
  brightnessMultiplier = 1.0;
  reducedMotion = false;

  private readonly pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly sunDir = new THREE.Vector3();
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly deckGlowMat: THREE.MeshStandardMaterial;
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

    // Physical sky dome with drifting clouds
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

    // Atmospheric distance fog so distant exterior hills blend naturally into the horizon
    this.scene.fog = new THREE.FogExp2('#d8e2ec', 0.0075);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();

    // High-res directional sunlight casting soft window-mullion shadows across the room
    this.sun = new THREE.DirectionalLight('#fff5e6', 3.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 36;
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.022;
    this.sun.shadow.radius = 2.6;
    this.root.add(this.sun);
    this.root.add(this.sun.target);

    // Physically accurate Window Portal RectAreaLight for soft daylight falloff + specular reflections on floor/furniture
    this.windowAreaLight = new THREE.RectAreaLight('#dceaff', 2.4, 3.2, 2.2);
    this.windowAreaLight.lookAt(0, 1.2, 0);
    this.root.add(this.windowAreaLight);

    // Sky-to-floor ambient bounce
    this.hemi = new THREE.HemisphereLight('#d6e6ff', '#8f7d6a', 0.6);
    this.root.add(this.hemi);

    // Two warm interior ceiling bounce lights
    for (let i = 0; i < 2; i++) {
      const p = new THREE.PointLight('#ffe0b5', 0, 15, 1.65);
      p.castShadow = false;
      this.fillLights.push(p);
      this.root.add(p);
    }

    // Subtle exterior terrace step LED glow
    this.deckGlowMat = new THREE.MeshStandardMaterial({
      color: '#ffdfad',
      emissive: '#ffbd69',
      emissiveIntensity: 0,
      roughness: 0.3,
    });

    // Volumetric sunbeam light shafts
    this.beamMat = createSunbeamMaterial();
    this.root.add(this.sunbeams);

    this.root.add(this.exterior);
  }

  /** Adjust shadow resolution & area-light cost by quality preset. */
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

  /** Bake a dynamic architectural PMREM reflection probe tuned to the current daylight & lamp mood. */
  private rebuildEnvironmentMap(daylight: number, golden: number, lightsOn: boolean, lampColor: THREE.Color): void {
    const bucket = `${Math.round(daylight * 5)}|${Math.round(golden * 4)}|${lightsOn ? 1 : 0}|${lampColor.getHexString()}`;
    if (bucket === this.lastEnvBucket) return;
    this.lastEnvBucket = bucket;

    const envScene = new THREE.Scene();
    const bgCol = new THREE.Color('#131926')
      .lerp(new THREE.Color('#bdd4ee'), daylight)
      .lerp(new THREE.Color('#f4a668'), golden * daylight * 0.55);
    envScene.background = bgCol;

    // Soft interior architectural shell so indoor metals & floors reflect warm walls + bright sky window
    const wallCol = new THREE.Color('#272320')
      .lerp(new THREE.Color('#d8d0c4'), daylight * 0.85)
      .lerp(lampColor, lightsOn ? 0.35 : 0);
    const floorCol = new THREE.Color('#1d1814').lerp(new THREE.Color('#8e765c'), daylight * 0.7 + (lightsOn ? 0.25 : 0));

    const boxGeo = new THREE.BoxGeometry(10, 6, 10);
    const wallMat = new THREE.MeshBasicMaterial({ color: wallCol, side: THREE.BackSide });
    const shell = new THREE.Mesh(boxGeo, wallMat);
    envScene.add(shell);

    const floorMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(10, 10),
      new THREE.MeshBasicMaterial({ color: floorCol }),
    );
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -2.98;
    envScene.add(floorMesh);

    // Bright East window emitter panel in the reflection probe
    const winCol = new THREE.Color('#1a2640')
      .lerp(new THREE.Color('#ffffff'), daylight)
      .lerp(new THREE.Color('#ffbd78'), golden * daylight * 0.65);
    const winIntensity = 0.4 + daylight * 4.8;
    const winMat = new THREE.MeshBasicMaterial({
      color: winCol.clone().multiplyScalar(winIntensity),
    });
    const winPanel = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 4.0), winMat);
    winPanel.rotation.y = -Math.PI / 2;
    winPanel.position.set(4.95, 0.2, 0);
    envScene.add(winPanel);

    // Ceiling warm softboxes when interior lamps are on
    if (lightsOn) {
      const bulbCol = lampColor.clone().multiplyScalar(3.8);
      const bulbMat = new THREE.MeshBasicMaterial({ color: bulbCol });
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

  /** Build/rebuild exterior timber terrace, pergola, planters, layered garden trees & rolling horizon hills. */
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

    const hw = room.width / 2;
    const hd = room.depth / 2;
    const H = room.height;

    // 1. Lush ground meadow + rolling distant hills
    const groundMat = new THREE.MeshStandardMaterial({ color: '#4d6140', roughness: 0.94 });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(140, 48), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.15;
    ground.receiveShadow = true;
    this.exterior.add(ground);

    const hillMat = new THREE.MeshStandardMaterial({ color: '#586c52', roughness: 0.95 });
    const hills: Array<[number, number, number, number, number]> = [
      [hw + 42, -18, 28, 8.5, 22],
      [hw + 52, 16, 34, 11.0, 26],
      [hw + 38, 38, 24, 7.0, 20],
      [-hw - 36, -32, 30, 9.0, 24],
    ];
    for (const [hx, hz, rx, ry, rz] of hills) {
      const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), hillMat);
      hill.scale.set(rx, ry, rz);
      hill.position.set(hx, -2.2, hz);
      this.exterior.add(hill);
    }

    // 2. Architectural planked cedar terrace deck outside the East (+X) window
    const deckW = 3.6;
    const deckD = room.depth + 2.8;
    const plankMat = new THREE.MeshStandardMaterial({ color: '#866649', roughness: 0.68, metalness: 0.02 });
    const subDeck = new THREE.Mesh(new THREE.BoxGeometry(deckW, 0.1, deckD), new THREE.MeshStandardMaterial({ color: '#382c22', roughness: 0.9 }));
    subDeck.position.set(hw + deckW / 2 + 0.14, -0.09, 0);
    this.exterior.add(subDeck);

    const plankCount = 16;
    const plankW = (deckW - 0.08) / plankCount;
    for (let i = 0; i < plankCount; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(plankW - 0.014, 0.032, deckD), plankMat);
      p.position.set(hw + 0.18 + plankW * (i + 0.5), -0.024, 0);
      p.receiveShadow = true;
      this.exterior.add(p);
    }

    // Warm recessed evening LED strip along outer deck edge
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.015, deckD - 0.2), this.deckGlowMat);
    ledStrip.position.set(hw + deckW + 0.12, -0.012, 0);
    this.exterior.add(ledStrip);

    // 3. Minimalist charcoal pergola overhang casting crisp slatted shadows onto the deck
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
    for (let i = 0; i <= louvers; i++) {
      const lz = -deckD / 2 + 0.15 + ((deckD - 0.3) * i) / louvers;
      const slat = new THREE.Mesh(new THREE.BoxGeometry(deckW + 0.1, 0.065, 0.035), metalMat);
      slat.position.set(hw + deckW / 2 + 0.12, H + 0.01, lz);
      slat.castShadow = true;
      this.exterior.add(slat);
    }

    // Glass balustrade along terrace perimeter
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.036, deckD), metalMat);
    topRail.position.set(pergX, 1.0, 0);
    this.exterior.add(topRail);
    const posts = Math.max(3, Math.round(deckD / 1.7));
    for (let i = 0; i <= posts; i++) {
      const z = -deckD / 2 + (deckD * i) / posts;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.036, 1.0, 0.036), metalMat);
      post.position.set(pergX, 0.5, z);
      this.exterior.add(post);
    }
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#dce9ef',
      roughness: 0.04,
      metalness: 0.06,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const balustrade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.92, deckD - 0.08), glassMat);
    balustrade.position.set(pergX, 0.5, 0);
    this.exterior.add(balustrade);

    // 4. Concrete terrace planter boxes with ornamental grasses
    const concreteMat = new THREE.MeshStandardMaterial({ color: '#b4afa6', roughness: 0.85 });
    const grassMat = new THREE.MeshStandardMaterial({ color: '#5b7646', roughness: 0.78 });
    for (const pz of [-deckD / 2 + 0.65, deckD / 2 - 0.65]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.44, 1.15), concreteMat);
      box.position.set(hw + deckW - 0.35, 0.22, pz);
      box.castShadow = true;
      box.receiveShadow = true;
      this.exterior.add(box);
      for (let g = 0; g < 14; g++) {
        const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.52 + (g % 3) * 0.14, 6), grassMat);
        tuft.position.set(hw + deckW - 0.35 + ((g % 3) - 1) * 0.12, 0.62, pz - 0.42 + (g / 13) * 0.84);
        tuft.rotation.set(((g % 5) - 2) * 0.08, g * 0.7, ((g % 3) - 1) * 0.1);
        this.exterior.add(tuft);
      }
    }

    // 5. Architectural garden trees with forked trunks & varied multi-layered foliage
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#584435', roughness: 0.92 });
    const foliageMats = [
      new THREE.MeshStandardMaterial({ color: '#47653b', roughness: 0.8 }),
      new THREE.MeshStandardMaterial({ color: '#5e7a48', roughness: 0.82 }),
      new THREE.MeshStandardMaterial({ color: '#6b8255', roughness: 0.85 }),
    ];

    const treeCoords: Array<[number, number, number, boolean]> = [
      [hw + 6.4, -hd * 0.75, 1.2, false],
      [hw + 8.6, 0.35, 1.45, false],
      [hw + 6.2, hd * 0.95, 1.05, true],
      [hw + 11.2, -3.2, 1.55, false],
      [hw + 12.8, 2.8, 1.4, true],
      [hw + 16.5, -0.8, 1.75, false],
      [-hw - 8, -hd - 6, 1.3, false],
      [0.8, -hd - 7.5, 1.25, true],
    ];
    for (let idx = 0; idx < treeCoords.length; idx++) {
      const [tx, tz, sc, cypress] = treeCoords[idx];
      const tree = new THREE.Group();

      if (cypress) {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * sc, 0.11 * sc, 1.1 * sc, 8), trunkMat);
        trunk.position.y = 0.55 * sc;
        tree.add(trunk);
        const crownMat = foliageMats[idx % foliageMats.length];
        for (let tier = 0; tier < 5; tier++) {
          const r = (0.58 - tier * 0.09) * sc;
          const cone = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), crownMat);
          cone.scale.set(0.75, 1.65, 0.75);
          cone.position.y = (1.35 + tier * 0.62) * sc;
          cone.castShadow = true;
          tree.add(cone);
        }
      } else {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08 * sc, 0.15 * sc, 2.2 * sc, 10), trunkMat);
        trunk.position.y = 1.1 * sc;
        trunk.castShadow = true;
        tree.add(trunk);

        // Two angled branches
        for (const sb of [-1, 1]) {
          const br = new THREE.Mesh(new THREE.CylinderGeometry(0.035 * sc, 0.065 * sc, 1.15 * sc, 8), trunkMat);
          br.position.set(sb * 0.32 * sc, 2.05 * sc, sb * 0.14 * sc);
          br.rotation.z = -sb * 0.52;
          tree.add(br);
        }

        const puffs: Array<[number, number, number, number, number]> = [
          [0, 2.75, 0, 1.05, 0],
          [-0.68, 2.42, 0.35, 0.82, 1],
          [0.65, 2.48, -0.32, 0.86, 2],
          [0.15, 3.25, 0.22, 0.78, 1],
          [-0.25, 2.55, -0.58, 0.72, 0],
          [0.35, 2.6, 0.55, 0.7, 2],
        ];
        for (const [px, py, pz, r, mIdx] of puffs) {
          const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(r * sc, 2), foliageMats[(idx + mIdx) % foliageMats.length]);
          puff.scale.set(1.15, 0.82, 1.1);
          puff.position.set(px * sc, py * sc, pz * sc);
          puff.castShadow = true;
          tree.add(puff);
        }
      }

      tree.position.set(tx, -0.15, tz);
      this.exterior.add(tree);
    }

    // Sculpted garden privacy hedge
    const hedge = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.35, deckD + 10), foliageMats[0]);
    hedge.position.set(hw + 5.3, 0.52, 0);
    hedge.receiveShadow = true;
    this.exterior.add(hedge);

    // Rebuild volumetric sunbeam planes sized to the East window bays
    this.rebuildSunbeams(room);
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

    // Create crossed soft planes per window bay so rays read softly from every angle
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

  /** Synchronise sun, sky, RectAreaLight portal, volumetric sunbeams, PMREM IBL, ceiling lights & placed lamps. */
  update(room: RoomConfig, sceneRoot: THREE.Object3D): void {
    this.rebuildExterior(room);

    const extent = Math.max(room.width, room.depth) * 0.85 + 2.2;
    this.sun.shadow.camera.left = -extent;
    this.sun.shadow.camera.right = extent;
    this.sun.shadow.camera.top = extent;
    this.sun.shadow.camera.bottom = -extent;
    this.sun.shadow.camera.updateProjectionMatrix();

    // Solar elevation & azimuth from timeOfDay (6 = sunrise, 12 = noon, 19 = sunset)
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
    this.sun.position.copy(this.sunDir).multiplyScalar(16);
    this.sun.target.position.set(0, 0.6, 0);
    this.sun.target.updateMatrixWorld();

    const daylight = THREE.MathUtils.smoothstep(clampedElev, -0.05, 0.25);
    const golden = 1 - THREE.MathUtils.smoothstep(clampedElev, 0.05, 0.48);
    this.lastDaylight = daylight;

    // Sun light
    const sunCol = new THREE.Color('#fff9f0').lerp(new THREE.Color('#ff9848'), golden * 0.88);
    this.sun.color.copy(sunCol);
    this.sun.intensity = daylight * (3.9 - golden * 1.0);

    // Physical Window Portal RectAreaLight aligned with the East panoramic window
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

    // Volumetric sunbeams oriented along incoming sun ray (-sunDir)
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

    // Atmospheric distance fog color follows sky horizon
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color
        .set('#141c2c')
        .lerp(new THREE.Color('#d4e0ec'), daylight)
        .lerp(new THREE.Color('#e8b88c'), golden * daylight * 0.55);
    }

    // Hemisphere ambient
    const skyCol = new THREE.Color('#182238').lerp(new THREE.Color('#d0e3ff'), daylight);
    const groundCol = new THREE.Color('#1c1816').lerp(new THREE.Color('#a48e76'), daylight);
    this.hemi.color.copy(skyCol);
    this.hemi.groundColor.copy(groundCol);
    this.hemi.intensity = 0.14 + daylight * 0.62 + (room.lightsOn ? 0.16 : 0);

    // Artificial lights (Kelvin)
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

    // Exterior terrace evening LED strip
    this.deckGlowMat.emissiveIntensity = (1 - daylight * 0.75) * (room.lightsOn ? 2.2 : 0.8);

    // Emissive lamp shades, bulbs, downlights & ceiling cove strip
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

    // Placed product lights & cached animated fireplace nodes (zero per-frame traversal!)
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

    // Update sky-synced PMREM environment reflections
    this.rebuildEnvironmentMap(daylight, golden, room.lightsOn, lampColor);
    this.scene.environmentIntensity = 0.24 + daylight * 0.44 + lampFactor * 0.24;
    this.renderer.toneMappingExposure = room.exposure * this.brightnessMultiplier;
  }

  /** Lightweight O(k) per-frame ambient animation (zero scene traversal). */
  animate(dt: number, nowMs: number): void {
    if (this.reducedMotion) return;

    const u = this.sky.material.uniforms;
    if (u.time) {
      u.time.value += dt * 0.35;
    }

    if (this.cachedFireLights.length === 0 && this.cachedFlames.length === 0) return;

    const t = nowMs * 0.001;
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
  }
}
