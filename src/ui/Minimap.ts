import * as THREE from 'three';
import type { Store } from '../state/Store';
import type { StudioEngine } from '../engine/StudioEngine';
import type { DesktopControls } from '../interaction/DesktopControls';
import { getProduct } from '../data/catalog';

/**
 * Interactive 2D Architectural Blueprint Minimap.
 * Shows room walls, panoramic East window, cedar terrace, infinity pool,
 * every placed furniture footprint, and your live camera cone.
 * Click anywhere on the blueprint to teleport directly to that spot!
 */

const SIZE = 188;

export class BlueprintMinimap {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly camPos = new THREE.Vector3();
  private readonly camDir = new THREE.Vector3();
  private visible = true;
  private accum = 0;

  // World-to-canvas transform cached for click-to-teleport
  private scale = 12;
  private originX = SIZE / 2;
  private originY = SIZE / 2;

  constructor(
    mount: HTMLElement,
    private readonly store: Store,
    private readonly engine: StudioEngine,
    private readonly controls: DesktopControls,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'minimap-card';
    this.root.id = 'blueprint-minimap';

    const head = document.createElement('div');
    head.className = 'minimap-head';
    const title = document.createElement('span');
    title.textContent = '2D Blueprint · Click to Teleport';
    const toggle = document.createElement('button');
    toggle.className = 'minimap-close';
    toggle.textContent = '−';
    toggle.title = 'Minimize blueprint';
    toggle.addEventListener('click', () => {
      this.visible = !this.visible;
      this.canvas.style.display = this.visible ? 'block' : 'none';
      toggle.textContent = this.visible ? '−' : '+';
      if (this.visible) this.draw();
    });
    head.append(title, toggle);

    this.canvas = document.createElement('canvas');
    this.canvas.width = SIZE * 2;
    this.canvas.height = SIZE * 2;
    this.canvas.style.width = `${SIZE}px`;
    this.canvas.style.height = `${SIZE}px`;
    this.canvas.title = 'Click anywhere to teleport there';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('BlueprintMinimap: failed to acquire 2D context');
    this.ctx = ctx;

    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const wx = (px - this.originX) / this.scale;
      const wz = (py - this.originY) / this.scale;
      this.controls.teleportTo(wx, wz);
    });

    this.root.append(head, this.canvas);
    mount.append(this.root);

    this.store.subscribe(() => {
      if (this.visible) this.draw();
    });

    // Redraw camera cone at ~14 Hz (negligible CPU)
    this.engine.onFrame((dt) => {
      if (!this.visible) return;
      this.accum += dt;
      if (this.accum >= 0.07) {
        this.accum = 0;
        this.draw();
      }
    });

    this.draw();
  }

  private draw(): void {
    const ctx = this.ctx;
    const dpr = 2;
    ctx.save();
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#141311';
    ctx.fillRect(0, 0, SIZE, SIZE);

    const room = this.store.design.room;
    const hw = room.width / 2;
    const hd = room.depth / 2;
    const deckW = 3.8;

    // Fit room + terrace + pool nicely in the minimap
    const totalW = room.width + deckW + 6.5;
    const totalD = Math.max(room.depth + 4.0, 9.0);
    this.scale = Math.min((SIZE - 20) / totalW, (SIZE - 20) / totalD);
    // Offset slightly left so the East terrace & pool sit nicely in view
    this.originX = SIZE * 0.36;
    this.originY = SIZE * 0.52;

    const toX = (wx: number) => this.originX + wx * this.scale;
    const toY = (wz: number) => this.originY + wz * this.scale;

    // Subtle blueprint grid (1m)
    ctx.strokeStyle = 'rgba(255, 245, 230, 0.045)';
    ctx.lineWidth = 0.7;
    for (let gx = -10; gx <= 16; gx++) {
      const x = toX(gx);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, SIZE);
      ctx.stroke();
    }
    for (let gz = -10; gz <= 10; gz++) {
      const y = toY(gz);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(SIZE, y);
      ctx.stroke();
    }

    // Infinity pool footprint
    const poolX = hw + deckW + 3.9;
    const poolZ = -hd * 0.45 - 1.2;
    ctx.fillStyle = 'rgba(47, 117, 136, 0.45)';
    ctx.strokeStyle = 'rgba(130, 200, 218, 0.5)';
    ctx.lineWidth = 1;
    ctx.fillRect(toX(poolX - 2.1), toY(poolZ - 2.7), 4.2 * this.scale, 5.4 * this.scale);
    ctx.strokeRect(toX(poolX - 2.1), toY(poolZ - 2.7), 4.2 * this.scale, 5.4 * this.scale);

    // Cedar terrace deck
    const deckD = room.depth + 3.0;
    ctx.fillStyle = 'rgba(134, 102, 73, 0.38)';
    ctx.strokeStyle = 'rgba(217, 154, 78, 0.35)';
    ctx.fillRect(toX(hw + 0.14), toY(-deckD / 2), deckW * this.scale, deckD * this.scale);
    ctx.strokeRect(toX(hw + 0.14), toY(-deckD / 2), deckW * this.scale, deckD * this.scale);

    // Room floor
    ctx.fillStyle = 'rgba(243, 239, 231, 0.09)';
    ctx.fillRect(toX(-hw), toY(-hd), room.width * this.scale, room.depth * this.scale);

    // Placed furniture footprints
    for (const item of this.store.design.items) {
      const prod = getProduct(item.productId);
      if (!prod || prod.placement === 'ceiling') continue;
      const sz = prod.sizes[item.sizeIndex] ?? prod.sizes[0];
      const w = sz.w * item.scale[0] * this.scale;
      const d = sz.d * item.scale[2] * this.scale;
      const selected = this.store.selection?.kind === 'item' && this.store.selection.uid === item.uid;

      ctx.save();
      ctx.translate(toX(item.position[0]), toY(item.position[2]));
      ctx.rotate(-item.rotationY);
      ctx.fillStyle = prod.builder === 'rug' ? 'rgba(255, 245, 230, 0.11)' : selected ? 'rgba(234, 180, 109, 0.65)' : 'rgba(220, 212, 200, 0.34)';
      ctx.strokeStyle = selected ? '#eab46d' : 'rgba(255, 248, 238, 0.42)';
      ctx.lineWidth = selected ? 1.5 : 0.75;
      ctx.fillRect(-w / 2, -d / 2, w, d);
      ctx.strokeRect(-w / 2, -d / 2, w, d);
      ctx.restore();
    }

    // Room walls outline
    ctx.strokeStyle = '#e5ded2';
    ctx.lineWidth = 2;
    ctx.strokeRect(toX(-hw), toY(-hd), room.width * this.scale, room.depth * this.scale);

    // East panoramic window highlight
    const winW = Math.min(room.depth * 0.64, Math.max(1.4, room.depth - 1.3));
    ctx.strokeStyle = '#79c2d8';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(toX(hw), toY(-winW / 2));
    ctx.lineTo(toX(hw), toY(winW / 2));
    ctx.stroke();

    // Live camera position & view cone
    this.engine.camera.getWorldPosition(this.camPos);
    this.engine.camera.getWorldDirection(this.camDir);
    const cx = toX(this.camPos.x);
    const cy = toY(this.camPos.z);
    const ang = Math.atan2(this.camDir.z, this.camDir.x);

    ctx.fillStyle = 'rgba(234, 180, 109, 0.28)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 18, ang - 0.5, ang + 0.5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#eab46d';
    ctx.beginPath();
    ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#141311';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }
}
