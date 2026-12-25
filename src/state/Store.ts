import type { Design, PlacedItem, Product, RoomConfig, Selection, WallConfig } from '../types';
import { getProduct } from '../data/catalog';

/**
 * Reactive state store for the active design, selection, undo/redo history,
 * curated room presets, and localStorage / JSON persistence.
 */

const STORAGE_KEY = 'vr-interior-studio.current.v1';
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

export function createLivingRoomPreset(): Design {
  return {
    version: 1,
    name: 'Scandinavian Living Room',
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
      lightKelvin: 2900,
      exposure: 1.05,
    },
    items: [
      {
        uid: 'preset_rug',
        productId: 'loomcraft-atlas-rug',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#dfd5c3',
        material: 'wool',
        accentColor: '#b5aa98',
        accentMaterial: 'wool',
        position: [-0.35, 0, -0.35],
        rotationY: 0,
      },
      {
        uid: 'preset_sofa',
        productId: 'nordhem-alva-sofa',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#e2d8c8',
        material: 'boucle',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [-0.45, 0, -1.78],
        rotationY: 0,
      },
      {
        uid: 'preset_coffee',
        productId: 'oakline-slab-coffee-table',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'oak',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [-0.45, 0, -0.48],
        rotationY: 0,
      },
      {
        uid: 'preset_vase',
        productId: 'casa-serena-amphora-vase',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#9aab94',
        material: 'ceramic',
        accentColor: '#9aab94',
        accentMaterial: 'ceramic',
        position: [-0.18, 0.4, -0.52],
        rotationY: 0.4,
      },
      {
        uid: 'preset_chair',
        productId: 'moreau-club-armchair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#8a4b25',
        material: 'leather',
        accentColor: '#ffffff',
        accentMaterial: 'walnut',
        position: [1.22, 0, -0.72],
        rotationY: -0.78,
      },
      {
        uid: 'preset_sidetable',
        productId: 'casa-serena-pebble-side-table',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#efe3d2',
        material: 'travertine',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-1.88, 0, -1.72],
        rotationY: 0,
      },
      {
        uid: 'preset_tablelamp',
        productId: 'lumiere-gourd-table-lamp',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#f2efe9',
        material: 'ceramic',
        accentColor: '#f6f2ea',
        accentMaterial: 'linen',
        position: [-1.88, 0.52, -1.72],
        rotationY: 0,
      },
      {
        uid: 'preset_floorlamp',
        productId: 'lumiere-arc-floor-lamp',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#f2efe9',
        material: 'linen',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [1.98, 0, -1.96],
        rotationY: 0,
      },
      {
        uid: 'preset_sideboard',
        productId: 'moreau-riviera-sideboard',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'walnut',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-3.04, 0, 0.25],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'preset_mirror',
        productId: 'atelier-moreau-orbe-mirror',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#e8e8e8',
        material: 'chrome',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-3.288, 1.56, 0.25],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'preset_art',
        productId: 'atelier-moreau-horizon-art',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#b36b4c',
        material: 'linen',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [-0.45, 1.66, -2.688],
        rotationY: 0,
      },
      {
        uid: 'preset_plant',
        productId: 'verdant-fiddle-leaf',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#f2efe9',
        material: 'ceramic',
        accentColor: '#f2efe9',
        accentMaterial: 'ceramic',
        position: [2.42, 0, 1.85],
        rotationY: 0.5,
      },
      {
        uid: 'preset_shelf',
        productId: 'oakline-grid-bookshelf',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'oak',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [-2.55, 0, -2.48],
        rotationY: 0,
      },
      {
        uid: 'preset_pendant',
        productId: 'lumiere-dome-pendant',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#2a2a2a',
        material: 'metal',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-0.45, 2.95, -0.48],
        rotationY: 0,
      },
      {
        uid: 'preset_curtains',
        productId: 'casa-serena-sheer-curtains',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#eee9df',
        material: 'linen',
        accentColor: '#2a2a2a',
        accentMaterial: 'metal',
        position: [3.288, 1.48, 0],
        rotationY: -Math.PI / 2,
      },
    ],
  };
}

export function createBedroomPreset(): Design {
  return {
    version: 1,
    name: 'Warm Minimalist Bedroom',
    room: {
      width: 5.4,
      depth: 4.8,
      height: 2.85,
      walls: [
        { color: '#d7cfc4', finish: 'plaster' },
        { color: '#efeae2', finish: 'paint' },
        { color: '#efeae2', finish: 'paint' },
        { color: '#efeae2', finish: 'paint' },
      ],
      floor: 'oakPlanks',
      floorTint: '#f2e8da',
      ceilingColor: '#faf7f2',
      trimColor: '#f4efe7',
      timeOfDay: 16.8,
      lightsOn: true,
      lightKelvin: 2700,
      exposure: 1.05,
    },
    items: [
      {
        uid: 'bed_rug',
        productId: 'loomcraft-atlas-rug',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#d8cbb5',
        material: 'wool',
        accentColor: '#c2b49b',
        accentMaterial: 'wool',
        position: [-0.1, 0, -0.35],
        rotationY: 0,
      },
      {
        uid: 'bed_main',
        productId: 'nordhem-somn-bed',
        sizeIndex: 2,
        scale: [1, 1, 1],
        color: '#c9bfae',
        material: 'linen',
        accentColor: '#8f9e86',
        accentMaterial: 'oak',
        position: [-0.1, 0, -1.26],
        rotationY: 0,
      },
      {
        uid: 'bed_st_l',
        productId: 'casa-serena-pebble-side-table',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'oak',
        accentColor: '#2a2a2a',
        accentMaterial: 'metal',
        position: [-1.42, 0, -1.95],
        rotationY: 0,
      },
      {
        uid: 'bed_st_r',
        productId: 'casa-serena-pebble-side-table',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'oak',
        accentColor: '#2a2a2a',
        accentMaterial: 'metal',
        position: [1.22, 0, -1.95],
        rotationY: 0,
      },
      {
        uid: 'bed_lamp_l',
        productId: 'lumiere-gourd-table-lamp',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d9c7a8',
        material: 'ceramic',
        accentColor: '#f5f2eb',
        accentMaterial: 'linen',
        position: [-1.42, 0.52, -1.95],
        rotationY: 0,
      },
      {
        uid: 'bed_lamp_r',
        productId: 'lumiere-gourd-table-lamp',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d9c7a8',
        material: 'ceramic',
        accentColor: '#f5f2eb',
        accentMaterial: 'linen',
        position: [1.22, 0.52, -1.95],
        rotationY: 0,
      },
      {
        uid: 'bed_art',
        productId: 'atelier-moreau-horizon-art',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#8f9e86',
        material: 'linen',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [-0.1, 1.72, -2.388],
        rotationY: 0,
      },
      {
        uid: 'bed_olive',
        productId: 'verdant-olive-tree',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#b36b4c',
        material: 'terracotta',
        accentColor: '#b36b4c',
        accentMaterial: 'ceramic',
        position: [1.95, 0, 1.45],
        rotationY: 0,
      },
      {
        uid: 'bed_desk',
        productId: 'nordhem-studio-desk',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'oak',
        accentColor: '#2a2a2a',
        accentMaterial: 'metal',
        position: [-2.35, 0, 1.15],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'bed_chair',
        productId: 'casa-serena-cane-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'rattan',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [-1.72, 0, 1.15],
        rotationY: -Math.PI / 2,
      },
    ],
  };
}

export function createDiningPreset(): Design {
  return {
    version: 1,
    name: 'Modern Dining & Gallery',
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
      timeOfDay: 18.2,
      lightsOn: true,
      lightKelvin: 2700,
      exposure: 1.08,
    },
    items: [
      {
        uid: 'din_table',
        productId: 'oakline-long-dining-table',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'walnut',
        accentColor: '#2a2a2a',
        accentMaterial: 'metal',
        position: [0.1, 0, -0.1],
        rotationY: 0,
      },
      {
        uid: 'din_c1',
        productId: 'oakline-fjord-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d8cbb5',
        material: 'boucle',
        accentColor: '#ffffff',
        accentMaterial: 'walnut',
        position: [-0.55, 0, -0.78],
        rotationY: 0,
      },
      {
        uid: 'din_c2',
        productId: 'oakline-fjord-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d8cbb5',
        material: 'boucle',
        accentColor: '#ffffff',
        accentMaterial: 'walnut',
        position: [0.1, 0, -0.78],
        rotationY: 0,
      },
      {
        uid: 'din_c3',
        productId: 'oakline-fjord-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d8cbb5',
        material: 'boucle',
        accentColor: '#ffffff',
        accentMaterial: 'walnut',
        position: [0.75, 0, -0.78],
        rotationY: 0,
      },
      {
        uid: 'din_c4',
        productId: 'oakline-fjord-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d8cbb5',
        material: 'boucle',
        accentColor: '#ffffff',
        accentMaterial: 'walnut',
        position: [-0.55, 0, 0.58],
        rotationY: Math.PI,
      },
      {
        uid: 'din_c5',
        productId: 'oakline-fjord-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d8cbb5',
        material: 'boucle',
        accentColor: '#ffffff',
        accentMaterial: 'walnut',
        position: [0.1, 0, 0.58],
        rotationY: Math.PI,
      },
      {
        uid: 'din_c6',
        productId: 'oakline-fjord-chair',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#d8cbb5',
        material: 'boucle',
        accentColor: '#ffffff',
        accentMaterial: 'walnut',
        position: [0.75, 0, 0.58],
        rotationY: Math.PI,
      },
      {
        uid: 'din_pend_1',
        productId: 'lumiere-dome-pendant',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#c9a45c',
        material: 'brass',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-0.45, 3.1, -0.1],
        rotationY: 0,
      },
      {
        uid: 'din_pend_2',
        productId: 'lumiere-dome-pendant',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#c9a45c',
        material: 'brass',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [0.65, 3.1, -0.1],
        rotationY: 0,
      },
      {
        uid: 'din_vase',
        productId: 'casa-serena-amphora-vase',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#f2efe9',
        material: 'ceramic',
        accentColor: '#f2efe9',
        accentMaterial: 'ceramic',
        position: [0.1, 0.75, -0.1],
        rotationY: 0,
      },
      {
        uid: 'din_sideboard',
        productId: 'moreau-riviera-sideboard',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'walnut',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [0.1, 0, -2.54],
        rotationY: 0,
      },
      {
        uid: 'din_mirror',
        productId: 'atelier-moreau-orbe-mirror',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#e8e8e8',
        material: 'chrome',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [0.1, 1.65, -2.788],
        rotationY: 0,
      },
      {
        uid: 'din_plant',
        productId: 'verdant-olive-tree',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#b36b4c',
        material: 'terracotta',
        accentColor: '#b36b4c',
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

export function createPenthousePreset(): Design {
  return {
    version: 1,
    name: 'Luxury Penthouse Lounge',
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
      timeOfDay: 17.3,
      lightsOn: true,
      lightKelvin: 2700,
      exposure: 1.06,
    },
    items: [
      {
        uid: 'ph_rug',
        productId: 'loomcraft-atlas-rug',
        sizeIndex: 2,
        scale: [1, 1, 1],
        color: '#e5ddd0',
        material: 'wool',
        accentColor: '#bfb5a4',
        accentMaterial: 'wool',
        position: [-0.2, 0, -0.15],
        rotationY: 0,
      },
      {
        uid: 'ph_sectional',
        productId: 'nordhem-solis-sectional',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#e4ddd1',
        material: 'boucle',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [0.2, 0, -1.65],
        rotationY: 0,
      },
      {
        uid: 'ph_coffee',
        productId: 'moreau-luna-coffee-table',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#ffffff',
        material: 'marble',
        accentColor: '#efe3d2',
        accentMaterial: 'travertine',
        position: [-0.25, 0, -0.05],
        rotationY: 0,
      },
      {
        uid: 'ph_vase',
        productId: 'casa-serena-amphora-vase',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#2b2b2b',
        material: 'ceramic',
        accentColor: '#2b2b2b',
        accentMaterial: 'ceramic',
        position: [-0.15, 0.36, -0.08],
        rotationY: 0,
      },
      {
        uid: 'ph_ottoman',
        productId: 'moreau-nuage-ottoman',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#8a4b25',
        material: 'leather',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-1.45, 0, 0.85],
        rotationY: 0,
      },
      {
        uid: 'ph_fireplace',
        productId: 'kova-hearth-fireplace',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#efe3d2',
        material: 'travertine',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-3.46, 0, -0.15],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'ph_tv',
        productId: 'kova-frame-oled-tv',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#b36b4c',
        material: 'linen',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-3.688, 1.72, -0.15],
        rotationY: Math.PI / 2,
      },
      {
        uid: 'ph_chandelier',
        productId: 'lumiere-constellation-chandelier',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#c9a45c',
        material: 'brass',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-0.2, 3.15, -0.15],
        rotationY: 0.25,
      },
      {
        uid: 'ph_mirror',
        productId: 'atelier-moreau-arche-mirror',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#e8e8e8',
        material: 'chrome',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [-2.65, 0, -2.75],
        rotationY: 0.35,
      },
      {
        uid: 'ph_monstera',
        productId: 'verdant-monstera-deliciosa',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#f2efe9',
        material: 'ceramic',
        accentColor: '#f2efe9',
        accentMaterial: 'ceramic',
        position: [2.75, 0, 1.95],
        rotationY: 0,
      },
      {
        uid: 'ph_floorlamp',
        productId: 'lumiere-arc-floor-lamp',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#f2efe9',
        material: 'linen',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [2.45, 0, -2.2],
        rotationY: 0,
      },
      {
        uid: 'ph_curtains',
        productId: 'casa-serena-sheer-curtains',
        sizeIndex: 1,
        scale: [1, 1, 1],
        color: '#ece6db',
        material: 'linen',
        accentColor: '#2a2a2a',
        accentMaterial: 'metal',
        position: [3.688, 1.56, 0],
        rotationY: -Math.PI / 2,
      },
      {
        uid: 'ph_lounger',
        productId: 'casa-serena-teak-lounger',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#e5ddd0',
        material: 'linen',
        accentColor: '#ffffff',
        accentMaterial: 'oak',
        position: [5.45, 0, -1.85],
        rotationY: -Math.PI / 2,
      },
      {
        uid: 'ph_firepit',
        productId: 'kova-garden-firepit',
        sizeIndex: 0,
        scale: [1, 1, 1],
        color: '#efe3d2',
        material: 'travertine',
        accentColor: '#c9a45c',
        accentMaterial: 'brass',
        position: [5.55, 0, 1.65],
        rotationY: 0,
      },
    ],
  };
}

export const PRESETS: PresetInfo[] = [
  { id: 'living', label: 'Scandinavian Living', create: createLivingRoomPreset },
  { id: 'penthouse', label: 'Luxury Penthouse', create: createPenthousePreset },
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

  /** Record a checkpoint right before a continuous drag/slider gesture. */
  checkpoint(): void {
    this.pushUndo();
  }

  updateRoom(patch: Partial<RoomConfig>, recordUndo = true): void {
    if (recordUndo) this.pushUndo();
    const prevHeight = this.design.room.height;
    Object.assign(this.design.room, patch);
    // Keep ceiling-mounted items attached when room height changes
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

  // ---- Saved designs in localStorage ----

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
        // Ignore storage errors in private browsing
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
