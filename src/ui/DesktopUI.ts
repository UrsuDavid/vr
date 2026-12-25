import {
  FLOOR_KINDS,
  MATERIAL_KINDS,
  PRODUCT_CATEGORIES,
  WALL_FINISHES,
  WALL_NAMES,
  type AvailabilityStatus,
  type FloorKind,
  type GraphicsQuality,
  type MaterialKind,
  type Product,
  type ProductCategory,
  type WallFinish,
} from '../types';
import { getBrandsForCountry, getProduct, getProductsForCountry, localPriceFor } from '../data/catalog';
import { PRESETS, type Store } from '../state/Store';
import { COUNTRIES, type CountryCode, type SettingsStore } from '../state/Settings';
import { tr } from '../state/i18n';
import type { StudioEngine } from '../engine/StudioEngine';
import type { DesktopControls, ViewPresetId } from '../interaction/DesktopControls';
import { MainMenu } from './MainMenu';
import { BlueprintMinimap } from './Minimap';
import { StudioApps } from './StudioApps';

/**
 * Optimized Desktop Architectural Studio UI.
 *  - Zero DOM teardown while dragging sliders (butter-smooth 60 FPS editing!)
 *  - Integrated Main Menu (Settings, Country/Currency/Units, 6 Languages,
 *    Brightness, Aspect Ratio, Accessibility)
 *  - Optional live FPS pill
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
  readonly mainMenu: MainMenu;
  readonly minimap: BlueprintMinimap;
  readonly studioApps: StudioApps;

  private leftTab: 'catalog' | 'roomItems' = 'catalog';
  private rightTab: 'item' | 'room' = 'room';
  private category: ProductCategory | 'All' = 'All';
  private brandFilter: string = 'All';
  private searchQuery = '';
  private wallTarget: number | 'all' = 0;
  private showAllMaterials = false;
  private activePopover: 'spaces' | 'views' | 'vr' | null = null;
  private xrSupported = false;
  private xrSession: XRSession | null = null;
  private toastTimer: number | null = null;
  private isDraggingControl = false;

  private readonly topbar: HTMLElement;
  private readonly leftDrawer: HTMLElement;
  private readonly leftBody: HTMLElement;
  private readonly leftToggle: HTMLButtonElement;
  private readonly rightDrawer: HTMLElement;
  private readonly rightBody: HTMLElement;
  private readonly rightToggle: HTMLButtonElement;
  private readonly popover: HTMLElement;
  private readonly hintbar: HTMLElement;
  private readonly fpsBadge: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly fpHud: HTMLElement;
  private readonly fpReticle: HTMLElement;
  private readonly vrBtn: HTMLButtonElement;

  private menuBtn!: HTMLButtonElement;
  private selectToolBtn!: HTMLButtonElement;
  private teleportToolBtn!: HTMLButtonElement;
  private measureToolBtn!: HTMLButtonElement;
  private fpModeBtn!: HTMLButtonElement;
  private fpStereoBtn!: HTMLButtonElement;
  private walkModeBtn!: HTMLButtonElement;
  private flyModeBtn!: HTMLButtonElement;
  private orbitModeBtn!: HTMLButtonElement;
  private viewsBtn!: HTMLButtonElement;
  private spacesBtn!: HTMLButtonElement;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private leftCatalogTabBtn!: HTMLButtonElement;
  private leftRoomTabBtn!: HTMLButtonElement;
  private rightItemTabBtn!: HTMLButtonElement;
  private rightRoomTabBtn!: HTMLButtonElement;

  constructor(
    private readonly mount: HTMLElement,
    private readonly store: Store,
    private readonly settings: SettingsStore,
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
    this.fpsBadge = el('div', { class: 'fps-badge hidden', id: 'fps-badge' }, '60 FPS');
    this.toastEl = el('div', { class: 'toast', id: 'studio-toast' });
    this.fpReticle = el('div', { class: 'fp-reticle hidden', id: 'fp-reticle' });
    this.fpHud = this.buildFirstPersonHud();

    this.mount.append(
      this.topbar,
      this.leftDrawer,
      this.leftToggle,
      this.rightDrawer,
      this.rightToggle,
      this.popover,
      this.hintbar,
      this.fpsBadge,
      this.fpReticle,
      this.fpHud,
      this.toastEl,
    );

    this.minimap = new BlueprintMinimap(this.mount, this.store, this.engine, this.controls);
    this.studioApps = new StudioApps(
      this.mount,
      this.store,
      this.settings,
      this.controls,
      () => this.renderLeftContent(),
      (msg) => this.toast(msg),
    );
    this.mainMenu = new MainMenu(
      this.mount,
      this.store,
      this.settings,
      this.controls,
      () => void this.handleVRClick(),
      (msg) => this.toast(msg),
    );

    this.engine.renderer.domElement.addEventListener('pointerdown', () => {
      if (this.activePopover) {
        this.activePopover = null;
        this.renderPopover();
      }
    });

    // Global 'M' key toggles Main Menu
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'KeyM') {
        this.mainMenu.toggle();
      } else if (e.code === 'Escape' && this.mainMenu.openState) {
        this.mainMenu.close();
      }
    });

    void this.detectWebXR();
    this.engine.renderer.xr.addEventListener('sessionstart', () => {
      this.mount.style.display = 'none';
    });
    this.engine.renderer.xr.addEventListener('sessionend', () => {
      this.xrSession = null;
      this.mount.style.display = '';
      this.updateVRButton();
    });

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
      if (!this.isDraggingControl) {
        this.renderLeftContent();
        this.renderRightContent();
      }
    });

    let lastImmersive = false;
    this.controls.onChange(() => {
      if (this.controls.immersiveFps !== lastImmersive) {
        lastImmersive = this.controls.immersiveFps;
        if (lastImmersive) {
          this.setRightCollapsed(true);
        } else {
          this.setRightCollapsed(false);
        }
      }
      this.renderToolbarState();
      this.renderHintbar();
      if (this.activePopover === 'views' && !this.isDraggingControl) this.renderPopover();
    });

    this.settings.subscribe(() => {
      this.applyLocalizedLabels();
      this.fpsBadge.classList.toggle('hidden', !this.settings.data.showFps);
      this.hintbar.classList.toggle('hidden', !this.settings.data.showHints);
      if (!this.isDraggingControl) {
        this.renderLeftContent();
        this.renderRightContent();
        if (this.activePopover === 'views') this.renderPopover();
      }
    });

    this.engine.onFps((fps) => {
      this.fpsBadge.textContent = `${fps} FPS`;
    });

    this.applyLocalizedLabels();
    this.fpsBadge.classList.toggle('hidden', !this.settings.data.showFps);
    this.hintbar.classList.toggle('hidden', !this.settings.data.showHints);
    this.renderToolbarState();
    this.renderLeftContent();
    this.renderRightContent();
    this.renderHintbar();
  }

  private t(key: Parameters<typeof tr>[1]): string {
    return tr(this.settings.data.language, key);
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

  private applyLocalizedLabels(): void {
    this.menuBtn.textContent = `☰ ${this.t('menu')}`;
    this.selectToolBtn.textContent = this.t('select');
    this.teleportToolBtn.textContent = this.t('teleport');
    this.walkModeBtn.textContent = this.t('walk');
    this.flyModeBtn.textContent = this.t('fly');
    this.orbitModeBtn.textContent = this.t('orbit');
    this.viewsBtn.textContent = `${this.t('camera')} ▾`;
    this.spacesBtn.textContent = `${this.t('spaces')} ▾`;
    this.leftCatalogTabBtn.textContent = this.t('catalog');
    this.rightItemTabBtn.textContent = this.t('product');
    this.rightRoomTabBtn.textContent = this.t('roomAndLight');
    this.leftToggle.textContent = `${this.t('catalog')} ⟩`;
    this.rightToggle.textContent = `⟨ ${this.t('customize')}`;
    this.updateVRButton();
    this.renderHintbar();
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
      this.vrBtn.textContent = this.t('exitVr');
      this.vrBtn.classList.remove('secondary');
    } else if (this.xrSupported) {
      this.vrBtn.textContent = this.t('enterVr');
      this.vrBtn.classList.remove('secondary');
    } else {
      this.vrBtn.textContent = this.t('vrHeadset');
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

  private buildFirstPersonHud(): HTMLElement {
    const label = el(
      'span',
      { class: 'fp-hud-text' },
      'First-Person VR · Mouse look · WASD walk · Click item to inspect · G: VR Stereo · Esc: Exit',
    );
    this.fpStereoBtn = el('button', { class: 'btn subtle', id: 'fp-stereo-btn', title: 'Toggle side-by-side 3D VR Goggles Stereo preview' }, 'VR Stereo: Off');
    this.fpStereoBtn.addEventListener('click', () => {
      this.controls.toggleStereoPreview();
    });

    const menuBtn = el('button', { class: 'btn subtle', id: 'fp-menu-btn' }, '☰ Menu');
    menuBtn.addEventListener('click', () => {
      this.controls.exitFirstPersonVR();
      this.mainMenu.open('home');
    });

    const exitBtn = el('button', { class: 'btn vr-cta', id: 'fp-exit-btn' }, 'Exit First-Person (Esc)');
    exitBtn.addEventListener('click', () => {
      this.controls.exitFirstPersonVR();
    });

    return el('div', { class: 'fp-hud hidden', id: 'fp-hud' }, label, this.fpStereoBtn, menuBtn, exitBtn);
  }

  private buildTopbar(): HTMLElement {
    const bar = el('header', { class: 'topbar', role: 'toolbar', 'aria-label': 'Studio controls' });

    this.menuBtn = el('button', { class: 'btn menu-open-btn', id: 'btn-main-menu', title: 'Main Menu, Settings & Accessibility (M)' }, '☰ Menu');
    this.menuBtn.addEventListener('click', () => {
      this.activePopover = null;
      this.renderPopover();
      this.mainMenu.open('home');
    });

    this.selectToolBtn = el('button', { class: 'btn', id: 'tool-select', title: 'Select & move furniture (Esc)' }, 'Select');
    this.selectToolBtn.addEventListener('click', () => this.controls.setTool('select'));

    this.teleportToolBtn = el('button', { class: 'btn', id: 'tool-teleport', title: 'Click or drag on floor to teleport (T)' }, 'Teleport');
    this.teleportToolBtn.addEventListener('click', () => this.controls.setTool('teleport'));

    this.measureToolBtn = el('button', { class: 'btn', id: 'tool-measure', title: 'Measure exact 3D distance between any 2 points' }, 'Measure');
    this.measureToolBtn.addEventListener('click', () => this.controls.setTool(this.controls.tool === 'measure' ? 'select' : 'measure'));

    const toolGroup = el('div', { class: 'seg-group' }, this.selectToolBtn, this.teleportToolBtn, this.measureToolBtn);

    this.fpModeBtn = el('button', { class: 'btn', id: 'mode-fp', title: 'Immersive First-Person VR view at 1.68 m eye level (F)' }, '1st Person');
    this.fpModeBtn.addEventListener('click', () => this.controls.enterFirstPersonVR(false));

    this.walkModeBtn = el('button', { class: 'btn', id: 'mode-walk', title: 'Eye-level walkthrough (V)' }, 'Walk');
    this.walkModeBtn.addEventListener('click', () => this.controls.setCameraMode('walk'));

    this.flyModeBtn = el('button', { class: 'btn', id: 'mode-fly', title: 'Free 6-DOF drone camera anywhere (V)' }, 'Fly');
    this.flyModeBtn.addEventListener('click', () => this.controls.setCameraMode('fly'));

    this.orbitModeBtn = el('button', { class: 'btn', id: 'mode-orbit', title: 'Architectural orbit & cutaway (V)' }, 'Orbit');
    this.orbitModeBtn.addEventListener('click', () => this.controls.setCameraMode('orbit'));

    const viewGroup = el('div', { class: 'seg-group' }, this.fpModeBtn, this.walkModeBtn, this.flyModeBtn, this.orbitModeBtn);

    this.viewsBtn = el('button', { class: 'btn', id: 'btn-views', title: 'Camera presets, lens FOV & graphics' }, 'Camera ▾');
    this.viewsBtn.addEventListener('click', () => {
      this.activePopover = this.activePopover === 'views' ? null : 'views';
      this.renderPopover();
    });

    this.undoBtn = el('button', { class: 'btn icon-only', id: 'btn-undo', title: 'Undo (Ctrl+Z)' }, '↶');
    this.undoBtn.addEventListener('click', () => this.store.undo());

    this.redoBtn = el('button', { class: 'btn icon-only', id: 'btn-redo', title: 'Redo (Ctrl+Shift+Z)' }, '↷');
    this.redoBtn.addEventListener('click', () => this.store.redo());

    this.spacesBtn = el('button', { class: 'btn', id: 'btn-spaces', title: 'Room presets, save & export' }, 'Spaces ▾');
    this.spacesBtn.addEventListener('click', () => {
      this.activePopover = this.activePopover === 'spaces' ? null : 'spaces';
      this.renderPopover();
    });

    const vrBtn = el('button', { class: 'btn vr-cta', id: 'btn-enter-vr' }, 'Enter VR');
    vrBtn.addEventListener('click', () => void this.handleVRClick());

    bar.append(
      this.menuBtn,
      el('span', { class: 'divider' }),
      toolGroup,
      viewGroup,
      this.viewsBtn,
      el('span', { class: 'divider' }),
      this.undoBtn,
      this.redoBtn,
      this.spacesBtn,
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
    const fp = this.controls.immersiveFps;
    document.body.classList.toggle('immersive-fps', fp);
    this.fpHud.classList.toggle('hidden', !fp);
    this.fpReticle.classList.toggle('hidden', !fp);
    this.fpStereoBtn.textContent = this.engine.stereoPreview ? 'VR Stereo: ON' : 'VR Stereo: Off';
    this.fpStereoBtn.classList.toggle('active', this.engine.stereoPreview);

    this.selectToolBtn.classList.toggle('active', this.controls.tool === 'select');
    this.teleportToolBtn.classList.toggle('active', this.controls.tool === 'teleport');
    this.measureToolBtn.classList.toggle('active', this.controls.tool === 'measure');
    this.fpModeBtn.classList.toggle('active', fp);
    this.walkModeBtn.classList.toggle('active', !fp && this.controls.cameraMode === 'walk');
    this.flyModeBtn.classList.toggle('active', this.controls.cameraMode === 'fly');
    this.orbitModeBtn.classList.toggle('active', this.controls.cameraMode === 'orbit');
    this.undoBtn.disabled = !this.store.canUndo();
    this.redoBtn.disabled = !this.store.canRedo();
  }

  private renderHintbar(): void {
    if (this.controls.tool === 'measure') {
      const dist = this.controls.measureState.distanceMeters;
      if (dist > 0.001) {
        this.hintbar.innerHTML = `<strong>Tape Measure</strong> · Distance: <strong>${this.settings.formatDimension(dist)}</strong> (${this.settings.formatCm(dist)}) · Click anywhere to start a new measurement · <strong>Esc</strong> exit`;
      } else {
        this.hintbar.innerHTML = '<strong>Tape Measure</strong> · Click first point on any wall, floor, or furniture · <strong>Esc</strong> exit';
      }
      return;
    }
    if (this.controls.tool === 'teleport') {
      this.hintbar.innerHTML = this.t('hintTeleport');
      return;
    }
    if (this.controls.cameraMode === 'fly') {
      this.hintbar.innerHTML = this.t('hintFly');
      return;
    }
    if (this.controls.cameraMode === 'orbit') {
      this.hintbar.innerHTML = this.t('hintOrbit');
      return;
    }
    this.hintbar.innerHTML = this.t('hintWalk');
  }

  // ---- Left Drawer: Catalog & Placed Products ----

  private renderLeftContent(): void {
    const prevScroll = this.leftBody.scrollTop;
    this.leftCatalogTabBtn.classList.toggle('active', this.leftTab === 'catalog');
    this.leftRoomTabBtn.classList.toggle('active', this.leftTab === 'roomItems');
    this.leftRoomTabBtn.textContent = `${this.t('inRoom')} (${this.store.design.items.length})`;

    this.leftBody.innerHTML = '';
    if (this.leftTab === 'catalog') {
      this.renderCatalogTab();
    } else {
      this.renderPlacedListTab();
    }
    this.leftBody.scrollTop = prevScroll;
  }

  private availabilityBadge(status?: AvailabilityStatus, note?: string): HTMLElement | null {
    if (!status) return null;
    const map: Record<AvailabilityStatus, string> = {
      in_stock: 'In Stock',
      in_store_only: 'In Store',
      made_to_order: 'Made to Order',
      low_stock: 'Low Stock',
    };
    const badge = el('span', { class: `avail-badge ${status}`, title: note || map[status] }, `● ${map[status]}`);
    return badge;
  }

  private renderCatalogTab(): void {
    const countryInfo = this.settings.getCountryInfo();
    const countryProducts = getProductsForCountry(countryInfo.code);
    const countryBrands = getBrandsForCountry(countryInfo.code);
    if (this.brandFilter !== 'All' && !countryBrands.includes(this.brandFilter)) {
      this.brandFilter = 'All';
    }

    // Active country store banner with quick country switcher
    const countrySelect = el('select', {
      class: 'country-inline-select',
      id: 'catalog-country',
      'aria-label': 'Active store country',
    });
    for (const c of COUNTRIES) {
      const opt = el('option', { value: c.code }, `${c.name} (${c.currency})`);
      if (c.code === countryInfo.code) opt.selected = true;
      countrySelect.append(opt);
    }
    countrySelect.addEventListener('change', () => {
      this.brandFilter = 'All';
      this.settings.setCountry(countrySelect.value as CountryCode);
      const next = this.settings.getCountryInfo();
      const count = getProductsForCountry(next.code).length;
      this.toast(`Store region: ${next.name} (${count} local products)`);
    });

    const storeBanner = el(
      'div',
      { class: 'country-store-bar', id: 'country-store-bar' },
      el(
        'div',
        { class: 'country-store-meta' },
        el('span', { class: 'country-store-label' }, `${countryProducts.length} local store products`),
      ),
      countrySelect,
    );

    const search = el('input', {
      type: 'search',
      class: 'search-input',
      id: 'catalog-search',
      placeholder: this.t('searchPlaceholder'),
      value: this.searchQuery,
    });
    search.addEventListener('input', () => {
      this.searchQuery = search.value;
      renderGrid();
    });

    const brandSelect = el('select', { class: 'select-input', id: 'catalog-brand', 'aria-label': 'Filter by brand' });
    brandSelect.append(el('option', { value: 'All' }, this.t('allBrands')));
    for (const b of countryBrands) {
      const opt = el('option', { value: b }, b);
      if (this.brandFilter === b) opt.selected = true;
      brandSelect.append(opt);
    }
    brandSelect.addEventListener('change', () => {
      this.brandFilter = brandSelect.value;
      renderGrid();
    });

    const addCustomBtn = el('button', { class: 'btn subtle', id: 'btn-open-creator' }, '+ Custom / .GLB');
    addCustomBtn.addEventListener('click', () => this.studioApps.open('creator'));

    const budgetBtn = el('button', { class: 'btn subtle', id: 'btn-open-budget' }, 'Shopping List');
    budgetBtn.addEventListener('click', () => this.studioApps.open('budget'));

    const catWrap = el('div', { class: 'chips' });
    const cats: Array<ProductCategory | 'All'> = ['All', ...PRODUCT_CATEGORIES];
    for (const c of cats) {
      const label = c === 'All' ? this.t('all') : c;
      const chip = el('button', { class: `chip${this.category === c ? ' active' : ''}` }, label);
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
      const filtered = countryProducts.filter((p) => {
        if (this.category !== 'All' && p.category !== this.category) return false;
        if (this.brandFilter !== 'All' && p.brand !== this.brandFilter) return false;
        if (
          q &&
          !`${p.brand} ${p.store ?? ''} ${p.name} ${p.category} ${p.description} ${p.sku ?? ''} ${p.materials.join(' ')}`
            .toLowerCase()
            .includes(q)
        )
          return false;
        return true;
      });

      if (filtered.length === 0) {
        list.append(el('div', { class: 'empty-hint' }, `No ${countryInfo.name} products match your filters.`));
        return;
      }

      for (const prod of filtered) {
        list.append(this.buildProductCard(prod));
      }
    };

    renderGrid();
    this.leftBody.append(
      storeBanner,
      el('div', { class: 'row-btns' }, addCustomBtn, budgetBtn),
      el('div', { class: 'filter-row' }, search, brandSelect),
      catWrap,
      list,
    );
  }

  private buildProductCard(prod: Product): HTMLElement {
    const dots = el('div', { class: 'mini-dots' });
    for (const c of prod.colors.slice(0, 5)) {
      const dot = el('span', { class: 'mini-dot', title: c.name });
      dot.style.background = c.hex;
      dots.append(dot);
    }

    const sz = prod.sizes[0];
    const dims = `${this.settings.formatCm(sz.w)}×${this.settings.formatCm(sz.d)}`;
    const badge = this.availabilityBadge(prod.availability, prod.stockNote);

    const body = el(
      'div',
      { class: 'product-card-body' },
      el(
        'div',
        { class: 'product-card-top' },
        el('span', { class: 'product-brand' }, prod.store ?? prod.brand),
        el('span', { class: 'product-price' }, this.settings.formatProductPrice(prod, 0)),
      ),
      el(
        'div',
        { class: 'product-card-mid' },
        el('div', { class: 'product-name' }, prod.name),
        el('span', { class: 'add-pill' }, this.t('place')),
      ),
      el(
        'div',
        { class: 'product-meta' },
        el('span', { class: 'product-meta-left' }, ...(badge ? [badge, ` · ${dims}`] : [`${dims} · ${prod.materials[0]}`])),
        dots,
      ),
    );

    const children: Array<Node | string> = [];
    if (prod.image) {
      const img = el('img', {
        class: 'product-thumb',
        src: prod.image,
        alt: `${prod.brand} ${prod.name}`,
        loading: 'lazy',
        referrerpolicy: 'no-referrer',
      });
      img.addEventListener('error', () => {
        img.style.display = 'none';
      });
      children.push(img);
    }
    children.push(body);

    const card = el('button', { class: 'product-card', 'data-product-id': prod.id }, el('div', { class: 'product-card-row' }, ...children));

    card.addEventListener('click', () => {
      const spawn = this.controls.getSpawnPoint(prod.placement, prod.category === 'Outdoor');
      this.store.addProduct(prod, spawn.position, spawn.rotationY);
      this.toast(`Placed ${prod.brand} ${prod.name}`);
    });
    return card;
  }

  private renderPlacedListTab(): void {
    const items = this.store.design.items;
    const country = this.settings.getCountryInfo();
    let totalLocal = 0;
    for (const it of items) {
      const prod = getProduct(it.productId);
      if (prod) totalLocal += localPriceFor(prod, it.sizeIndex, country.code, country.rateFromEur);
    }

    const summaryBar = el(
      'div',
      { class: 'summary-bar', style: 'cursor:pointer', title: 'Open full Shopping List & CSV export' },
      el('span', { class: 'summary-label' }, `${items.length} · ${country.currency} · List ↗`),
      el('span', { class: 'summary-total' }, this.settings.formatLocalAmount(totalLocal)),
    );
    summaryBar.addEventListener('click', () => this.studioApps.open('budget'));
    this.leftBody.append(summaryBar);

    if (items.length === 0) {
      this.leftBody.append(el('div', { class: 'empty-hint' }, this.t('emptyRoomHint')));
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
            `${prod.store ?? prod.brand} · ${prod.sizes[it.sizeIndex]?.name ?? ''} · ${this.settings.formatProductPrice(prod, it.sizeIndex)}`,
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
    const prevScroll = this.rightBody.scrollTop;
    this.rightItemTabBtn.classList.toggle('active', this.rightTab === 'item');
    this.rightRoomTabBtn.classList.toggle('active', this.rightTab === 'room');

    this.rightBody.innerHTML = '';
    if (this.rightTab === 'item') {
      this.renderItemInspector();
    } else {
      this.renderRoomInspector();
    }
    this.rightBody.scrollTop = prevScroll;
  }

  private renderItemInspector(): void {
    const item = this.store.getSelectedItem();
    const prod = item ? getProduct(item.productId) : undefined;
    if (!item || !prod) {
      this.rightBody.append(el('div', { class: 'empty-hint' }, this.t('selectProductHint')));
      return;
    }

    const baseSize = prod.sizes[item.sizeIndex] ?? prod.sizes[0];
    const avgScale = Number(((item.scale[0] + item.scale[1] + item.scale[2]) / 3).toFixed(2));
    const badge = this.availabilityBadge(prod.availability, prod.stockNote);

    const headerChildren: Array<Node | string> = [];
    if (prod.image) {
      const photo = el('img', {
        class: 'inspector-photo',
        src: prod.image,
        alt: `${prod.brand} ${prod.name}`,
        loading: 'lazy',
        referrerpolicy: 'no-referrer',
      });
      photo.addEventListener('error', () => {
        photo.style.display = 'none';
      });
      headerChildren.push(photo);
    }

    headerChildren.push(
      el(
        'div',
        { class: 'item-header-top' },
        el('span', { class: 'product-brand' }, prod.store ?? prod.brand),
        el('span', { class: 'product-price' }, this.settings.formatProductPrice(prod, item.sizeIndex)),
      ),
      el('h2', { class: 'item-title' }, prod.name),
      el('p', { class: 'item-desc' }, prod.description),
    );

    if (badge || prod.stockNote || prod.sku) {
      const stockRow = el('div', { class: 'inspector-stock-row' });
      if (badge) stockRow.append(badge);
      if (prod.stockNote) stockRow.append(el('span', { class: 'stock-note' }, prod.stockNote));
      if (prod.sku) stockRow.append(el('span', { class: 'sku-tag' }, `SKU ${prod.sku}`));
      headerChildren.push(stockRow);
    }

    if (prod.url) {
      headerChildren.push(
        el(
          'a',
          {
            class: 'btn subtle store-link-btn',
            href: prod.url,
            target: '_blank',
            rel: 'noopener noreferrer',
          },
          `View on ${prod.store ?? prod.brand} ↗`,
        ),
      );
    }

    this.rightBody.append(
      el('div', { class: 'section' }, el('div', { class: 'item-header' }, ...headerChildren)),
    );

    const resetScaleBtn = el('button', { class: 'chip', style: 'font-size:10px;padding:2px 7px;' }, this.t('reset11'));
    resetScaleBtn.addEventListener('click', () => {
      this.store.updateItem(item.uid, { scale: [1, 1, 1] });
    });

    const sizeSec = el(
      'div',
      { class: 'section' },
      el('div', { class: 'section-title' }, el('span', {}, this.t('sizeAndProps')), resetScaleBtn),
    );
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
      this.makeSlider(
        this.t('overallScale'),
        avgScale,
        0.5,
        2.0,
        0.02,
        (v) => `${Math.round(v * 100)}%`,
        (val, commit) => this.store.updateItem(item.uid, { scale: [val, val, val] }, commit),
      ),
      this.makeSlider(
        this.t('width'),
        item.scale[0],
        0.5,
        2.0,
        0.02,
        (v) => this.settings.formatCm(baseSize.w * v),
        (val, commit) => this.store.updateItem(item.uid, { scale: [val, item.scale[1], item.scale[2]] }, commit),
      ),
      this.makeSlider(
        this.t('depth'),
        item.scale[2],
        0.5,
        2.0,
        0.02,
        (v) => this.settings.formatCm(baseSize.d * v),
        (val, commit) => this.store.updateItem(item.uid, { scale: [item.scale[0], item.scale[1], val] }, commit),
      ),
      this.makeSlider(
        this.t('height'),
        item.scale[1],
        0.5,
        2.0,
        0.02,
        (v) => this.settings.formatCm(baseSize.h * v),
        (val, commit) => this.store.updateItem(item.uid, { scale: [item.scale[0], val, item.scale[2]] }, commit),
      ),
    );
    this.rightBody.append(sizeSec);

    const primSec = el('div', { class: 'section' });
    const allMatToggle = el(
      'button',
      { class: 'chip', style: 'font-size:10px;padding:2px 7px;' },
      this.showAllMaterials ? this.t('curated') : this.t('allMaterials'),
    );
    allMatToggle.addEventListener('click', () => {
      this.showAllMaterials = !this.showAllMaterials;
      this.renderRightContent();
    });
    primSec.append(el('div', { class: 'section-title' }, el('span', {}, this.t('primaryFinish')), allMatToggle));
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

    const accSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, this.t('accentFinish')));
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

    const deg = Math.round((((item.rotationY * 180) / Math.PI) % 360 + 360) % 360);
    const trSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, this.t('placementRot')));
    trSec.append(
      this.makeSlider(
        this.t('rotation'),
        deg,
        0,
        360,
        1,
        (v) => `${Math.round(v)}°`,
        (val, commit) => this.store.updateItem(item.uid, { rotationY: (val * Math.PI) / 180 }, commit),
      ),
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
      this.makeSlider(
        this.t('elevation'),
        item.position[1],
        0,
        maxElev,
        0.02,
        (v) => this.settings.formatCm(v),
        (val, commit) => this.store.updateItem(item.uid, { position: [item.position[0], val, item.position[2]] }, commit),
      ),
    );

    const dupBtn = el('button', { class: 'btn subtle', id: 'btn-dup-item' }, this.t('duplicate'));
    dupBtn.addEventListener('click', () => this.store.duplicateItem(item.uid));

    const delBtn = el('button', { class: 'btn danger', id: 'btn-del-item' }, this.t('delete'));
    delBtn.addEventListener('click', () => this.store.removeItem(item.uid));

    trSec.append(el('div', { class: 'row-btns' }, dupBtn, delBtn));
    this.rightBody.append(trSec);
  }

  private renderRoomInspector(): void {
    const room = this.store.design.room;

    const wallSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, this.t('walls')));
    const wallChips = el('div', { class: 'chips' });
    const targets: Array<[number | 'all', string]> = [
      ['all', this.t('all')],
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

    const floorSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, this.t('floorTrim')));
    const flChips = el('div', { class: 'chips' });
    for (const fk of FLOOR_KINDS) {
      const b = el('button', { class: `chip${room.floor === fk ? ' active' : ''}` }, FLOOR_LABELS[fk]);
      b.addEventListener('click', () => this.store.updateRoom({ floor: fk }));
      flChips.append(b);
    }
    floorSec.append(
      flChips,
      this.makeColorRow(this.t('floorTint'), room.floorTint, (hex, commit) => this.store.updateRoom({ floorTint: hex }, commit)),
      this.makeColorRow(this.t('ceiling'), room.ceilingColor, (hex, commit) => this.store.updateRoom({ ceilingColor: hex }, commit)),
      this.makeColorRow(this.t('baseboardTrim'), room.trimColor, (hex, commit) => this.store.updateRoom({ trimColor: hex }, commit)),
    );
    this.rightBody.append(floorSec);

    const area = this.settings.formatArea(room.width * room.depth);
    const dimSec = el(
      'div',
      { class: 'section' },
      el('div', { class: 'section-title' }, el('span', {}, this.t('roomDimensions')), el('span', {}, area)),
    );
    dimSec.append(
      this.makeSlider(
        this.t('width'),
        room.width,
        3.2,
        12,
        0.1,
        (v) => this.settings.formatRoomMeters(v),
        (val, commit) => this.store.updateRoom({ width: val }, commit),
      ),
      this.makeSlider(
        this.t('depth'),
        room.depth,
        3.2,
        12,
        0.1,
        (v) => this.settings.formatRoomMeters(v),
        (val, commit) => this.store.updateRoom({ depth: val }, commit),
      ),
      this.makeSlider(
        this.t('ceilingHeight'),
        room.height,
        2.4,
        4.5,
        0.05,
        (v) => this.settings.formatRoomMeters(v),
        (val, commit) => this.store.updateRoom({ height: val }, commit),
      ),
    );
    this.rightBody.append(dimSec);

    const lightSec = el('div', { class: 'section' }, el('div', { class: 'section-title' }, this.t('daylightAtmosphere')));
    const timePresets: Array<[string, number]> = [
      ['Dawn', 7.2],
      ['Morning', 10.5],
      ['Noon', 13.0],
      ['Golden', 17.4],
      ['Night', 22.0],
    ];
    const tChips = el('div', { class: 'chips' });
    for (const [label, hour] of timePresets) {
      const active = Math.abs(room.timeOfDay - hour) < 0.8;
      const b = el('button', { class: `chip${active ? ' active' : ''}` }, label);
      b.addEventListener('click', () => this.store.updateRoom({ timeOfDay: hour }));
      tChips.append(b);
    }

    const lampsBtn = el('button', { class: `btn subtle${room.lightsOn ? ' active' : ''}` }, room.lightsOn ? this.t('lampsOn') : this.t('lampsOff'));
    lampsBtn.addEventListener('click', () => this.store.updateRoom({ lightsOn: !room.lightsOn }));

    const beamsBtn = el(
      'button',
      { class: `btn subtle${this.settings.data.sunbeams ? ' active' : ''}` },
      this.settings.data.sunbeams ? this.t('sunbeamsOn') : this.t('sunbeamsOff'),
    );
    beamsBtn.addEventListener('click', () => this.settings.update({ sunbeams: !this.settings.data.sunbeams }));

    lightSec.append(
      tChips,
      this.makeSlider(
        this.t('timeOfDay'),
        room.timeOfDay,
        0,
        23.9,
        0.1,
        (v) => formatHour(v),
        (val, commit) => this.store.updateRoom({ timeOfDay: val }, commit),
      ),
      el('div', { class: 'row-btns' }, lampsBtn, beamsBtn),
      this.makeSlider(
        this.t('lampWarmth'),
        room.lightKelvin,
        2200,
        6500,
        100,
        (v) => `${Math.round(v)} K`,
        (val, commit) => this.store.updateRoom({ lightKelvin: val }, commit),
      ),
      this.makeSlider(
        this.t('exposure'),
        room.exposure,
        0.7,
        1.5,
        0.02,
        (v) => v.toFixed(2),
        (val, commit) => this.store.updateRoom({ exposure: val }, commit),
      ),
    );
    this.rightBody.append(lightSec);
  }

  // ---- Popovers ----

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

    if (this.activePopover === 'views') {
      const s = this.settings.data;
      this.popover.append(el('div', { class: 'popover-title' }, el('span', {}, 'Camera & Quick Settings'), closeBtn));

      const viewTitle = el('div', { class: 'section-title' }, 'Quick Camera Angles (Keys 1–5)');
      const viewGrid = el('div', { class: 'chips' });
      const views: Array<[ViewPresetId, string]> = [
        ['eye', '1 · Eye Level'],
        ['corner', '2 · Corner Shot'],
        ['window', '3 · Window View'],
        ['top', '4 · Top Plan'],
        ['terrace', '5 · Terrace Outside'],
      ];
      for (const [id, label] of views) {
        const b = el('button', { class: 'btn subtle', id: `view-preset-${id}` }, label);
        b.addEventListener('click', () => {
          this.controls.applyViewPreset(id);
          this.toast(`Camera: ${label.slice(4)}`);
        });
        viewGrid.append(b);
      }

      const eyeSlider = this.makeSlider(
        this.t('eyeHeightLabel'),
        this.controls.eyeHeight,
        0.75,
        2.5,
        0.05,
        (v) => this.settings.formatCm(v),
        (val) => this.controls.setEyeHeight(val),
      );

      const fovSlider = this.makeSlider(
        this.t('fovLabel'),
        s.fov,
        35,
        90,
        1,
        (v) => `${Math.round(v)}°`,
        (val) => this.settings.update({ fov: val }),
      );

      const qualTitle = el('div', { class: 'section-title' }, this.t('qualityLabel'));
      const qualRow = el('div', { class: 'row-btns' });
      const quals: Array<[GraphicsQuality, string]> = [
        ['performance', 'Perf'],
        ['balanced', '60 FPS'],
        ['high', 'High'],
        ['ultra', 'Ultra'],
      ];
      for (const [q, label] of quals) {
        const b = el('button', { class: `btn subtle${s.quality === q ? ' active' : ''}`, id: `qual-${q}` }, label);
        b.addEventListener('click', () => {
          this.settings.update({ quality: q });
          this.toast(`Graphics: ${label}`);
        });
        qualRow.append(b);
      }

      const fullSettingsBtn = el('button', { class: 'btn subtle' }, 'All Settings & Accessibility…');
      fullSettingsBtn.addEventListener('click', () => {
        this.activePopover = null;
        this.renderPopover();
        this.mainMenu.open('display');
      });

      this.popover.append(viewTitle, viewGrid, eyeSlider, fovSlider, qualTitle, qualRow, fullSettingsBtn);
      return;
    }

    if (this.activePopover === 'vr') {
      this.popover.append(
        el('div', { class: 'popover-title' }, el('span', {}, 'Enter VR on a Headset'), closeBtn),
        el(
          'p',
          { class: 'item-desc', style: 'line-height:1.55' },
          'This studio uses standard WebXR. Open this HTTPS URL inside the Meta Quest or Pico Browser and tap Enter VR to step inside at 1:1 scale.',
        ),
        el(
          'p',
          { class: 'item-desc', style: 'line-height:1.55' },
          'On desktop, explore right now using Walk, Free Fly, Orbit, and Click-and-Drag Directional Teleport.',
        ),
      );
      return;
    }

    this.popover.append(el('div', { class: 'popover-title' }, el('span', {}, 'Spaces & Designs'), closeBtn));

    const preTitle = el('div', { class: 'section-title' }, 'Curated Rooms');
    const preGrid = el('div', { class: 'chips' });
    for (const p of PRESETS) {
      const b = el('button', { class: 'btn subtle', id: `preset-${p.id}` }, p.label);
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

  // ---- Zero-jank micro-controls (update value text in place during drag!) ----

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

    const picker = el('input', { type: 'color', value: currentHex, title: 'Custom colour' });
    let started = false;
    picker.addEventListener('input', () => {
      this.isDraggingControl = true;
      if (!started) {
        this.store.checkpoint();
        started = true;
      }
      onPick(picker.value, false);
    });
    picker.addEventListener('change', () => {
      started = false;
      this.isDraggingControl = false;
      this.renderLeftContent();
      this.renderRightContent();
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
      this.isDraggingControl = true;
      if (!started) {
        this.store.checkpoint();
        started = true;
      }
      hexLabel.textContent = input.value.toUpperCase();
      onPick(input.value, false);
    });
    input.addEventListener('change', () => {
      started = false;
      this.isDraggingControl = false;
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
    formatValue: (v: number) => string,
    onChange: (val: number, commit: boolean) => void,
  ): HTMLElement {
    const valEl = el('span', { class: 'slider-val' }, formatValue(value));
    const input = el('input', {
      type: 'range',
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
    });
    let started = false;
    input.addEventListener('input', () => {
      this.isDraggingControl = true;
      if (!started) {
        this.store.checkpoint();
        started = true;
      }
      const v = parseFloat(input.value);
      valEl.textContent = formatValue(v);
      onChange(v, false);
    });
    input.addEventListener('change', () => {
      started = false;
      this.isDraggingControl = false;
      this.renderRightContent();
    });
    return el(
      'div',
      { class: 'slider-row' },
      el('div', { class: 'slider-head' }, el('span', {}, label), valEl),
      input,
    );
  }
}
