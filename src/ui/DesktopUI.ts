import {
  FLOOR_KINDS,
  MATERIAL_KINDS,
  PRODUCT_CATEGORIES,
  WALL_FINISHES,
  WALL_NAMES,
  type FloorKind,
  type MaterialKind,
  type Product,
  type ProductCategory,
  type WallFinish,
} from '../types';
import { formatPrice, getProduct, priceFor, PRODUCTS } from '../data/catalog';
import { PRESETS, type Store } from '../state/Store';
import type { StudioEngine } from '../engine/StudioEngine';
import type { DesktopControls } from '../interaction/DesktopControls';

/**
 * Desktop architectural studio UI overlay.
 *
 * Gives the user complete free will over every aspect of their home:
 *  - Browse brand products by category or search, spawn them in 1:1 scale
 *  - Inspect and edit any placed item: size variants, free-form W/D/H sliders,
 *    curated + full-spectrum custom colours, primary & accent materials
 *    (including an "All materials" override), rotation, elevation, duplicate, delete
 *  - Customize any individual wall (or all walls) colour & architectural finish,
 *    floor material & tint, ceiling & trim colours, custom room dimensions (W/D/H),
 *    physical daylight time-of-day, artificial lights & Kelvin warmth, and exposure
 *  - Switch camera (Walk / Orbit), Teleport tool, Undo / Redo, save/load/export
 *    JSON designs, and launch an immersive WebXR VR session on compatible headsets
 */

const WALL_PALETTE = [
  { name: 'Chalk', hex: '#f5f2ec' },
  { name: 'Warm Ivory', hex: '#ebe4d8' },
  { name: 'Sand Plaster', hex: '#d7cfc4' },
  { name: 'Warm Grey', hex: '#bcb7ae' },
  { name: 'Sage', hex: '#8f9e86' },
  { name: 'Eucalyptus', hex: '#5f7368' },
  { name: 'Deep Forest', hex: '#394640' },
  { name: 'Slate Navy', hex: '#2e3a4c' },
  { name: 'Terracotta', hex: '#b67458' },
  { name: 'Clay Rust', hex: '#8b4d3b' },
  { name: 'Charcoal', hex: '#303033' },
];

const FLOOR_LABELS: Record<FloorKind, string> = {
  oakPlanks: 'Oak Planks',
  walnutPlanks: 'Walnut Planks',
  chevron: 'Chevron Oak',
  marble: 'Marble',
  concrete: 'Concrete',
  tiles: 'Porcelain Tiles',
  carpet: 'Wool Carpet',
};

const FINISH_LABELS: Record<WallFinish, string> = {
  paint: 'Matte Paint',
  plaster: 'Lime Plaster',
  wallpaper: 'Striped Paper',
  brick: 'Brick',
  panelling: 'Wall Panelling',
};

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

function formatHour(h: number): string {
  const wrapped = ((h % 24) + 24) % 24;
  const hh = Math.floor(wrapped);
  const mm = Math.round((wrapped - hh) * 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export class DesktopUI {
  private leftTab: 'catalog' | 'roomItems' = 'catalog';
  private rightTab: 'item' | 'room' = 'room';
  private category: ProductCategory | 'All' = 'All';
  private searchQuery = '';
  private wallTarget: number | 'all' = 0;
  private showAllMaterials = false;
  private activePopover: 'spaces' | 'vr' | null = null;
  private xrSupported = false;
  private xrSession: XRSession | null = null;
  private toastTimer: number | null = null;

  private readonly topbar: HTMLElement;
  private readonly leftDrawer: HTMLElement;
  private readonly leftBody: HTMLElement;
  private readonly leftToggle: HTMLButtonElement;
  private readonly rightDrawer: HTMLElement;
  private readonly rightBody: HTMLElement;
  private readonly rightToggle: HTMLButtonElement;
  private readonly popover: HTMLElement;
  private readonly hintbar: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly vrBtn: HTMLButtonElement;

  private selectToolBtn!: HTMLButtonElement;
  private teleportToolBtn!: HTMLButtonElement;
  private walkModeBtn!: HTMLButtonElement;
  private orbitModeBtn!: HTMLButtonElement;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private leftCatalogTabBtn!: HTMLButtonElement;
  private leftRoomTabBtn!: HTMLButtonElement;
  private rightItemTabBtn!: HTMLButtonElement;
  private rightRoomTabBtn!: HTMLButtonElement;

  constructor(
    private readonly mount: HTMLElement,
    private readonly store: Store,
    private readonly engine: StudioEngine,
    private readonly controls: DesktopControls,
  ) {
    this.topbar = this.buildTopbar();
    this.vrBtn = this.topbar.querySelector('#btn-enter-vr') as HTMLButtonElement;

    const left = this.buildLeftDrawer();
    this.leftDrawer = left.drawer;
    this.leftBody = left.body;
    this.leftToggle = left.toggle;

    const right = this.buildRightDrawer();
    this.rightDrawer = right.drawer;
    this.rightBody = right.body;
    this.rightToggle = right.toggle;

    this.popover = el('div', { class: 'popover hidden', id: 'studio-popover' });
    this.hintbar = el('div', { class: 'hintbar', id: 'studio-hintbar' });
    this.toastEl = el('div', { class: 'toast', id: 'studio-toast' });

    this.mount.append(
      this.topbar,
      this.leftDrawer,
      this.leftToggle,
      this.rightDrawer,
      this.rightToggle,
      this.popover,
      this.hintbar,
      this.toastEl,
    );

    // Close popover when clicking canvas
    this.engine.renderer.domElement.addEventListener('pointerdown', () => {
      if (this.activePopover) {
        this.activePopover = null;
        this.renderPopover();
      }
    });

    // Listen for WebXR support
    void this.detectWebXR();
    this.engine.renderer.xr.addEventListener('sessionstart', () => {
      this.mount.style.display = 'none';
    });
    this.engine.renderer.xr.addEventListener('sessionend', () => {
      this.xrSession = null;
      this.mount.style.display = '';
      this.updateVRButton();
    });

    // Reactive updates
    let lastSelKey = '';
    this.store.subscribe(() => {
      const sel = this.store.selection;
      const selKey = sel ? (sel.kind === 'item' ? `i:${sel.uid}` : `w:${sel.index}`) : '';
      if (selKey !== lastSelKey) {
        lastSelKey = selKey;
        if (sel?.kind === 'item') {
          this.rightTab = 'item';
          this.setRightCollapsed(false);
        } else if (sel?.kind === 'wall') {
          this.wallTarget = sel.index;
          this.rightTab = 'room';
          this.setRightCollapsed(false);
        }
      }
      this.renderToolbarState();
      this.renderLeftContent();
      this.renderRightContent();
    });

    this.controls.onChange(() => {
      this.renderToolbarState();
      this.renderHintbar();
    });

    this.renderToolbarState();
    this.renderLeftContent();
    this.renderRightContent();
    this.renderHintbar();
  }

  toast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
      this.toastTimer = null;
    }, 2400);
  }

  private async detectWebXR(): Promise<void> {
    if ('xr' in navigator && navigator.xr) {
      try {
        this.xrSupported = await navigator.xr.isSessionSupported('immersive-vr');
      } catch {
        this.xrSupported = false;
      }
    }
    this.updateVRButton();
  }

  private updateVRButton(): void {
    if (this.xrSession) {
      this.vrBtn.textContent = 'Exit VR';
      this.vrBtn.classList.remove('secondary');
    } else if (this.xrSupported) {
      this.vrBtn.textContent = 'Enter VR';
      this.vrBtn.classList.remove('secondary');
    } else {
      this.vrBtn.textContent = 'VR Headset';
      this.vrBtn.classList.add('secondary');
    }
  }

  private async handleVRClick(): Promise<void> {
    if (this.xrSession) {
      await this.xrSession.end();
      return;
    }
    if (this.xrSupported && navigator.xr) {
      try {
        const session = await navigator.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
        });
        this.xrSession = session;
        await this.engine.renderer.xr.setSession(session);
        this.updateVRButton();
        return;
      } catch (err) {
        this.toast(err instanceof Error ? `VR failed: ${err.message}` : 'Unable to start WebXR session.');
        return;
      }
    }
    this.activePopover = this.activePopover === 'vr' ? null : 'vr';
    this.renderPopover();
  }

  private buildTopbar(): HTMLElement {
    const bar = el('header', { class: 'topbar', role: 'toolbar', 'aria-label': 'Studio controls' });

    const brand = el(
      'div',
      { class: 'brand' },
      el('span', { class: 'brand-mark' }, 'A'),
      el('span', { class: 'brand-text' }, 'Atelier VR'),
    );

    this.selectToolBtn = el('button', { class: 'btn', id: 'tool-select', title: 'Select & move items (Esc)' }, 'Select');
    this.selectToolBtn.addEventListener('click', () => this.controls.setTool('select'));

    this.teleportToolBtn = el('button', { class: 'btn', id: 'tool-teleport', title: 'Click floor to teleport (T)' }, 'Teleport');
    this.teleportToolBtn.addEventListener('click', () => this.controls.setTool('teleport'));

    const toolGroup = el('div', { class: 'seg-group' }, this.selectToolBtn, this.teleportToolBtn);

    this.walkModeBtn = el('button', { class: 'btn', id: 'mode-walk', title: 'Eye-level walkthrough (V)' }, 'Walk');
    this.walkModeBtn.addEventListener('click', () => this.controls.setCameraMode('walk'));

    this.orbitModeBtn = el('button', { class: 'btn', id: 'mode-orbit', title: 'Architectural orbit & cutaway (V)' }, 'Orbit');
    this.orbitModeBtn.addEventListener('click', () => this.controls.setCameraMode('orbit'));

    const viewGroup = el('div', { class: 'seg-group' }, this.walkModeBtn, this.orbitModeBtn);

    this.undoBtn = el('button', { class: 'btn icon-only', id: 'btn-undo', title: 'Undo (Ctrl+Z)' }, '↶');
    this.undoBtn.addEventListener('click', () => this.store.undo());

    this.redoBtn = el('button', { class: 'btn icon-only', id: 'btn-redo', title: 'Redo (Ctrl+Shift+Z)' }, '↷');
    this.redoBtn.addEventListener('click', () => this.store.redo());

    const spacesBtn = el('button', { class: 'btn', id: 'btn-spaces', title: 'Room presets, save & export' }, 'Spaces ▾');
    spacesBtn.addEventListener('click', () => {
      this.activePopover = this.activePopover === 'spaces' ? null : 'spaces';
      this.renderPopover();
    });

    const vrBtn = el('button', { class: 'btn vr-cta', id: 'btn-enter-vr' }, 'Enter VR');
    vrBtn.addEventListener('click', () => void this.handleVRClick());

    bar.append(
      brand,
      el('span', { class: 'divider' }),
      toolGroup,
      viewGroup,
      el('span', { class: 'divider' }),
      this.undoBtn,
      this.redoBtn,
      spacesBtn,
      vrBtn,
    );
    return bar;
  }

  private buildLeftDrawer(): { drawer: HTMLElement; body: HTMLElement; toggle: HTMLButtonElement } {
    this.leftCatalogTabBtn = el('button', { class: 'tab-btn active', id: 'tab-catalog' }, 'Catalog');
    this.leftCatalogTabBtn.addEventListener('click', () => {
      this.leftTab = 'catalog';
      this.renderLeftContent();
    });

    this.leftRoomTabBtn = el('button', { class: 'tab-btn', id: 'tab-in-room' }, 'In Room');
    this.leftRoomTabBtn.addEventListener('click', () => {
      this.leftTab = 'roomItems';
      this.renderLeftContent();
    });

    const collapseBtn = el('button', { class: 'btn icon-only', title: 'Hide catalog', 'aria-label': 'Hide catalog' }, '⟨');
    collapseBtn.addEventListener('click', () => this.setLeftCollapsed(true));

    const head = el(
      'div',
      { class: 'drawer-head' },
      el('div', { class: 'tabs' }, this.leftCatalogTabBtn, this.leftRoomTabBtn),
      collapseBtn,
    );

    const body = el('div', { class: 'drawer-body' });
    const drawer = el('aside', { class: 'drawer left', id: 'drawer-catalog' }, head, body);

    const toggle = el('button', { class: 'drawer-toggle left hidden', id: 'toggle-catalog' }, 'Catalog ⟩');
    toggle.addEventListener('click', () => this.setLeftCollapsed(false));

    return { drawer, body, toggle };
  }

  private buildRightDrawer(): { drawer: HTMLElement; body: HTMLElement; toggle: HTMLButtonElement } {
    this.rightItemTabBtn = el('button', { class: 'tab-btn', id: 'tab-inspector-item' }, 'Product');
    this.rightItemTabBtn.addEventListener('click', () => {
      this.rightTab = 'item';
      this.renderRightContent();
    });

    this.rightRoomTabBtn = el('button', { class: 'tab-btn active', id: 'tab-inspector-room' }, 'Room & Light');
    this.rightRoomTabBtn.addEventListener('click', () => {
      this.rightTab = 'room';
      this.renderRightContent();
    });

    const collapseBtn = el('button', { class: 'btn icon-only', title: 'Hide inspector', 'aria-label': 'Hide inspector' }, '⟩');
    collapseBtn.addEventListener('click', () => this.setRightCollapsed(true));

    const head = el(
      'div',
      { class: 'drawer-head' },
      el('div', { class: 'tabs' }, this.rightItemTabBtn, this.rightRoomTabBtn),
      collapseBtn,
    );

    const body = el('div', { class: 'drawer-body' });
    const drawer = el('aside', { class: 'drawer right', id: 'drawer-inspector' }, head, body);

    const toggle = el('button', { class: 'drawer-toggle right hidden', id: 'toggle-inspector' }, '⟨ Customize');
    toggle.addEventListener('click', () => this.setRightCollapsed(false));

    return { drawer, body, toggle };
  }

  private setLeftCollapsed(v: boolean): void {
    this.leftDrawer.classList.toggle('collapsed', v);
    this.leftToggle.classList.toggle('hidden', !v);
  }

  private setRightCollapsed(v: boolean): void {
    this.rightDrawer.classList.toggle('collapsed', v);
    this.rightToggle.classList.toggle('hidden', !v);
  }

  private renderToolbarState(): void {
    this.selectToolBtn.classList.toggle('active', this.controls.tool === 'select');
    this.teleportToolBtn.classList.toggle('active', this.controls.tool === 'teleport');
    this.walkModeBtn.classList.toggle('active', this.controls.cameraMode === 'walk');
    this.orbitModeBtn.classList.toggle('active', this.controls.cameraMode === 'orbit');
    this.undoBtn.disabled = !this.store.canUndo();
    this.redoBtn.disabled = !this.store.canRedo();
  }

  private renderHintbar(): void {
    if (this.controls.tool === 'teleport') {
      this.hintbar.innerHTML =
        '<strong>Teleport Mode</strong> · Click anywhere on the floor or a rug to teleport there · Press <strong>Esc</strong> to return to Select';
      return;
    }
    if (this.controls.cameraMode === 'orbit') {
      this.hintbar.innerHTML =
        '<strong>Orbit</strong> · Drag to orbit · Scroll to zoom (zoom out for cutaway) · Click items or walls to edit · <strong>Double-click</strong> floor to step inside';
      return;
    }
    this.hintbar.innerHTML =
      '<strong>Walk</strong> · <strong>WASD</strong> move · Drag empty space to look · <strong>Double-click</strong> floor to teleport · Drag furniture to place · <strong>R</strong> rotate';
  }

  // ---- Left Drawer: Catalog & Placed Products ----

  private renderLeftContent(): void {
    this.leftCatalogTabBtn.classList.toggle('active', this.leftTab === 'catalog');
    this.leftRoomTabBtn.classList.toggle('active', this.leftTab === 'roomItems');
    this.leftRoomTabBtn.textContent = `In Room (${this.store.design.items.length})`;

    this.leftBody.innerHTML = '';
    if (this.leftTab === 'catalog') {
      this.renderCatalogTab();
    } else {
      this.renderPlacedListTab();
    }
  }

  private renderCatalogTab(): void {
    const search = el('input', {
      type: 'search',
      class: 'search-input',
      id: 'catalog-search',
      placeholder: 'Search products or brands…',
      value: this.searchQuery,
    });
    search.addEventListener('input', () => {
      this.searchQuery = search.value;
      renderGrid();
    });

    const catWrap = el('div', { class: 'chips' });
    const cats: Array<ProductCategory | 'All'> = ['All', ...PRODUCT_CATEGORIES];
    for (const c of cats) {
      const chip = el('button', { class: `chip${this.category === c ? ' active' : ''}` }, c);
      chip.addEventListener('click', () => {
        this.category = c;
        for (const child of catWrap.children) child.classList.remove('active');
        chip.classList.add('active');
        renderGrid();
      });
      catWrap.append(chip);
    }

    const list = el('div', { class: 'product-list' });

    const renderGrid = () => {
      list.innerHTML = '';
      const q = this.searchQuery.trim().toLowerCase();
      const filtered = PRODUCTS.filter((p) => {
        if (this.category !== 'All' && p.category !== this.category) return false;
        if (q && !`${p.brand} ${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q)) return false;
        return true;
      });

      if (filtered.length === 0) {
        list.append(el('div', { class: 'empty-hint' }, 'No products match your search.'));
        return;
      }

      for (const prod of filtered) {
        list.append(this.buildProductCard(prod));
      }
    };

    renderGrid();
    this.leftBody.append(search, catWrap, list);
  }

  private buildProductCard(prod: Product): HTMLElement {
    const dots = el('div', { class: 'mini-dots' });
    for (const c of prod.colors.slice(0, 5)) {
      const dot = el('span', { class: 'mini-dot', title: c.name });
      dot.style.background = c.hex;
      dots.append(dot);
    }

    const sz = prod.sizes[0];
    const dims = `${Math.round(sz.w * 100)}×${Math.round(sz.d * 100)}×${Math.round(sz.h * 100)} cm`;

    const card = el(
      'button',
      { class: 'product-card', 'data-product-id': prod.id },
      el(
        'div',
        { class: 'product-card-top' },
        el('span', { class: 'product-brand' }, prod.brand),
        el('span', { class: 'product-price' }, formatPrice(prod.price, prod.currency)),
      ),
      el('div', { class: 'product-name' }, prod.name),
      el('div', { class: 'product-meta' }, el('span', {}, dims), dots),
    );

    card.addEventListener('click', () => {
      const spawn = this.controls.getSpawnPoint(prod.placement);
      this.store.addProduct(prod, spawn.position, spawn.rotationY);
      this.toast(`Placed ${prod.brand} ${prod.name}`);
    });
    return card;
  }

  private renderPlacedListTab(): void {
    const items = this.store.design.items;
    let total = 0;
    for (const it of items) {
      const prod = getProduct(it.productId);
      if (prod) total += priceFor(prod, it.sizeIndex);
    }

    this.leftBody.append(
      el(
        'div',
        { class: 'summary-bar' },
        el('span', { class: 'summary-label' }, `${items.length} product${items.length === 1 ? '' : 's'} in space`),
        el('span', { class: 'summary-total' }, formatPrice(total, 'EUR')),
      ),
    );

    if (items.length === 0) {
      this.leftBody.append(el('div', { class: 'empty-hint' }, 'Your room is empty. Pick any product from the Catalog tab to place it in 1:1 scale.'));
      return;
    }

    const list = el('div', { class: 'product-list' });
    for (const it of items) {
      const prod = getProduct(it.productId);
      if (!prod) continue;
      const selected = this.store.selection?.kind === 'item' && this.store.selection.uid === it.uid;
      const dot = el('span', { class: 'mini-dot' });
      dot.style.background = it.color;
      dot.style.width = '14px';
      dot.style.height = '14px';
      dot.style.flexShrink = '0';

      const delBtn = el('button', { class: 'btn icon-only', title: 'Remove item' }, '✕');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.store.removeItem(it.uid);
      });

      const row = el(
        'div',
        { class: `placed-row${selected ? ' selected' : ''}` },
        dot,
        el(
          'div',
          { class: 'placed-info' },
          el('div', { class: 'placed-title' }, prod.name),
          el(
            'div',
            { class: 'placed-sub' },
            `${prod.brand} · ${prod.sizes[it.sizeIndex]?.name ?? ''} · ${formatPrice(priceFor(prod, it.sizeIndex), prod.currency)}`,
          ),
        ),
        delBtn,
      );
      row.addEventListener('click', () => {
        this.store.setSelection({ kind: 'item', uid: it.uid });
      });
      list.append(row);
    }
    this.leftBody.append(list);
  }

  // ---- Right Drawer: Selected Product or Room & Lighting ----

  private renderRightContent(): void {
    this.rightItemTabBtn.classList.toggle('active', this.rightTab === 'item');
    this.rightRoomTabBtn.classList.toggle('active', this.rightTab === 'room');

    this.rightBody.innerHTML = '';
    if (this.rightTab === 'item') {
      this.renderItemInspector();
    } else {
      this.renderRoomInspector();
    }
  }

  private renderItemInspector(): void {
    const item = this.store.getSelectedItem();
    const prod = item ? getProduct(item.productId) : undefined;
    if (!item || !prod) {
      this.rightBody.append(
        el(
          'div',
          { class: 'empty-hint' },
          'Click any piece of furniture in the room to change its colour, material, size, and placement — or pick a new product from the Catalog.',
        ),
      );
      return;
    }

    const baseSize = prod.sizes[item.sizeIndex] ?? prod.sizes[0];
    const curW = Math.round(baseSize.w * item.scale[0] * 100);
    const curH = Math.round(baseSize.h * item.scale[1] * 100);
    const curD = Math.round(baseSize.d * item.scale[2] * 100);

    // Header
    this.rightBody.append(
      el(
        'div',
        { class: 'section' },
        el(
          'div',
          { class: 'item-header' },
          el(
            'div',
            { class: 'item-header-top' },
            el('span', { class: 'product-brand' }, prod.brand),
            el('span', { class: 'product-price' }, formatPrice(priceFor(prod, item.sizeIndex), prod.currency)),
          ),
          el('h2', { class: 'item-title' }, prod.name),
          el('p', { class: 'item-desc' }, prod.description),
        ),
      ),
    );

    // Size variants + Free-form dimensions
    const sizeSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, 'Size & Proportions'));
    if (prod.sizes.length > 1) {
      const szChips = el('div', { class: 'chips' });
      prod.sizes.forEach((sz, idx) => {
        const b = el('button', { class: `chip${item.sizeIndex === idx ? ' active' : ''}` }, sz.name);
        b.addEventListener('click', () => {
          this.store.updateItem(item.uid, { sizeIndex: idx, scale: [1, 1, 1] });
        });
        szChips.append(b);
      });
      sizeSec.append(szChips);
    }

    sizeSec.append(
      this.makeSlider('Width', item.scale[0], 0.5, 2.0, 0.02, `${curW} cm`, (val, commit) => {
        this.store.updateItem(item.uid, { scale: [val, item.scale[1], item.scale[2]] }, commit);
      }),
      this.makeSlider('Depth', item.scale[2], 0.5, 2.0, 0.02, `${curD} cm`, (val, commit) => {
        this.store.updateItem(item.uid, { scale: [item.scale[0], item.scale[1], val] }, commit);
      }),
      this.makeSlider('Height', item.scale[1], 0.5, 2.0, 0.02, `${curH} cm`, (val, commit) => {
        this.store.updateItem(item.uid, { scale: [item.scale[0], val, item.scale[2]] }, commit);
      }),
    );
    this.rightBody.append(sizeSec);

    // Primary colour & material
    const primSec = el('div', { class: 'section' });
    const allMatToggle = el(
      'button',
      { class: 'chip', style: 'font-size:10px;padding:2px 7px;' },
      this.showAllMaterials ? 'Curated' : 'All Materials',
    );
    allMatToggle.addEventListener('click', () => {
      this.showAllMaterials = !this.showAllMaterials;
      this.renderRightContent();
    });
    primSec.append(el('div', { class: 'section-title' }, el('span', {}, 'Primary Finish'), allMatToggle));
    primSec.append(
      this.makeSwatches(prod.colors, item.color, (hex, commit) => {
        this.store.updateItem(item.uid, { color: hex }, commit);
      }),
    );
    const primMats: MaterialKind[] = this.showAllMaterials ? MATERIAL_KINDS : prod.materials;
    primSec.append(
      this.makeMaterialChips(primMats, item.material, (mat) => {
        this.store.updateItem(item.uid, { material: mat });
      }),
    );
    this.rightBody.append(primSec);

    // Accent colour & material
    const accSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, 'Accent / Legs / Frame'));
    accSec.append(
      this.makeSwatches(prod.accentColors, item.accentColor, (hex, commit) => {
        this.store.updateItem(item.uid, { accentColor: hex }, commit);
      }),
    );
    const accMats: MaterialKind[] = this.showAllMaterials ? MATERIAL_KINDS : prod.accentMaterials;
    accSec.append(
      this.makeMaterialChips(accMats, item.accentMaterial, (mat) => {
        this.store.updateItem(item.uid, { accentMaterial: mat });
      }),
    );
    this.rightBody.append(accSec);

    // Transform: Rotation + Height offset + Actions
    const deg = Math.round((((item.rotationY * 180) / Math.PI) % 360 + 360) % 360);
    const trSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, 'Placement & Rotation'));
    trSec.append(
      this.makeSlider('Rotation', deg, 0, 360, 1, `${deg}°`, (val, commit) => {
        this.store.updateItem(item.uid, { rotationY: (val * Math.PI) / 180 }, commit);
      }),
    );

    const rotRow = el('div', { class: 'row-btns' });
    for (const step of [-45, 45, 90]) {
      const b = el('button', { class: 'btn subtle' }, `${step > 0 ? '+' : ''}${step}°`);
      b.addEventListener('click', () => {
        this.store.updateItem(item.uid, { rotationY: item.rotationY + (step * Math.PI) / 180 });
      });
      rotRow.append(b);
    }
    trSec.append(rotRow);

    const maxElev = Math.max(0.1, this.store.design.room.height);
    trSec.append(
      this.makeSlider('Elevation (Y)', item.position[1], 0, maxElev, 0.02, `${Math.round(item.position[1] * 100)} cm`, (val, commit) => {
        this.store.updateItem(item.uid, { position: [item.position[0], val, item.position[2]] }, commit);
      }),
    );

    const dupBtn = el('button', { class: 'btn subtle', id: 'btn-dup-item' }, 'Duplicate');
    dupBtn.addEventListener('click', () => this.store.duplicateItem(item.uid));

    const delBtn = el('button', { class: 'btn danger', id: 'btn-del-item' }, 'Delete');
    delBtn.addEventListener('click', () => this.store.removeItem(item.uid));

    trSec.append(el('div', { class: 'row-btns' }, dupBtn, delBtn));
    this.rightBody.append(trSec);
  }

  private renderRoomInspector(): void {
    const room = this.store.design.room;

    // 1. Walls
    const wallSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, 'Walls'));
    const wallChips = el('div', { class: 'chips' });
    const targets: Array<[number | 'all', string]> = [
      ['all', 'All'],
      [0, WALL_NAMES[0]],
      [1, WALL_NAMES[1]],
      [2, WALL_NAMES[2]],
      [3, WALL_NAMES[3]],
    ];
    for (const [t, label] of targets) {
      const b = el('button', { class: `chip${this.wallTarget === t ? ' active' : ''}` }, label);
      b.addEventListener('click', () => {
        this.wallTarget = t;
        this.renderRightContent();
      });
      wallChips.append(b);
    }
    wallSec.append(wallChips);

    const curWall = room.walls[this.wallTarget === 'all' ? 0 : this.wallTarget];
    wallSec.append(
      this.makeSwatches(WALL_PALETTE, curWall.color, (hex, commit) => {
        if (this.wallTarget === 'all') this.store.applyWallToAll({ color: hex }, commit);
        else this.store.updateWall(this.wallTarget, { color: hex }, commit);
      }),
    );

    const finChips = el('div', { class: 'chips' });
    for (const fin of WALL_FINISHES) {
      const b = el('button', { class: `chip${curWall.finish === fin ? ' active' : ''}` }, FINISH_LABELS[fin]);
      b.addEventListener('click', () => {
        if (this.wallTarget === 'all') this.store.applyWallToAll({ finish: fin });
        else this.store.updateWall(this.wallTarget, { finish: fin });
      });
      finChips.append(b);
    }
    wallSec.append(finChips);
    this.rightBody.append(wallSec);

    // 2. Floor, Ceiling & Trim
    const floorSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, 'Floor, Ceiling & Trim'));
    const flChips = el('div', { class: 'chips' });
    for (const fk of FLOOR_KINDS) {
      const b = el('button', { class: `chip${room.floor === fk ? ' active' : ''}` }, FLOOR_LABELS[fk]);
      b.addEventListener('click', () => this.store.updateRoom({ floor: fk }));
      flChips.append(b);
    }
    floorSec.append(
      flChips,
      this.makeColorRow('Floor Tint', room.floorTint, (hex, commit) => this.store.updateRoom({ floorTint: hex }, commit)),
      this.makeColorRow('Ceiling', room.ceilingColor, (hex, commit) => this.store.updateRoom({ ceilingColor: hex }, commit)),
      this.makeColorRow('Baseboard & Trim', room.trimColor, (hex, commit) => this.store.updateRoom({ trimColor: hex }, commit)),
    );
    this.rightBody.append(floorSec);

    // 3. Room Dimensions
    const area = (room.width * room.depth).toFixed(1);
    const dimSec = el(
      'div',
      { class: 'section' },
      el('div', { class: 'section-title' }, el('span', {}, 'Room Dimensions'), el('span', {}, `${area} m²`)),
    );
    dimSec.append(
      this.makeSlider('Width', room.width, 3.2, 12, 0.1, `${room.width.toFixed(1)} m`, (val, commit) => {
        this.store.updateRoom({ width: val }, commit);
      }),
      this.makeSlider('Depth', room.depth, 3.2, 12, 0.1, `${room.depth.toFixed(1)} m`, (val, commit) => {
        this.store.updateRoom({ depth: val }, commit);
      }),
      this.makeSlider('Ceiling Height', room.height, 2.4, 4.5, 0.05, `${room.height.toFixed(2)} m`, (val, commit) => {
        this.store.updateRoom({ height: val }, commit);
      }),
    );
    this.rightBody.append(dimSec);

    // 4. Physical Daylight & Interior Lighting
    const lightSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, 'Daylight & Lighting'));
    const timePresets: Array<[string, number]> = [
      ['Dawn', 7.2],
      ['Morning', 10.5],
      ['Noon', 13.0],
      ['Golden', 17.6],
      ['Night', 22.0],
    ];
    const tChips = el('div', { class: 'chips' });
    for (const [label, hour] of timePresets) {
      const active = Math.abs(room.timeOfDay - hour) < 0.8;
      const b = el('button', { class: `chip${active ? ' active' : ''}` }, label);
      b.addEventListener('click', () => this.store.updateRoom({ timeOfDay: hour }));
      tChips.append(b);
    }

    const lampsBtn = el('button', { class: `btn subtle${room.lightsOn ? ' active' : ''}` }, room.lightsOn ? 'Interior Lamps: On' : 'Interior Lamps: Off');
    lampsBtn.addEventListener('click', () => this.store.updateRoom({ lightsOn: !room.lightsOn }));

    lightSec.append(
      tChips,
      this.makeSlider('Time of Day', room.timeOfDay, 0, 23.9, 0.1, formatHour(room.timeOfDay), (val, commit) => {
        this.store.updateRoom({ timeOfDay: val }, commit);
      }),
      lampsBtn,
      this.makeSlider('Lamp Warmth', room.lightKelvin, 2200, 6500, 100, `${Math.round(room.lightKelvin)} K`, (val, commit) => {
        this.store.updateRoom({ lightKelvin: val }, commit);
      }),
      this.makeSlider('Exposure', room.exposure, 0.7, 1.5, 0.02, room.exposure.toFixed(2), (val, commit) => {
        this.store.updateRoom({ exposure: val }, commit);
      }),
    );
    this.rightBody.append(lightSec);
  }

  // ---- Popovers: Spaces & VR Headset info ----

  private renderPopover(): void {
    this.popover.innerHTML = '';
    if (!this.activePopover) {
      this.popover.classList.add('hidden');
      return;
    }
    this.popover.classList.remove('hidden');

    const closeBtn = el('button', { class: 'btn icon-only' }, '✕');
    closeBtn.addEventListener('click', () => {
      this.activePopover = null;
      this.renderPopover();
    });

    if (this.activePopover === 'vr') {
      this.popover.append(
        el('div', { class: 'popover-title' }, el('span', {}, 'Enter VR on a Headset'), closeBtn),
        el(
          'p',
          { class: 'item-desc', style: 'line-height:1.55' },
          'This studio is built on standard WebXR. No headset was detected in this browser, so you can explore right now using Walk mode (WASD + look + click-to-teleport).',
        ),
        el(
          'p',
          { class: 'item-desc', style: 'line-height:1.55' },
          'To teleport inside in true VR: open this app over HTTPS in the Meta Quest or Pico Browser (or via USB adb port forwarding) and tap Enter VR. Inside VR, push the right stick forward to aim the teleport arc, walk with the left stick, pull Trigger to grab furniture, and press B/Y for the floating 3D tablet.',
        ),
      );
      return;
    }

    // Spaces popover (Presets + Save/Load + Export/Import JSON)
    this.popover.append(el('div', { class: 'popover-title' }, el('span', {}, 'Spaces & Designs'), closeBtn));

    const preTitle = el('div', { class: 'section-title' }, 'Curated Rooms');
    const preGrid = el('div', { class: 'chips' });
    for (const p of PRESETS) {
      const b = el('button', { class: 'btn subtle' }, p.label);
      b.addEventListener('click', () => {
        this.store.loadPreset(p.id);
        this.controls.resetView();
        this.activePopover = null;
        this.renderPopover();
        this.toast(`Loaded ${p.label}`);
      });
      preGrid.append(b);
    }

    const nameInput = el('input', {
      type: 'text',
      class: 'search-input',
      placeholder: 'Design name…',
      value: this.store.design.name,
    });
    const saveBtn = el('button', { class: 'btn active' }, 'Save');
    saveBtn.addEventListener('click', () => {
      this.store.saveNamed(nameInput.value);
      this.renderPopover();
      this.toast(`Saved "${this.store.design.name}"`);
    });

    const savedList = this.store.listSaved();
    const savedWrap = el('div', { class: 'product-list' });
    for (const s of savedList) {
      const del = el('button', { class: 'btn icon-only', title: 'Delete saved design' }, '✕');
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        this.store.deleteSaved(s.name);
        this.renderPopover();
      });
      const row = el(
        'div',
        { class: 'placed-row' },
        el(
          'div',
          { class: 'placed-info' },
          el('div', { class: 'placed-title' }, s.name),
          el('div', { class: 'placed-sub' }, `${s.design.items.length} products`),
        ),
        del,
      );
      row.addEventListener('click', () => {
        this.store.loadDesign(s.design);
        this.controls.resetView();
        this.activePopover = null;
        this.renderPopover();
        this.toast(`Opened "${s.name}"`);
      });
      savedWrap.append(row);
    }

    const exportBtn = el('button', { class: 'btn subtle' }, 'Export JSON');
    exportBtn.addEventListener('click', () => {
      const blob = new Blob([this.store.exportJSON()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${this.store.design.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'home-design'}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.toast('Design exported as JSON');
    });

    const fileInput = el('input', { type: 'file', accept: 'application/json', style: 'display:none' });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      void file.text().then((txt) => {
        const res = this.store.importJSON(txt);
        if (res.ok) {
          this.controls.resetView();
          this.activePopover = null;
          this.renderPopover();
          this.toast('Design imported');
        } else {
          this.toast(res.error);
        }
      });
    });

    const importBtn = el('button', { class: 'btn subtle' }, 'Import JSON');
    importBtn.addEventListener('click', () => fileInput.click());

    this.popover.append(
      preTitle,
      preGrid,
      el('div', { class: 'section-title' }, 'Save Locally'),
      el('div', { class: 'save-row' }, nameInput, saveBtn),
      ...(savedList.length > 0 ? [savedWrap] : []),
      el('div', { class: 'row-btns' }, exportBtn, importBtn, fileInput),
    );
  }

  // ---- Reusable micro-controls ----

  private makeSwatches(
    list: Array<{ name: string; hex: string }>,
    currentHex: string,
    onPick: (hex: string, commit: boolean) => void,
  ): HTMLElement {
    const wrap = el('div', { class: 'swatches' });
    for (const c of list) {
      const active = currentHex.toLowerCase() === c.hex.toLowerCase();
      const b = el('button', { class: `swatch${active ? ' active' : ''}`, title: c.name, 'aria-label': c.name });
      b.style.background = c.hex;
      b.addEventListener('click', () => onPick(c.hex, true));
      wrap.append(b);
    }

    // Custom full-spectrum color picker
    const picker = el('input', { type: 'color', value: currentHex, title: 'Custom colour' });
    let started = false;
    picker.addEventListener('input', () => {
      if (!started) {
        this.store.checkpoint();
        started = true;
      }
      onPick(picker.value, false);
    });
    picker.addEventListener('change', () => {
      started = false;
    });
    wrap.append(el('label', { class: 'color-picker-wrap', title: 'Any custom colour' }, picker));
    return wrap;
  }

  private makeMaterialChips(
    list: MaterialKind[],
    current: MaterialKind,
    onPick: (mat: MaterialKind) => void,
  ): HTMLElement {
    const wrap = el('div', { class: 'chips' });
    for (const m of list) {
      const b = el('button', { class: `chip${current === m ? ' active' : ''}` }, m);
      b.addEventListener('click', () => onPick(m));
      wrap.append(b);
    }
    return wrap;
  }

  private makeColorRow(label: string, value: string, onPick: (hex: string, commit: boolean) => void): HTMLElement {
    const input = el('input', { type: 'color', value });
    const hexLabel = el('span', {}, value.toUpperCase());
    let started = false;
    input.addEventListener('input', () => {
      if (!started) {
        this.store.checkpoint();
        started = true;
      }
      hexLabel.textContent = input.value.toUpperCase();
      onPick(input.value, false);
    });
    input.addEventListener('change', () => {
      started = false;
    });
    return el(
      'div',
      { class: 'inline-color-row' },
      el('label', {}, label),
      el('label', { class: 'inline-color-input' }, input, hexLabel),
    );
  }

  private makeSlider(
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    displayValue: string,
    onChange: (val: number, commit: boolean) => void,
  ): HTMLElement {
    const valEl = el('span', { class: 'slider-val' }, displayValue);
    const input = el('input', {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
    });
    let started = false;
    input.addEventListener('input', () => {
      if (!started) {
        this.store.checkpoint();
        started = true;
      }
      onChange(parseFloat(input.value), false);
    });
    input.addEventListener('change', () => {
      started = false;
    });
    return el(
      'div',
      { class: 'slider-row' },
      el('div', { class: 'slider-head' }, el('span', {}, label), valEl),
      input,
    );
  }
}
