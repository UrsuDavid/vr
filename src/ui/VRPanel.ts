import * as THREE from 'three';
import {
  FLOOR_KINDS,
  PRODUCT_CATEGORIES,
  WALL_FINISHES,
  WALL_NAMES,
  type FloorKind,
  type Product,
  type ProductCategory,
} from '../types';
import { getProduct, getProductsForCountry } from '../data/catalog';
import { PRESETS, type Store } from '../state/Store';
import type { SettingsStore } from '../state/Settings';

/**
 * Interactive 3D diegetic tablet panel rendered inside WebXR VR sessions.
 *
 * Users aim their VR controller laser at the tablet and pull the trigger to:
 *  - Browse company products by category and spawn them into the room
 *  - Customize the selected product (size, scale, primary/accent colour & material, rotate, duplicate, delete)
 *  - Customize any wall colour & finish, floor material, room size, and daylight / lighting
 *  - Switch room presets or undo/redo
 */

type TabId = 'catalog' | 'item' | 'room' | 'presets';

interface HitRect {
  x: number;
  y: number;
  w: number;
  h: number;
  id: string;
  action: () => void;
}

const W = 1024;
const H = 700;

const WALL_SWATCHES = [
  '#f5f2ec',
  '#ebe4d8',
  '#d7cfc4',
  '#c8c4bc',
  '#8f9e86',
  '#5e7066',
  '#394640',
  '#2c3645',
  '#b87a5e',
  '#8f523e',
  '#2d2d30',
];

const FLOOR_LABELS: Record<FloorKind, string> = {
  oakPlanks: 'Oak',
  walnutPlanks: 'Walnut',
  chevron: 'Chevron',
  marble: 'Marble',
  concrete: 'Concrete',
  tiles: 'Tiles',
  carpet: 'Carpet',
};

export class VRPanel {
  readonly root = new THREE.Group();
  readonly screenMesh: THREE.Mesh;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private hitRects: HitRect[] = [];
  private hoveredId: string | null = null;

  private tab: TabId = 'catalog';
  private category: ProductCategory = 'Sofas';
  private wallTarget: number | 'all' = 0;
  private spawnCallback: ((product: Product) => void) | null = null;

  constructor(private readonly store: Store, private readonly settings: SettingsStore) {
    this.root.name = 'VRPanel';
    this.root.visible = false;

    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('VRPanel: failed to acquire 2D canvas context');
    this.ctx = ctx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const panelW = 0.78;
    const panelH = (panelW * H) / W;

    // Dark slim architectural bezel
    const frameGeo = new THREE.BoxGeometry(panelW + 0.024, panelH + 0.024, 0.014);
    const frameMat = new THREE.MeshStandardMaterial({ color: '#1b1a18', roughness: 0.45, metalness: 0.3 });
    const frame = new THREE.Mesh(frameGeo, frameMat);
    frame.position.z = -0.008;
    frame.raycast = () => {};
    this.root.add(frame);

    const screenGeo = new THREE.PlaneGeometry(panelW, panelH);
    const screenMat = new THREE.MeshBasicMaterial({ map: this.texture });
    this.screenMesh = new THREE.Mesh(screenGeo, screenMat);
    this.screenMesh.userData.isVRPanel = true;
    this.root.add(this.screenMesh);

    let lastSelKey = '';
    this.store.subscribe(() => {
      const sel = this.store.selection;
      const selKey = sel ? (sel.kind === 'item' ? `i:${sel.uid}` : `w:${sel.index}`) : '';
      if (selKey !== lastSelKey) {
        lastSelKey = selKey;
        if (sel?.kind === 'item') this.tab = 'item';
        else if (sel?.kind === 'wall') {
          this.wallTarget = sel.index;
          this.tab = 'room';
        }
      }
      if (this.root.visible) this.render();
    });

    this.settings.subscribe(() => {
      if (this.root.visible) this.render();
    });

    this.render();
  }

  onSpawn(cb: (product: Product) => void): void {
    this.spawnCallback = cb;
  }

  /** Position the tablet floating comfortably in front of the user's VR headset. */
  placeInFrontOf(camera: THREE.Camera): void {
    const pos = new THREE.Vector3();
    const dir = new THREE.Vector3();
    camera.getWorldPosition(pos);
    camera.getWorldDirection(dir);
    dir.y = 0;
    if (dir.lengthSq() < 0.001) dir.set(0, 0, -1);
    dir.normalize();

    this.root.position.set(pos.x + dir.x * 1.05, Math.max(1.05, pos.y - 0.16), pos.z + dir.z * 1.05);
    this.root.lookAt(pos.x, pos.y - 0.05, pos.z);
    this.root.visible = true;
    this.render();
  }

  toggle(camera: THREE.Camera): void {
    if (this.root.visible) {
      this.root.visible = false;
    } else {
      this.placeInFrontOf(camera);
    }
  }

  /** Handle laser pointer hover at hit UV (0..1). */
  hoverUV(uv: THREE.Vector2 | null): void {
    if (!uv || !this.root.visible) {
      if (this.hoveredId !== null) {
        this.hoveredId = null;
        this.render();
      }
      return;
    }
    const px = uv.x * W;
    const py = (1 - uv.y) * H;
    const hit = this.findRect(px, py);
    const id = hit?.id ?? null;
    if (id !== this.hoveredId) {
      this.hoveredId = id;
      this.render();
    }
  }

  /** Handle laser trigger press at hit UV (0..1). Returns true if a button was clicked. */
  clickUV(uv: THREE.Vector2): boolean {
    if (!this.root.visible) return false;
    const px = uv.x * W;
    const py = (1 - uv.y) * H;
    const hit = this.findRect(px, py);
    if (!hit) return false;
    hit.action();
    this.render();
    return true;
  }

  private findRect(px: number, py: number): HitRect | undefined {
    for (let i = this.hitRects.length - 1; i >= 0; i--) {
      const r = this.hitRects[i];
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return r;
    }
    return undefined;
  }

  private addButton(
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    action: () => void,
    opts?: { active?: boolean; fill?: string; danger?: boolean; sublabel?: string; fontSize?: number },
  ): void {
    const ctx = this.ctx;
    const hovered = this.hoveredId === id;
    const active = opts?.active ?? false;
    const fill = opts?.fill ?? (opts?.danger ? '#6e2e2a' : active ? '#c98e46' : hovered ? '#3a3733' : '#292724');
    this.roundRect(x, y, w, h, 10);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = active ? '#efc07d' : hovered ? '#9e8d77' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = active || hovered ? 2 : 1;
    ctx.stroke();

    ctx.fillStyle = active ? '#191714' : '#f4f0e8';
    ctx.font = `600 ${opts?.fontSize ?? 18}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (opts?.sublabel) {
      ctx.fillText(label, x + w / 2, y + h / 2 - 10, w - 16);
      ctx.fillStyle = active ? '#382a18' : '#b7afa3';
      ctx.font = '500 14px system-ui, -apple-system, sans-serif';
      ctx.fillText(opts.sublabel, x + w / 2, y + h / 2 + 12, w - 16);
    } else {
      ctx.fillText(label, x + w / 2, y + h / 2, w - 14);
    }
    this.hitRects.push({ x, y, w, h, id, action });
  }

  private addSwatch(id: string, x: number, y: number, size: number, hex: string, active: boolean, action: () => void): void {
    const ctx = this.ctx;
    const hovered = this.hoveredId === id;
    this.roundRect(x, y, size, size, 8);
    ctx.fillStyle = hex;
    ctx.fill();
    ctx.strokeStyle = active ? '#f0b86e' : hovered ? '#ffffff' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = active ? 3.5 : hovered ? 2.5 : 1.5;
    ctx.stroke();
    this.hitRects.push({ x, y, w: size, h: size, id, action });
  }

  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.closePath();
  }

  render(): void {
    const ctx = this.ctx;
    this.hitRects = [];

    // Warm dark architectural slate background
    ctx.fillStyle = '#181715';
    ctx.fillRect(0, 0, W, H);

    // Header bar
    ctx.fillStyle = '#201e1b';
    ctx.fillRect(0, 0, W, 74);
    ctx.fillStyle = '#f3ede3';
    ctx.font = '700 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('ATELIER VR', 26, 38);

    // Top tabs
    const tabs: Array<[TabId, string]> = [
      ['catalog', 'Catalog'],
      ['item', 'Selected'],
      ['room', 'Room & Light'],
      ['presets', 'Rooms'],
    ];
    let tx = 195;
    for (const [id, label] of tabs) {
      this.addButton(`tab_${id}`, tx, 15, 148, 44, label, () => {
        this.tab = id;
      }, { active: this.tab === id, fontSize: 17 });
      tx += 158;
    }

    // Undo / Redo / Close
    this.addButton('hdr_undo', W - 186, 15, 52, 44, '↶', () => this.store.undo(), { fontSize: 22 });
    this.addButton('hdr_redo', W - 126, 15, 52, 44, '↷', () => this.store.redo(), { fontSize: 22 });
    this.addButton('hdr_close', W - 66, 15, 48, 44, '✕', () => {
      this.root.visible = false;
    }, { fontSize: 18 });

    if (this.tab === 'catalog') this.drawCatalog();
    else if (this.tab === 'item') this.drawItem();
    else if (this.tab === 'room') this.drawRoom();
    else this.drawPresets();

    // Footer tip
    ctx.fillStyle = '#9c9488';
    ctx.font = '500 14px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Left Stick: Walk  •  Right Stick Forward: Teleport Arc  •  Right Stick L/R: Turn  •  Trigger: Select / Drag  •  B/Y: Toggle Menu', 24, H - 20);

    this.texture.needsUpdate = true;
  }

  private drawCatalog(): void {
    // Category bar
    let cx = 24;
    const catW = 104;
    for (const cat of PRODUCT_CATEGORIES) {
      this.addButton(`cat_${cat}`, cx, 92, catW, 38, cat, () => {
        this.category = cat;
      }, { active: this.category === cat, fontSize: 15 });
      cx += catW + 6;
    }

    const countryProducts = getProductsForCountry(this.settings.data.country);
    const items = countryProducts.filter((p) => p.category === this.category);
    const cols = 3;
    const cardW = 310;
    const cardH = 114;
    const gap = 22;

    if (items.length === 0) {
      const ctx = this.ctx;
      ctx.fillStyle = '#c5bdb0';
      ctx.font = '500 20px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`No ${this.category} in ${this.settings.getCountryInfo().name} stores yet.`, W / 2, 310);
      return;
    }

    items.slice(0, 12).forEach((prod, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = 24 + col * (cardW + gap);
      const y = 148 + row * (cardH + 16);
      this.addButton(
        `prod_${prod.id}`,
        x,
        y,
        cardW,
        cardH,
        prod.name,
        () => {
          if (this.spawnCallback) this.spawnCallback(prod);
          else this.store.addProduct(prod);
          this.tab = 'item';
        },
        { sublabel: `${prod.store ?? prod.brand}  •  ${this.settings.formatProductPrice(prod, 0)}`, fontSize: 19 },
      );

      // Mini colour dots on card
      const ctx = this.ctx;
      prod.colors.slice(0, 5).forEach((c, ci) => {
        ctx.beginPath();
        ctx.arc(x + cardW / 2 - 44 + ci * 22, y + cardH - 18, 6, 0, Math.PI * 2);
        ctx.fillStyle = c.hex;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        ctx.lineWidth = 1;
        ctx.stroke();
      });
    });
  }

  private drawItem(): void {
    const ctx = this.ctx;
    const item = this.store.getSelectedItem();
    const prod = item ? getProduct(item.productId) : undefined;
    if (!item || !prod) {
      ctx.fillStyle = '#c5bdb0';
      ctx.font = '500 22px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Point at any furniture item and pull Trigger to select it,', W / 2, 310);
      ctx.fillText('or spawn a new product from the Catalog tab.', W / 2, 346);
      return;
    }

    ctx.fillStyle = '#f3ede3';
    ctx.font = '700 24px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`${prod.store ?? prod.brand} — ${prod.name}`, 28, 112);

    ctx.fillStyle = '#d4a35c';
    ctx.font = '600 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(this.settings.formatProductPrice(prod, item.sizeIndex), W - 28, 112);

    // Sizes
    this.sectionLabel('SIZE & SCALE', 28, 152);
    let sx = 28;
    prod.sizes.forEach((sz, idx) => {
      this.addButton(`sz_${idx}`, sx, 168, 140, 42, sz.name, () => {
        this.store.updateItem(item.uid, { sizeIndex: idx, scale: [1, 1, 1] });
      }, { active: item.sizeIndex === idx, fontSize: 15 });
      sx += 148;
    });

    const curScale = Math.round(item.scale[0] * 100);
    this.addButton('scale_dn', W - 268, 168, 72, 42, '− 10%', () => {
      const s = Math.max(0.5, Number((item.scale[0] - 0.1).toFixed(2)));
      this.store.updateItem(item.uid, { scale: [s, s, s] });
    }, { fontSize: 15 });
    ctx.fillStyle = '#f3ede3';
    ctx.font = '600 17px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${curScale}%`, W - 156, 190);
    this.addButton('scale_up', W - 116, 168, 88, 42, '+ 10%', () => {
      const s = Math.min(2.0, Number((item.scale[0] + 0.1).toFixed(2)));
      this.store.updateItem(item.uid, { scale: [s, s, s] });
    }, { fontSize: 15 });

    // Primary Colour & Material
    this.sectionLabel('PRIMARY COLOUR', 28, 238);
    prod.colors.slice(0, 10).forEach((c, idx) => {
      this.addSwatch(
        `col_${idx}`,
        28 + idx * 54,
        254,
        44,
        c.hex,
        item.color.toLowerCase() === c.hex.toLowerCase(),
        () => this.store.updateItem(item.uid, { color: c.hex }),
      );
    });

    this.sectionLabel('PRIMARY MATERIAL', 28, 326);
    prod.materials.slice(0, 6).forEach((mat, idx) => {
      this.addButton(`mat_${mat}`, 28 + idx * 140, 342, 130, 40, mat, () => {
        this.store.updateItem(item.uid, { material: mat });
      }, { active: item.material === mat, fontSize: 15 });
    });

    // Accent Colour & Material
    this.sectionLabel('ACCENT / FRAME', 28, 412);
    prod.accentColors.slice(0, 6).forEach((c, idx) => {
      this.addSwatch(
        `acol_${idx}`,
        28 + idx * 54,
        428,
        42,
        c.hex,
        item.accentColor.toLowerCase() === c.hex.toLowerCase(),
        () => this.store.updateItem(item.uid, { accentColor: c.hex }),
      );
    });
    prod.accentMaterials.slice(0, 4).forEach((mat, idx) => {
      this.addButton(`amat_${mat}`, 390 + idx * 148, 428, 138, 42, mat, () => {
        this.store.updateItem(item.uid, { accentMaterial: mat });
      }, { active: item.accentMaterial === mat, fontSize: 15 });
    });

    // Actions row
    this.sectionLabel('TRANSFORM', 28, 504);
    this.addButton('rot_l', 28, 522, 150, 48, 'Rotate −45°', () => {
      this.store.updateItem(item.uid, { rotationY: item.rotationY + Math.PI / 4 });
    }, { fontSize: 16 });
    this.addButton('rot_r', 190, 522, 150, 48, 'Rotate +45°', () => {
      this.store.updateItem(item.uid, { rotationY: item.rotationY - Math.PI / 4 });
    }, { fontSize: 16 });
    this.addButton('dup', 360, 522, 165, 48, 'Duplicate', () => {
      this.store.duplicateItem(item.uid);
    }, { fontSize: 16 });
    this.addButton('del', W - 190, 522, 162, 48, 'Delete Item', () => {
      this.store.removeItem(item.uid);
    }, { danger: true, fontSize: 16 });
  }

  private drawRoom(): void {
    const room = this.store.design.room;

    // Wall selector
    this.sectionLabel('WALLS', 28, 102);
    const targets: Array<[number | 'all', string]> = [
      ['all', 'All Walls'],
      [0, WALL_NAMES[0]],
      [1, WALL_NAMES[1]],
      [2, WALL_NAMES[2]],
      [3, WALL_NAMES[3]],
    ];
    targets.forEach(([t, label], idx) => {
      this.addButton(`wt_${t}`, 28 + idx * 144, 118, 134, 38, label, () => {
        this.wallTarget = t;
      }, { active: this.wallTarget === t, fontSize: 15 });
    });

    const curWall = room.walls[this.wallTarget === 'all' ? 0 : this.wallTarget];

    WALL_SWATCHES.forEach((hex, idx) => {
      this.addSwatch(`wcol_${idx}`, 28 + idx * 52, 168, 42, hex, curWall.color.toLowerCase() === hex.toLowerCase(), () => {
        if (this.wallTarget === 'all') this.store.applyWallToAll({ color: hex });
        else this.store.updateWall(this.wallTarget, { color: hex });
      });
    });

    WALL_FINISHES.forEach((fin, idx) => {
      this.addButton(`wfin_${fin}`, 28 + idx * 146, 224, 136, 38, fin, () => {
        if (this.wallTarget === 'all') this.store.applyWallToAll({ finish: fin });
        else this.store.updateWall(this.wallTarget, { finish: fin });
      }, { active: curWall.finish === fin, fontSize: 15 });
    });

    // Floor
    this.sectionLabel('FLOOR MATERIAL', 28, 288);
    FLOOR_KINDS.forEach((fk, idx) => {
      this.addButton(`fl_${fk}`, 28 + idx * 138, 304, 130, 40, FLOOR_LABELS[fk], () => {
        this.store.updateRoom({ floor: fk });
      }, { active: room.floor === fk, fontSize: 15 });
    });

    // Dimensions
    this.sectionLabel(`ROOM DIMENSIONS (${room.width.toFixed(1)}m × ${room.depth.toFixed(1)}m × ${room.height.toFixed(1)}m)`, 28, 372);
    this.addButton('rw_m', 28, 388, 125, 42, 'Width −', () => this.store.updateRoom({ width: Math.max(3.2, Number((room.width - 0.5).toFixed(1))) }), { fontSize: 15 });
    this.addButton('rw_p', 161, 388, 125, 42, 'Width +', () => this.store.updateRoom({ width: Math.min(12, Number((room.width + 0.5).toFixed(1))) }), { fontSize: 15 });
    this.addButton('rd_m', 310, 388, 125, 42, 'Depth −', () => this.store.updateRoom({ depth: Math.max(3.2, Number((room.depth - 0.5).toFixed(1))) }), { fontSize: 15 });
    this.addButton('rd_p', 443, 388, 125, 42, 'Depth +', () => this.store.updateRoom({ depth: Math.min(12, Number((room.depth + 0.5).toFixed(1))) }), { fontSize: 15 });
    this.addButton('rh_m', 592, 388, 125, 42, 'Height −', () => this.store.updateRoom({ height: Math.max(2.4, Number((room.height - 0.2).toFixed(2))) }), { fontSize: 15 });
    this.addButton('rh_p', 725, 388, 125, 42, 'Height +', () => this.store.updateRoom({ height: Math.min(4.5, Number((room.height + 0.2).toFixed(2))) }), { fontSize: 15 });

    // Time of day & lighting
    this.sectionLabel('DAYLIGHT & LAMPS', 28, 458);
    const times: Array<[string, number]> = [
      ['Dawn', 7.2],
      ['Morning', 10.5],
      ['Noon', 13.0],
      ['Golden Hour', 17.5],
      ['Night', 22.0],
    ];
    times.forEach(([label, hour], idx) => {
      this.addButton(`tod_${label}`, 28 + idx * 144, 476, 134, 44, label, () => {
        this.store.updateRoom({ timeOfDay: hour });
      }, { active: Math.abs(room.timeOfDay - hour) < 1.0, fontSize: 15 });
    });

    this.addButton('lamps_tog', 28, 536, 195, 44, room.lightsOn ? 'Lamps: ON' : 'Lamps: OFF', () => {
      this.store.updateRoom({ lightsOn: !room.lightsOn });
    }, { active: room.lightsOn, fontSize: 16 });

    const kelvins: Array<[string, number]> = [
      ['Warm 2700K', 2700],
      ['Soft 3400K', 3400],
      ['Daylight 5000K', 5000],
    ];
    kelvins.forEach(([label, k], idx) => {
      this.addButton(`kel_${k}`, 240 + idx * 185, 536, 175, 44, label, () => {
        this.store.updateRoom({ lightKelvin: k });
      }, { active: Math.abs(room.lightKelvin - k) < 300, fontSize: 15 });
    });
  }

  private drawPresets(): void {
    this.sectionLabel('LOAD A CURATED SPACE', 28, 112);
    PRESETS.forEach((p, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      this.addButton(`pre_${p.id}`, 28 + col * 490, 140 + row * 102, 466, 86, p.label, () => {
        this.store.loadPreset(p.id);
      }, { active: this.store.design.name.toLowerCase().includes(p.id), fontSize: 21 });
    });
  }

  private sectionLabel(text: string, x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#a89f92';
    ctx.font = '700 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }
}
