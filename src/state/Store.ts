import type { Design, PlacedItem, Product, RoomConfig, Selection, WallConfig } from '../types';
import { getProduct } from '../data/catalog';

/**
 * Reactive state store for the active design, selection, undo/redo history,
 * curated room presets built with real verified store products, and persistence.
 */

const STORAGE_KEY = 'vr-interior-studio.current.v5';
const SAVED_KEY = 'vr-interior-studio.saved.v1';
const MAX_HISTORY = 60;

export interface PresetInfo {
  id: string;
  label: string;
  create: () => Design;
}

let uidCounter = 1;
export function nextUid(): string {
  return `it_${Date.now().toString(36)}_${(uidCounter++).toString(36)}`;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Real Moldova Living Room furnished 1:1 with verified JYSK Moldova, Ambianța & Samsung products. */
export function createLivingRoomPreset(): Design {
  return {
    version: 1,
    name: 'Living Chișinău · JYSK & Ambianța',
    room: {
      width: 6.6,
      depth: 5.4,
      height: 2.95,
      walls: [
        { color: '#f2eee7', finish: 'plaster' },
        { color: '#f5f2ec', finish: 'paint' },
        { color: '#f5f2ec', finish: 'paint' },
        { color: '#e6dfd3', finish: 'panelling' },
      ],
      floor: 'chevron',
      floorTint: '#f7f0e6',
      ceilingColor: '#faf8f5',
      trimColor: '#f5f2ec',
      timeOfDay: 10.5,
      lightsOn: true,
      lightKelvin: 3300,
      exposure: 1.05,
    },
    items: [
      {
        uid: 'md_rug',
        productId: 'md-jysk-odon-rug',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#cec7b8',
        material: 'wool',
        accentColor: '#252422',
        accentMaterial: 'wool',
        position: [-0.35, 0, -0.35],
        rotationY: 0,
      },
      {
        uid: 'md_sofa',
        productId: 'md-jysk-balka-sofa',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#b3a092',
        material: 'suede',
        accentColor: '#e8d2b0',
        accentMaterial: 'oak',
        position: [-0.45, 0, -1.78],
        rotationY: 0,
      },
      {
        uid: 'md_coffee',
        productId: 'md-jysk-lundum-coffee-table',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#989187',
        material: 'travertine',
        accentColor: '#989187',
        accentMaterial: 'travertine',
        position: [-0.45, 0, -0.48],
        rotationY: 0,
      },
      {
        uid: 'md_chair',
        productId: 'md-jysk-udsbjerg-armchair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ccc2bf',
        material: 'suede',
        accentColor: '#e8d2b0',
        accentMaterial: 'oak',
        position: [1.22, 0, -0.72],
        rotationY: -0.78,
      },
      {
        uid: 'md_sidetable',
        productId: 'md-jysk-lundeborg-side-table',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d2cbbd',
        material: 'travertine',
        accentColor: '#d2cbbd',
        accentMaterial: 'travertine',
        position: [-1.85, 0, -1.72],
        rotationY: 0,
      },
      {
        uid: 'md_floorlamp',
        productId: 'md-jysk-kristof-lamp',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ecebe6',
        material: 'lacquer',
        accentColor: '#d4d7da',
        accentMaterial: 'chrome',
        position: [1.98, 0, -1.96],
        rotationY: 0,
      },
      {
        uid: 'md_tv_unit',
        productId: 'md-jysk-krondal-tv',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#c5c0bc',
        material: 'travertine',
        accentColor: '#262628',
        accentMaterial: 'metal',
        position: [-3.06, 0, 0.25],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'md_tv',
        productId: 'intl-samsung-frame-tv',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#b36b4c',
        material: 'linen',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [-3.288, 1.48, 0.25],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'md_mirror',
        productId: 'md-jysk-kongerslev-mirror',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d4d7da',
        material: 'chrome',
        accentColor: '#e8d2b0',
        accentMaterial: 'oak',
        position: [-0.45, 1.65, -2.688],
        rotationY: 0,
      },
      {
        uid: 'md_shelf',
        productId: 'md-ambianta-torino-shelf',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#f4f2ee',
        material: 'lacquer',
        accentColor: '#f4f2ee',
        accentMaterial: 'oak',
        position: [-2.55, 0, -2.48],
        rotationY: 0,
      },
      {
        uid: 'md_plant',
        productId: 'md-jysk-alan-plant',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#222422',
        material: 'lacquer',
        accentColor: '#222422',
        accentMaterial: 'ceramic',
        position: [2.42, 0, 1.85],
        rotationY: 0.5,
      },
      {
        uid: 'md_lounger',
        productId: 'md-jysk-terrace-lounger',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ebe5d8',
        material: 'linen',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [5.1, 0, -1.6],
        rotationY: -Math.PI / 2,
      },
    ],
  };
}

/** Luxury Penthouse featuring TANDEM Milano sectional, JYSK & Samsung The Frame + outdoor terrace. */
export function createPenthousePreset(): Design {
  return {
    version: 1,
    name: 'Penthouse · TANDEM & Confort',
    room: {
      width: 7.4,
      depth: 6.0,
      height: 3.15,
      walls: [
        { color: '#dcd4c8', finish: 'plaster' },
        { color: '#f2ede6', finish: 'paint' },
        { color: '#f2ede6', finish: 'paint' },
        { color: '#2f3538', finish: 'panelling' },
      ],
      floor: 'chevron',
      floorTint: '#efe4d5',
      ceilingColor: '#f8f5f0',
      trimColor: '#efeae2',
      timeOfDay: 11.8,
      lightsOn: true,
      lightKelvin: 3400,
      exposure: 1.06,
    },
    items: [
      {
        uid: 'ph_rug',
        productId: 'md-jysk-odon-rug',
        sizeIndex: 1,
        scale: [1.15, 1, 1.15],
        color: '#cec7b8',
        material: 'wool',
        accentColor: '#252422',
        accentMaterial: 'wool',
        position: [-0.2, 0, -0.15],
        rotationY: 0,
      },
      {
        uid: 'ph_sectional',
        productId: 'md-tandem-milano-sectional',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#716861',
        material: 'suede',
        accentColor: '#262628',
        accentMaterial: 'metal',
        position: [0.2, 0, -1.65],
        rotationY: 0,
      },
      {
        uid: 'ph_coffee',
        productId: 'md-jysk-lundum-coffee-table',
        sizeIndex: 0,
        scale: [1.1, 1, 1.1],
        color: '#989187',
        material: 'travertine',
        accentColor: '#989187',
        accentMaterial: 'travertine',
        position: [-0.25, 0, -0.05],
        rotationY: 0,
      },
      {
        uid: 'ph_chair',
        productId: 'md-jysk-hvilsted-armchair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#c5bdb9',
        material: 'boucle',
        accentColor: '#e8d2b0',
        accentMaterial: 'oak',
        position: [-1.75, 0, 1.1],
        rotationY: 0.72,
      },
      {
        uid: 'ph_tv_unit',
        productId: 'md-ambianta-duet-tv',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#e5d5bc',
        material: 'oak',
        accentColor: '#8e8d8a',
        accentMaterial: 'metal',
        position: [-3.46, 0, -0.15],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'ph_tv',
        productId: 'intl-samsung-frame-tv',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#b36b4c',
        material: 'linen',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-3.688, 1.55, -0.15],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'ph_mirror',
        productId: 'md-jysk-obstrup-mirror',
        sizeIndex: 0,
        scale: [1.1, 1.15, 1],
        color: '#d4d7da',
        material: 'chrome',
        accentColor: '#f6f3ee',
        accentMaterial: 'lacquer',
        position: [-2.65, 0, -2.72],
        rotationY: 0.35,
      },
      {
        uid: 'ph_plant',
        productId: 'md-jysk-alan-plant',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#222422',
        material: 'lacquer',
        accentColor: '#222422',
        accentMaterial: 'ceramic',
        position: [2.75, 0, 1.95],
        rotationY: 0,
      },
      {
        uid: 'ph_floorlamp',
        productId: 'md-jysk-kristof-lamp',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ecebe6',
        material: 'lacquer',
        accentColor: '#d4d7da',
        accentMaterial: 'chrome',
        position: [2.45, 0, -2.2],
        rotationY: 0,
      },
      {
        uid: 'ph_lounger',
        productId: 'md-jysk-terrace-lounger',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ebe5d8',
        material: 'linen',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [5.45, 0, -1.85],
        rotationY: -Math.PI / 2,
      },
      {
        uid: 'ph_firepit',
        productId: 'intl-outdoor-firepit',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#e8dac6',
        material: 'travertine',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [5.55, 0, 1.65],
        rotationY: 0,
      },
    ],
  };
}

export function createBedroomPreset(): Design {
  return {
    version: 1,
    name: 'Dormitor · TANDEM Soft & JYSK',
    room: {
      width: 5.4,
      depth: 4.8,
      height: 2.85,
      walls: [
        { color: '#a89f96', finish: 'plaster' },
        { color: '#efeae2', finish: 'paint' },
        { color: '#efeae2', finish: 'paint' },
        { color: '#efeae2', finish: 'paint' },
      ],
      floor: 'oakPlanks',
      floorTint: '#f2e8da',
      ceilingColor: '#faf7f2',
      trimColor: '#f4efe7',
      timeOfDay: 11.4,
      lightsOn: true,
      lightKelvin: 3600,
      exposure: 1.06,
    },
    items: [
      {
        uid: 'bed_rug',
        productId: 'md-jysk-odon-rug',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#cec7b8',
        material: 'wool',
        accentColor: '#252422',
        accentMaterial: 'wool',
        position: [-0.1, 0, -0.35],
        rotationY: 0,
      },
      {
        uid: 'bed_main',
        productId: 'md-tandem-soft-bed',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#e7e4df',
        material: 'suede',
        accentColor: '#272628',
        accentMaterial: 'metal',
        position: [-0.1, 0, -1.26],
        rotationY: 0,
      },
      {
        uid: 'bed_st_l',
        productId: 'md-jysk-lundeborg-side-table',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d2cbbd',
        material: 'travertine',
        accentColor: '#d2cbbd',
        accentMaterial: 'travertine',
        position: [-1.42, 0, -1.95],
        rotationY: 0,
      },
      {
        uid: 'bed_st_r',
        productId: 'md-jysk-lundeborg-side-table',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d2cbbd',
        material: 'travertine',
        accentColor: '#d2cbbd',
        accentMaterial: 'travertine',
        position: [1.22, 0, -1.95],
        rotationY: 0,
      },
      {
        uid: 'bed_mirror',
        productId: 'md-jysk-obstrup-mirror',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d4d7da',
        material: 'chrome',
        accentColor: '#f6f3ee',
        accentMaterial: 'lacquer',
        position: [-2.15, 0, 1.55],
        rotationY: 0.55,
      },
      {
        uid: 'bed_lamp',
        productId: 'md-jysk-kristof-lamp',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ecebe6',
        material: 'lacquer',
        accentColor: '#d4d7da',
        accentMaterial: 'chrome',
        position: [1.95, 0, -1.85],
        rotationY: 0,
      },
      {
        uid: 'bed_plant',
        productId: 'md-jysk-alan-plant',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#222422',
        material: 'lacquer',
        accentColor: '#222422',
        accentMaterial: 'ceramic',
        position: [1.95, 0, 1.45],
        rotationY: 0,
      },
    ],
  };
}

export function createDiningPreset(): Design {
  return {
    version: 1,
    name: 'Dining · JYSK Jungen & Adslev',
    room: {
      width: 7.0,
      depth: 5.6,
      height: 3.1,
      walls: [
        { color: '#394640', finish: 'paint' },
        { color: '#f3f0ea', finish: 'paint' },
        { color: '#f3f0ea', finish: 'paint' },
        { color: '#e6dfd6', finish: 'brick' },
      ],
      floor: 'walnutPlanks',
      floorTint: '#f5ede4',
      ceilingColor: '#faf8f4',
      trimColor: '#f3f0ea',
      timeOfDay: 11.6,
      lightsOn: true,
      lightKelvin: 3400,
      exposure: 1.06,
    },
    items: [
      {
        uid: 'din_table',
        productId: 'md-jysk-jungen-dining-table',
        sizeIndex: 0,
        scale: [1.2, 1, 1.15],
        color: '#b2946f',
        material: 'oak',
        accentColor: '#b2946f',
        accentMaterial: 'oak',
        position: [0.1, 0, -0.1],
        rotationY: 0,
      },
      {
        uid: 'din_c1',
        productId: 'md-jysk-adslev-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#bfb4aa',
        material: 'fabric',
        accentColor: '#e8d2b0',
        accentMaterial: 'oak',
        position: [-0.48, 0, -0.78],
        rotationY: 0,
      },
      {
        uid: 'din_c2',
        productId: 'md-jysk-adslev-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#bfb4aa',
        material: 'fabric',
        accentColor: '#e8d2b0',
        accentMaterial: 'oak',
        position: [0.1, 0, -0.78],
        rotationY: 0,
      },
      {
        uid: 'din_c3',
        productId: 'md-jysk-adslev-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#bfb4aa',
        material: 'fabric',
        accentColor: '#e8d2b0',
        accentMaterial: 'oak',
        position: [0.68, 0, -0.78],
        rotationY: 0,
      },
      {
        uid: 'din_c4',
        productId: 'md-jysk-pebringe-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#344238',
        material: 'velvet',
        accentColor: '#262628',
        accentMaterial: 'metal',
        position: [-0.48, 0, 0.58],
        rotationY: Math.PI,
      },
      {
        uid: 'din_c5',
        productId: 'md-jysk-pebringe-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#344238',
        material: 'velvet',
        accentColor: '#262628',
        accentMaterial: 'metal',
        position: [0.1, 0, 0.58],
        rotationY: Math.PI,
      },
      {
        uid: 'din_c6',
        productId: 'md-jysk-pebringe-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#344238',
        material: 'velvet',
        accentColor: '#262628',
        accentMaterial: 'metal',
        position: [0.68, 0, 0.58],
        rotationY: Math.PI,
      },
      {
        uid: 'din_sideboard',
        productId: 'md-ambianta-duet-tv',
        sizeIndex: 1,
        scale: [1, 1.35, 1],
        color: '#e5d5bc',
        material: 'oak',
        accentColor: '#8e8d8a',
        accentMaterial: 'metal',
        position: [0.1, 0, -2.54],
        rotationY: 0,
      },
      {
        uid: 'din_mirror',
        productId: 'md-jysk-kongerslev-mirror',
        sizeIndex: 0,
        scale: [1.3, 0.85, 1],
        color: '#d4d7da',
        material: 'chrome',
        accentColor: '#e8d2b0',
        accentMaterial: 'oak',
        position: [0.1, 1.65, -2.788],
        rotationY: 0,
      },
      {
        uid: 'din_plant',
        productId: 'md-jysk-alan-plant',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#222422',
        material: 'lacquer',
        accentColor: '#222422',
        accentMaterial: 'ceramic',
        position: [2.5, 0, -1.9],
        rotationY: 0,
      },
    ],
  };
}

export function createEmptyPreset(): Design {
  return {
    version: 1,
    name: 'Blank Canvas',
    room: {
      width: 6.4,
      depth: 5.2,
      height: 2.9,
      walls: [
        { color: '#f3f0ea', finish: 'paint' },
        { color: '#f3f0ea', finish: 'paint' },
        { color: '#f3f0ea', finish: 'paint' },
        { color: '#f3f0ea', finish: 'paint' },
      ],
      floor: 'oakPlanks',
      floorTint: '#f7f1e7',
      ceilingColor: '#faf8f5',
      trimColor: '#f5f2ec',
      timeOfDay: 11.0,
      lightsOn: true,
      lightKelvin: 3000,
      exposure: 1.05,
    },
    items: [],
  };
}

export const PRESETS: PresetInfo[] = [
  { id: 'living', label: 'Living Chișinău', create: createLivingRoomPreset },
  { id: 'penthouse', label: 'Penthouse Lounge', create: createPenthousePreset },
  { id: 'bedroom', label: 'Minimalist Bedroom', create: createBedroomPreset },
  { id: 'dining', label: 'Modern Dining', create: createDiningPreset },
  { id: 'empty', label: 'Empty Room', create: createEmptyPreset },
];

export type ChangeKind = 'all' | 'room' | 'items' | 'selection';
type Listener = (kind: ChangeKind) => void;

export class Store {
  design: Design;
  selection: Selection = null;

  private undoStack: Design[] = [];
  private redoStack: Design[] = [];
  private listeners = new Set<Listener>();
  private saveTimer: number | null = null;

  constructor() {
    this.design = this.loadAutosave() ?? createLivingRoomPreset();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(kind: ChangeKind): void {
    for (const fn of this.listeners) fn(kind);
    if (kind !== 'selection') this.scheduleAutosave();
  }

  private pushUndo(): void {
    this.undoStack.push(clone(this.design));
    if (this.undoStack.length > MAX_HISTORY) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(clone(this.design));
    this.design = prev;
    if (this.selection?.kind === 'item' && !this.getItem(this.selection.uid)) {
      this.selection = null;
    }
    this.emit('all');
  }

  redo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(clone(this.design));
    this.design = next;
    if (this.selection?.kind === 'item' && !this.getItem(this.selection.uid)) {
      this.selection = null;
    }
    this.emit('all');
  }

  setSelection(sel: Selection): void {
    const same =
      (sel === null && this.selection === null) ||
      (sel?.kind === 'item' && this.selection?.kind === 'item' && sel.uid === this.selection.uid) ||
      (sel?.kind === 'wall' && this.selection?.kind === 'wall' && sel.index === this.selection.index);
    if (same) return;
    this.selection = sel;
    this.emit('selection');
  }

  getItem(uid: string): PlacedItem | undefined {
    return this.design.items.find((i) => i.uid === uid);
  }

  getSelectedItem(): PlacedItem | undefined {
    return this.selection?.kind === 'item' ? this.getItem(this.selection.uid) : undefined;
  }

  checkpoint(): void {
    this.pushUndo();
  }

  updateRoom(patch: Partial<RoomConfig>, recordUndo = true): void {
    if (recordUndo) this.pushUndo();
    const prevHeight = this.design.room.height;
    Object.assign(this.design.room, patch);
    if (patch.height !== undefined && patch.height !== prevHeight) {
      for (const item of this.design.items) {
        const prod = getProduct(item.productId);
        if (prod?.placement === 'ceiling') {
          item.position[1] = this.design.room.height;
        }
      }
      this.emit('all');
      return;
    }
    this.emit('room');
  }

  updateWall(index: number, patch: Partial<WallConfig>, recordUndo = true): void {
    if (index < 0 || index > 3) return;
    if (recordUndo) this.pushUndo();
    Object.assign(this.design.room.walls[index], patch);
    this.emit('room');
  }

  applyWallToAll(patch: Partial<WallConfig>, recordUndo = true): void {
    if (recordUndo) this.pushUndo();
    for (let i = 0; i < 4; i++) {
      Object.assign(this.design.room.walls[i], patch);
    }
    this.emit('room');
  }

  addProduct(product: Product, position?: [number, number, number], rotationY = 0): PlacedItem {
    this.pushUndo();
    const room = this.design.room;
    let pos: [number, number, number];
    let rot = rotationY;
    if (position) {
      pos = [...position];
    } else if (product.placement === 'ceiling') {
      pos = [0, room.height, 0];
    } else if (product.placement === 'wall') {
      pos = [0, Math.min(1.6, room.height * 0.55), -room.depth / 2 + 0.012];
      rot = 0;
    } else {
      pos = [0, 0, 0];
    }

    const item: PlacedItem = {
      uid: nextUid(),
      productId: product.id,
      sizeIndex: 0,
      scale: [1, 1, 1],
      color: product.colors[0].hex,
      material: product.materials[0],
      accentColor: product.accentColors[0].hex,
      accentMaterial: product.accentMaterials[0],
      position: pos,
      rotationY: rot,
    };
    this.design.items.push(item);
    this.selection = { kind: 'item', uid: item.uid };
    this.emit('all');
    return item;
  }

  updateItem(uid: string, patch: Partial<PlacedItem>, recordUndo = true): void {
    const item = this.getItem(uid);
    if (!item) return;
    if (recordUndo) this.pushUndo();
    Object.assign(item, patch);
    this.emit('items');
  }

  removeItem(uid: string): void {
    const idx = this.design.items.findIndex((i) => i.uid === uid);
    if (idx < 0) return;
    this.pushUndo();
    this.design.items.splice(idx, 1);
    if (this.selection?.kind === 'item' && this.selection.uid === uid) {
      this.selection = null;
    }
    this.emit('all');
  }

  duplicateItem(uid: string): PlacedItem | undefined {
    const src = this.getItem(uid);
    if (!src) return undefined;
    this.pushUndo();
    const copy = clone(src);
    copy.uid = nextUid();
    copy.position[0] = Math.min(this.design.room.width / 2 - 0.35, copy.position[0] + 0.45);
    copy.position[2] = Math.min(this.design.room.depth / 2 - 0.35, copy.position[2] + 0.35);
    this.design.items.push(copy);
    this.selection = { kind: 'item', uid: copy.uid };
    this.emit('all');
    return copy;
  }

  loadDesign(design: Design): void {
    this.pushUndo();
    this.design = clone(design);
    this.selection = null;
    this.emit('all');
  }

  loadPreset(presetId: string): void {
    const p = PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    this.loadDesign(p.create());
  }

  exportJSON(): string {
    return JSON.stringify(this.design, null, 2);
  }

  importJSON(jsonText: string): { ok: true } | { ok: false; error: string } {
    try {
      const parsed = JSON.parse(jsonText) as Partial<Design>;
      if (!parsed || parsed.version !== 1 || !parsed.room || !Array.isArray(parsed.items)) {
        return { ok: false, error: 'Invalid design file format.' };
      }
      this.loadDesign(parsed as Design);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Failed to parse JSON.' };
    }
  }

  listSaved(): Array<{ name: string; savedAt: string; design: Design }> {
    try {
      const raw = localStorage.getItem(SAVED_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  saveNamed(name: string): void {
    const trimmed = name.trim() || 'Untitled Home';
    this.design.name = trimmed;
    const list = this.listSaved().filter((x) => x.name !== trimmed);
    list.unshift({ name: trimmed, savedAt: new Date().toISOString(), design: clone(this.design) });
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(list.slice(0, 12)));
    } catch {
      // Ignore storage quota errors
    }
  }

  deleteSaved(name: string): void {
    const list = this.listSaved().filter((x) => x.name !== name);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify(list));
    } catch {
      // Ignore
    }
  }

  private scheduleAutosave(): void {
    if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.design));
      } catch {
        // Ignore storage errors
      }
    }, 350);
  }

  private loadAutosave(): Design | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<Design>;
      if (parsed && parsed.version === 1 && parsed.room && Array.isArray(parsed.items) && parsed.room.walls?.length === 4) {
        return parsed as Design;
      }
      return null;
    } catch {
      return null;
    }
  }
}
