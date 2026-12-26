/**
 * Shared domain types for the interior design studio.
 * Everything that is persisted (designs, catalog) is plain JSON-serialisable data.
 */

export type ProductCategory =
  | 'Sofas'
  | 'Chairs'
  | 'Tables'
  | 'Beds'
  | 'Storage'
  | 'Lighting'
  | 'Rugs'
  | 'Decor'
  | 'Plants'
  | 'Outdoor';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Sofas',
  'Chairs',
  'Tables',
  'Beds',
  'Storage',
  'Lighting',
  'Rugs',
  'Decor',
  'Plants',
  'Outdoor',
];

/** Procedural geometry builders available for products without a glTF model. */
export type BuilderKind =
  | 'sofa'
  | 'sectionalSofa'
  | 'armchair'
  | 'ottoman'
  | 'coffeeTable'
  | 'diningTable'
  | 'diningChair'
  | 'sideTable'
  | 'consoleTable'
  | 'desk'
  | 'bed'
  | 'bookshelf'
  | 'sideboard'
  | 'floorLamp'
  | 'pendantLamp'
  | 'chandelier'
  | 'tableLamp'
  | 'rug'
  | 'plant'
  | 'wallArt'
  | 'mirror'
  | 'curtains'
  | 'vase'
  | 'fireplace'
  | 'frameTv'
  | 'outdoorLounger'
  | 'firePit'
  | 'patioUmbrella';

export const BUILDER_KINDS: BuilderKind[] = [
  'sofa',
  'sectionalSofa',
  'armchair',
  'ottoman',
  'coffeeTable',
  'diningTable',
  'diningChair',
  'sideTable',
  'consoleTable',
  'desk',
  'bed',
  'bookshelf',
  'sideboard',
  'floorLamp',
  'pendantLamp',
  'chandelier',
  'tableLamp',
  'rug',
  'plant',
  'wallArt',
  'mirror',
  'curtains',
  'vase',
  'fireplace',
  'frameTv',
  'outdoorLounger',
  'firePit',
  'patioUmbrella',
];

export type GraphicsQuality = 'performance' | 'balanced' | 'high' | 'ultra';

/** Physically based surface presets. */
export type MaterialKind =
  | 'fabric'
  | 'suede'
  | 'linen'
  | 'velvet'
  | 'boucle'
  | 'leather'
  | 'wool'
  | 'oak'
  | 'walnut'
  | 'ash'
  | 'lacquer'
  | 'marble'
  | 'travertine'
  | 'ceramic'
  | 'terracotta'
  | 'metal'
  | 'brass'
  | 'chrome'
  | 'glass'
  | 'rattan';

export const MATERIAL_KINDS: MaterialKind[] = [
  'fabric',
  'suede',
  'linen',
  'velvet',
  'boucle',
  'leather',
  'wool',
  'oak',
  'walnut',
  'ash',
  'lacquer',
  'marble',
  'travertine',
  'ceramic',
  'terracotta',
  'metal',
  'brass',
  'chrome',
  'glass',
  'rattan',
];

export type Placement = 'floor' | 'wall' | 'ceiling' | 'surface';

export interface ColorOption {
  name: string;
  hex: string;
}

export interface SizeOption {
  name: string;
  /** Width along local X, metres. */
  w: number;
  /** Depth along local Z, metres. */
  d: number;
  /** Height along Y, metres. */
  h: number;
  /** Optional price override for this size. */
  price?: number;
}

export type AvailabilityStatus = 'in_stock' | 'in_store_only' | 'made_to_order' | 'low_stock';

export interface Product {
  id: string;
  brand: string;
  /** Local retailer / shop name (e.g. "JYSK Moldova", "TANDEM Chișinău", "IKEA"). */
  store?: string;
  name: string;
  category: ProductCategory;
  builder: BuilderKind;
  /** Optional builder style variant (e.g. "round", "snake", "arch"). */
  style?: string;
  description: string;
  price: number;
  currency: string;
  /** Country codes where this product is actually sold (e.g. ["MD"], ["MD","RO"]). Empty/omitted = custom user product available everywhere. */
  countries?: string[];
  /** Exact store prices in local currency by country code (e.g. { "MD": 5000 }). */
  localPrices?: Record<string, number>;
  /** Stock / availability status verified from the store. */
  availability?: AvailabilityStatus;
  /** Human-readable stock detail (e.g. "În stoc · Livrare & Chișinău"). */
  stockNote?: string;
  /** Store article / SKU code. */
  sku?: string;
  /** Official store product photo URL. */
  image?: string;
  /** Seamless tileable material texture cropped directly from the official product photo. */
  photoTexture?: string;
  /** Direct link to the product page on the retailer's website. */
  url?: string;
  /** Optional glTF/GLB model URL. When present it replaces the procedural builder. */
  model?: string;
  placement: Placement;
  sizes: SizeOption[];
  colors: ColorOption[];
  materials: MaterialKind[];
  accentMaterials: MaterialKind[];
  accentColors: ColorOption[];
}

/** A product instance placed in the user's room. */
export interface PlacedItem {
  uid: string;
  productId: string;
  sizeIndex: number;
  /** Free-form fine tuning multipliers on top of the chosen size. */
  scale: [number, number, number];
  color: string;
  material: MaterialKind;
  accentColor: string;
  accentMaterial: MaterialKind;
  position: [number, number, number];
  rotationY: number;
}

export type WallFinish = 'paint' | 'plaster' | 'wallpaper' | 'brick' | 'panelling';
export const WALL_FINISHES: WallFinish[] = ['paint', 'plaster', 'wallpaper', 'brick', 'panelling'];

export type FloorKind = 'oakPlanks' | 'walnutPlanks' | 'chevron' | 'marble' | 'concrete' | 'tiles' | 'carpet';
export const FLOOR_KINDS: FloorKind[] = ['oakPlanks', 'walnutPlanks', 'chevron', 'marble', 'concrete', 'tiles', 'carpet'];

export interface WallConfig {
  color: string;
  finish: WallFinish;
}

export interface RoomConfig {
  width: number;
  depth: number;
  height: number;
  /** Walls in order: 0 = north (-Z), 1 = east (+X), 2 = south (+Z), 3 = west (-X). */
  walls: [WallConfig, WallConfig, WallConfig, WallConfig];
  floor: FloorKind;
  floorTint: string;
  ceilingColor: string;
  trimColor: string;
  /** Hour of day, 0..24. Drives the physical sun and sky. */
  timeOfDay: number;
  lightsOn: boolean;
  /** Colour temperature of artificial lights, Kelvin. */
  lightKelvin: number;
  exposure: number;
}

export interface Design {
  version: 1;
  name: string;
  room: RoomConfig;
  items: PlacedItem[];
}

export type Selection = { kind: 'item'; uid: string } | { kind: 'wall'; index: number } | null;

export const WALL_NAMES = ['North', 'East', 'South', 'West'] as const;
