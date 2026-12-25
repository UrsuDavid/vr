import * as THREE from 'three';
import type { RoomConfig } from '../types';
import { materials } from './Materials';
import { applyMetricUV, disposeObject } from './geometry';
import { glowMaterials } from '../products/builders';

/**
 * Architectural room generator with photorealistic detailing:
 *  - 4 independently customisable walls (colour + PBR finish)
 *  - Panoramic recessed East window with double-track dark aluminium mullions,
 *    sliding door handle hardware, deep painted sill & lintel
 *  - Subtle architectural corner & ceiling-perimeter ambient occlusion shading
 *  - Recessed architectural LED ceiling cove light strip + recessed downlights
 *  - Baseboards & crown moulding cleanly grouped per wall for automatic Orbit cutaway
 */

export interface WindowOpening {
  centerZ: number;
  width: number;
  sillY: number;
  headY: number;
}

export class ArchitecturalRoom {
  readonly root = new THREE.Group();
  readonly floorMeshes: THREE.Mesh[] = [];
  readonly wallMeshes: THREE.Mesh[] = [];

  autoCutaway = true;

  private wallGroups: [THREE.Group, THREE.Group, THREE.Group, THREE.Group] = [
    new THREE.Group(),
    new THREE.Group(),
    new THREE.Group(),
    new THREE.Group(),
  ];
  private floorMesh: THREE.Mesh | null = null;
  private ceilingMesh: THREE.Mesh | null = null;
  private trimMeshes: THREE.Mesh[] = [];
  private dimsKey = '';
  private downlightMat: THREE.MeshStandardMaterial;
  private coveMat: THREE.MeshStandardMaterial;
  private edgeAOTex: THREE.CanvasTexture;

  constructor() {
    this.root.name = 'ArchitecturalRoom';
    this.downlightMat = materials.custom('ceiling-downlight', () => {
      const m = new THREE.MeshStandardMaterial({
        name: 'ceiling-downlight',
        color: '#f5f2ec',
        emissive: '#ffe0b3',
        emissiveIntensity: 0,
        roughness: 0.22,
      });
      glowMaterials.add(m);
      return m;
    });
    this.coveMat = materials.custom('ceiling-cove', () => {
      const m = new THREE.MeshStandardMaterial({
        name: 'ceiling-cove',
        color: '#fff3df',
        emissive: '#ffda9e',
        emissiveIntensity: 0,
        roughness: 0.3,
      });
      glowMaterials.add(m);
      return m;
    });
    this.edgeAOTex = this.createLinearAOTexture();
  }

  getWindowOpening(room: RoomConfig): WindowOpening {
    const winW = Math.min(room.depth * 0.64, Math.max(1.4, room.depth - 1.3));
    const sillY = 0.22;
    const headY = Math.max(sillY + 1.2, room.height - 0.34);
    return { centerZ: 0, width: winW, sillY, headY };
  }

  update(room: RoomConfig): void {
    const key = `${room.width.toFixed(2)}|${room.depth.toFixed(2)}|${room.height.toFixed(2)}`;
    if (key !== this.dimsKey) {
      this.dimsKey = key;
      this.rebuildGeometry(room);
    }
    this.applyMaterials(room);
  }

  private clear(): void {
    while (this.root.children.length > 0) {
      const c = this.root.children[0];
      this.root.remove(c);
      disposeObject(c);
    }
    this.floorMeshes.length = 0;
    this.wallMeshes.length = 0;
    this.trimMeshes.length = 0;
    this.floorMesh = null;
    this.ceilingMesh = null;
    this.lastCutawayMask = -1;
  }

  private makeWallPlane(w: number, h: number, wallIndex: number): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(Math.max(0.01, w), Math.max(0.01, h));
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h);
    }
    const mesh = new THREE.Mesh(geo);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.selectable = 'wall';
    mesh.userData.wallIndex = wallIndex;
    this.wallMeshes.push(mesh);
    return mesh;
  }

  private makeBox(w: number, h: number, d: number, mat?: THREE.Material, castShadow = true): THREE.Mesh {
    const geo = applyMetricUV(new THREE.BoxGeometry(Math.max(0.004, w), Math.max(0.004, h), Math.max(0.004, d)));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  }

  private rebuildGeometry(room: RoomConfig): void {
    this.clear();

    const { width: W, depth: D, height: H } = room;
    const hw = W / 2;
    const hd = D / 2;

    // 1. Floor
    const floorGeo = new THREE.PlaneGeometry(W, D);
    floorGeo.rotateX(-Math.PI / 2);
    applyMetricUV(floorGeo);
    this.floorMesh = new THREE.Mesh(floorGeo);
    this.floorMesh.receiveShadow = true;
    this.floorMesh.userData.isFloor = true;
    this.floorMeshes.push(this.floorMesh);
    this.root.add(this.floorMesh);

    // Rich perimeter floor AO so wall-floor junctions look deeply grounded
    const aoTex = this.createFloorAOTexture();
    const aoGeo = new THREE.PlaneGeometry(W, D);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const aoMesh = new THREE.Mesh(aoGeo, aoMat);
    aoMesh.position.y = 0.0012;
    aoMesh.raycast = () => {};
    this.root.add(aoMesh);

    // 2. Ceiling (FrontSide facing down so Orbit top-down view stays open)
    const ceilGeo = new THREE.PlaneGeometry(W, D);
    ceilGeo.rotateX(Math.PI / 2);
    this.ceilingMesh = new THREE.Mesh(ceilGeo);
    this.ceilingMesh.position.y = H;
    this.ceilingMesh.castShadow = true;
    this.ceilingMesh.receiveShadow = true;
    this.root.add(this.ceilingMesh);

    // Recessed architectural ceiling downlights (deep dark baffle + glowing lens)
    const cols = W >= 7 ? 3 : 2;
    const rows = D >= 7 ? 3 : 2;
    const bezelMat = materials.paint('#ebe7e0', 0.42);
    const baffleMat = materials.paint('#242321', 0.85);
    for (let cx = 0; cx < cols; cx++) {
      for (let cz = 0; cz < rows; cz++) {
        const lx = -hw + (W * (cx + 0.5)) / cols;
        const lz = -hd + (D * (cz + 0.5)) / rows;
        const bezel = new THREE.Mesh(new THREE.RingGeometry(0.044, 0.068, 32), bezelMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.position.set(lx, H - 0.003, lz);
        this.root.add(bezel);

        const baffle = new THREE.Mesh(new THREE.RingGeometry(0.036, 0.044, 28), baffleMat);
        baffle.rotation.x = Math.PI / 2;
        baffle.position.set(lx, H - 0.0035, lz);
        this.root.add(baffle);

        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.036, 24), this.downlightMat);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(lx, H - 0.004, lz);
        this.root.add(lens);
      }
    }

    // 3. Four walls
    this.wallGroups = [new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group()];
    for (const wg of this.wallGroups) this.root.add(wg);

    // Wall 0: North (-Z), faces +Z
    const north = this.makeWallPlane(W, H, 0);
    north.position.set(0, H / 2, -hd);
    this.wallGroups[0].add(north);

    // Wall 2: South (+Z), faces -Z
    const south = this.makeWallPlane(W, H, 2);
    south.rotation.y = Math.PI;
    south.position.set(0, H / 2, hd);
    this.wallGroups[2].add(south);

    // Wall 3: West (-X), faces +X
    const west = this.makeWallPlane(D, H, 3);
    west.rotation.y = Math.PI / 2;
    west.position.set(-hw, H / 2, 0);
    this.wallGroups[3].add(west);

    // Wall 1: East (+X), faces -X, with panoramic architectural window opening
    const win = this.getWindowOpening(room);
    const zMin = win.centerZ - win.width / 2;
    const zMax = win.centerZ + win.width / 2;
    const leftW = zMin - -hd;
    const rightW = hd - zMax;
    const topH = H - win.headY;
    const botH = win.sillY;

    if (leftW > 0.01) {
      const m = this.makeWallPlane(leftW, H, 1);
      m.rotation.y = -Math.PI / 2;
      m.position.set(hw, H / 2, -hd + leftW / 2);
      this.wallGroups[1].add(m);
    }
    if (rightW > 0.01) {
      const m = this.makeWallPlane(rightW, H, 1);
      m.rotation.y = -Math.PI / 2;
      m.position.set(hw, H / 2, zMax + rightW / 2);
      this.wallGroups[1].add(m);
    }
    if (topH > 0.01) {
      const m = this.makeWallPlane(win.width, topH, 1);
      m.rotation.y = -Math.PI / 2;
      m.position.set(hw, win.headY + topH / 2, win.centerZ);
      this.wallGroups[1].add(m);
    }
    if (botH > 0.01) {
      const m = this.makeWallPlane(win.width, botH, 1);
      m.rotation.y = -Math.PI / 2;
      m.position.set(hw, botH / 2, win.centerZ);
      this.wallGroups[1].add(m);
    }

    // Window architectural depth reveals (24cm wall reveal) + double-track dark bronze/charcoal aluminium frame
    const wallT = 0.24;
    const frameMat = materials.custom('window-frame', () =>
      new THREE.MeshStandardMaterial({ color: '#222427', metalness: 0.72, roughness: 0.3 }),
    );
    const handleMat = materials.custom('window-handle', () =>
      new THREE.MeshStandardMaterial({ color: '#c9a45c', metalness: 0.9, roughness: 0.22 }),
    );
    const winH = win.headY - win.sillY;

    const sill = this.makeBox(wallT + 0.05, 0.036, win.width + 0.08, undefined, true);
    sill.position.set(hw + wallT / 2 - 0.02, win.sillY, win.centerZ);
    this.trimMeshes.push(sill);
    this.root.add(sill);

    const lintel = this.makeBox(wallT, 0.024, win.width, undefined, true);
    lintel.position.set(hw + wallT / 2, win.headY, win.centerZ);
    this.trimMeshes.push(lintel);
    this.root.add(lintel);

    for (const sz of [zMin, zMax]) {
      const reveal = this.makeBox(wallT, winH, 0.024, undefined, true);
      reveal.position.set(hw + wallT / 2, win.sillY + winH / 2, sz);
      this.trimMeshes.push(reveal);
      this.root.add(reveal);
    }

    const frameX = hw + wallT * 0.58;
    const ft = 0.048;
    const fd = 0.072;
    const addFrame = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = this.makeBox(w, h, d, frameMat, true);
      m.position.set(x, y, z);
      this.root.add(m);
    };
    addFrame(fd, ft, win.width, frameX, win.headY - ft / 2, win.centerZ);
    addFrame(fd, ft, win.width, frameX, win.sillY + ft / 2, win.centerZ);
    addFrame(fd, winH, ft, frameX, win.sillY + winH / 2, zMin + ft / 2);
    addFrame(fd, winH, ft, frameX, win.sillY + winH / 2, zMax - ft / 2);

    const bays = win.width >= 3.0 ? 3 : 2;
    for (let b = 1; b < bays; b++) {
      const mz = zMin + (win.width * b) / bays;
      addFrame(fd * 0.85, winH, ft * 0.85, frameX, win.sillY + winH / 2, mz);
      // Slim brass architectural sliding-door pull handle on the first mullion
      if (b === 1) {
        const handle = this.makeBox(0.022, 0.24, 0.016, handleMat, false);
        handle.position.set(frameX - fd * 0.55, 1.08, mz - 0.055);
        this.root.add(handle);
      }
    }

    // Subtle reflective architectural glazing
    const glassMat = materials.custom('window-glass', () =>
      new THREE.MeshPhysicalMaterial({
        color: '#e6f2f8',
        roughness: 0.03,
        metalness: 0.06,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
        reflectivity: 0.95,
      }),
    );
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(win.width - ft, winH - ft), glassMat);
    glass.rotation.y = -Math.PI / 2;
    glass.position.set(frameX, win.sillY + winH / 2, win.centerZ);
    glass.castShadow = false;
    glass.receiveShadow = false;
    glass.raycast = () => {};
    this.root.add(glass);

    // 4. Baseboards, crown moulding, warm recessed LED ceiling cove strip & corner AO strips (per wall)
    const baseH = 0.115;
    const baseT = 0.018;
    const addWallTrim = (wallIndex: number, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = this.makeBox(w, h, d, undefined, false);
      m.position.set(x, y, z);
      this.trimMeshes.push(m);
      this.wallGroups[wallIndex].add(m);
    };

    // Baseboards
    addWallTrim(0, W, baseH, baseT, 0, baseH / 2, -hd + baseT / 2);
    addWallTrim(1, baseT, baseH, D, hw - baseT / 2, baseH / 2, 0);
    addWallTrim(2, W, baseH, baseT, 0, baseH / 2, hd - baseT / 2);
    addWallTrim(3, baseT, baseH, D, -hw + baseT / 2, baseH / 2, 0);

    // Crown shadow-gap ledge + warm architectural LED cove strip tucked just below the ceiling
    const crownH = 0.042;
    const crownT = 0.048;
    addWallTrim(0, W, crownH, crownT, 0, H - 0.075, -hd + crownT / 2);
    addWallTrim(1, crownT, crownH, D, hw - crownT / 2, H - 0.075, 0);
    addWallTrim(2, W, crownH, crownT, 0, H - 0.075, hd - crownT / 2);
    addWallTrim(3, crownT, crownH, D, -hw + crownT / 2, H - 0.075, 0);

    const addCoveStrip = (wallIndex: number, w: number, d: number, x: number, z: number) => {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.014, d), this.coveMat);
      strip.position.set(x, H - 0.046, z);
      strip.raycast = () => {};
      this.wallGroups[wallIndex].add(strip);
    };
    addCoveStrip(0, W - 0.1, 0.016, 0, -hd + 0.026);
    addCoveStrip(1, 0.016, D - 0.1, hw - 0.026, 0);
    addCoveStrip(2, W - 0.1, 0.016, 0, hd - 0.026);
    addCoveStrip(3, 0.016, D - 0.1, -hw + 0.026, 0);

    // Architectural corner crevice AO gradients along top & vertical edges of each solid wall
    const aoStripMat = new THREE.MeshBasicMaterial({
      map: this.edgeAOTex,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const addCornerAO = (wallIndex: number, w: number, h: number, pos: [number, number, number], rotY: number, rotZ = 0) => {
      const g = new THREE.PlaneGeometry(w, h);
      const m = new THREE.Mesh(g, aoStripMat);
      m.position.set(pos[0], pos[1], pos[2]);
      m.rotation.set(0, rotY, rotZ);
      m.raycast = () => {};
      this.wallGroups[wallIndex].add(m);
    };

    const aoSpan = 0.26;
    // Top ceiling-wall junction AO on North, South, West
    addCornerAO(0, W, aoSpan, [0, H - aoSpan / 2, -hd + 0.002], 0, 0);
    addCornerAO(2, W, aoSpan, [0, H - aoSpan / 2, hd - 0.002], Math.PI, 0);
    addCornerAO(3, D, aoSpan, [-hw + 0.002, H - aoSpan / 2, 0], Math.PI / 2, 0);

    // Vertical wall-corner AO strips (left/right edges of North, South, West)
    addCornerAO(0, H, aoSpan, [-hw + aoSpan / 2, H / 2, -hd + 0.0025], 0, Math.PI / 2);
    addCornerAO(0, H, aoSpan, [hw - aoSpan / 2, H / 2, -hd + 0.0025], 0, -Math.PI / 2);
    addCornerAO(3, H, aoSpan, [-hw + 0.0025, H / 2, -hd + aoSpan / 2], Math.PI / 2, -Math.PI / 2);
    addCornerAO(3, H, aoSpan, [-hw + 0.0025, H / 2, hd - aoSpan / 2], Math.PI / 2, Math.PI / 2);
    addCornerAO(2, H, aoSpan, [-hw + aoSpan / 2, H / 2, hd - 0.0025], Math.PI, -Math.PI / 2);
    addCornerAO(2, H, aoSpan, [hw - aoSpan / 2, H / 2, hd - 0.0025], Math.PI, Math.PI / 2);
  }

  private lastCutawayMask = -1;

  /**
   * When viewing from outside the room (Orbit dollhouse cutaway), hide the
   * near walls' trims & cove strips so no floating architecture crosses the view.
   */
  updateCutaway(cameraPos: THREE.Vector3, room: RoomConfig): void {
    const hw = room.width / 2;
    const hd = room.depth / 2;
    const hideN = this.autoCutaway && cameraPos.z < -hd - 0.05;
    const hideE = this.autoCutaway && cameraPos.x > hw + 0.05;
    const hideS = this.autoCutaway && cameraPos.z > hd + 0.05;
    const hideW = this.autoCutaway && cameraPos.x < -hw - 0.05;

    const mask = (hideN ? 1 : 0) | (hideE ? 2 : 0) | (hideS ? 4 : 0) | (hideW ? 8 : 0);
    if (mask === this.lastCutawayMask) return;
    this.lastCutawayMask = mask;

    const flags = [hideN, hideE, hideS, hideW];
    for (let i = 0; i < 4; i++) {
      for (const child of this.wallGroups[i].children) {
        if (child instanceof THREE.Mesh) {
          child.visible = !flags[i];
        }
      }
    }
  }

  private applyMaterials(room: RoomConfig): void {
    if (this.floorMesh) {
      this.floorMesh.material = materials.floor(room.floor, room.floorTint);
    }
    if (this.ceilingMesh) {
      const cMat = materials.paint(room.ceilingColor, 0.92);
      cMat.shadowSide = THREE.DoubleSide;
      this.ceilingMesh.material = cMat;
    }
    const trimMat = materials.paint(room.trimColor, 0.38);
    for (const tm of this.trimMeshes) {
      tm.material = trimMat;
    }
    for (let i = 0; i < 4; i++) {
      const wCfg = room.walls[i];
      const mat = materials.wall(wCfg.finish, wCfg.color);
      mat.shadowSide = THREE.DoubleSide;
      for (const child of this.wallGroups[i].children) {
        if (child instanceof THREE.Mesh && child.userData.selectable === 'wall') {
          child.material = mat;
        }
      }
    }
  }

  private createLinearAOTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0, 'rgba(14,12,10,0.75)');
      g.addColorStop(0.35, 'rgba(14,12,10,0.22)');
      g.addColorStop(1, 'rgba(14,12,10,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 16, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }

  private createFloorAOTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, size, size);
      const border = 30;
      const drawEdge = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, 'rgba(16,13,10,0.68)');
        g.addColorStop(0.42, 'rgba(16,13,10,0.2)');
        g.addColorStop(1, 'rgba(16,13,10,0)');
        ctx.fillStyle = g;
        ctx.fillRect(rx, ry, rw, rh);
      };
      drawEdge(0, 0, 0, border, 0, 0, size, border);
      drawEdge(0, size, 0, size - border, 0, size - border, size, border);
      drawEdge(0, 0, border, 0, 0, 0, border, size);
      drawEdge(size, 0, size - border, 0, size - border, 0, border, size);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }
}
