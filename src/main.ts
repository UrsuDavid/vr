import './styles.css';
import { Store } from './state/Store';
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
const engine = new StudioEngine(viewport, store);
const desktopControls = new DesktopControls(engine, store);
const vrControls = new VRControls(engine, store);
const ui = new DesktopUI(uiRoot, store, engine, desktopControls);

// Expose a lightweight global handle for debugging & automated verification
declare global {
  interface Window {
    __studio?: {
      store: Store;
      engine: StudioEngine;
      desktopControls: DesktopControls;
      vrControls: VRControls;
      ui: DesktopUI;
    };
  }
}

window.__studio = { store, engine, desktopControls, vrControls, ui };
