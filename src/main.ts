import './styles.css';
import { Store } from './state/Store';
import { SettingsStore } from './state/Settings';
import { StudioEngine } from './engine/StudioEngine';
import { DesktopControls } from './interaction/DesktopControls';
import { VRControls } from './interaction/VRControls';
import { DesktopUI } from './ui/DesktopUI';

const viewport = document.getElementById('viewport');
const uiRoot = document.getElementById('ui-root');

if (!viewport || !uiRoot) {
  throw new Error('Missing #viewport or #ui-root mount elements.');
}

const store = new Store();
const settings = new SettingsStore();
const engine = new StudioEngine(viewport, store, settings);
const desktopControls = new DesktopControls(engine, store);
const vrControls = new VRControls(engine, store, settings);
const ui = new DesktopUI(uiRoot, store, settings, engine, desktopControls);

declare global {
  interface Window {
    __studio?: {
      store: Store;
      settings: SettingsStore;
      engine: StudioEngine;
      desktopControls: DesktopControls;
      vrControls: VRControls;
      ui: DesktopUI;
    };
  }
}

window.__studio = { store, settings, engine, desktopControls, vrControls, ui };

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
