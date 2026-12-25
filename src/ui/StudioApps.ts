import {
  MATERIAL_KINDS,
  PRODUCT_CATEGORIES,
  type BuilderKind,
  type MaterialKind,
  type Placement,
  type Product,
  type ProductCategory,
} from '../types';
import { getProduct, localPriceFor, registerCustomProduct } from '../data/catalog';
import type { Store } from '../state/Store';
import type { SettingsStore } from '../state/Settings';
import type { DesktopControls } from '../interaction/DesktopControls';

/**
 * In-App Architectural Software Suite ("Studio Apps"):
 *  1. Custom Object & 3D Model (.glb / .gltf) Creator — lets the user add ANY
 *     custom furniture/decor piece or upload their own 3D GLB file right into the room.
 *  2. Budget & Shopping List App — itemized bill of materials by brand, SKU,
 *     dimensions, finish, localized currency total, and 1-click CSV export.
 */

type AppTab = 'creator' | 'budget';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: Record<string, string>,
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else node.setAttribute(k, v);
    }
  }
  for (const child of children) {
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

const SHAPE_TEMPLATES: Array<{ label: string; builder: BuilderKind; placement: Placement; w: number; d: number; h: number }> = [
  { label: 'Sofa', builder: 'sofa', placement: 'floor', w: 2.2, d: 0.96, h: 0.82 },
  { label: 'L-Sectional Sofa', builder: 'sectionalSofa', placement: 'floor', w: 2.8, d: 1.7, h: 0.8 },
  { label: 'Armchair', builder: 'armchair', placement: 'floor', w: 0.9, d: 0.9, h: 0.8 },
  { label: 'Coffee Table', builder: 'coffeeTable', placement: 'floor', w: 1.3, d: 0.68, h: 0.4 },
  { label: 'Dining Table', builder: 'diningTable', placement: 'floor', w: 2.0, d: 0.95, h: 0.75 },
  { label: 'Sideboard / Cabinet', builder: 'sideboard', placement: 'floor', w: 1.7, d: 0.45, h: 0.78 },
  { label: 'Bookshelf', builder: 'bookshelf', placement: 'floor', w: 1.2, d: 0.36, h: 1.9 },
  { label: 'Bed', builder: 'bed', placement: 'floor', w: 1.7, d: 2.12, h: 1.1 },
  { label: 'Floor Lamp', builder: 'floorLamp', placement: 'floor', w: 0.45, d: 0.45, h: 1.65 },
  { label: 'Wall Art / Print', builder: 'wallArt', placement: 'wall', w: 1.0, d: 0.04, h: 0.75 },
  { label: 'Fireplace', builder: 'fireplace', placement: 'floor', w: 1.6, d: 0.42, h: 1.0 },
  { label: 'Outdoor Sun Lounger', builder: 'outdoorLounger', placement: 'floor', w: 0.8, d: 2.0, h: 0.78 },
  { label: 'Outdoor Fire Pit', builder: 'firePit', placement: 'floor', w: 1.1, d: 1.1, h: 0.42 },
];

export class StudioApps {
  private readonly backdrop: HTMLElement;
  private tab: AppTab = 'creator';
  private uploadedGlbUrl: string | null = null;
  private uploadedGlbName = '';

  constructor(
    mount: HTMLElement,
    private readonly store: Store,
    private readonly settings: SettingsStore,
    private readonly controls: DesktopControls,
    private readonly onCatalogChanged: () => void,
    private readonly onToast: (msg: string) => void,
  ) {
    this.backdrop = el('div', { class: 'menu-backdrop hidden', id: 'studio-apps-modal', role: 'dialog', 'aria-modal': 'true' });
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    mount.append(this.backdrop);
  }

  open(tab: AppTab = 'creator'): void {
    this.tab = tab;
    this.backdrop.classList.remove('hidden');
    this.render();
  }

  close(): void {
    this.backdrop.classList.add('hidden');
  }

  private render(): void {
    this.backdrop.innerHTML = '';

    const tabCreator = el('button', { class: `tab-btn${this.tab === 'creator' ? ' active' : ''}`, id: 'app-tab-creator' }, '+ Add Custom / 3D Model');
    tabCreator.addEventListener('click', () => {
      this.tab = 'creator';
      this.render();
    });

    const tabBudget = el('button', { class: `tab-btn${this.tab === 'budget' ? ' active' : ''}`, id: 'app-tab-budget' }, 'Shopping List & Budget');
    tabBudget.addEventListener('click', () => {
      this.tab = 'budget';
      this.render();
    });

    const closeBtn = el('button', { class: 'btn icon-only', id: 'app-close' }, '✕');
    closeBtn.addEventListener('click', () => this.close());

    const head = el(
      'div',
      { class: 'app-modal-head' },
      el('div', { class: 'tabs' }, tabCreator, tabBudget),
      closeBtn,
    );

    const body = el('div', { class: 'app-modal-body' });
    if (this.tab === 'creator') this.renderCreator(body);
    else this.renderBudget(body);

    const card = el('div', { class: 'app-modal-card' }, head, body);
    this.backdrop.append(card);
  }

  private renderCreator(parent: HTMLElement): void {
    parent.append(
      el('h2', { class: 'menu-section-h' }, 'Add Custom Product or 3D Model (.glb / .gltf)'),
      el(
        'p',
        { class: 'menu-section-p' },
        'Design your own furniture piece at exact dimensions, or upload any real manufacturer .GLB / .GLTF 3D file from your device.',
      ),
    );

    const nameIn = el('input', { type: 'text', class: 'search-input', id: 'custom-name', placeholder: 'e.g. Custom Walnut Dining Table', value: 'My Custom Piece' });
    const brandIn = el('input', { type: 'text', class: 'search-input', id: 'custom-brand', placeholder: 'Brand / Maker', value: 'Custom Studio' });

    const tplSelect = el('select', { class: 'select-input', id: 'custom-template' });
    SHAPE_TEMPLATES.forEach((tpl, i) => {
      tplSelect.append(el('option', { value: String(i) }, tpl.label));
    });

    const catSelect = el('select', { class: 'select-input', id: 'custom-category' });
    for (const c of PRODUCT_CATEGORIES) catSelect.append(el('option', { value: c }, c));

    const matSelect = el('select', { class: 'select-input', id: 'custom-material' });
    for (const m of MATERIAL_KINDS) matSelect.append(el('option', { value: m }, m));

    const colorIn = el('input', { type: 'color', id: 'custom-color', value: '#d8cbb5' });
    const priceIn = el('input', { type: 'number', class: 'search-input', id: 'custom-price', value: '650', min: '0', step: '10' });

    const wIn = el('input', { type: 'number', class: 'search-input', id: 'custom-w', value: '2.2', min: '0.1', max: '8', step: '0.05' });
    const dIn = el('input', { type: 'number', class: 'search-input', id: 'custom-d', value: '0.96', min: '0.05', max: '8', step: '0.05' });
    const hIn = el('input', { type: 'number', class: 'search-input', id: 'custom-h', value: '0.82', min: '0.05', max: '4', step: '0.05' });

    tplSelect.addEventListener('change', () => {
      const tpl = SHAPE_TEMPLATES[Number(tplSelect.value)];
      if (!tpl) return;
      wIn.value = String(tpl.w);
      dIn.value = String(tpl.d);
      hIn.value = String(tpl.h);
    });

    // Optional .glb / .gltf file uploader
    const glbInput = el('input', { type: 'file', accept: '.glb,.gltf', style: 'display:none', id: 'custom-glb-input' });
    const glbLabel = el('span', { class: 'menu-field-desc' }, this.uploadedGlbName || 'Optional: upload a real .GLB / .GLTF 3D model');
    const glbBtn = el('button', { class: 'btn subtle', type: 'button' }, this.uploadedGlbName ? 'Change 3D File' : 'Upload .GLB / .GLTF');
    glbBtn.addEventListener('click', () => glbInput.click());
    glbInput.addEventListener('change', () => {
      const f = glbInput.files?.[0];
      if (!f) return;
      if (this.uploadedGlbUrl) URL.revokeObjectURL(this.uploadedGlbUrl);
      this.uploadedGlbUrl = URL.createObjectURL(f);
      this.uploadedGlbName = f.name;
      nameIn.value = f.name.replace(/\.(glb|gltf)$/i, '');
      glbLabel.textContent = `Loaded 3D Model: ${f.name}`;
      glbBtn.textContent = 'Change 3D File';
    });

    const createBtn = el('button', { class: 'btn vr-cta', id: 'custom-create-submit' }, 'Create & Place in Room');
    createBtn.addEventListener('click', () => {
      const tpl = SHAPE_TEMPLATES[Number(tplSelect.value)] ?? SHAPE_TEMPLATES[0];
      const w = Math.max(0.1, parseFloat(wIn.value) || tpl.w);
      const d = Math.max(0.05, parseFloat(dIn.value) || tpl.d);
      const h = Math.max(0.05, parseFloat(hIn.value) || tpl.h);
      const price = Math.max(0, parseFloat(priceIn.value) || 0);
      const mat = (matSelect.value as MaterialKind) || 'fabric';
      const cat = (catSelect.value as ProductCategory) || 'Decor';
      const hex = colorIn.value || '#d8cbb5';

      const product: Product = {
        id: `custom_${Date.now().toString(36)}`,
        brand: brandIn.value.trim() || 'Custom Studio',
        name: nameIn.value.trim() || 'Custom Object',
        category: cat,
        builder: tpl.builder,
        description: this.uploadedGlbUrl ? `Imported 3D model (${this.uploadedGlbName})` : `Custom ${tpl.label} created in Atelier VR.`,
        price,
        currency: 'EUR',
        placement: tpl.placement,
        model: this.uploadedGlbUrl ?? undefined,
        sizes: [{ name: `${Math.round(w * 100)}×${Math.round(d * 100)}`, w, d, h, price }],
        colors: [
          { name: 'Custom', hex },
          { name: 'Oatmeal', hex: '#d8cbb5' },
          { name: 'Charcoal', hex: '#38383b' },
          { name: 'Sage', hex: '#8f9e86' },
          { name: 'Terracotta', hex: '#b8674a' },
        ],
        materials: [mat, 'oak', 'walnut', 'fabric', 'marble', 'brass'],
        accentMaterials: ['oak', 'walnut', 'brass', 'metal'],
        accentColors: [
          { name: 'Natural', hex: '#ffffff' },
          { name: 'Brass', hex: '#c9a45c' },
          { name: 'Black', hex: '#2a2a2a' },
        ],
      };

      registerCustomProduct(product);
      const spawn = this.controls.getSpawnPoint(product.placement, cat === 'Outdoor');
      this.store.addProduct(product, spawn.position, spawn.rotationY);
      this.uploadedGlbUrl = null;
      this.uploadedGlbName = '';
      this.onCatalogChanged();
      this.close();
      this.onToast(`Added "${product.name}" to your space`);
    });

    const formGrid = el(
      'div',
      { class: 'creator-grid' },
      el('label', { class: 'creator-field' }, el('span', {}, 'Product Name'), nameIn),
      el('label', { class: 'creator-field' }, el('span', {}, 'Brand / Company'), brandIn),
      el('label', { class: 'creator-field' }, el('span', {}, 'Base 3D Shape'), tplSelect),
      el('label', { class: 'creator-field' }, el('span', {}, 'Category'), catSelect),
      el('label', { class: 'creator-field' }, el('span', {}, 'Material'), matSelect),
      el('label', { class: 'creator-field' }, el('span', {}, 'Price (EUR base)'), priceIn),
      el('label', { class: 'creator-field' }, el('span', {}, 'Width (m)'), wIn),
      el('label', { class: 'creator-field' }, el('span', {}, 'Depth (m)'), dIn),
      el('label', { class: 'creator-field' }, el('span', {}, 'Height (m)'), hIn),
      el('label', { class: 'creator-field' }, el('span', {}, 'Primary Color'), el('div', { class: 'inline-color-input' }, colorIn, el('span', {}, 'Pick'))),
    );

    const glbRow = el('div', { class: 'glb-drop-row' }, glbBtn, glbLabel, glbInput);
    parent.append(formGrid, glbRow, el('div', { style: 'display:flex;justify-content:flex-end;margin-top:8px;' }, createBtn));
  }

  private renderBudget(parent: HTMLElement): void {
    const items = this.store.design.items;
    const country = this.settings.getCountryInfo();
    let totalLocal = 0;

    const rows = items
      .map((it) => {
        const prod = getProduct(it.productId);
        if (!prod) return null;
        const pLocal = localPriceFor(prod, it.sizeIndex, country.code, country.rateFromEur);
        totalLocal += pLocal;
        const sz = prod.sizes[it.sizeIndex] ?? prod.sizes[0];
        return {
          uid: it.uid,
          brand: prod.store ?? prod.brand,
          name: prod.name,
          category: prod.category,
          material: it.material,
          color: it.color,
          sku: prod.sku ?? '',
          stockNote: prod.stockNote ?? '',
          url: prod.url ?? '',
          dims: `${this.settings.formatCm(sz.w * it.scale[0])} × ${this.settings.formatCm(sz.d * it.scale[2])} × ${this.settings.formatCm(sz.h * it.scale[1])}`,
          priceLocal: pLocal,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const exportCsvBtn = el('button', { class: 'btn subtle', id: 'budget-export-csv' }, 'Export CSV');
    exportCsvBtn.addEventListener('click', () => {
      const header = ['Store / Brand', 'Product', 'SKU', 'Availability', 'Category', 'Material', 'Color', 'Dimensions', `Price (${country.currency})`, 'Store URL'];
      const lines = [
        header.join(','),
        ...rows.map((r) =>
          [
            `"${r.brand}"`,
            `"${r.name}"`,
            `"${r.sku}"`,
            `"${r.stockNote}"`,
            `"${r.category}"`,
            `"${r.material}"`,
            `"${r.color}"`,
            `"${r.dims}"`,
            Math.round(r.priceLocal),
            `"${r.url}"`,
          ].join(','),
        ),
      ];
      const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.store.design.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'shopping-list'}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      this.onToast('Shopping list exported as CSV');
    });

    parent.append(
      el(
        'div',
        { class: 'budget-head' },
        el(
          'div',
          {},
          el('h2', { class: 'menu-section-h' }, `${this.store.design.name} — Bill of Materials`),
          el('p', { class: 'menu-section-p' }, `${rows.length} products · Verified store prices in ${country.name} (${country.currency})`),
        ),
        el(
          'div',
          { style: 'display:flex;align-items:center;gap:12px;' },
          el('div', { class: 'budget-total' }, this.settings.formatLocalAmount(totalLocal)),
          exportCsvBtn,
        ),
      ),
    );

    if (rows.length === 0) {
      parent.append(el('div', { class: 'empty-hint' }, 'No products placed yet. Add furniture from the Catalog to build your shopping list.'));
      return;
    }

    const table = el('div', { class: 'budget-list' });
    for (const r of rows) {
      const dot = el('span', { class: 'mini-dot' });
      dot.style.background = r.color;
      dot.style.width = '14px';
      dot.style.height = '14px';

      const subParts = [r.category, r.material, r.dims];
      if (r.stockNote) subParts.push(r.stockNote);

      const line = el(
        'div',
        { class: 'budget-row' },
        dot,
        el(
          'div',
          { class: 'placed-info' },
          el('div', { class: 'placed-title' }, `${r.brand} — ${r.name}`),
          el('div', { class: 'placed-sub' }, subParts.join(' · ')),
        ),
        el('div', { class: 'product-price' }, this.settings.formatLocalAmount(r.priceLocal)),
      );
      line.addEventListener('click', () => {
        this.store.setSelection({ kind: 'item', uid: r.uid });
        this.close();
      });
      table.append(line);
    }
    parent.append(table);
  }
}
