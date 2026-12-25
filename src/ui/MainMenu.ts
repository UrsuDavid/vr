import type { GraphicsQuality } from '../types';
import {
  COUNTRIES,
  LANGUAGES,
  type AspectRatioMode,
  type ColorBlindMode,
  type CountryCode,
  type LanguageCode,
  type SettingsStore,
} from '../state/Settings';
import { tr } from '../state/i18n';
import { PRESETS, type Store } from '../state/Store';
import type { DesktopControls } from '../interaction/DesktopControls';

/**
 * Full-featured architectural Main Menu, Settings & Accessibility Hub.
 * Floats cleanly over the live 3D room so Brightness, Aspect Ratio, Graphics
 * Quality, and Accessibility changes can be previewed in real time.
 */

type MenuSection = 'home' | 'general' | 'display' | 'controls' | 'accessibility';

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

export class MainMenu {
  readonly overlay: HTMLElement;
  private section: MenuSection = 'home';
  private hasEnteredOnce = false;
  private isOpen = true;
  private sliderDragging = false;
  private readonly closeListeners = new Set<(open: boolean) => void>();

  constructor(
    mount: HTMLElement,
    private readonly store: Store,
    private readonly settings: SettingsStore,
    private readonly controls: DesktopControls,
    private readonly onEnterVR: () => void,
    private readonly onToast: (msg: string) => void,
  ) {
    this.overlay = el('div', { class: 'menu-backdrop', id: 'main-menu', role: 'dialog', 'aria-modal': 'true' });
    mount.append(this.overlay);

    this.settings.subscribe(() => {
      this.applyAccessibilityDOM();
      if (this.isOpen && !this.sliderDragging) this.render();
    });

    this.applyAccessibilityDOM();
    this.render();
  }

  onToggle(fn: (open: boolean) => void): () => void {
    this.closeListeners.add(fn);
    return () => this.closeListeners.delete(fn);
  }

  get openState(): boolean {
    return this.isOpen;
  }

  open(section: MenuSection = 'home'): void {
    this.section = section;
    this.isOpen = true;
    this.overlay.classList.remove('hidden');
    this.render();
    for (const fn of this.closeListeners) fn(true);
  }

  close(): void {
    this.hasEnteredOnce = true;
    this.isOpen = false;
    this.overlay.classList.add('hidden');
    for (const fn of this.closeListeners) fn(false);
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open(this.section);
  }

  private t(key: Parameters<typeof tr>[1]): string {
    return tr(this.settings.data.language, key);
  }

  private applyAccessibilityDOM(): void {
    const s = this.settings.data;
    const root = document.documentElement;
    root.style.setProperty('--ui-scale', String(s.uiScale));
    document.body.classList.toggle('high-contrast', s.highContrast);
    document.body.classList.toggle('reduced-motion', s.reducedMotion);

    const filterMap: Record<ColorBlindMode, string> = {
      none: 'none',
      protanopia: 'url(#cb-protanopia)',
      deuteranopia: 'url(#cb-deuteranopia)',
      tritanopia: 'url(#cb-tritanopia)',
    };
    document.body.style.filter = filterMap[s.colorBlindMode];
  }

  private render(): void {
    this.overlay.innerHTML = '';

    const navItems: Array<[MenuSection, string]> = [
      ['home', this.t('navHome')],
      ['general', this.t('navGeneral')],
      ['display', this.t('navDisplay')],
      ['controls', this.t('navControls')],
      ['accessibility', this.t('navAccessibility')],
    ];

    const navList = el('nav', { class: 'menu-nav', 'aria-label': 'Main menu sections' });
    for (const [id, label] of navItems) {
      const b = el('button', { class: `menu-nav-btn${this.section === id ? ' active' : ''}`, id: `menu-nav-${id}` }, label);
      b.addEventListener('click', () => {
        this.section = id;
        this.render();
      });
      navList.append(b);
    }

    const enterBtn = el(
      'button',
      { class: 'btn vr-cta menu-primary-cta', id: 'menu-enter-studio' },
      this.hasEnteredOnce ? this.t('resumeStudio') : this.t('enterStudio'),
    );
    enterBtn.addEventListener('click', () => this.close());

    const fpBtn = el('button', { class: 'btn subtle menu-secondary-cta', id: 'menu-enter-fp' }, 'First-Person VR View');
    fpBtn.addEventListener('click', () => {
      this.close();
      this.controls.enterFirstPersonVR(false);
      this.onToast('First-Person VR · Move mouse to look, WASD to walk, Click to inspect, Esc to exit');
    });

    const vrBtn = el('button', { class: 'btn subtle menu-secondary-cta', id: 'menu-enter-vr' }, this.t('enterVr'));
    vrBtn.addEventListener('click', () => {
      this.close();
      this.onEnterVR();
    });

    const sidebar = el(
      'aside',
      { class: 'menu-sidebar' },
      el(
        'div',
        { class: 'menu-brand' },
        el('span', { class: 'brand-mark menu-logo' }, 'A'),
        el(
          'div',
          {},
          el('h1', { class: 'menu-title' }, this.t('mainMenuTitle')),
          el('p', { class: 'menu-sub' }, this.t('mainMenuSubtitle')),
        ),
      ),
      navList,
      el('div', { class: 'menu-sidebar-foot' }, enterBtn, fpBtn, vrBtn),
    );

    const content = el('section', { class: 'menu-content' });
    if (this.section === 'home') this.renderHome(content);
    else if (this.section === 'general') this.renderGeneral(content);
    else if (this.section === 'display') this.renderDisplay(content);
    else if (this.section === 'controls') this.renderControls(content);
    else this.renderAccessibility(content);

    const closeX = el('button', { class: 'btn icon-only menu-close', id: 'menu-close-x', title: 'Close menu (M / Esc)' }, '✕');
    closeX.addEventListener('click', () => this.close());

    const shell = el('div', { class: 'menu-shell' }, sidebar, content, closeX);
    this.overlay.append(shell);
  }

  private renderHome(parent: HTMLElement): void {
    const info = this.settings.getCountryInfo();

    // Dedicated First-Person Immersive VR Preview card right inside the Main Menu
    const launchFpBtn = el('button', { class: 'btn vr-cta', id: 'menu-home-fp' }, 'Enter First-Person View');
    launchFpBtn.addEventListener('click', () => {
      this.close();
      this.controls.enterFirstPersonVR(false);
      this.onToast('First-Person VR · Move mouse to look, WASD walk, Click any item to inspect');
    });

    const launchStereoBtn = el('button', { class: 'btn subtle', id: 'menu-home-stereo' }, 'VR Goggles Stereo Preview');
    launchStereoBtn.addEventListener('click', () => {
      this.close();
      this.controls.enterFirstPersonVR(true);
      this.onToast('Stereoscopic VR Goggles Preview active · Press Esc to exit');
    });

    parent.append(
      el(
        'div',
        { class: 'vr-preview-banner' },
        el(
          'div',
          { class: 'vr-preview-text' },
          el('div', { class: 'vr-preview-title' }, 'Immersive First-Person VR Preview'),
          el(
            'div',
            { class: 'vr-preview-desc' },
            'Step inside at real 1.68 m human eye level with full 360° head-look, clean hidden UI, click-to-inspect real store products, and optional side-by-side VR goggles stereo view.',
          ),
        ),
        el('div', { class: 'vr-preview-actions' }, launchFpBtn, launchStereoBtn),
      ),
      el('h2', { class: 'menu-section-h' }, this.t('chooseSpace')),
      el(
        'p',
        { class: 'menu-section-p' },
        `${info.name} (${info.currency}) · ${this.settings.data.units === 'metric' ? 'Metric' : 'Imperial'} · ${this.settings.data.quality.toUpperCase()} Graphics`,
      ),
    );

    const grid = el('div', { class: 'space-grid' });
    const descMap: Record<string, string> = {
      living: 'Bright oak chevron lounge with panoramic terrace sunlight',
      penthouse: 'L-sectional sofa, animated bio-fireplace, Frame OLED TV & chandelier',
      bedroom: 'Warm plaster suite with upholstered bed, desk & evening lamps',
      dining: 'Walnut dining gallery with exposed brick & twin brass pendants',
      empty: 'Blank architectural canvas ready to furnish from scratch',
    };
    for (const p of PRESETS) {
      const card = el(
        'button',
        { class: 'space-card', id: `menu-space-${p.id}` },
        el('div', { class: 'space-card-title' }, p.label),
        el('div', { class: 'space-card-desc' }, descMap[p.id] ?? ''),
      );
      card.addEventListener('click', () => {
        this.store.loadPreset(p.id);
        this.controls.resetView();
        this.close();
        this.onToast(`Loaded ${p.label}`);
      });
      grid.append(card);
    }
    parent.append(grid);

    const saved = this.store.listSaved();
    if (saved.length > 0) {
      parent.append(el('h3', { class: 'menu-sub-h' }, this.t('savedDesigns')));
      const savedGrid = el('div', { class: 'space-grid' });
      for (const s of saved) {
        const c = el(
          'button',
          { class: 'space-card' },
          el('div', { class: 'space-card-title' }, s.name),
          el('div', { class: 'space-card-desc' }, `${s.design.items.length} products`),
        );
        c.addEventListener('click', () => {
          this.store.loadDesign(s.design);
          this.controls.resetView();
          this.close();
          this.onToast(`Opened "${s.name}"`);
        });
        savedGrid.append(c);
      }
      parent.append(savedGrid);
    }
  }

  private renderGeneral(parent: HTMLElement): void {
    const s = this.settings.data;
    parent.append(el('h2', { class: 'menu-section-h' }, this.t('navGeneral')));

    // Country selector
    const countrySelect = el('select', { class: 'select-input menu-select', id: 'setting-country' });
    for (const c of COUNTRIES) {
      const opt = el('option', { value: c.code }, `${c.name} — ${c.currency}`);
      if (s.country === c.code) opt.selected = true;
      countrySelect.append(opt);
    }
    countrySelect.addEventListener('change', () => {
      this.settings.setCountry(countrySelect.value as CountryCode);
      this.onToast(`Region: ${this.settings.getCountryInfo().name} (${this.settings.getCountryInfo().currency})`);
    });
    parent.append(this.field(this.t('countryLabel'), this.t('countryDesc'), countrySelect));

    // Language selector
    const langChips = el('div', { class: 'chips' });
    for (const l of LANGUAGES) {
      const b = el('button', { class: `chip${s.language === l.code ? ' active' : ''}`, id: `setting-lang-${l.code}` }, l.label);
      b.addEventListener('click', () => {
        this.settings.update({ language: l.code as LanguageCode });
      });
      langChips.append(b);
    }
    parent.append(this.field(this.t('languageLabel'), this.t('languageDesc'), langChips));

    // Measurement units
    const unitRow = el('div', { class: 'row-btns' });
    const metricBtn = el('button', { class: `btn subtle${s.units === 'metric' ? ' active' : ''}`, id: 'setting-unit-metric' }, this.t('metric'));
    metricBtn.addEventListener('click', () => this.settings.update({ units: 'metric' }));
    const impBtn = el('button', { class: `btn subtle${s.units === 'imperial' ? ' active' : ''}`, id: 'setting-unit-imperial' }, this.t('imperial'));
    impBtn.addEventListener('click', () => this.settings.update({ units: 'imperial' }));
    unitRow.append(metricBtn, impBtn);
    parent.append(this.field(this.t('unitsLabel'), '', unitRow));
  }

  private renderDisplay(parent: HTMLElement): void {
    const s = this.settings.data;
    parent.append(el('h2', { class: 'menu-section-h' }, this.t('navDisplay')));

    // Brightness
    parent.append(
      this.menuSlider(
        'setting-brightness',
        this.t('brightnessLabel'),
        s.brightness,
        0.65,
        1.45,
        0.02,
        (v) => `${Math.round(v * 100)}%`,
        (v) => this.settings.update({ brightness: v }),
      ),
    );

    // Aspect ratio
    const aspectChips = el('div', { class: 'chips' });
    const aspects: Array<[AspectRatioMode, string]> = [
      ['auto', 'Auto Fullscreen'],
      ['16:9', '16:9 Cinema'],
      ['21:9', '21:9 Ultrawide'],
      ['4:3', '4:3 Classic'],
      ['1:1', '1:1 Square'],
    ];
    for (const [mode, label] of aspects) {
      const b = el('button', { class: `chip${s.aspectRatio === mode ? ' active' : ''}`, id: `setting-aspect-${mode.replace(':', '-')}` }, label);
      b.addEventListener('click', () => this.settings.update({ aspectRatio: mode }));
      aspectChips.append(b);
    }
    parent.append(this.field(this.t('aspectLabel'), 'Frame the 3D studio viewport to any screen ratio.', aspectChips));

    // Graphics Quality
    const qRow = el('div', { class: 'row-btns' });
    const quals: Array<[GraphicsQuality, string]> = [
      ['performance', 'Performance'],
      ['balanced', 'Balanced (60 FPS)'],
      ['high', 'High'],
      ['ultra', 'Ultra + Bloom'],
    ];
    for (const [q, label] of quals) {
      const b = el('button', { class: `btn subtle${s.quality === q ? ' active' : ''}`, id: `setting-qual-${q}` }, label);
      b.addEventListener('click', () => this.settings.update({ quality: q }));
      qRow.append(b);
    }
    parent.append(
      this.field(
        this.t('qualityLabel'),
        'Balanced delivers crisp PBR lighting & shadows at locked 60 FPS; Ultra adds post-processing bloom.',
        qRow,
      ),
    );

    // Resolution scale & FOV
    parent.append(
      this.menuSlider(
        'setting-res',
        this.t('resolutionLabel'),
        s.resolutionScale,
        0.75,
        1.25,
        0.05,
        (v) => `${Math.round(v * 100)}%`,
        (v) => this.settings.update({ resolutionScale: v }),
      ),
      this.menuSlider(
        'setting-fov',
        this.t('fovLabel'),
        s.fov,
        35,
        90,
        1,
        (v) => `${Math.round(v)}°`,
        (v) => this.settings.update({ fov: v }),
      ),
    );

    // Toggles
    parent.append(
      this.toggleRow('setting-sunbeams', this.t('sunbeamsLabel'), s.sunbeams, (v) => this.settings.update({ sunbeams: v })),
      this.toggleRow('setting-mirrors', this.t('liveMirrorsLabel'), s.liveMirrors, (v) => this.settings.update({ liveMirrors: v })),
      this.toggleRow('setting-cutaway', this.t('autoCutawayLabel'), s.autoCutaway, (v) => this.settings.update({ autoCutaway: v })),
      this.toggleRow('setting-fps', this.t('showFpsLabel'), s.showFps, (v) => this.settings.update({ showFps: v })),
    );
  }

  private renderControls(parent: HTMLElement): void {
    const s = this.settings.data;
    parent.append(el('h2', { class: 'menu-section-h' }, this.t('navControls')));

    parent.append(
      this.menuSlider(
        'setting-sens',
        this.t('lookSensLabel'),
        s.lookSensitivity,
        0.4,
        2.0,
        0.1,
        (v) => `${v.toFixed(1)}×`,
        (v) => this.settings.update({ lookSensitivity: v }),
      ),
      this.menuSlider(
        'setting-speed',
        this.t('walkSpeedLabel'),
        s.walkSpeed,
        0.5,
        2.0,
        0.1,
        (v) => `${v.toFixed(1)}×`,
        (v) => this.settings.update({ walkSpeed: v }),
      ),
      this.menuSlider(
        'setting-eye',
        this.t('eyeHeightLabel'),
        this.controls.eyeHeight,
        0.75,
        2.5,
        0.05,
        (v) => this.settings.formatCm(v),
        (v) => this.controls.setEyeHeight(v),
      ),
    );

    // VR Snap Turn Angle
    const snapRow = el('div', { class: 'row-btns' });
    const angles: Array<[0 | 15 | 30 | 45, string]> = [
      [15, '15°'],
      [30, '30°'],
      [45, '45°'],
      [0, 'Smooth'],
    ];
    for (const [deg, label] of angles) {
      const b = el('button', { class: `btn subtle${s.vrSnapAngle === deg ? ' active' : ''}` }, label);
      b.addEventListener('click', () => this.settings.update({ vrSnapAngle: deg }));
      snapRow.append(b);
    }
    parent.append(
      this.field(this.t('vrSnapLabel'), '', snapRow),
      this.toggleRow('setting-vr-blink', this.t('vrBlinkLabel'), s.vrComfortBlink, (v) => this.settings.update({ vrComfortBlink: v })),
    );
  }

  private renderAccessibility(parent: HTMLElement): void {
    const s = this.settings.data;
    parent.append(el('h2', { class: 'menu-section-h' }, this.t('navAccessibility')));

    // UI Text Scale
    const scaleRow = el('div', { class: 'row-btns' });
    const scales: Array<[number, string]> = [
      [0.9, '90%'],
      [1.0, '100%'],
      [1.15, '115%'],
      [1.3, '130%'],
    ];
    for (const [val, label] of scales) {
      const b = el('button', { class: `btn subtle${Math.abs(s.uiScale - val) < 0.01 ? ' active' : ''}`, id: `setting-scale-${Math.round(val * 100)}` }, label);
      b.addEventListener('click', () => this.settings.update({ uiScale: val }));
      scaleRow.append(b);
    }
    parent.append(this.field(this.t('uiScaleLabel'), '', scaleRow));

    // Color Vision Filter
    const cbRow = el('div', { class: 'chips' });
    const cbs: Array<[ColorBlindMode, string]> = [
      ['none', 'None'],
      ['protanopia', 'Protanopia'],
      ['deuteranopia', 'Deuteranopia'],
      ['tritanopia', 'Tritanopia'],
    ];
    for (const [mode, label] of cbs) {
      const b = el('button', { class: `chip${s.colorBlindMode === mode ? ' active' : ''}`, id: `setting-cb-${mode}` }, label);
      b.addEventListener('click', () => this.settings.update({ colorBlindMode: mode }));
      cbRow.append(b);
    }
    parent.append(
      this.field(this.t('colorVisionLabel'), 'Applies a real-time color vision filter across the 3D scene and UI.', cbRow),
      this.toggleRow('setting-hc', this.t('highContrastLabel'), s.highContrast, (v) => this.settings.update({ highContrast: v })),
      this.toggleRow('setting-rm', this.t('reducedMotionLabel'), s.reducedMotion, (v) => this.settings.update({ reducedMotion: v })),
      this.toggleRow('setting-hints', this.t('showHintsLabel'), s.showHints, (v) => this.settings.update({ showHints: v })),
    );

    const resetBtn = el('button', { class: 'btn danger', id: 'setting-reset-all', style: 'align-self:flex-start;margin-top:8px;' }, this.t('resetSettings'));
    resetBtn.addEventListener('click', () => {
      this.settings.reset();
      this.onToast('Settings reset to defaults');
    });
    parent.append(resetBtn);
  }

  private field(label: string, desc: string, control: HTMLElement): HTMLElement {
    return el(
      'div',
      { class: 'menu-field' },
      el('div', { class: 'menu-field-label' }, label),
      ...(desc ? [el('div', { class: 'menu-field-desc' }, desc)] : []),
      control,
    );
  }

  private toggleRow(id: string, label: string, checked: boolean, onChange: (val: boolean) => void): HTMLElement {
    const btn = el(
      'button',
      { class: `toggle-pill${checked ? ' on' : ''}`, id, role: 'switch', 'aria-checked': String(checked) },
      el('span', { class: 'toggle-knob' }),
    );
    btn.addEventListener('click', () => onChange(!checked));
    return el('div', { class: 'menu-toggle-row' }, el('span', { class: 'menu-field-label' }, label), btn);
  }

  private menuSlider(
    id: string,
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    format: (v: number) => string,
    onChange: (v: number) => void,
  ): HTMLElement {
    const valEl = el('span', { class: 'slider-val' }, format(value));
    const input = el('input', {
      type: 'range',
      id,
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
    });
    input.addEventListener('input', () => {
      this.sliderDragging = true;
      const v = parseFloat(input.value);
      valEl.textContent = format(v);
      onChange(v);
    });
    input.addEventListener('change', () => {
      this.sliderDragging = false;
    });
    return el(
      'div',
      { class: 'menu-field' },
      el('div', { class: 'slider-head' }, el('span', { class: 'menu-field-label' }, label), valEl),
      input,
    );
  }
}
