import raw from './catalog.json';
import {
  BUILDER_KINDS,
  MATERIAL_KINDS,
  PRODUCT_CATEGORIES,
  type AvailabilityStatus,
  type BuilderKind,
  type ColorOption,
  type MaterialKind,
  type Placement,
  type Product,
  type ProductCategory,
  type SizeOption,
} from '../types';

/**
 * Runtime-validated, country-aware product catalog loader.
 * Filters strictly by the user's selected country so e.g. choosing Moldova (MD)
 * only shows real products available in Moldovan stores (JYSK Moldova, TANDEM
 * Chișinău, Confort Moldova, Ambianța Moldova), plus any custom user-created items.
 */

class CatalogError extends Error {}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(o: Record<string, unknown>, key: string, ctx: string, optional = false): string | undefined {
  const v = o[key];
  if (v === undefined && optional) return undefined;
  if (typeof v !== 'string' || v.length === 0) throw new CatalogError(`${ctx}: "${key}" must be a non-empty string`);
  return v;
}

function num(o: Record<string, unknown>, key: string, ctx: string, optional = false): number | undefined {
  const v = o[key];
  if (v === undefined && optional) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new CatalogError(`${ctx}: "${key}" must be a number`);
  return v;
}

const HEX = /^#[0-9a-f]{6}$/i;

function parseColors(v: unknown, palettes: Map<string, ColorOption[]>, ctx: string): ColorOption[] {
  if (typeof v === 'string') {
    const p = palettes.get(v);
    if (!p) throw new CatalogError(`${ctx}: unknown palette "${v}"`);
    return p;
  }
  if (!Array.isArray(v) || v.length === 0) throw new CatalogError(`${ctx}: colours must be a palette name or array`);
  return v.map((c, i) => {
    if (!isObject(c)) throw new CatalogError(`${ctx}[${i}]: colour must be an object`);
    const name = str(c, 'name', `${ctx}[${i}]`) as string;
    const hex = str(c, 'hex', `${ctx}[${i}]`) as string;
    if (!HEX.test(hex)) throw new CatalogError(`${ctx}[${i}]: invalid hex "${hex}"`);
    return { name, hex };
  });
}

function parseMaterials(v: unknown, ctx: string): MaterialKind[] {
  if (!Array.isArray(v) || v.length === 0) throw new CatalogError(`${ctx}: must be a non-empty array`);
  return v.map((m) => {
    if (typeof m !== 'string' || !(MATERIAL_KINDS as string[]).includes(m)) {
      throw new CatalogError(`${ctx}: unknown material "${String(m)}"`);
    }
    return m as MaterialKind;
  });
}

function parseSizes(v: unknown, ctx: string): SizeOption[] {
  if (!Array.isArray(v) || v.length === 0) throw new CatalogError(`${ctx}: sizes must be a non-empty array`);
  return v.map((s, i) => {
    const c = `${ctx}.sizes[${i}]`;
    if (!isObject(s)) throw new CatalogError(`${c}: must be an object`);
    const size: SizeOption = {
      name: str(s, 'name', c) as string,
      w: num(s, 'w', c) as number,
      d: num(s, 'd', c) as number,
      h: num(s, 'h', c) as number,
    };
    const price = num(s, 'price', c, true);
    if (price !== undefined) size.price = price;
    if (size.w <= 0 || size.d <= 0 || size.h <= 0) throw new CatalogError(`${c}: dimensions must be positive`);
    return size;
  });
}

const PLACEMENTS: Placement[] = ['floor', 'wall', 'ceiling', 'surface'];
const AVAIL: AvailabilityStatus[] = ['in_stock', 'in_store_only', 'made_to_order', 'low_stock'];

export function parseCatalog(data: unknown): Product[] {
  if (!isObject(data)) throw new CatalogError('catalog: root must be an object');
  const palettes = new Map<string, ColorOption[]>();
  if (isObject(data.palettes)) {
    for (const [name, list] of Object.entries(data.palettes)) {
      palettes.set(name, parseColors(list, new Map(), `palette ${name}`));
    }
  }
  if (!Array.isArray(data.products)) throw new CatalogError('catalog: "products" must be an array');
  const ids = new Set<string>();
  return data.products.map((p, i): Product => {
    const ctx = `product[${i}]`;
    if (!isObject(p)) throw new CatalogError(`${ctx}: must be an object`);
    const id = str(p, 'id', ctx) as string;
    if (ids.has(id)) throw new CatalogError(`${ctx}: duplicate id "${id}"`);
    ids.add(id);
    const category = str(p, 'category', ctx) as string;
    if (!(PRODUCT_CATEGORIES as string[]).includes(category)) throw new CatalogError(`${id}: unknown category "${category}"`);
    const builder = str(p, 'builder', ctx) as string;
    if (!(BUILDER_KINDS as string[]).includes(builder)) throw new CatalogError(`${id}: unknown builder "${builder}"`);
    const placement = str(p, 'placement', ctx) as string;
    if (!(PLACEMENTS as string[]).includes(placement)) throw new CatalogError(`${id}: unknown placement "${placement}"`);

    const product: Product = {
      id,
      brand: str(p, 'brand', id) as string,
      name: str(p, 'name', id) as string,
      category: category as ProductCategory,
      builder: builder as BuilderKind,
      description: str(p, 'description', id) as string,
      price: num(p, 'price', id) as number,
      currency: str(p, 'currency', id) as string,
      placement: placement as Placement,
      sizes: parseSizes(p.sizes, id),
      colors: parseColors(p.colors, palettes, `${id}.colors`),
      materials: parseMaterials(p.materials, `${id}.materials`),
      accentMaterials: parseMaterials(p.accentMaterials, `${id}.accentMaterials`),
      accentColors: parseColors(p.accentColors, palettes, `${id}.accentColors`),
    };

    const style = str(p, 'style', id, true);
    if (style) product.style = style;
    const store = str(p, 'store', id, true);
    if (store) product.store = store;
    const url = str(p, 'url', id, true);
    if (url) product.url = url;
    const image = str(p, 'image', id, true);
    if (image) product.image = image;
    const photoTexture = str(p, 'photoTexture', id, true);
    if (photoTexture) product.photoTexture = photoTexture;
    const sku = str(p, 'sku', id, true);
    if (sku) product.sku = sku;
    const stockNote = str(p, 'stockNote', id, true);
    if (stockNote) product.stockNote = stockNote;
    const model = str(p, 'model', id, true);
    if (model) product.model = model;

    const availability = str(p, 'availability', id, true);
    if (availability && (AVAIL as string[]).includes(availability)) {
      product.availability = availability as AvailabilityStatus;
    }
    if (Array.isArray(p.countries)) {
      product.countries = p.countries.filter((c): c is string => typeof c === 'string');
    }
    if (isObject(p.localPrices)) {
      const lp: Record<string, number> = {};
      for (const [k, v] of Object.entries(p.localPrices)) {
        if (typeof v === 'number' && Number.isFinite(v)) lp[k] = v;
      }
      product.localPrices = lp;
    }

    return product;
  });
}

export const PRODUCTS: Product[] = parseCatalog(raw as unknown);

const byId = new Map(PRODUCTS.map((p) => [p.id, p]));

export function getProduct(id: string): Product | undefined {
  return byId.get(id);
}

/** Return ONLY products verified as available in `countryCode` (plus user-created custom products). */
export function getProductsForCountry(countryCode: string): Product[] {
  return PRODUCTS.filter((p) => !p.countries || p.countries.length === 0 || p.countries.includes(countryCode));
}

export function registerCustomProduct(product: Product): Product {
  if (!byId.has(product.id)) {
    PRODUCTS.unshift(product);
  }
  byId.set(product.id, product);
  return product;
}

export function getBrandsForCountry(countryCode: string): string[] {
  return Array.from(new Set(getProductsForCountry(countryCode).map((p) => p.brand))).sort();
}

export function formatPrice(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${value.toFixed(0)} ${currency}`;
  }
}

export function priceFor(product: Product, sizeIndex: number): number {
  return product.sizes[sizeIndex]?.price ?? product.price;
}

/**
 * Exact local price for a product in a given country, honoring verified store
 * `localPrices` (e.g. exact MDL prices on jysk.md / confort.md) when present.
 */
export function localPriceFor(product: Product, sizeIndex: number, countryCode: string, rateFromEur: number): number {
  const baseLocal = product.localPrices?.[countryCode];
  if (baseLocal !== undefined) {
    const ratio = (product.sizes[sizeIndex]?.price ?? product.price) / Math.max(1, product.price);
    return Math.round(baseLocal * ratio);
  }
  return Math.round(priceFor(product, sizeIndex) * rateFromEur);
}
