import * as THREE from 'three';
import type { RoomConfig } from '../types';
import { materials } from './Materials';
import { applyMetricUV, disposeObject } from './geometry';
import { glowMaterials } from '../products/builders';

/**
 * Architectural room generator.
 *
 * Walls follow the order in RoomConfig:
 *   0 = North (-Z)
 *   1 = East  (+X) — includes a grand architectural panoramic window looking out onto the terrace
 *   2 = South (+Z)
 *   3 = West  (-X)
 *
 * Interior wall planes use `FrontSide` so orbiting outside automatically acts as
 * a cutaway dollhouse view, while `shadowSide = THREE.DoubleSide` keeps crisp
 * sunlight shadows streaming cleanly through the East window opening.
 */

export interface WindowOpening {
  /** Centre along Z on the East wall. */
  centerZ: number;
  width: number;
  sillY: number;
  headY: number;
}

export class ArchitecturalRoom {
  readonly root = new THREE.Group();
  readonly floorMeshes: THREE.Mesh[] = [];
  readonly wallMeshes: THREE.Mesh[] = [];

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

  constructor() {
    this.root.name = 'ArchitecturalRoom';
    this.downlightMat = materials.custom('ceiling-downlight', () => {
      const m = new THREE.MeshStandardMaterial({
        color: '#f5f2ec',
        emissive: '#ffe0b3',
        emissiveIntensity: 0,
        roughness: 0.25,
      });
      glowMaterials.add(m);
      return m;
    });
  }

  getWindowOpening(room: RoomConfig): WindowOpening {
    const winW = Math.min(room.depth * 0.64, Math.max(1.4, room.depth - 1.3));
    const sillY = 0.22;
    const headY = Math.max(sillY + 1.2, room.height - 0.34);
    return { centerZ: 0, width: winW, sillY, headY };
  }

  /** Build or update the room from config. Rebuilds geometry only when dimensions change. */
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
  }

  private makeWallPlane(w: number, h: number, wallIndex: number): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(Math.max(0.01, w), Math.max(0.01, h));
    // Metric UV anchored to panel dimensions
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

    // 1. Floor (metric UVs so wood planks, marble veins & tiles keep true physical scale)
    const floorGeo = new THREE.PlaneGeometry(W, D);
    floorGeo.rotateX(-Math.PI / 2);
    applyMetricUV(floorGeo);
    this.floorMesh = new THREE.Mesh(floorGeo);
    this.floorMesh.receiveShadow = true;
    this.floorMesh.userData.isFloor = true;
    this.floorMeshes.push(this.floorMesh);
    this.root.add(this.floorMesh);

    // Subtle soft ambient occlusion border along wall-floor perimeter so edges feel grounded
    const aoTex = this.createFloorAOTexture();
    const aoGeo = new THREE.PlaneGeometry(W, D);
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const aoMesh = new THREE.Mesh(aoGeo, aoMat);
    aoMesh.position.y = 0.001;
    aoMesh.raycast = () => {};
    this.root.add(aoMesh);

    // 2. Ceiling (FrontSide facing downward, casts roof shadow so sun only enters via windows)
    const ceilGeo = new THREE.PlaneGeometry(W, D);
    ceilGeo.rotateX(Math.PI / 2);
    this.ceilingMesh = new THREE.Mesh(ceilGeo);
    this.ceilingMesh.position.y = H;
    this.ceilingMesh.castShadow = true;
    this.ceilingMesh.receiveShadow = true;
    this.root.add(this.ceilingMesh);

    // Recessed architectural ceiling downlights (2x2 or 3x2 grid depending on size)
    const cols = W >= 7 ? 3 : 2;
    const rows = D >= 7 ? 3 : 2;
    const bezelMat = materials.paint('#e5e2dc', 0.45);
    for (let cx = 0; cx < cols; cx++) {
      for (let cz = 0; cz < rows; cz++) {
        const lx = -hw + (W * (cx + 0.5)) / cols;
        const lz = -hd + (D * (cz + 0.5)) / rows;
        const bezel = new THREE.Mesh(new THREE.RingGeometry(0.042, 0.062, 28), bezelMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.position.set(lx, H - 0.003, lz);
        this.root.add(bezel);

        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.042, 24), this.downlightMat);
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

    // Wall 1: East (+X), faces -X, with a recessed architectural panoramic window opening
    const win = this.getWindowOpening(room);
    const zMin = win.centerZ - win.width / 2;
    const zMax = win.centerZ + win.width / 2;
    const leftW = zMin - -hd;
    const rightW = hd - zMax;
    const topH = H - win.headY;
    const botH = win.sillY;

    // Left pier (north side of East wall)
    if (leftW > 0.01) {
      const m = this.makeWallPlane(leftW, H, 1);
      m.rotation.y = -Math.PI / 2;
      m.position.set(hw, H / 2, -hd + leftW / 2);
      this.wallGroups[1].add(m);
    }
    // Right pier (south side of East wall)
    if (rightW > 0.01) {
      const m = this.makeWallPlane(rightW, H, 1);
      m.rotation.y = -Math.PI / 2;
      m.position.set(hw, H / 2, zMax + rightW / 2);
      this.wallGroups[1].add(m);
    }
    // Header above window
    if (topH > 0.01) {
      const m = this.makeWallPlane(win.width, topH, 1);
      m.rotation.y = -Math.PI / 2;
      m.position.set(hw, win.headY + topH / 2, win.centerZ);
      this.wallGroups[1].add(m);
    }
    // Apron below window
    if (botH > 0.01) {
      const m = this.makeWallPlane(win.width, botH, 1);
      m.rotation.y = -Math.PI / 2;
      m.position.set(hw, botH / 2, win.centerZ);
      this.wallGroups[1].add(m);
    }

    // Window architectural depth reveals (22cm thick wall opening) + dark bronze/charcoal frame + glass
    const wallT = 0.22;
    const frameMat = materials.custom('window-frame', () =>
      new THREE.MeshStandardMaterial({ color: '#26282b', metalness: 0.65, roughness: 0.35 }),
    );
    const winH = win.headY - win.sillY;

    // Deep sill, lintel and side reveals (painted in trim colour)
    const sill = this.makeBox(wallT + 0.04, 0.032, win.width + 0.06, undefined, true);
    sill.position.set(hw + wallT / 2 - 0.015, win.sillY, win.centerZ);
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

    // Outer aluminium frame + vertical mullions (cast crisp geometric sunlight shadows!)
    const frameX = hw + wallT * 0.58;
    const ft = 0.045;
    const fd = 0.065;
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
    }

    // Reflective architectural window glass (non-shadow-casting so sunlight passes cleanly!)
    const glassMat = materials.custom('window-glass', () =>
      new THREE.MeshPhysicalMaterial({
        color: '#e6f2f8',
        roughness: 0.04,
        metalness: 0.05,
        transparent: true,
        opacity: 0.14,
        depthWrite: false,
        reflectivity: 0.9,
      }),
    );
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(win.width - ft, winH - ft), glassMat);
    glass.rotation.y = -Math.PI / 2;
    glass.position.set(frameX, win.sillY + winH / 2, win.centerZ);
    glass.castShadow = false;
    glass.receiveShadow = false;
    glass.raycast = () => {};
    this.root.add(glass);

    // 4. Baseboards (skirting boards) & delicate ceiling crown moulding (parented to each wall group so Orbit cutaway hides them cleanly)
    const baseH = 0.11;
    const baseT = 0.016;
    const addWallTrim = (wallIndex: number, w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = this.makeBox(w, h, d, undefined, false);
      m.position.set(x, y, z);
      this.trimMeshes.push(m);
      this.wallGroups[wallIndex].add(m);
    };

    // Baseboards per wall (0=North, 1=East, 2=South, 3=West)
    addWallTrim(0, W, baseH, baseT, 0, baseH / 2, -hd + baseT / 2);
    addWallTrim(1, baseT, baseH, D, hw - baseT / 2, baseH / 2, 0);
    addWallTrim(2, W, baseH, baseT, 0, baseH / 2, hd - baseT / 2);
    addWallTrim(3, baseT, baseH, D, -hw + baseT / 2, baseH / 2, 0);

    // Subtle ceiling cove/crown trim per wall
    const crownH = 0.045;
    const crownT = 0.035;
    addWallTrim(0, W, crownH, crownT, 0, H - crownH / 2, -hd + crownT / 2);
    addWallTrim(1, crownT, crownH, D, hw - crownT / 2, H - crownH / 2, 0);
    addWallTrim(2, W, crownH, crownT, 0, H - crownH / 2, hd - crownT / 2);
    addWallTrim(3, crownT, crownH, D, -hw + crownT / 2, H - crownH / 2, 0);
  }

  /**
   * When viewing from outside the room (Orbit dollhouse cutaway), hide the
   * near walls' trims so no floating baseboards/crown moulding cross the view.
   */
  updateCutaway(cameraPos: THREE.Vector3, room: RoomConfig): void {
    const hw = room.width / 2;
    const hd = room.depth / 2;
    const hideN = cameraPos.z < -hd - 0.05;
    const hideE = cameraPos.x > hw + 0.05;
    const hideS = cameraPos.z > hd + 0.05;
    const hideW = cameraPos.x < -hw - 0.05;

    const flags = [hideN, hideE, hideS, hideW];
    for (let i = 0; i < 4; i++) {
      for (const child of this.wallGroups[i].children) {
        if (child instanceof THREE.Mesh && child.userData.selectable !== 'wall') {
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
    const trimMat = materials.paint(room.trimColor, 0.42);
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

  private createFloorAOTexture(): THREE.CanvasTexture {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, size, size);
      const border = 26;
      const drawEdge = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, 'rgba(18,14,10,0.62)');
        g.addColorStop(0.45, 'rgba(18,14,10,0.18)');
        g.addColorStop(1, 'rgba(18,14,10,0)');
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
