import type { GraphicsQuality, Product } from '../types';
import { localPriceFor } from '../data/catalog';

/**
 * Persistent user settings: Region (Country, Currency, Units), Language,
 * Display (Brightness, Aspect Ratio, Graphics Quality, Resolution, FOV),
 * Controls & VR comfort, and Accessibility (UI Scale, High Contrast,
 * Reduced Motion, Color Vision Filter, Hints).
 */

export type LanguageCode = 'en' | 'ro' | 'fr' | 'de' | 'es' | 'it';
export type CountryCode = 'MD' | 'RO' | 'US' | 'GB' | 'DE' | 'FR' | 'IT' | 'ES' | 'SE' | 'JP' | 'CA' | 'AU';
export type UnitSystem = 'metric' | 'imperial';
export type AspectRatioMode = 'auto' | '16:9' | '21:9' | '4:3' | '1:1';
export type ColorBlindMode = 'none' | 'protanopia' | 'deuteranopia' | 'tritanopia';

export interface CountryInfo {
  code: CountryCode;
  name: string;
  currency: string;
  /** Exchange multiplier relative to catalog base EUR prices. */
  rateFromEur: number;
  defaultUnits: UnitSystem;
  defaultLang: LanguageCode;
}

export const COUNTRIES: CountryInfo[] = [
  { code: 'MD', name: 'Moldova', currency: 'MDL', rateFromEur: 19.3, defaultUnits: 'metric', defaultLang: 'ro' },
  { code: 'RO', name: 'România', currency: 'RON', rateFromEur: 4.98, defaultUnits: 'metric', defaultLang: 'ro' },
  { code: 'US', name: 'United States', currency: 'USD', rateFromEur: 1.08, defaultUnits: 'imperial', defaultLang: 'en' },
  { code: 'GB', name: 'United Kingdom', currency: 'GBP', rateFromEur: 0.85, defaultUnits: 'metric', defaultLang: 'en' },
  { code: 'DE', name: 'Deutschland', currency: 'EUR', rateFromEur: 1.0, defaultUnits: 'metric', defaultLang: 'de' },
  { code: 'FR', name: 'France', currency: 'EUR', rateFromEur: 1.0, defaultUnits: 'metric', defaultLang: 'fr' },
  { code: 'IT', name: 'Italia', currency: 'EUR', rateFromEur: 1.0, defaultUnits: 'metric', defaultLang: 'it' },
  { code: 'ES', name: 'España', currency: 'EUR', rateFromEur: 1.0, defaultUnits: 'metric', defaultLang: 'es' },
  { code: 'SE', name: 'Sverige', currency: 'SEK', rateFromEur: 11.4, defaultUnits: 'metric', defaultLang: 'en' },
  { code: 'JP', name: 'Japan', currency: 'JPY', rateFromEur: 164, defaultUnits: 'metric', defaultLang: 'en' },
  { code: 'CA', name: 'Canada', currency: 'CAD', rateFromEur: 1.5, defaultUnits: 'metric', defaultLang: 'en' },
  { code: 'AU', name: 'Australia', currency: 'AUD', rateFromEur: 1.66, defaultUnits: 'metric', defaultLang: 'en' },
];

export const LANGUAGES: Array<{ code: LanguageCode; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'ro', label: 'Română' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'it', label: 'Italiano' },
];

export interface UserSettings {
  country: CountryCode;
  language: LanguageCode;
  units: UnitSystem;
  brightness: number;
  aspectRatio: AspectRatioMode;
  quality: GraphicsQuality;
  resolutionScale: number;
  fov: number;
  sunbeams: boolean;
  liveMirrors: boolean;
  autoCutaway: boolean;
  showFps: boolean;
  lookSensitivity: number;
  walkSpeed: number;
  vrSnapAngle: 0 | 15 | 30 | 45;
  vrComfortBlink: boolean;
  uiScale: number;
  highContrast: boolean;
  reducedMotion: boolean;
  colorBlindMode: ColorBlindMode;
  showHints: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  country: 'MD',
  language: 'en',
  units: 'metric',
  brightness: 1.0,
  aspectRatio: 'auto',
  quality: 'balanced',
  resolutionScale: 1.0,
  fov: 54,
  sunbeams: true,
  liveMirrors: false,
  autoCutaway: true,
  showFps: false,
  lookSensitivity: 1.0,
  walkSpeed: 1.0,
  vrSnapAngle: 30,
  vrComfortBlink: true,
  uiScale: 1.0,
  highContrast: false,
  reducedMotion: false,
  colorBlindMode: 'none',
  showHints: true,
};

const SETTINGS_KEY = 'vr-interior-studio.settings.v1';

export class SettingsStore {
  data: UserSettings;
  private readonly listeners = new Set<() => void>();

  constructor() {
    this.data = this.load();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  update(patch: Partial<UserSettings>): void {
    Object.assign(this.data, patch);
    this.save();
    for (const fn of this.listeners) fn();
  }

  setCountry(code: CountryCode): void {
    const info = this.getCountryInfo(code);
    this.update({ country: code, units: info.defaultUnits });
  }

  reset(): void {
    this.data = { ...DEFAULT_SETTINGS };
    this.save();
    for (const fn of this.listeners) fn();
  }

  getCountryInfo(code: CountryCode = this.data.country): CountryInfo {
    return COUNTRIES.find((c) => c.code === code) ?? COUNTRIES[0];
  }

  formatPrice(eurValue: number): string {
    const info = this.getCountryInfo();
    const converted = Math.round(eurValue * info.rateFromEur);
    try {
      return new Intl.NumberFormat(this.data.language, {
        style: 'currency',
        currency: info.currency,
        maximumFractionDigits: 0,
      }).format(converted);
    } catch {
      return `${converted} ${info.currency}`;
    }
  }

  /** Formats an already-converted local currency amount (e.g. summed MDL total). */
  formatLocalAmount(amount: number): string {
    const info = this.getCountryInfo();
    const rounded = Math.round(amount);
    try {
      return new Intl.NumberFormat(this.data.language, {
        style: 'currency',
        currency: info.currency,
        maximumFractionDigits: 0,
      }).format(rounded);
    } catch {
      return `${rounded} ${info.currency}`;
    }
  }

  /** Formats a product's exact verified local store price (e.g. exact MDL in Moldova). */
  formatProductPrice(product: Product, sizeIndex = 0): string {
    const info = this.getCountryInfo();
    return this.formatLocalAmount(localPriceFor(product, sizeIndex, info.code, info.rateFromEur));
  }

  /** Format a dimension in metres (e.g. room width or sofa width) using Metric or Imperial units. */
  formatDimension(meters: number, compact = false): string {
    if (this.data.units === 'imperial') {
      if (meters < 1.2) {
        return `${Math.round(meters * 39.3701)} in`;
      }
      const totalInches = Math.round(meters * 39.3701);
      const ft = Math.floor(totalInches / 12);
      const inch = totalInches % 12;
      return compact ? `${ft}'${inch}"` : `${ft} ft ${inch} in`;
    }
    if (meters < 1.5 && compact) {
      return `${Math.round(meters * 100)} cm`;
    }
    return compact ? `${Math.round(meters * 100)} cm` : `${meters.toFixed(2)} m`;
  }

  formatCm(meters: number): string {
    if (this.data.units === 'imperial') {
      return `${Math.round(meters * 39.3701)} in`;
    }
    return `${Math.round(meters * 100)} cm`;
  }

  formatRoomMeters(meters: number): string {
    if (this.data.units === 'imperial') {
      return `${(meters * 3.28084).toFixed(1)} ft`;
    }
    return `${meters.toFixed(1)} m`;
  }

  formatArea(sqMeters: number): string {
    if (this.data.units === 'imperial') {
      return `${Math.round(sqMeters * 10.7639)} ft²`;
    }
    return `${sqMeters.toFixed(1)} m²`;
  }

  private load(): UserSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw) as Partial<UserSettings>;
      return { ...DEFAULT_SETTINGS, ...parsed };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private save(): void {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage errors
    }
  }
}
