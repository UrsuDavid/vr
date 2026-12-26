import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { materials } from '../engine/Materials';
import { getTextureSet } from '../engine/Textures';
import { box, cylinder, lathe, makeMesh, place, roundedBox } from '../engine/geometry';
import { glowMaterials, type BuildInput } from './builders';

/**
 * Bespoke 1:1 photo-matched 3D builders for real Moldovan & regional store products.
 *
 * Each builder was authored directly from the official retailer product photos
 * (JYSK Moldova, TANDEM Chișinău, Fabrica Confort, Ambianța) to reproduce the
 * exact silhouette, leg geometry, armrest curves, vertical/diamond tufting,
 * travertine cutouts, glass mullions, woven rug patterns, and real-photo
 * jacquard bedding/pillows while remaining customizable in color and 1:1 size.
 */

type Builder = (i: BuildInput) => THREE.Group;

const sharedTexLoader = new THREE.TextureLoader();

function darkMetal(): THREE.MeshStandardMaterial {
  return materials.custom('real-dark-metal', () =>
    new THREE.MeshStandardMaterial({ color: '#1b1b1d', metalness: 0.72, roughness: 0.38 }),
  );
}

function matteCharcoalFoot(): THREE.MeshStandardMaterial {
  return materials.custom('real-charcoal-foot', () =>
    new THREE.MeshStandardMaterial({ color: '#272628', metalness: 0.18, roughness: 0.62 }),
  );
}

function brushedChrome(): THREE.MeshStandardMaterial {
  return materials.custom('real-chrome', () =>
    new THREE.MeshStandardMaterial({ color: '#d8dce0', metalness: 0.92, roughness: 0.16 }),
  );
}

function mirrorGlass(): THREE.MeshStandardMaterial {
  return materials.custom('mirror-glass', () =>
    new THREE.MeshStandardMaterial({ color: '#eef1f2', metalness: 1, roughness: 0.015 }),
  );
}

function tintedGlass(): THREE.MeshPhysicalMaterial {
  return materials.custom('real-smoked-glass', () =>
    new THREE.MeshPhysicalMaterial({
      color: '#1b1d20',
      roughness: 0.08,
      metalness: 0.12,
      transparent: true,
      opacity: 0.74,
      clearcoat: 0.9,
      clearcoatRoughness: 0.06,
    }),
  );
}

/** Mesh wrapper that preserves the geometry's native [0..1] UVs (skips metric UV overwrite). */
function makeUvMesh(geo: THREE.BufferGeometry, mat: THREE.Material, shadows = true): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadows;
  m.receiveShadow = true;
  return m;
}

/** Cached photo-mapped textile material (tileable or 1:1 fit) with subtle tactile normal/sheen. */
function photoTextileMat(
  key: string,
  url: string,
  opts: { repeatX?: number; repeatY?: number; roughness?: number; sheen?: number; sheenHex?: string; fit?: boolean } = {},
): THREE.MeshPhysicalMaterial {
  return materials.custom(`ptex|${key}`, () => {
    const tex = sharedTexLoader.load(url, () => {
      mat.needsUpdate = true;
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    if (opts.fit) {
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
    } else {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(opts.repeatX ?? 2.2, opts.repeatY ?? 2.2);
    }
    const fab = getTextureSet('fabric');
    const mat = new THREE.MeshPhysicalMaterial({
      name: `ptex|${key}`,
      color: '#ffffff',
      map: tex,
      normalMap: fab.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: opts.roughness ?? 0.9,
      metalness: 0,
      sheen: opts.sheen ?? 0.42,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color(opts.sheenHex ?? '#88888a'),
      envMapIntensity: 0.45,
    });
    return mat;
  });
}

/** Plump pinched-seam cushion/pillow preserving clean [0..1] UVs on its front and back faces. */
function softPillow(w: number, h: number, d: number, mat: THREE.Material, segs = 14): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d, segs, segs, 4);
  const pos = geo.getAttribute('position');
  const hw = w / 2;
  const hh = h / 2;
  const hd = d / 2;
  for (let idx = 0; idx < pos.count; idx++) {
    let x = pos.getX(idx);
    let y = pos.getY(idx);
    let z = pos.getZ(idx);
    const nx = Math.min(1, Math.abs(x) / Math.max(hw, 1e-4));
    const ny = Math.min(1, Math.abs(y) / Math.max(hh, 1e-4));
    // Soft dome bulge in center, pinched welt seam around perimeter
    const dome = Math.cos(nx * Math.PI * 0.5) * Math.cos(ny * Math.PI * 0.5);
    const seamScale = 0.16 + 0.84 * Math.pow(Math.max(0, dome), 0.58);
    // Subtle organic corner flare like real down-filled square/lumbar cushions
    const cornerFlare = 1 + 0.032 * nx * nx * ny * ny;
    x *= cornerFlare;
    y *= cornerFlare;
    z = (z / Math.max(hd, 1e-4)) * hd * seamScale;
    pos.setXYZ(idx, x, y, z);
  }
  geo.computeVertexNormals();
  return makeUvMesh(geo, mat, true);
}

/** Continuous C-curved wrap-around tub shell (backrest seamlessly flowing into sloped armrests). */
function addTubShell(
  g: THREE.Group,
  opts: {
    w: number;
    d: number;
    seatY: number;
    backH: number;
    armH: number;
    wallT: number;
    mat: THREE.Material;
    innerMat?: THREE.Material;
    ribCount?: number;
    flare?: number;
  },
): void {
  const { w, d, seatY, backH, armH, wallT, mat, innerMat, ribCount = 0, flare = 0.04 } = opts;
  const rx = w * 0.46;
  const rz = d * 0.42;
  const steps = 28;
  // Build continuous curved perimeter wall from left front (-0.42pi) around back (pi/2) to right front (1.42pi)
  // Angle theta: 0 = right (+X), pi/2 = back (-Z), pi = left (-X)
  const startA = -0.14 * Math.PI;
  const endA = 1.14 * Math.PI;
  const segArc = (endA - startA) / steps;

  const heightAt = (t: number): number => {
    // t in [0, 1], 0.5 = center back (max height), 0 & 1 = front tips of armrests
    const distFromCenter = Math.abs(t - 0.5) * 2; // 0 at back, 1 at arm tips
    if (distFromCenter < 0.44) {
      const k = distFromCenter / 0.44;
      return backH - (backH - backH * 0.94) * k * k;
    }
    const u = (distFromCenter - 0.44) / 0.56;
    const smooth = u * u * (3 - 2 * u);
    return backH * 0.94 * (1 - smooth) + armH * smooth;
  };

  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps;
    const a = startA + (k + 0.5) * segArc;
    const ch = heightAt(t);
    const px = Math.cos(a) * rx;
    const pz = -Math.sin(a) * rz + d * 0.04;
    const segW = Math.hypot(rx * Math.sin(a), rz * Math.cos(a)) * segArc * 1.14;
    const wall = roundedBox(segW, ch, wallT, Math.min(wallT * 0.45, 0.028), mat, 3);
    wall.position.set(px, seatY + ch / 2 - 0.015, pz);
    // Tangent aligns box X along the curve; outward normal points radially
    wall.rotation.y = a - Math.PI / 2;
    // Gentle outward flare/recline of the tub shell
    wall.rotateX(-flare * (1.2 - Math.abs(t - 0.5)));
    g.add(wall);
  }

  // Optional crisp vertical stitched inner channels along the curved back
  if (ribCount > 0) {
    const ribStart = 0.24;
    const ribEnd = 0.76;
    const ribMat = innerMat ?? mat;
    for (let k = 0; k < ribCount; k++) {
      const t = ribStart + ((k + 0.5) / ribCount) * (ribEnd - ribStart);
      const a = startA + t * (endA - startA);
      const ch = heightAt(t) - 0.025;
      const irx = rx - wallT * 0.45;
      const irz = rz - wallT * 0.45;
      const px = Math.cos(a) * irx;
      const pz = -Math.sin(a) * irz + d * 0.04;
      const ribW = ((ribEnd - ribStart) / ribCount) * (endA - startA) * irx * 0.92;
      const rib = roundedBox(ribW, ch, wallT * 0.65, Math.min(ribW * 0.28, 0.02), ribMat, 3);
      rib.position.set(px, seatY + ch / 2 - 0.01, pz);
      rib.rotation.y = a - Math.PI / 2;
      rib.rotateX(-flare * 1.1);
      g.add(rib);
    }
  }
}

function splayedLeg(
  topR: number,
  botR: number,
  len: number,
  mat: THREE.Material,
  x: number,
  z: number,
  splayX: number,
  splayZ: number,
): THREE.Mesh {
  const leg = cylinder(topR, botR, len, mat, 14);
  leg.position.set(x, len * 0.49, z);
  leg.rotation.z = splayX;
  leg.rotation.x = -splayZ;
  return leg;
}

function addLampGlow(g: THREE.Group, x: number, y: number, z: number, strength: number): void {
  const light = new THREE.PointLight('#ffd7a6', 0, 7, 1.9);
  light.position.set(x, y, z);
  light.castShadow = false;
  light.userData.lampLight = true;
  light.userData.strength = strength;
  g.add(light);
}

// ---------------------------------------------------------------------------
// 1. JYSK BALKA 3-seater Sofa (214×88×80 cm)
// Photo: 2-piece split softly rounded seat & backrest in sand/taupe suede,
// slim curved sculpted side arms, thin beveled natural oak plinth rail,
// 4 slender tapered oak corner legs + 1 central thin black metal support leg.
// ---------------------------------------------------------------------------
function jyskBalkaSofa(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.165;
  const railH = 0.036;
  const armW = 0.095;
  const innerW = w - armW * 2;
  const seatH = 0.21;
  const seatY = legH + railH + seatH / 2 - 0.004;
  const seatTop = legH + railH + seatH;

  // Exposed slim continuous natural oak plinth rail running neatly along underside
  g.add(place(roundedBox(w - 0.08, railH, d - 0.14, 0.008, accent), 0, legH + railH / 2, 0.01));

  // 4 slender tapered natural oak corner legs (almost straight) + 1 thin black center leg
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.02, 0.014, legH, accent, sx * (w / 2 - 0.14), sz * (d / 2 - 0.14), sx * 0.025, sz * 0.025));
    }
  }
  g.add(place(cylinder(0.011, 0.011, legH, darkMetal(), 12), 0, legH / 2, 0.06));

  // 2-piece split softly pillowed seat cushions with subtle rounded front crown
  const halfW = innerW / 2;
  for (const sx of [-1, 1]) {
    const seat = roundedBox(halfW - 0.008, seatH, d - 0.16, 0.082, primary, 5);
    g.add(place(seat, sx * (halfW / 2), seatY, 0.055));
  }

  // 2-piece split softly rounded low backrest cushions (reclined, soft upper corners)
  const backH = Math.max(0.34, h - seatTop + 0.065);
  for (const sx of [-1, 1]) {
    const back = roundedBox(halfW - 0.01, backH, 0.19, 0.088, primary, 5);
    place(back, sx * (halfW / 2), seatTop + backH / 2 - 0.055, -d / 2 + 0.165);
    back.rotation.x = -0.15;
    g.add(back);
  }

  // Slim sculpted side arms curving gracefully upward from the oak plinth and hugging cushions
  const armH = 0.305;
  for (const sx of [-1, 1]) {
    const arm = roundedBox(armW, armH, d - 0.19, 0.044, primary, 5);
    place(arm, sx * (w / 2 - armW / 2 - 0.01), legH + railH + armH / 2 - 0.005, -0.01);
    arm.rotation.z = sx * 0.05;
    g.add(arm);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 2. JYSK ILDVED Click-Clack Sofa Bed (192×97×85 cm)
// Photo: Armless sleek modern sofa bed, upholstered box base, 1 continuous
// flat bench seat cushion, slanted backrest with 9 vertical stitched channels,
// and 4 short splayed natural oak legs.
// ---------------------------------------------------------------------------
function jyskIldvedSofa(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.11;
  const baseH = 0.155;
  const seatH = 0.155;
  const seatTop = legH + baseH + seatH;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.023, 0.015, legH, accent, sx * (w / 2 - 0.1), sz * (d / 2 - 0.11), sx * 0.08, sz * 0.08));
    }
  }

  g.add(place(roundedBox(w, baseH, d - 0.06, 0.016, primary, 3), 0, legH + baseH / 2, 0));
  g.add(place(roundedBox(w + 0.008, seatH, d - 0.14, 0.03, primary, 4), 0, legH + baseH + seatH / 2, 0.04));

  const backH = Math.max(0.36, h - seatTop + 0.04);
  const backGroup = new THREE.Group();
  const channels = 9;
  const cw = w / channels;
  for (let k = 0; k < channels; k++) {
    const x = -w / 2 + cw * (k + 0.5);
    const ch = roundedBox(cw - 0.005, backH, 0.15, 0.026, primary, 3);
    backGroup.add(place(ch, x, backH / 2, 0));
  }
  backGroup.position.set(0, seatTop - 0.03, -d / 2 + 0.14);
  backGroup.rotation.x = -0.14;
  g.add(backGroup);

  return g;
}

// ---------------------------------------------------------------------------
// 3. JYSK HARNDRUP Navy Sofa Bed (210×92×85 cm)
// Photo: Deep navy split 2-panel backrest with 12 crisp vertical flutes
// (6 per side), curved sweeping low flared arms, thin sleek seat deck,
// and 4 slender splayed matte black metal legs + 1 center black support leg.
// ---------------------------------------------------------------------------
function jyskHarndrupSofa(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.2;
  const seatH = 0.165;
  const seatTop = legH + seatH;
  const armW = 0.11;
  const innerW = w - armW * 2;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.015, 0.01, legH, accent, sx * (w / 2 - 0.17), sz * (d / 2 - 0.14), sx * 0.16, sz * 0.12));
    }
  }
  g.add(place(cylinder(0.012, 0.011, legH, accent, 12), 0, legH / 2, 0));

  const halfW = innerW / 2;
  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(halfW - 0.008, seatH, d - 0.16, 0.045, primary, 4), sx * (halfW / 2), legH + seatH / 2, 0.04));
  }

  const armH = 0.27;
  for (const sx of [-1, 1]) {
    const arm = roundedBox(armW, armH, d - 0.18, 0.048, primary, 4);
    place(arm, sx * (w / 2 - armW / 2), legH + armH / 2 + 0.02, 0.01);
    arm.rotation.z = -sx * 0.16;
    g.add(arm);
  }

  const backH = Math.max(0.38, h - seatTop + 0.04);
  const backGroup = new THREE.Group();
  const flutesPerHalf = 6;
  const fw = (halfW - 0.012) / flutesPerHalf;
  for (const side of [-1, 1]) {
    const startX = side === -1 ? -innerW / 2 : 0.006;
    for (let k = 0; k < flutesPerHalf; k++) {
      const fx = startX + fw * (k + 0.5);
      const flute = roundedBox(fw - 0.006, backH, 0.135, 0.03, primary, 3);
      backGroup.add(place(flute, fx, backH / 2, 0));
    }
  }
  backGroup.position.set(0, seatTop - 0.02, -d / 2 + 0.16);
  backGroup.rotation.x = -0.18;
  g.add(backGroup);

  return g;
}

// ---------------------------------------------------------------------------
// 4. TANDEM MILANO Modular L-Sectional (240×175×65 cm)
// Photo: Ultra-low architectural taupe-suede L-sectional with 6 crisp vertical
// padded ribs wrapping over the left armrest, deep low seamless seats, 3 big
// plump loose square down pillows + 1 horizontal cylindrical bolster on chaise.
// ---------------------------------------------------------------------------
function tandemMilanoSectional(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const plinthH = 0.028;
  const seatH = 0.35;
  const seatTop = plinthH + seatH;
  const mainD = Math.min(1.02, d * 0.58);
  const chaiseW = Math.min(1.06, w * 0.43);
  const armW = 0.26;
  const backD = 0.19;

  const mainZ = -d / 2 + mainD / 2;
  const chaiseX = w / 2 - chaiseW / 2;

  // Recessed floor glides
  g.add(place(box(w - 0.08, plinthH, mainD - 0.08, darkMetal()), 0, plinthH / 2, mainZ));
  g.add(place(box(chaiseW - 0.08, plinthH, d - 0.08, darkMetal()), chaiseX, plinthH / 2, 0));

  // Plush low continuous seat deck + chaise seat deck
  const leftW = w - chaiseW;
  g.add(
    place(
      roundedBox(leftW - armW + 0.02, seatH, mainD - backD + 0.02, 0.055, primary, 4),
      -w / 2 + armW + (leftW - armW) / 2,
      plinthH + seatH / 2,
      -d / 2 + backD + (mainD - backD) / 2,
    ),
  );
  g.add(
    place(
      roundedBox(chaiseW, seatH, d - backD + 0.02, 0.055, primary, 4),
      chaiseX,
      plinthH + seatH / 2,
      -d / 2 + backD + (d - backD) / 2,
    ),
  );

  // Low continuous architectural backrest frame
  const backH = Math.max(0.26, h - plinthH);
  g.add(place(roundedBox(w - 0.02, backH, backD, 0.048, primary, 4), 0, plinthH + backH / 2, -d / 2 + backD / 2));

  // Signature wide vertically-ribbed left outer armrest (6 crisp vertical channel ribs!)
  const armH = Math.min(h, seatTop + 0.25) - plinthH;
  const ribCount = 6;
  const ribD = mainD / ribCount;
  for (let k = 0; k < ribCount; k++) {
    const rz = -d / 2 + ribD * (k + 0.5);
    g.add(place(roundedBox(armW, armH, ribD - 0.006, 0.036, primary, 4), -w / 2 + armW / 2, plinthH + armH / 2, rz));
  }

  // 3 plump loose slanted down-filled square back pillows matching photo
  const innerW = w - armW - 0.08;
  const cw = innerW / 3;
  for (let k = 0; k < 3; k++) {
    const cx = -w / 2 + armW + 0.04 + cw * (k + 0.5);
    const pil = softPillow(cw - 0.02, 0.44, 0.19, primary, 12);
    place(pil, cx, seatTop + 0.2, -d / 2 + backD + 0.09);
    pil.rotation.x = -0.18;
    pil.rotation.y = (k - 1) * 0.04;
    g.add(pil);
  }

  // Signature horizontal cylindrical bolster pillow on the right chaise
  const bolster = cylinder(0.09, 0.09, Math.min(0.62, chaiseW * 0.62), primary, 24);
  bolster.rotation.z = Math.PI / 2;
  g.add(place(bolster, chaiseX, seatTop + 0.09, -d / 2 + backD + 0.26));

  return g;
}

// ---------------------------------------------------------------------------
// 5. Fabrica Confort MILAN L-Sectional (265×175×84 cm)
// Photo: Marsala/terracotta modern L-sectional with 2 raised adjustable flip-up
// headrests (left + chaise, middle folded flat), 3 wide quilted seats, thick
// horizontally-stitched left arm, and V-shaped polished chrome corner legs.
// ---------------------------------------------------------------------------
function confortMilanSectional(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const chrome = brushedChrome();
  const legH = 0.11;
  const baseH = 0.14;
  const seatH = 0.175;
  const seatTop = legH + baseH + seatH;
  const mainD = Math.min(1.02, d * 0.59);
  const chaiseW = Math.min(1.04, w * 0.39);
  const armW = 0.23;
  const backD = 0.22;

  const mainZ = -d / 2 + mainD / 2;
  const chaiseX = w / 2 - chaiseW / 2;

  // Signature angled V-bracket chrome corner legs
  const legCoords: Array<[number, number, number]> = [
    [-w / 2 + 0.09, mainZ + mainD / 2 - 0.09, -1],
    [-w / 2 + 0.09, -d / 2 + 0.09, -1],
    [w / 2 - 0.09, -d / 2 + 0.09, 1],
    [chaiseX - chaiseW / 2 + 0.09, d / 2 - 0.09, -1],
    [chaiseX + chaiseW / 2 - 0.09, d / 2 - 0.09, 1],
  ];
  for (const [lx, lz, sx] of legCoords) {
    g.add(splayedLeg(0.014, 0.01, legH, chrome, lx, lz, sx * 0.32, 0.16));
    g.add(splayedLeg(0.014, 0.01, legH, chrome, lx - sx * 0.03, lz, -sx * 0.12, -0.18));
  }

  g.add(place(roundedBox(w, baseH, mainD, 0.025, primary, 3), 0, legH + baseH / 2, mainZ));
  g.add(place(roundedBox(chaiseW, baseH, d - mainD + 0.06, 0.025, primary, 3), chaiseX, legH + baseH / 2, mainZ + mainD / 2 + (d - mainD) / 2 - 0.03));

  // Left thick padded arm with horizontal seam & recessed pocket lip
  const armH = 0.33;
  g.add(place(roundedBox(armW, armH * 0.56, mainD, 0.038, primary, 3), -w / 2 + armW / 2, legH + baseH + armH * 0.26, mainZ));
  g.add(place(roundedBox(armW + 0.014, armH * 0.44, mainD - 0.02, 0.048, primary, 4), -w / 2 + armW / 2, legH + baseH + armH * 0.72, mainZ));

  const restW = w - armW - chaiseW;
  const cw = restW / 2;
  for (let k = 0; k < 2; k++) {
    const cx = -w / 2 + armW + cw * (k + 0.5);
    g.add(place(roundedBox(cw - 0.01, seatH, mainD - backD, 0.045, primary, 4), cx, legH + baseH + seatH / 2, -d / 2 + backD + (mainD - backD) / 2));
  }
  g.add(place(roundedBox(chaiseW - 0.01, seatH, d - backD, 0.045, primary, 4), chaiseX, legH + baseH + seatH / 2, -d / 2 + backD + (d - backD) / 2));

  const backH = Math.max(0.3, h - seatTop - 0.14);
  const segW = (w - armW) / 3;
  for (let k = 0; k < 3; k++) {
    const bx = -w / 2 + armW + segW * (k + 0.5);
    const bk = roundedBox(segW - 0.012, backH, 0.21, 0.055, primary, 4);
    place(bk, bx, seatTop + backH / 2 - 0.02, -d / 2 + 0.14);
    bk.rotation.x = -0.12;
    g.add(bk);
  }

  // 2 raised adjustable flip-up headrests (left seat & chaise seat) + middle folded flat
  const hrY = seatTop + backH + 0.048;
  for (const hx of [-w / 2 + armW + segW * 0.5, -w / 2 + armW + segW * 2.5]) {
    g.add(place(cylinder(0.008, 0.008, 0.08, chrome, 10), hx - 0.16, hrY - 0.06, -d / 2 + 0.11));
    g.add(place(cylinder(0.008, 0.008, 0.08, chrome, 10), hx + 0.16, hrY - 0.06, -d / 2 + 0.11));
    const hr = roundedBox(segW * 0.84, 0.135, 0.12, 0.045, primary, 4);
    place(hr, hx, hrY, -d / 2 + 0.14);
    hr.rotation.x = 0.16;
    g.add(hr);
  }
  const midFolded = roundedBox(segW * 0.86, 0.075, 0.17, 0.032, primary, 3);
  g.add(place(midFolded, -w / 2 + armW + segW * 1.5, seatTop + backH - 0.01, -d / 2 + 0.13));

  return g;
}

// ---------------------------------------------------------------------------
// 5b. JYSK HELLERUP Grey Fabric Sofa / Sectional (230×150×83 cm)
// Photo: Dove-grey woven fabric sofa with plump pillow-top rolled flared arms,
// deep segmented seat cushions, high plush split back cushions, and dark
// espresso tapered wood corner legs.
// ---------------------------------------------------------------------------
function jyskHellerupSofa(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const espressoWood = materials.product('walnut', '#4a281d');
  const legH = 0.12;
  const baseH = 0.18;
  const seatH = 0.17;
  const seatTop = legH + baseH + seatH;
  const armW = 0.19;
  const mainD = Math.min(0.92, d * 0.65);
  const innerW = w - armW * 2;
  const mainZ = 0;

  // 4 dark espresso tapered wooden corner legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.026, 0.015, legH, espressoWood, sx * (w / 2 - 0.12), mainZ + sz * (mainD / 2 - 0.11), sx * 0.06, sz * 0.06));
    }
  }

  // Tailored upholstered base apron
  g.add(place(roundedBox(w - 0.04, baseH, mainD - 0.04, 0.022, primary, 3), 0, legH + baseH / 2, mainZ));

  // 3 segmented seat cushions
  const seats = w > 2.0 ? 3 : 2;
  const sw = innerW / seats;
  for (let k = 0; k < seats; k++) {
    const sx = -innerW / 2 + sw * (k + 0.5);
    g.add(place(roundedBox(sw - 0.01, seatH, mainD - 0.18, 0.055, primary, 4), sx, legH + baseH + seatH / 2, mainZ + 0.05));
  }

  // Signature pillow-top flared armrests (slim lower side + plush draped pillow pad on top!)
  const armH = 0.26;
  for (const sx of [-1, 1]) {
    const ax = sx * (w / 2 - armW / 2);
    g.add(place(roundedBox(armW * 0.72, armH, mainD - 0.08, 0.038, primary, 3), ax, legH + baseH + armH / 2 - 0.02, mainZ - 0.01));
    const armPad = roundedBox(armW * 1.15, 0.125, mainD - 0.14, 0.058, primary, 4);
    place(armPad, ax - sx * 0.01, legH + baseH + armH + 0.01, mainZ + 0.01);
    armPad.rotation.z = sx * 0.22;
    g.add(armPad);
  }

  // High plush split backrest cushions
  const backH = Math.max(0.36, h - seatTop + 0.03);
  for (let k = 0; k < seats; k++) {
    const bx = -innerW / 2 + sw * (k + 0.5);
    const bk = roundedBox(sw - 0.012, backH, 0.2, 0.072, primary, 4);
    place(bk, bx, seatTop + backH / 2 - 0.04, mainZ - mainD / 2 + 0.14);
    bk.rotation.x = -0.14;
    g.add(bk);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 6. JYSK UDSBJERG Curved Bucket Armchair (66×68×84 cm)
// Photo: Continuous curved beige-suede tub shell wrapping seamlessly from
// tall 5-ribbed backrest into sloped flared armrests, separate plump rounded
// loose seat cushion tucked inside, black under-frame, 4 splayed oak legs.
// ---------------------------------------------------------------------------
function jyskUdsbjergArmchair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.35;
  const seatY = legH + 0.055;

  // Under-seat dark steel mounting crossplate
  g.add(place(box(w * 0.52, 0.022, d * 0.48, darkMetal()), 0, legH - 0.008, 0.02));

  // 4 splayed natural oak legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.021, 0.014, legH, accent, sx * (w * 0.32), sz * (d * 0.29), sx * 0.19, sz * 0.14));
    }
  }

  // Curved tub seat deck + separate plump rounded loose seat cushion
  g.add(place(roundedBox(w * 0.84, 0.07, d * 0.78, 0.034, primary, 4), 0, seatY, 0.03));
  g.add(place(roundedBox(w * 0.72, 0.095, d * 0.65, 0.046, primary, 5), 0, seatY + 0.072, 0.06));

  // Continuous seamless curved tub shell with 5 vertical stitched inner ribs
  addTubShell(g, {
    w,
    d,
    seatY: seatY + 0.01,
    backH: h - seatY,
    armH: 0.2,
    wallT: 0.072,
    mat: primary,
    ribCount: 5,
    flare: 0.14,
  });

  return g;
}

// ---------------------------------------------------------------------------
// 7. JYSK HVILSTED Fluffy Bouclé Wingback Chair + Matching Oval Footstool
// Photo: Plush cream sherpa/sheepskin high-back wingback lounge chair on 4
// splayed oak legs, paired with its matching puffy dome-top oval footstool!
// ---------------------------------------------------------------------------
function jyskHvilstedArmchair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.32;
  const seatY = legH + 0.075;
  const chairZ = -0.14;

  // Chair 4 splayed natural oak legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.022, 0.015, legH, accent, sx * (w * 0.29), chairZ + sz * (d * 0.22), sx * 0.18, sz * 0.15));
    }
  }

  // Deep fluffy rounded chair seat
  g.add(place(roundedBox(w * 0.76, 0.16, d * 0.54, 0.078, primary, 5), 0, seatY, chairZ + 0.02));

  // Sculpted organic sherpa wingback backrest (softly curved waist + wider cozy headrest wings)
  const backH = Math.max(0.56, h - seatY - 0.12);
  const backMain = roundedBox(w * 0.72, backH, 0.17, 0.082, primary, 5);
  place(backMain, 0, seatY + backH / 2 - 0.02, chairZ - d * 0.22);
  backMain.rotation.x = -0.2;
  g.add(backMain);

  // Soft enveloping organic upper wingback ears + puffy curved sherpa armrests
  for (const sx of [-1, 1]) {
    const wing = roundedBox(0.16, backH * 0.56, 0.21, 0.078, primary, 5);
    place(wing, sx * (w * 0.34), seatY + backH * 0.64, chairZ - d * 0.14);
    wing.rotation.set(-0.18, -sx * 0.32, -sx * 0.12);
    g.add(wing);

    const arm = roundedBox(0.17, 0.24, d * 0.44, 0.082, primary, 5);
    place(arm, sx * (w * 0.35), seatY + 0.13, chairZ + 0.03);
    arm.rotation.set(0.06, 0, -sx * 0.14);
    g.add(arm);
  }

  // Matching fluffy dome-topped round/oval sherpa footstool right in front
  const footZ = d * 0.44;
  const footH = 0.35;
  const footR = w * 0.29;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.018, 0.013, footH - 0.1, accent, sx * footR * 0.56, footZ + sz * footR * 0.48, sx * 0.14, sz * 0.14));
    }
  }
  // Puffy dome ottoman cushion via lathe scaled slightly oval
  const domePts: Array<[number, number]> = [
    [0.001, 0],
    [footR * 0.86, 0],
    [footR * 1.02, 0.055],
    [footR * 0.98, 0.115],
    [footR * 0.72, 0.155],
    [0.001, 0.17],
  ];
  const footCushion = lathe(domePts, primary, 32);
  footCushion.scale.set(1.06, 1, 0.88);
  g.add(place(footCushion, 0, footH - 0.15, footZ));

  return g;
}

// ---------------------------------------------------------------------------
// 8. JYSK ADSLEV Dining Armchair (54×58×82 cm)
// Photo: Curved oatmeal-beige woven tub dining chair with continuous curved
// back flowing seamlessly into sloped armrests, 7 crisp vertical stitched
// backrest channels, thin seat pad, and 4 slender splayed natural oak legs.
// ---------------------------------------------------------------------------
function jyskAdslevChair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.45;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.017, 0.011, legH, accent, sx * (w * 0.36), sz * (d * 0.33), sx * 0.11, sz * 0.1));
    }
  }

  g.add(place(roundedBox(w * 0.86, 0.072, d * 0.82, 0.034, primary, 4), 0, legH + 0.028, 0.02));

  addTubShell(g, {
    w,
    d,
    seatY: legH + 0.025,
    backH: h - legH - 0.02,
    armH: 0.17,
    wallT: 0.056,
    mat: primary,
    ribCount: 7,
    flare: 0.1,
  });

  return g;
}

// ---------------------------------------------------------------------------
// 9. JYSK PEBRINGE Emerald Velvet Dining Chair (50×56×81 cm)
// Photo: Deep emerald velvet scoop dining chair with continuous sweeping side
// wings, smooth diamond-quilted emerald velvet across inner backrest & seat
// top, and 4 slender tapered matte black steel legs.
// ---------------------------------------------------------------------------
function jyskPebringeChair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent, primaryHex, product } = i;
  const g = new THREE.Group();
  const legH = 0.46;
  const isPhotoDefault = primaryHex.toLowerCase() === (product.colors[0]?.hex.toLowerCase() ?? '#344238');
  const quiltMat = isPhotoDefault
    ? photoTextileMat('pebringe-quilt', './textures/real/md-jysk-pebringe-quilt.jpg', {
        repeatX: 1.5,
        repeatY: 1.5,
        roughness: 0.62,
        sheen: 1.0,
        sheenHex: '#4b6654',
      })
    : primary;

  // 4 slender tapered matte black steel legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.014, 0.009, legH, accent, sx * (w * 0.37), sz * (d * 0.34), sx * 0.08, sz * 0.09));
    }
  }

  // Contoured padded velvet seat with smooth quilted top surface
  g.add(place(roundedBox(w * 0.88, 0.075, d * 0.8, 0.034, primary, 4), 0, legH + 0.032, 0.02));
  g.add(place(roundedBox(w * 0.8, 0.024, d * 0.72, 0.012, quiltMat, 3), 0, legH + 0.064, 0.03));

  // Continuous smooth curved scoop shell (outer smooth velvet + quilted inner liner)
  addTubShell(g, {
    w,
    d,
    seatY: legH + 0.03,
    backH: h - legH - 0.02,
    armH: 0.145,
    wallT: 0.054,
    mat: primary,
    innerMat: quiltMat,
    ribCount: 0,
    flare: 0.11,
  });

  // Curved diamond-quilted inner backrest cushion panel
  const backH = h - legH - 0.04;
  const innerSegs = 9;
  const startA = 0.18 * Math.PI;
  const endA = 0.82 * Math.PI;
  const stepA = (endA - startA) / innerSegs;
  const irx = w * 0.42;
  const irz = d * 0.38;
  for (let k = 0; k < innerSegs; k++) {
    const a = startA + (k + 0.5) * stepA;
    const segW = Math.hypot(irx * Math.sin(a), irz * Math.cos(a)) * stepA * 1.15;
    const panel = roundedBox(segW, backH, 0.032, 0.014, quiltMat, 3);
    panel.position.set(Math.cos(a) * irx, legH + 0.03 + backH / 2, -Math.sin(a) * irz + d * 0.04);
    panel.rotation.y = a - Math.PI / 2;
    panel.rotateX(-0.11);
    g.add(panel);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 10. JYSK LUNDUM Sculptural Travertine Coffee Table (120×60×45 cm)
// Photo: Thick rounded-rectangle travertine stone slab top supported by
// 2 thick vertical stone slab legs, EACH with a signature circular hole cutout!
// ---------------------------------------------------------------------------
function jyskLundumCoffeeTable(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const topT = 0.055;
  const legH = h - topT;
  const legW = d * 0.68;
  const legT = 0.075;

  const topShape = new THREE.Shape();
  const rw = w / 2;
  const rd = d / 2;
  const cr = Math.min(0.16, rd * 0.48);
  topShape.moveTo(-rw + cr, -rd);
  topShape.lineTo(rw - cr, -rd);
  topShape.quadraticCurveTo(rw, -rd, rw, -rd + cr);
  topShape.lineTo(rw, rd - cr);
  topShape.quadraticCurveTo(rw, rd, rw - cr, rd);
  topShape.lineTo(-rw + cr, rd);
  topShape.quadraticCurveTo(-rw, rd, -rw, rd - cr);
  topShape.lineTo(-rw, -rd + cr);
  topShape.quadraticCurveTo(-rw, -rd, -rw + cr, -rd);

  const topGeo = new THREE.ExtrudeGeometry(topShape, {
    depth: topT - 0.012,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 3,
  });
  topGeo.rotateX(Math.PI / 2);
  g.add(place(makeMesh(topGeo, primary), 0, h - 0.006, 0));

  const legShape = new THREE.Shape();
  const hw = legW / 2;
  legShape.moveTo(-hw + 0.025, 0);
  legShape.lineTo(hw - 0.025, 0);
  legShape.quadraticCurveTo(hw, 0, hw, 0.025);
  legShape.lineTo(hw, legH);
  legShape.lineTo(-hw, legH);
  legShape.lineTo(-hw, 0.025);
  legShape.quadraticCurveTo(-hw, 0, -hw + 0.025, 0);

  const hole = new THREE.Path();
  hole.absarc(0, legH * 0.48, Math.min(legW, legH) * 0.25, 0, Math.PI * 2, true);
  legShape.holes.push(hole);

  const legGeo = new THREE.ExtrudeGeometry(legShape, {
    depth: legT - 0.01,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 28,
  });
  legGeo.translate(0, 0, -(legT - 0.01) / 2);
  legGeo.rotateY(Math.PI / 2);

  for (const sx of [-1, 1]) {
    g.add(place(makeMesh(legGeo, primary), sx * (w * 0.32), 0, 0));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 11. JYSK DAUGBJERG Oak Lift-Top Coffee Table (110×60×45 cm)
// ---------------------------------------------------------------------------
function jyskDaugbjergCoffeeTable(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const topT = 0.032;
  const panelT = 0.04;
  const legH = h - topT;
  const insetX = 0.07;

  g.add(place(roundedBox(w, topT, d, 0.005, primary), 0, h - topT / 2, 0));
  g.add(place(box(w - insetX * 2, 0.055, d - 0.08, primary), 0, h - topT - 0.0275, 0));

  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(panelT, legH, d - 0.04, 0.004, primary), sx * (w / 2 - insetX - panelT / 2), legH / 2, 0));
    g.add(place(box(0.018, 0.07, 0.14, darkMetal()), sx * (w / 2 - insetX - panelT - 0.012), h - topT - 0.06, 0));
  }

  g.add(place(roundedBox(w - insetX * 2 - panelT * 2 + 0.01, 0.032, d - 0.08, 0.004, primary), 0, h * 0.38, 0));
  return g;
}

// ---------------------------------------------------------------------------
// 12. JYSK LUNDEBORG Round Travertine 3-Pillar Side Table (Ø50×48 cm)
// ---------------------------------------------------------------------------
function jyskLundeborgSideTable(i: BuildInput): THREE.Group {
  const { w, h, primary } = i;
  const g = new THREE.Group();
  const r = w / 2;
  const topT = 0.048;
  const legH = h - topT;
  const pillarR = r * 0.27;
  const ringR = r * 0.56;

  g.add(place(cylinder(r, r, topT, primary, 64), 0, h - topT / 2, 0));

  for (let k = 0; k < 3; k++) {
    const ang = (k / 3) * Math.PI * 2 + Math.PI / 6;
    const px = Math.cos(ang) * ringR;
    const pz = Math.sin(ang) * ringR;
    g.add(place(cylinder(pillarR, pillarR, legH - 0.008, primary, 32), px, 0.008 + (legH - 0.008) / 2, pz));
    g.add(place(cylinder(pillarR * 0.96, pillarR * 0.96, 0.008, darkMetal(), 24), px, 0.004, pz));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 13. JYSK JUNGEN Chunky Golden Oak Dining Table (160×90×75 cm)
// ---------------------------------------------------------------------------
function jyskJungenDiningTable(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const topT = 0.046;
  const postW = 0.115;

  g.add(place(roundedBox(w, topT, d, 0.005, primary), 0, h - topT / 2, 0));
  g.add(place(box(w - postW * 1.4, 0.085, d - postW * 1.4, primary), 0, h - topT - 0.042, 0));

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(roundedBox(postW, h - topT, postW, 0.005, primary), sx * (w / 2 - postW / 2 - 0.006), (h - topT) / 2, sz * (d / 2 - postW / 2 - 0.006)));
    }
  }

  return g;
}

// ---------------------------------------------------------------------------
// 14. JYSK LIMFJORDEN Natural Oak Platform Bed w/ Drawers (160×200 cm)
// Photo: Chunky solid natural oak platform frame with wide corner footboard
// stiles framing 2 recessed horizontal planks, flush side drawers with wood
// shadow grooves (zero black metal bars), crisp white mattress, deep cobalt
// navy blue duvet + light-blue sheet cuff + 2 plump navy pillows.
// ---------------------------------------------------------------------------
function jyskLimfjordenBed(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const frameH = 0.42;
  const headD = 0.065;
  const postW = 0.16;
  const woodGroove = materials.product('oak', '#6e5237');

  // Solid oak platform surround box (flush to floor)
  g.add(place(roundedBox(w, frameH, d - headD, 0.008, primary), 0, frameH / 2, headD / 2));

  // Chunky footboard corner posts & 2 horizontal plank reveal grooves (natural oak shadow)
  g.add(place(roundedBox(postW, frameH + 0.006, 0.08, 0.005, primary), -w / 2 + postW / 2, frameH / 2, d / 2 - 0.038));
  g.add(place(roundedBox(postW, frameH + 0.006, 0.08, 0.005, primary), w / 2 - postW / 2, frameH / 2, d / 2 - 0.038));
  g.add(place(box(w - postW * 2, 0.008, 0.008, woodGroove), 0, frameH * 0.54, d / 2 + 0.001));

  // Recessed side storage drawer seams in natural wood shadow tone
  for (const sx of [-1, 1]) {
    for (const dz of [-0.36, 0.36]) {
      g.add(place(box(0.006, 0.01, 0.58, woodGroove), sx * (w / 2 + 0.001), frameH * 0.74, dz + 0.08));
      g.add(place(box(0.006, frameH * 0.62, 0.006, woodGroove), sx * (w / 2 + 0.001), frameH * 0.45, dz + 0.08));
    }
  }

  // Plank oak headboard
  g.add(place(roundedBox(w, h, headD, 0.008, primary), 0, h / 2, -d / 2 + headD / 2));
  g.add(place(box(w - 0.04, 0.007, 0.007, woodGroove), 0, h * 0.68, -d / 2 + headD + 0.001));

  // White mattress + pale-blue cuff + rich cobalt-navy duvet & plump pillows (matching photo!)
  const mattressMat = materials.product('fabric', '#f6f5f2');
  const lightSheetMat = materials.product('linen', '#d2dfee');
  const navyDuvet = materials.product('linen', '#1f3a68');
  const mattressH = 0.24;
  const mattressY = frameH - 0.02 + mattressH / 2;
  const mattressTop = mattressY + mattressH / 2;
  g.add(place(roundedBox(w - 0.08, mattressH, d - headD - 0.1, 0.045, mattressMat, 4), 0, mattressY, headD / 2));

  // Folded light-blue sheet accent below pillows
  g.add(place(roundedBox(w - 0.05, 0.04, 0.24, 0.018, lightSheetMat, 3), 0, mattressTop + 0.015, -d / 2 + headD + 0.54));

  const duvetD = (d - headD) * 0.72;
  g.add(place(roundedBox(w - 0.03, 0.095, duvetD, 0.046, navyDuvet, 4), 0, mattressTop + 0.032, d / 2 - duvetD / 2 - 0.05));
  for (const sx of [-1, 1]) {
    const pil = softPillow((w - 0.22) / 2, 0.42, 0.16, navyDuvet, 12);
    place(pil, sx * (w * 0.23), mattressTop + 0.12, -d / 2 + headD + 0.28);
    pil.rotation.x = -1.18;
    g.add(pil);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 15. TANDEM SOFT Upholstered Bed (160×200 / 180×200 cm)
// Photo: Crisp matte ivory upholstered bed with asymmetric 8-panel vertical
// stitched headboard ([15.4% | 4.4% | 4×15.1% | 4.4% | 15.4%]), clean padded
// ivory surround on 4 low tapered dark charcoal corner feet, fitted dark
// charcoal concentric-diamond jacquard bedspread with horizontal folded top
// cuff, and 5 layered pillows (2 white back euro shams + 2 charcoal geometric
// square pillows + 1 silver/charcoal chevron center lumbar pillow).
// ---------------------------------------------------------------------------
function tandemSoftBed(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const legH = 0.062;
  const frameH = 0.27;
  const headD = 0.1;

  // 4 low slightly tapered dark charcoal corner feet matching TANDEM SOFT photo
  const footMat = matteCharcoalFoot();
  const footGeo = new THREE.CylinderGeometry(0.042, 0.031, legH, 4);
  footGeo.rotateY(Math.PI / 4);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const foot = makeMesh(footGeo.clone(), footMat);
      foot.userData.partRole = 'bed-foot';
      g.add(place(foot, sx * (w / 2 - 0.11), legH / 2, sz * (d / 2 - 0.13)));
    }
  }
  footGeo.dispose();

  // Crisp matte ivory upholstered surround frame (clean tailored edges)
  g.add(place(roundedBox(w, frameH, d - headD, 0.02, primary, 4), 0, legH + frameH / 2, headD / 2));

  // Asymmetric 8-panel vertical stitched headboard measured directly from TANDEM SOFT photo
  const headH = h - legH;
  const headW = w;
  // Solid backing panel prevents any light leak through seams from oblique angles
  g.add(place(roundedBox(headW - 0.01, headH - 0.01, headD * 0.72, 0.012, primary, 2), 0, legH + headH / 2, -d / 2 + headD * 0.36));

  const seamMat = materials.custom('tandem-soft-seam', () =>
    new THREE.MeshStandardMaterial({ color: '#c4bfb7', roughness: 0.92, metalness: 0 }),
  );
  const panelRatios = [0.154, 0.044, 0.151, 0.151, 0.151, 0.151, 0.044, 0.154];
  let cursorX = -headW / 2;
  for (let k = 0; k < panelRatios.length; k++) {
    const pw = headW * panelRatios[k];
    const px = cursorX + pw / 2;
    const panel = roundedBox(pw - 0.005, headH, headD * 0.56, 0.013, primary, 3);
    panel.userData.partRole = 'headboard-panel';
    g.add(place(panel, px, legH + headH / 2, -d / 2 + headD * 0.72));
    if (k < panelRatios.length - 1) {
      const groove = box(0.004, headH - 0.02, 0.008, seamMat);
      g.add(place(groove, cursorX + pw, legH + headH / 2, -d / 2 + headD * 0.92));
    }
    cursorX += pw;
  }

  // Fitted dark charcoal geometric concentric-diamond jacquard bedspread wrapping mattress
  const duvetMat = photoTextileMat('tandem-soft-duvet', './textures/real/md-tandem-soft-duvet.jpg', {
    repeatX: 2.35,
    repeatY: 2.35,
    roughness: 0.92,
    sheen: 0.35,
    sheenHex: '#666669',
  });
  const cuffMat = materials.custom('tandem-soft-cuff', () =>
    new THREE.MeshPhysicalMaterial({
      color: '#464548',
      roughness: 0.92,
      metalness: 0,
      sheen: 0.45,
      sheenRoughness: 0.8,
      sheenColor: new THREE.Color('#77767a'),
    }),
  );
  const mattressW = w - 0.095;
  const mattressD = d - headD - 0.085;
  const mattressH = 0.25;
  const mattressY = legH + frameH - 0.055 + mattressH / 2;
  const mattressTop = mattressY + mattressH / 2;

  const duvetBody = roundedBox(mattressW, mattressH, mattressD, 0.042, duvetMat, 5);
  duvetBody.userData.partRole = 'duvet-pattern';
  g.add(place(duvetBody, 0, mattressY, headD / 2 + 0.005));

  // Folded horizontal textured charcoal throw/cuff layer across upper bed below the pillows
  const cuffZ = -d / 2 + headD + 0.62;
  const cuff = roundedBox(mattressW + 0.012, 0.044, 0.34, 0.02, cuffMat, 4);
  cuff.userData.partRole = 'duvet-cuff';
  g.add(place(cuff, 0, mattressTop + 0.01, cuffZ));
  // Secondary crisp lower fold ridge matching layered photo drapery
  const cuffRidge = roundedBox(mattressW + 0.016, 0.024, 0.14, 0.011, cuffMat, 3);
  g.add(place(cuffRidge, 0, mattressTop + 0.018, cuffZ + 0.15));

  // 5 layered upright plump pillows matching TANDEM SOFT photo:
  // 1) 2 crisp white Euro back shams peeking out behind left & right
  const euroMat = materials.product('fabric', '#e6e4e0');
  const euroW = Math.min(0.56, mattressW * 0.36);
  for (const sx of [-1, 1]) {
    const euro = softPillow(euroW, 0.44, 0.14, euroMat, 12);
    euro.userData.partRole = 'pillow-euro';
    place(euro, sx * (mattressW * 0.255), mattressTop + 0.2, -d / 2 + headD + 0.14);
    euro.rotation.x = -0.14;
    g.add(euro);
  }

  // 2) 2 charcoal geometric-band square pillows mapped 1:1 with real photo crop
  const sqMat = photoTextileMat('tandem-soft-pillow-sq', './textures/real/md-tandem-soft-pillow-sq.jpg', {
    fit: true,
    roughness: 0.9,
    sheen: 0.4,
    sheenHex: '#707075',
  });
  const sqW = Math.min(0.52, mattressW * 0.33);
  for (const sx of [-1, 1]) {
    const sq = softPillow(sqW, 0.46, 0.15, sqMat, 14);
    sq.userData.partRole = 'pillow-square';
    place(sq, sx * (mattressW * 0.22), mattressTop + 0.215, -d / 2 + headD + 0.245);
    sq.rotation.x = -0.11;
    sq.rotation.y = -sx * 0.06;
    g.add(sq);
  }

  // 3) 1 front-center silver/charcoal chevron lumbar pillow mapped 1:1 with real photo crop
  const lumMat = photoTextileMat('tandem-soft-pillow-lumbar', './textures/real/md-tandem-soft-pillow-lumbar.jpg', {
    fit: true,
    roughness: 0.88,
    sheen: 0.45,
    sheenHex: '#949396',
  });
  const lumbar = softPillow(Math.min(0.5, mattressW * 0.31), 0.29, 0.13, lumMat, 14);
  lumbar.userData.partRole = 'pillow-lumbar';
  place(lumbar, 0, mattressTop + 0.14, -d / 2 + headD + 0.345);
  lumbar.rotation.x = -0.09;
  g.add(lumbar);

  return g;
}

// ---------------------------------------------------------------------------
// 16. JYSK KRONDAL Travertine TV Stand (147×42×55 cm)
// ---------------------------------------------------------------------------
function jyskKrondalTv(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const legH = 0.15;
  const bodyH = h - legH;
  const t = 0.022;
  const doorW = w * 0.34;
  const centerW = w - doorW * 2;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(cylinder(0.017, 0.015, legH, primary, 16), sx * (w / 2 - 0.14), legH / 2, sz * (d / 2 - 0.07)));
    }
  }

  g.add(place(box(w, t, d, primary), 0, legH + bodyH - t / 2, 0));
  g.add(place(box(w, t, d, primary), 0, legH + t / 2, 0));
  for (const sx of [-1, 1]) {
    g.add(place(box(t, bodyH, d, primary), sx * (w / 2 - t / 2), legH + bodyH / 2, 0));
    g.add(place(box(t, bodyH - t * 2, d - 0.02, primary), sx * (centerW / 2), legH + bodyH / 2, -0.01));
  }
  g.add(place(box(w - t * 2, bodyH - t * 2, 0.016, primary), 0, legH + bodyH / 2, -d / 2 + 0.01));

  g.add(place(box(centerW, t, d - 0.03, primary), 0, legH + bodyH * 0.5, -0.005));
  const grommet = cylinder(0.028, 0.028, 0.01, darkMetal(), 20);
  grommet.rotation.x = Math.PI / 2;
  g.add(place(grommet, -centerW * 0.16, legH + bodyH * 0.64, -d / 2 + 0.02));

  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(doorW - 0.008, bodyH - 0.01, 0.02, 0.003, primary), sx * (w / 2 - doorW / 2), legH + bodyH / 2, d / 2 - 0.006));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 17. Ambianța Living DUET TV Stand (120×42×46 cm)
// ---------------------------------------------------------------------------
function ambiantaDuetTv(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const footH = 0.035;
  const bodyH = h - footH;
  const t = 0.022;
  const lowerH = bodyH * 0.58;

  for (const sx of [-1, 0, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(box(0.055, footH, 0.055, darkMetal()), sx * (w / 2 - 0.05), footH / 2, sz * (d / 2 - 0.05)));
    }
  }

  g.add(place(box(w, t, d, primary), 0, footH + bodyH - t / 2, 0));
  g.add(place(box(w, t, d, primary), 0, footH + t / 2, 0));
  g.add(place(box(w - t * 2, t, d - 0.02, primary), 0, footH + lowerH, -0.01));
  g.add(place(box(t, bodyH - t * 2, d - 0.02, primary), 0, footH + bodyH / 2, -0.01));
  for (const sx of [-1, 1]) {
    g.add(place(box(t, bodyH, d, primary), sx * (w / 2 - t / 2), footH + bodyH / 2, 0));
  }
  g.add(place(box(w - t * 2, bodyH - t * 2, 0.014, primary), 0, footH + bodyH / 2, -d / 2 + 0.01));

  const doorW = (w - t * 2) / 2;
  for (const sx of [-1, 1]) {
    const dx = sx * (doorW / 2);
    g.add(place(roundedBox(doorW - 0.008, lowerH - t, 0.02, 0.003, accent), dx, footH + lowerH / 2, d / 2 - 0.006));
    g.add(place(box(0.012, lowerH * 0.66, 0.016, darkMetal()), dx, footH + lowerH / 2, d / 2 + 0.012));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 18. Ambianța TORINO Glass Display Wardrobe / Cabinet
// ---------------------------------------------------------------------------
function ambiantaTorinoCabinet(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const t = 0.032;
  const plinthH = 0.05;
  const blackFrame = darkMetal();
  const glass = tintedGlass();

  g.add(place(box(w, t, d, primary), 0, h - t / 2, 0));
  g.add(place(box(w, plinthH, d, primary), 0, plinthH / 2, 0));
  for (const sx of [-1, 1]) {
    g.add(place(box(t, h, d, primary), sx * (w / 2 - t / 2), h / 2, 0));
  }
  g.add(place(box(w - t * 2, h - plinthH - t, 0.018, primary), 0, plinthH + (h - plinthH - t) / 2, -d / 2 + 0.01));

  const innerH = h - plinthH - t;
  const shelfCount = 4;
  for (let k = 1; k <= shelfCount; k++) {
    const sy = plinthH + (innerH * k) / (shelfCount + 1);
    g.add(place(box(w - t * 2 - 0.01, 0.02, d - 0.06, primary), 0, sy, -0.015));
  }

  const doorW = (w - t * 2 - 0.012) / 2;
  const doorH = innerH - 0.012;
  const doorY = plinthH + innerH / 2;
  const bar = 0.022;

  for (const sx of [-1, 1]) {
    const dx = sx * (doorW / 2 + 0.004);
    const doorZ = d / 2 - 0.012;
    g.add(place(makeMesh(new THREE.BoxGeometry(doorW - bar, doorH - bar, 0.008), glass, false), dx, doorY, doorZ));
    g.add(place(box(doorW, bar, 0.022, blackFrame), dx, doorY + doorH / 2 - bar / 2, doorZ));
    g.add(place(box(doorW, bar, 0.022, blackFrame), dx, doorY - doorH / 2 + bar / 2, doorZ));
    g.add(place(box(bar, doorH, 0.022, blackFrame), dx - doorW / 2 + bar / 2, doorY, doorZ));
    g.add(place(box(bar, doorH, 0.022, blackFrame), dx + doorW / 2 - bar / 2, doorY, doorZ));
    g.add(place(box(doorW - bar, 0.014, 0.02, blackFrame), dx, doorY + doorH * 0.16, doorZ));
    g.add(place(box(doorW - bar, 0.014, 0.02, blackFrame), dx, doorY - doorH * 0.16, doorZ));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 19. JYSK ODON Geometric Cream & Black Rug (135×190 / 200×300 cm)
// Photo: Shaggy cream/ivory rug with bold asymmetric intersecting black lines.
// Preserves native [0..1] BoxGeometry UVs so the photo maps 100% edge-to-edge.
// ---------------------------------------------------------------------------
function jyskOdonRug(i: BuildInput): THREE.Group {
  const { w, d, h, primaryHex, accentHex, product } = i;
  const g = new THREE.Group();
  const isPhotoDefault = primaryHex.toLowerCase() === (product.colors[0]?.hex.toLowerCase() ?? '#cec7b8');

  let rugMat: THREE.Material;
  if (isPhotoDefault) {
    rugMat = materials.custom('odon-rug-real-photo', () => {
      const tex = sharedTexLoader.load('./textures/real/md-jysk-odon-rug.jpg');
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = 8;
      return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0 });
    });
  } else {
    const key = `odon-rug|${primaryHex}|${accentHex}`;
    rugMat = materials.custom(key, () => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = primaryHex;
        ctx.fillRect(0, 0, 512, 512);
        ctx.strokeStyle = accentHex === '#ffffff' ? '#252422' : accentHex;
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        const lines: Array<[number, number, number, number]> = [
          [0, 210, 512, 232],
          [278, 0, 224, 512],
          [44, 0, 152, 218],
          [14, 212, 210, 512],
          [258, 120, 428, 0],
          [244, 340, 468, 512],
        ];
        for (const [x1, y1, x2, y2] of lines) {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
      }
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0 });
    });
  }

  // Keep native [0..1] UVs (do NOT call makeMesh/applyMetricUV which breaks non-repeating photos!)
  const body = makeUvMesh(new THREE.BoxGeometry(w, h, d), rugMat, false);
  body.receiveShadow = true;
  g.add(place(body, 0, h / 2, 0));
  return g;
}

// ---------------------------------------------------------------------------
// 20. JYSK KONGERSLEV Organic Asymmetric Pebble Wall Mirror (68×120 cm)
// ---------------------------------------------------------------------------
function jyskKongerslevMirror(i: BuildInput): THREE.Group {
  const { w, d, h, accent } = i;
  const g = new THREE.Group();
  const rw = w / 2;
  const rh = h / 2;

  const makePebble = (scale: number): THREE.Shape => {
    const s = new THREE.Shape();
    const x = (v: number) => v * rw * scale;
    const y = (v: number) => v * rh * scale;
    s.moveTo(x(-0.08), y(1.0));
    s.bezierCurveTo(x(0.55), y(1.02), x(0.68), y(0.52), x(0.86), y(-0.18));
    s.bezierCurveTo(x(1.05), y(-0.78), x(0.42), y(-1.02), x(-0.15), y(-0.98));
    s.bezierCurveTo(x(-0.88), y(-0.92), x(-0.98), y(-0.32), x(-0.86), y(0.32));
    s.bezierCurveTo(x(-0.75), y(0.85), x(-0.48), y(0.99), x(-0.08), y(1.0));
    return s;
  };

  const outerShape = makePebble(1.0);
  const frameGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: Math.max(0.024, d),
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 36,
  });
  g.add(makeMesh(frameGeo, accent));

  const glassShape = makePebble(0.935);
  const glassGeo = new THREE.ShapeGeometry(glassShape, 36);
  const glassMesh = makeMesh(glassGeo, mirrorGlass(), false);
  glassMesh.position.z = Math.max(0.024, d) + 0.005;
  g.add(glassMesh);

  return g;
}

// ---------------------------------------------------------------------------
// 21. JYSK OBSTRUP Full-Length White Leaning Floor Mirror (68×152 cm)
// ---------------------------------------------------------------------------
function jyskObstrupMirror(i: BuildInput): THREE.Group {
  const { w, d, h, accent } = i;
  const g = new THREE.Group();
  const tilt = new THREE.Group();
  const rim = 0.028;
  const depth = Math.max(0.032, d);

  tilt.add(place(box(w, rim, depth, accent), 0, h - rim / 2, 0));
  tilt.add(place(box(w, rim, depth, accent), 0, rim / 2, 0));
  tilt.add(place(box(rim, h - rim * 2, depth, accent), w / 2 - rim / 2, h / 2, 0));
  tilt.add(place(box(rim, h - rim * 2, depth, accent), -w / 2 + rim / 2, h / 2, 0));
  tilt.add(place(box(w - rim, h - rim, 0.012, accent), 0, h / 2, -depth / 2 + 0.006));

  const glassGeo = new THREE.PlaneGeometry(w - rim * 2, h - rim * 2);
  const fallback = makeMesh(glassGeo, mirrorGlass(), false);
  fallback.position.set(0, h / 2, depth / 2 - 0.003);
  fallback.userData.mirrorFallback = true;
  tilt.add(fallback);

  const reflector = new Reflector(glassGeo, {
    clipBias: 0.003,
    textureWidth: 512,
    textureHeight: 512,
    color: 0xd8dce0,
  });
  reflector.position.set(0, h / 2, depth / 2 - 0.002);
  reflector.visible = false;
  reflector.userData.liveMirror = true;
  tilt.add(reflector);

  tilt.rotation.x = -0.12;
  tilt.position.z = 0.06;
  g.add(tilt);
  return g;
}

// ---------------------------------------------------------------------------
// 22. JYSK KRISTOF Matte Mushroom Dome Lamp
// Photo: Smooth matte white painted hemispherical dome shade, slim metallic
// stem, circular weighted disc base with small front metallic touch dimmer.
// ---------------------------------------------------------------------------
function jyskKristofLamp(i: BuildInput): THREE.Group {
  const { w, h, primary, accent } = i;
  const g = new THREE.Group();
  const r = Math.min(0.21, w / 2);

  g.add(place(cylinder(r * 0.56, r * 0.6, 0.03, primary, 40), 0, 0.015, 0));
  // Signature tiny metallic touch dimmer button on top front of base
  g.add(place(cylinder(0.01, 0.01, 0.006, brushedChrome(), 16), 0, 0.032, r * 0.32));

  const stemH = h * 0.72;
  g.add(place(cylinder(0.01, 0.01, stemH, accent, 16), 0, stemH / 2 + 0.025, 0));

  const domePts: Array<[number, number]> = [];
  const domeH = Math.min(0.24, h * 0.3);
  for (let k = 0; k <= 18; k++) {
    const t = (k / 18) * (Math.PI / 2);
    domePts.push([Math.sin(t) * r, Math.cos(t) * domeH]);
  }
  const domeMat = materials.custom(`${primary.name}|ds`, () => {
    const m = primary.clone();
    m.side = THREE.DoubleSide;
    return m;
  });
  g.add(place(lathe(domePts, domeMat, 48), 0, h - domeH, 0));

  const bulbMat = materials.custom('bulb', () => {
    const m = new THREE.MeshStandardMaterial({
      name: 'bulb',
      color: '#fff6e8',
      emissive: '#ffe2b8',
      emissiveIntensity: 0,
      roughness: 0.18,
    });
    glowMaterials.add(m);
    return m;
  });
  g.add(place(makeMesh(new THREE.SphereGeometry(0.032, 16, 12), bulbMat, false), 0, h - domeH * 0.72, 0));
  addLampGlow(g, 0, h - domeH * 0.85, 0, 0.9);
  return g;
}

// ---------------------------------------------------------------------------
// 23. JYSK ANDERSEN Cascading Pothos Ivy Plant (in matte black pot)
// Photo: Matte black tapered nursery pot with lush trailing heart-shaped deep
// green pothos leaves cascading over the front/sides on slender green vines.
// ---------------------------------------------------------------------------
function jyskAndersenPlant(i: BuildInput): THREE.Group {
  const { w, h, primary } = i;
  const g = new THREE.Group();
  const potH = Math.min(0.36, h * 0.32);
  const potTopR = Math.min(0.18, w * 0.24);
  const potBotR = potTopR * 0.74;

  // Tapered pot + soil disc
  g.add(place(cylinder(potTopR, potBotR, potH, primary, 28), 0, potH / 2, 0));
  const soilMat = materials.custom('andersen-soil', () =>
    new THREE.MeshStandardMaterial({ color: '#2b221b', roughness: 0.96, metalness: 0 }),
  );
  g.add(place(cylinder(potTopR * 0.92, potTopR * 0.92, 0.015, soilMat, 20), 0, potH - 0.01, 0));

  // Heart-shaped pothos leaf shape
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, 0);
  leafShape.bezierCurveTo(0.048, 0.018, 0.064, 0.075, 0, 0.13);
  leafShape.bezierCurveTo(-0.064, 0.075, -0.048, 0.018, 0, 0);
  const leafGeo = new THREE.ShapeGeometry(leafShape, 8);
  const leafMat = materials.custom('andersen-leaf', () =>
    new THREE.MeshStandardMaterial({ color: '#39552d', roughness: 0.46, metalness: 0.02, side: THREE.DoubleSide }),
  );
  const leafMatLight = materials.custom('andersen-leaf-light', () =>
    new THREE.MeshStandardMaterial({ color: '#4c6d38', roughness: 0.44, metalness: 0.02, side: THREE.DoubleSide }),
  );
  const stemMat = materials.custom('andersen-stem', () =>
    new THREE.MeshStandardMaterial({ color: '#4c6b2f', roughness: 0.65, metalness: 0 }),
  );

  const scaleFactor = Math.max(0.75, Math.min(1.6, h / 0.85));

  // Upper crown stems + cascading trailing vines draped over pot edge
  const vineAngles = [0, 0.55, 1.15, 1.85, 2.5, 3.25, 4.1, 4.95, 5.65];
  for (let v = 0; v < vineAngles.length; v++) {
    const ang = vineAngles[v];
    const isLongTrail = v < 5;
    const nodes = isLongTrail ? 6 : 4;
    for (let n = 0; n < nodes; n++) {
      const t = n / Math.max(1, nodes - 1);
      const radial = potTopR * (0.28 + t * (isLongTrail ? 1.55 : 0.95));
      const arcY = potH + Math.sin(t * Math.PI * 0.85) * 0.18 * scaleFactor - t * t * (isLongTrail ? potH * 0.92 : 0.04);
      const lx = Math.cos(ang) * radial;
      const lz = Math.sin(ang) * radial;
      const leaf = makeUvMesh(leafGeo.clone(), (v + n) % 3 === 0 ? leafMatLight : leafMat, true);
      const s = scaleFactor * (0.88 - t * 0.16);
      leaf.scale.setScalar(s);
      leaf.position.set(lx, Math.max(0.05, arcY), lz);
      leaf.rotation.set(0.45 + t * 0.95, -ang + Math.PI / 2, (n % 2 === 0 ? 1 : -1) * 0.28);
      g.add(leaf);
    }
    // Thin stem arc from pot center outward
    const stemLen = potTopR * (isLongTrail ? 1.4 : 0.9);
    const stem = cylinder(0.004, 0.003, stemLen, stemMat, 6);
    stem.position.set(Math.cos(ang) * stemLen * 0.45, potH + 0.06, Math.sin(ang) * stemLen * 0.45);
    stem.rotation.set(0, -ang, -Math.PI * 0.35);
    g.add(stem);
  }
  leafGeo.dispose();

  return g;
}

export const REAL_PRODUCT_BUILDERS: Record<string, Builder> = {
  'md-jysk-balka-sofa': jyskBalkaSofa,
  'md-jysk-ildved-sofa': jyskIldvedSofa,
  'md-jysk-harndrup-sofa': jyskHarndrupSofa,
  'md-tandem-milano-sectional': tandemMilanoSectional,
  'md-confort-milan-sectional': confortMilanSectional,
  'md-jysk-hellerup-sectional': jyskHellerupSofa,
  'md-jysk-udsbjerg-armchair': jyskUdsbjergArmchair,
  'md-jysk-hvilsted-armchair': jyskHvilstedArmchair,
  'md-jysk-adslev-chair': jyskAdslevChair,
  'md-jysk-pebringe-chair': jyskPebringeChair,
  'md-jysk-lundum-coffee-table': jyskLundumCoffeeTable,
  'md-jysk-daugbjerg-coffee-table': jyskDaugbjergCoffeeTable,
  'md-jysk-lundeborg-side-table': jyskLundeborgSideTable,
  'md-jysk-jungen-dining-table': jyskJungenDiningTable,
  'md-jysk-limfjorden-bed': jyskLimfjordenBed,
  'md-tandem-soft-bed': tandemSoftBed,
  'md-jysk-krondal-tv': jyskKrondalTv,
  'md-ambianta-duet-tv': ambiantaDuetTv,
  'md-ambianta-torino-shelf': ambiantaTorinoCabinet,
  'md-jysk-odon-rug': jyskOdonRug,
  'md-jysk-kongerslev-mirror': jyskKongerslevMirror,
  'md-jysk-obstrup-mirror': jyskObstrupMirror,
  'md-jysk-kristof-lamp': jyskKristofLamp,
  'md-jysk-alan-plant': jyskAndersenPlant,
};
