import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { materials } from '../engine/Materials';
import { box, cylinder, lathe, makeMesh, place, roundedBox } from '../engine/geometry';
import { glowMaterials, type BuildInput } from './builders';

/**
 * Bespoke 1:1 photo-matched 3D builders for real Moldovan & regional store products.
 *
 * Each builder was authored directly from the official retailer product photos
 * (JYSK Moldova, TANDEM Chișinău, Fabrica Confort, Ambianța) to reproduce the
 * exact silhouette, leg geometry, armrest curves, vertical/diamond tufting,
 * travertine cutouts, glass mullions, and woven rug patterns while remaining
 * fully customizable in color, material, and 1:1 dimensions.
 */

type Builder = (i: BuildInput) => THREE.Group;

function darkMetal(): THREE.MeshStandardMaterial {
  return materials.custom('real-dark-metal', () =>
    new THREE.MeshStandardMaterial({ color: '#1b1b1d', metalness: 0.72, roughness: 0.38 }),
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
// Photo: 2-piece split rounded seat & backrest in sand fabric, low curved
// rounded arms, thin exposed natural oak bottom rail, 4 tapered oak legs +
// 1 central black metal support leg.
// ---------------------------------------------------------------------------
function jyskBalkaSofa(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.16;
  const railH = 0.042;
  const armW = 0.14;
  const innerW = w - armW * 2;
  const seatH = 0.21;
  const seatY = legH + railH + seatH / 2;
  const seatTop = legH + railH + seatH;

  // Exposed horizontal oak wood plinth rail running along the underside
  g.add(place(roundedBox(w - 0.1, railH, d - 0.12, 0.008, accent), 0, legH + railH / 2, 0));

  // 4 tapered natural oak corner legs + 1 central black metal support leg
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.022, 0.015, legH, accent, sx * (w / 2 - 0.16), sz * (d / 2 - 0.14), sx * 0.04, sz * 0.04));
    }
  }
  g.add(place(cylinder(0.014, 0.014, legH, darkMetal(), 12), 0, legH / 2, 0.02));

  // 2-piece split softly rounded seat cushions
  const halfW = innerW / 2;
  for (const sx of [-1, 1]) {
    const seat = roundedBox(halfW - 0.012, seatH, d - 0.18, 0.075, primary, 5);
    g.add(place(seat, sx * (halfW / 2), seatY, 0.05));
  }

  // 2-piece split softly rounded backrest cushions (reclined slightly back)
  const backH = Math.max(0.32, h - seatTop + 0.06);
  for (const sx of [-1, 1]) {
    const back = roundedBox(halfW - 0.014, backH, 0.21, 0.085, primary, 5);
    place(back, sx * (halfW / 2), seatTop + backH / 2 - 0.05, -d / 2 + 0.17);
    back.rotation.x = -0.15;
    g.add(back);
  }

  // Low curved sculpted side arms that hug the sides
  const armH = 0.34;
  for (const sx of [-1, 1]) {
    const arm = roundedBox(armW, armH, d - 0.16, 0.065, primary, 5);
    place(arm, sx * (w / 2 - armW / 2), legH + railH + armH / 2 - 0.01, -0.02);
    arm.rotation.z = -sx * 0.06;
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
  const baseH = 0.16;
  const seatH = 0.16;
  const seatTop = legH + baseH + seatH;

  // 4 short splayed natural oak legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.024, 0.016, legH, accent, sx * (w / 2 - 0.1), sz * (d / 2 - 0.11), sx * 0.08, sz * 0.08));
    }
  }

  // Clean rectangular upholstered base box
  g.add(place(roundedBox(w, baseH, d - 0.06, 0.018, primary, 3), 0, legH + baseH / 2, 0));

  // Continuous single bench seat cushion with crisp piped edges
  g.add(place(roundedBox(w + 0.01, seatH, d - 0.14, 0.032, primary, 4), 0, legH + baseH + seatH / 2, 0.04));

  // Backrest with 9 crisp vertical stitched channels
  const backH = Math.max(0.36, h - seatTop + 0.04);
  const backGroup = new THREE.Group();
  const channels = 9;
  const cw = w / channels;
  for (let k = 0; k < channels; k++) {
    const x = -w / 2 + cw * (k + 0.5);
    const ch = roundedBox(cw - 0.006, backH, 0.16, 0.028, primary, 3);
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
  const seatH = 0.17;
  const seatTop = legH + seatH;
  const armW = 0.12;
  const innerW = w - armW * 2;

  // 4 slender splayed black metal corner legs + 1 central support leg
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.016, 0.011, legH, accent, sx * (w / 2 - 0.17), sz * (d / 2 - 0.14), sx * 0.16, sz * 0.12));
    }
  }
  g.add(place(cylinder(0.012, 0.011, legH, accent, 12), 0, legH / 2, 0));

  // 2-piece split sleek seat cushions
  const halfW = innerW / 2;
  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(halfW - 0.008, seatH, d - 0.16, 0.045, primary, 4), sx * (halfW / 2), legH + seatH / 2, 0.04));
  }

  // Curved flared armrests sweeping smoothly outward from seat
  const armH = 0.28;
  for (const sx of [-1, 1]) {
    const arm = roundedBox(armW, armH, d - 0.18, 0.05, primary, 4);
    place(arm, sx * (w / 2 - armW / 2), legH + armH / 2 + 0.02, 0.01);
    arm.rotation.z = -sx * 0.16;
    g.add(arm);
  }

  // Split 2-panel backrest with 12 crisp vertical flutes (6 per panel)
  const backH = Math.max(0.38, h - seatTop + 0.04);
  const backGroup = new THREE.Group();
  const flutesPerHalf = 6;
  const fw = (halfW - 0.012) / flutesPerHalf;
  for (const side of [-1, 1]) {
    const startX = side === -1 ? -innerW / 2 : 0.006;
    for (let k = 0; k < flutesPerHalf; k++) {
      const fx = startX + fw * (k + 0.5);
      const flute = roundedBox(fw - 0.006, backH, 0.14, 0.032, primary, 3);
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
// Photo: Ultra-low modern architectural L-sectional, thick vertical ribbed
// outer arm panel, deep plush low seats, 3 big loose square back pillows +
// 1 cylindrical bolster pillow, invisible floor glides.
// ---------------------------------------------------------------------------
function tandemMilanoSectional(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const plinthH = 0.035;
  const seatH = 0.34;
  const seatTop = plinthH + seatH;
  const mainD = Math.min(1.02, d * 0.58);
  const chaiseW = Math.min(1.04, w * 0.42);
  const armW = 0.24;
  const backD = 0.2;

  // Recessed floor plinth
  const mainZ = -d / 2 + mainD / 2;
  g.add(place(box(w - 0.1, plinthH, mainD - 0.1, darkMetal()), 0, plinthH / 2, mainZ));
  const chaiseX = w / 2 - chaiseW / 2;
  g.add(place(box(chaiseW - 0.1, plinthH, d - 0.1, darkMetal()), chaiseX, plinthH / 2, 0));

  // Main low seat deck + chaise seat deck
  const leftW = w - chaiseW;
  g.add(place(roundedBox(leftW - armW, seatH, mainD - backD, 0.055, primary, 4), -w / 2 + armW + (leftW - armW) / 2, plinthH + seatH / 2, -d / 2 + backD + (mainD - backD) / 2));
  g.add(place(roundedBox(chaiseW, seatH, d - backD, 0.055, primary, 4), chaiseX, plinthH + seatH / 2, -d / 2 + backD + (d - backD) / 2));

  // Low continuous backrest frame
  const backH = Math.max(0.28, h - plinthH);
  g.add(place(roundedBox(w - 0.02, backH, backD, 0.05, primary, 4), 0, plinthH + backH / 2, -d / 2 + backD / 2));

  // Signature wide vertically-ribbed left outer armrest (6 thick vertical ribs!)
  const armH = Math.min(h, seatTop + 0.24) - plinthH;
  const ribCount = 5;
  const ribD = mainD / ribCount;
  for (let k = 0; k < ribCount; k++) {
    const rz = -d / 2 + ribD * (k + 0.5);
    g.add(place(roundedBox(armW, armH, ribD - 0.008, 0.036, primary, 3), -w / 2 + armW / 2, plinthH + armH / 2, rz));
  }

  // 3 large plush loose square back cushions
  const innerW = w - armW - 0.08;
  const cw = innerW / 3;
  for (let k = 0; k < 3; k++) {
    const cx = -w / 2 + armW + 0.04 + cw * (k + 0.5);
    const pil = roundedBox(cw - 0.02, 0.36, 0.17, 0.075, primary, 4);
    place(pil, cx, seatTop + 0.17, -d / 2 + backD + 0.09);
    pil.rotation.x = -0.16;
    g.add(pil);
  }

  // Signature horizontal cylindrical bolster pillow on the chaise
  const bolster = cylinder(0.085, 0.085, 0.56, primary, 20);
  bolster.rotation.z = Math.PI / 2;
  g.add(place(bolster, chaiseX, seatTop + 0.085, -d / 2 + backD + 0.28));

  return g;
}

// ---------------------------------------------------------------------------
// 5. Fabrica Confort MILAN L-Sectional (260×170×88 cm)
// Photo: Dusty rose/terracotta modern L-sectional with 2 raised adjustable
// flip-up headrests, segmented seats, thick horizontally-stitched low arms,
// and sleek angled chrome metal corner legs.
// ---------------------------------------------------------------------------
function confortMilanSectional(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const chrome = brushedChrome();
  const legH = 0.12;
  const baseH = 0.14;
  const seatH = 0.17;
  const seatTop = legH + baseH + seatH;
  const mainD = Math.min(1.02, d * 0.6);
  const chaiseW = Math.min(1.02, w * 0.39);
  const armW = 0.22;
  const backD = 0.22;

  const mainZ = -d / 2 + mainD / 2;
  const chaiseX = w / 2 - chaiseW / 2;

  // Sleek angled chrome corner legs (V-shaped chrome runners like the Confort photo)
  const legCoords: Array<[number, number, number]> = [
    [-w / 2 + 0.08, mainZ + mainD / 2 - 0.08, -1],
    [-w / 2 + 0.08, -d / 2 + 0.08, -1],
    [w / 2 - 0.08, -d / 2 + 0.08, 1],
    [chaiseX - chaiseW / 2 + 0.08, d / 2 - 0.08, -1],
    [chaiseX + chaiseW / 2 - 0.08, d / 2 - 0.08, 1],
  ];
  for (const [lx, lz, sx] of legCoords) {
    g.add(splayedLeg(0.018, 0.011, legH, chrome, lx, lz, sx * 0.22, 0.08));
  }

  // Base rails
  g.add(place(roundedBox(w, baseH, mainD, 0.025, primary, 3), 0, legH + baseH / 2, mainZ));
  g.add(place(roundedBox(chaiseW, baseH, d - mainD + 0.06, 0.025, primary, 3), chaiseX, legH + baseH / 2, mainZ + mainD / 2 + (d - mainD) / 2 - 0.03));

  // Left thick padded arm with horizontal seam detail
  const armH = 0.34;
  g.add(place(roundedBox(armW, armH * 0.55, mainD, 0.04, primary, 3), -w / 2 + armW / 2, legH + baseH + armH * 0.25, mainZ));
  g.add(place(roundedBox(armW + 0.015, armH * 0.45, mainD - 0.02, 0.05, primary, 4), -w / 2 + armW / 2, legH + baseH + armH * 0.72, mainZ));

  // 2 main seat cushions + 1 long chaise cushion
  const restW = w - armW - chaiseW;
  const cw = restW / 2;
  for (let k = 0; k < 2; k++) {
    const cx = -w / 2 + armW + cw * (k + 0.5);
    g.add(place(roundedBox(cw - 0.012, seatH, mainD - backD, 0.045, primary, 4), cx, legH + baseH + seatH / 2, -d / 2 + backD + (mainD - backD) / 2));
  }
  g.add(place(roundedBox(chaiseW - 0.012, seatH, d - backD, 0.045, primary, 4), chaiseX, legH + baseH + seatH / 2, -d / 2 + backD + (d - backD) / 2));

  // Backrest lower + lumbar cushions
  const backH = Math.max(0.32, h - seatTop - 0.14);
  const segW = (w - armW) / 3;
  for (let k = 0; k < 3; k++) {
    const bx = -w / 2 + armW + segW * (k + 0.5);
    const bk = roundedBox(segW - 0.014, backH, 0.21, 0.055, primary, 4);
    place(bk, bx, seatTop + backH / 2 - 0.02, -d / 2 + 0.14);
    bk.rotation.x = -0.12;
    g.add(bk);
  }

  // Signature 2 raised adjustable flip-up headrests (left seat & chaise seat)
  const hrY = seatTop + backH + 0.045;
  for (const hx of [-w / 2 + armW + segW * 0.5, -w / 2 + armW + segW * 2.5]) {
    g.add(place(cylinder(0.008, 0.008, 0.08, chrome, 10), hx - 0.16, hrY - 0.06, -d / 2 + 0.11));
    g.add(place(cylinder(0.008, 0.008, 0.08, chrome, 10), hx + 0.16, hrY - 0.06, -d / 2 + 0.11));
    const hr = roundedBox(segW * 0.82, 0.13, 0.12, 0.045, primary, 4);
    place(hr, hx, hrY, -d / 2 + 0.14);
    hr.rotation.x = 0.18;
    g.add(hr);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 6. JYSK UDSBJERG Curved Bucket Armchair (64×68×86 cm)
// Photo: Sculpted curved beige shell armchair with 5 vertical stitched ribs
// inside the tall sloped backrest, flared curved wrap-around armrests,
// separate rounded loose seat cushion, dark under-frame, 4 splayed oak legs.
// ---------------------------------------------------------------------------
function jyskUdsbjergArmchair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.36;
  const seatY = legH + 0.06;

  // Under-seat dark steel mounting crossplate
  g.add(place(box(w * 0.56, 0.024, d * 0.52, darkMetal()), 0, legH - 0.01, 0));

  // 4 splayed natural oak legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.02, 0.014, legH, accent, sx * (w * 0.33), sz * (d * 0.3), sx * 0.18, sz * 0.14));
    }
  }

  // Curved bucket shell seat base
  g.add(place(roundedBox(w * 0.84, 0.075, d * 0.78, 0.032, primary, 4), 0, seatY, 0.02));
  // Separate plush rounded loose seat cushion
  g.add(place(roundedBox(w * 0.74, 0.09, d * 0.68, 0.042, primary, 4), 0, seatY + 0.068, 0.04));

  // Tall slightly tapered backrest with 5 vertical stitched ribs
  const backH = h - seatY;
  const ribs = 5;
  const rw = (w * 0.76) / ribs;
  const backGroup = new THREE.Group();
  for (let k = 0; k < ribs; k++) {
    const rx = -((ribs - 1) * rw) / 2 + k * rw;
    const curveZ = Math.abs(k - 2) * 0.016;
    const rib = roundedBox(rw - 0.005, backH, 0.085, 0.03, primary, 3);
    backGroup.add(place(rib, rx, backH / 2, curveZ));
  }
  backGroup.position.set(0, seatY + 0.01, -d * 0.31);
  backGroup.rotation.x = -0.16;
  g.add(backGroup);

  // Curved wrap-around flared armrests sloping down toward the front
  for (const sx of [-1, 1]) {
    const arm = roundedBox(0.085, 0.24, d * 0.62, 0.04, primary, 4);
    place(arm, sx * (w * 0.41), seatY + 0.14, -0.02);
    arm.rotation.set(0.18, sx * 0.08, -sx * 0.18);
    g.add(arm);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 7. JYSK HVILSTED Fluffy Bouclé Wingback Chair + Matching Footstool
// Photo: Plush cream sherpa/bouclé high-back wingback lounge chair on 4
// splayed oak legs, paired with its matching round plush ottoman footstool!
// ---------------------------------------------------------------------------
function jyskHvilstedArmchair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.3;
  const seatY = legH + 0.08;

  // Chair 4 splayed natural oak legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.022, 0.015, legH, accent, sx * (w * 0.3), sz * (d * 0.26) - 0.12, sx * 0.18, sz * 0.15));
    }
  }

  // Deep fluffy rounded chair seat
  g.add(place(roundedBox(w * 0.78, 0.16, d * 0.62, 0.075, primary, 5), 0, seatY, -0.1));

  // Tall plush winged backrest
  const backH = h - seatY;
  const back = roundedBox(w * 0.78, backH, 0.16, 0.075, primary, 5);
  place(back, 0, seatY + backH / 2 - 0.02, -d * 0.36);
  back.rotation.x = -0.18;
  g.add(back);

  // Wingback ears + puffy rounded armrests
  for (const sx of [-1, 1]) {
    const wing = roundedBox(0.14, backH * 0.55, 0.22, 0.065, primary, 4);
    place(wing, sx * (w * 0.36), seatY + backH * 0.62, -d * 0.28);
    wing.rotation.y = -sx * 0.25;
    g.add(wing);

    const arm = roundedBox(0.16, 0.24, d * 0.52, 0.075, primary, 5);
    place(arm, sx * (w * 0.36), seatY + 0.13, -0.08);
    arm.rotation.z = -sx * 0.12;
    g.add(arm);
  }

  // Matching fluffy oval/round footstool ottoman right in front
  const footZ = d * 0.52;
  const footH = 0.34;
  const footR = w * 0.27;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.018, 0.013, footH - 0.11, accent, sx * footR * 0.58, footZ + sz * footR * 0.52, sx * 0.14, sz * 0.14));
    }
  }
  const footCushion = roundedBox(footR * 2, 0.14, footR * 1.65, 0.068, primary, 5);
  g.add(place(footCushion, 0, footH - 0.06, footZ));

  return g;
}

// ---------------------------------------------------------------------------
// 8. JYSK ADSLEV Dining Armchair (54×57×82 cm)
// Photo: Curved oatmeal beige bucket dining chair with 7 crisp vertical
// stitched backrest ribs, integrated curved arms, 4 splayed natural oak legs.
// ---------------------------------------------------------------------------
function jyskAdslevChair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.45;

  // 4 splayed tapered natural oak legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.017, 0.012, legH, accent, sx * (w * 0.36), sz * (d * 0.34), sx * 0.1, sz * 0.1));
    }
  }

  // Upholstered bucket seat
  g.add(place(roundedBox(w * 0.88, 0.08, d * 0.84, 0.035, primary, 4), 0, legH + 0.03, 0.01));

  // 7 vertical stitched backrest ribs
  const backH = h - legH - 0.02;
  const ribs = 7;
  const rw = (w * 0.82) / ribs;
  const backGroup = new THREE.Group();
  for (let k = 0; k < ribs; k++) {
    const rx = -((ribs - 1) * rw) / 2 + k * rw;
    const curveZ = Math.abs(k - 3) * 0.012;
    const rib = roundedBox(rw - 0.004, backH, 0.06, 0.022, primary, 3);
    backGroup.add(place(rib, rx, backH / 2, curveZ));
  }
  backGroup.position.set(0, legH + 0.03, -d * 0.38);
  backGroup.rotation.x = -0.12;
  g.add(backGroup);

  // Sloped curved wrap-around side arms
  for (const sx of [-1, 1]) {
    const arm = roundedBox(0.06, 0.2, d * 0.66, 0.028, primary, 3);
    place(arm, sx * (w * 0.44), legH + 0.14, -0.02);
    arm.rotation.set(0.16, sx * 0.06, -sx * 0.1);
    g.add(arm);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 9. JYSK PEBRINGE Emerald Velvet Dining Chair (50×60×82 cm)
// Photo: Deep emerald velvet scoop dining chair with diamond-quilted
// backrest stitching, contoured curved side wings, 4 slender matte black legs.
// ---------------------------------------------------------------------------
function jyskPebringeChair(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const legH = 0.46;

  // 4 slender tapered matte black steel legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(splayedLeg(0.014, 0.009, legH, accent, sx * (w * 0.38), sz * (d * 0.34), sx * 0.08, sz * 0.09));
    }
  }

  // Contoured padded velvet seat
  g.add(place(roundedBox(w * 0.9, 0.085, d * 0.82, 0.038, primary, 4), 0, legH + 0.035, 0.02));

  // Diamond-quilted backrest (subtle 3D diamond relief pattern!)
  const backH = h - legH - 0.02;
  const backGroup = new THREE.Group();
  backGroup.add(place(roundedBox(w * 0.84, backH, 0.065, 0.03, primary, 4), 0, backH / 2, 0));

  // Raised quilted diamond pillows across the inner face
  const cols = 4;
  const rows = 4;
  const dx = (w * 0.72) / cols;
  const dy = (backH * 0.82) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const qx = -((cols - 1) * dx) / 2 + c * dx + (r % 2 === 0 ? 0 : dx * 0.25);
      const qy = backH * 0.14 + r * dy;
      const diamond = roundedBox(dx * 0.58, dy * 0.58, 0.022, 0.009, primary, 2);
      diamond.rotation.z = Math.PI / 4;
      backGroup.add(place(diamond, qx, qy, 0.028));
    }
  }
  backGroup.position.set(0, legH + 0.03, -d * 0.36);
  backGroup.rotation.x = -0.1;
  g.add(backGroup);

  // Curved scoop side armrests
  for (const sx of [-1, 1]) {
    const side = roundedBox(0.055, 0.18, d * 0.62, 0.025, primary, 3);
    place(side, sx * (w * 0.44), legH + 0.13, -0.02);
    side.rotation.set(0.2, 0, -sx * 0.08);
    g.add(side);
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

  // Rounded-corner stone slab tabletop (extruded rounded rectangle for smooth stadium/pill corners)
  const topShape = new THREE.Shape();
  const rw = w / 2;
  const rd = d / 2;
  const cr = Math.min(0.14, rd * 0.45);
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

  // Signature slab leg with circular cutout hole!
  const legShape = new THREE.Shape();
  const hw = legW / 2;
  legShape.moveTo(-hw + 0.02, 0);
  legShape.lineTo(hw - 0.02, 0);
  legShape.quadraticCurveTo(hw, 0, hw, 0.02);
  legShape.lineTo(hw, legH);
  legShape.lineTo(-hw, legH);
  legShape.lineTo(-hw, 0.02);
  legShape.quadraticCurveTo(-hw, 0, -hw + 0.02, 0);

  const hole = new THREE.Path();
  hole.absarc(0, legH * 0.48, Math.min(legW, legH) * 0.24, 0, Math.PI * 2, true);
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
    const legMesh = makeMesh(legGeo, primary);
    g.add(place(legMesh, sx * (w * 0.32), 0, 0));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 11. JYSK DAUGBJERG Oak Lift-Top Coffee Table (110×60×45 cm)
// Photo: Rectangular natural oak tabletop with 2 full-width vertical oak
// slab side panels, full-length lower oak storage shelf, and visible dark
// steel lift-top hinges beneath the tabletop.
// ---------------------------------------------------------------------------
function jyskDaugbjergCoffeeTable(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const topT = 0.032;
  const panelT = 0.04;
  const legH = h - topT;
  const insetX = 0.07;

  // Tabletop + subtle recessed apron frame
  g.add(place(roundedBox(w, topT, d, 0.005, primary), 0, h - topT / 2, 0));
  g.add(place(box(w - insetX * 2, 0.055, d - 0.08, primary), 0, h - topT - 0.0275, 0));

  // 2 full-depth vertical oak slab end-panels
  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(panelT, legH, d - 0.04, 0.004, primary), sx * (w / 2 - insetX - panelT / 2), legH / 2, 0));
    // Visible black steel lift-top scissor hinge brackets under top
    g.add(place(box(0.018, 0.07, 0.14, darkMetal()), sx * (w / 2 - insetX - panelT - 0.012), h - topT - 0.06, 0));
  }

  // Full-length lower oak storage shelf
  g.add(place(roundedBox(w - insetX * 2 - panelT * 2 + 0.01, 0.032, d - 0.08, 0.004, primary), 0, h * 0.38, 0));

  return g;
}

// ---------------------------------------------------------------------------
// 12. JYSK LUNDEBORG Round Travertine 3-Pillar Side Table (Ø50×48 cm)
// Photo: Thick round travertine stone top supported by 3 thick cylindrical
// travertine pillar legs arranged in an equilateral triangle!
// ---------------------------------------------------------------------------
function jyskLundeborgSideTable(i: BuildInput): THREE.Group {
  const { w, h, primary } = i;
  const g = new THREE.Group();
  const r = w / 2;
  const topT = 0.048;
  const legH = h - topT;
  const pillarR = r * 0.27;
  const ringR = r * 0.56;

  // Thick round travertine slab top
  g.add(place(cylinder(r, r, topT, primary, 64), 0, h - topT / 2, 0));

  // 3 thick cylindrical travertine pillar legs arranged at 120° intervals
  for (let k = 0; k < 3; k++) {
    const ang = (k / 3) * Math.PI * 2 + Math.PI / 6;
    const px = Math.cos(ang) * ringR;
    const pz = Math.sin(ang) * ringR;
    g.add(place(cylinder(pillarR, pillarR, legH - 0.008, primary, 32), px, 0.008 + (legH - 0.008) / 2, pz));
    // Subtle dark floor glide ring
    g.add(place(cylinder(pillarR * 0.96, pillarR * 0.96, 0.008, darkMetal(), 24), px, 0.004, pz));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 13. JYSK JUNGEN Chunky Golden Oak Dining Table (160×90×75 cm)
// Photo: Bold Scandinavian oak dining table with 4 thick square flush
// corner block posts rising straight to the corners of the tabletop.
// ---------------------------------------------------------------------------
function jyskJungenDiningTable(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const topT = 0.046;
  const postW = 0.11;

  // Thick oak tabletop
  g.add(place(roundedBox(w, topT, d, 0.005, primary), 0, h - topT / 2, 0));
  // Recessed oak apron rails
  g.add(place(box(w - postW * 1.4, 0.085, d - postW * 1.4, primary), 0, h - topT - 0.042, 0));

  // 4 chunky flush corner square posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(roundedBox(postW, h - topT, postW, 0.005, primary), sx * (w / 2 - postW / 2 - 0.008), (h - topT) / 2, sz * (d / 2 - postW / 2 - 0.008)));
    }
  }

  return g;
}

// ---------------------------------------------------------------------------
// 14. JYSK LIMFJORDEN Natural Oak Platform Bed w/ Drawers (160×200 cm)
// Photo: Chunky solid-look natural oak frame with thick corner posts,
// horizontal-plank headboard & footboard, flush built-in under-bed storage
// drawers along the sides, white mattress, and deep navy blue duvet.
// ---------------------------------------------------------------------------
function jyskLimfjordenBed(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const frameH = 0.42;
  const headD = 0.065;
  const postW = 0.14;

  // Solid oak platform surround box (sits flush to the floor)
  g.add(place(roundedBox(w, frameH, d - headD, 0.008, primary), 0, frameH / 2, headD / 2));

  // Chunky footboard corner posts & recessed horizontal plank detail
  g.add(place(roundedBox(postW, frameH + 0.01, 0.08, 0.006, primary), -w / 2 + postW / 2, frameH / 2, d / 2 - 0.04));
  g.add(place(roundedBox(postW, frameH + 0.01, 0.08, 0.006, primary), w / 2 - postW / 2, frameH / 2, d / 2 - 0.04));
  g.add(place(box(w - postW * 2, 0.012, 0.015, darkMetal()), 0, frameH * 0.52, d / 2 + 0.002));

  // Flush side storage drawer seam grooves (2 drawers per side)
  for (const sx of [-1, 1]) {
    for (const dz of [-0.36, 0.36]) {
      g.add(place(box(0.008, 0.014, 0.58, darkMetal()), sx * (w / 2 + 0.002), frameH * 0.72, dz + 0.08));
      g.add(place(box(0.006, frameH * 0.62, 0.008, darkMetal()), sx * (w / 2 + 0.002), frameH * 0.45, dz + 0.08));
    }
  }

  // Plank oak headboard
  g.add(place(roundedBox(w, h, headD, 0.008, primary), 0, h / 2, -d / 2 + headD / 2));
  g.add(place(box(w - 0.04, 0.01, 0.01, darkMetal()), 0, h * 0.68, -d / 2 + headD + 0.002));

  // Crisp white mattress + deep navy blue duvet & pillows (matching the JYSK photo!)
  const mattressMat = materials.product('fabric', '#f5f4f0');
  const navyDuvet = materials.product('linen', '#223656');
  const mattressH = 0.24;
  const mattressY = frameH - 0.02 + mattressH / 2;
  const mattressTop = mattressY + mattressH / 2;
  g.add(place(roundedBox(w - 0.08, mattressH, d - headD - 0.1, 0.045, mattressMat, 4), 0, mattressY, headD / 2));

  const duvetD = (d - headD) * 0.74;
  g.add(place(roundedBox(w - 0.04, 0.085, duvetD, 0.042, navyDuvet, 4), 0, mattressTop + 0.03, d / 2 - duvetD / 2 - 0.05));
  for (const sx of [-1, 1]) {
    const pil = roundedBox((w - 0.2) / 2, 0.14, 0.42, 0.065, navyDuvet, 4);
    place(pil, sx * (w * 0.24), mattressTop + 0.08, -d / 2 + headD + 0.28);
    pil.rotation.x = -0.35;
    g.add(pil);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 15. TANDEM SOFT Upholstered Bed (160×200 cm)
// Photo: Crisp white upholstered bed with a tall headboard divided into
// 4 wide vertical padded panels, clean padded surround on short black feet,
// and charcoal grey modern bedding.
// ---------------------------------------------------------------------------
function tandemSoftBed(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const legH = 0.055;
  const frameH = 0.28;
  const headD = 0.11;

  // 4 short black corner feet
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(box(0.06, legH, 0.06, darkMetal()), sx * (w / 2 - 0.1), legH / 2, sz * (d / 2 - 0.12)));
    }
  }

  // Padded upholstered surround frame
  g.add(place(roundedBox(w, frameH, d - headD, 0.025, primary, 3), 0, legH + frameH / 2, headD / 2));

  // Tall headboard divided into 4 signature wide vertical padded panels
  const headH = h - legH;
  const panelCount = 4;
  const pw = (w + 0.04) / panelCount;
  for (let k = 0; k < panelCount; k++) {
    const px = -(w + 0.04) / 2 + pw * (k + 0.5);
    g.add(place(roundedBox(pw - 0.012, headH, headD, 0.032, primary, 4), px, legH + headH / 2, -d / 2 + headD / 2));
  }

  // White mattress + charcoal grey duvet & dark pillows (matching TANDEM photo)
  const mattressMat = materials.product('fabric', '#f4f2ee');
  const charcoalDuvet = materials.product('linen', '#3f4044');
  const pillowMat = materials.product('fabric', '#2d2e32');
  const mattressH = 0.24;
  const mattressY = legH + frameH - 0.04 + mattressH / 2;
  const mattressTop = mattressY + mattressH / 2;
  g.add(place(roundedBox(w - 0.08, mattressH, d - headD - 0.08, 0.04, mattressMat, 4), 0, mattressY, headD / 2));

  const duvetD = (d - headD) * 0.72;
  g.add(place(roundedBox(w - 0.04, 0.075, duvetD, 0.038, charcoalDuvet, 4), 0, mattressTop + 0.025, d / 2 - duvetD / 2 - 0.04));
  for (const sx of [-1, 1]) {
    const pil = roundedBox(0.54, 0.22, 0.18, 0.07, pillowMat, 4);
    place(pil, sx * (w * 0.23), mattressTop + 0.13, -d / 2 + headD + 0.22);
    pil.rotation.x = -0.22;
    g.add(pil);
  }

  return g;
}

// ---------------------------------------------------------------------------
// 16. JYSK KRONDAL Travertine TV Stand (147×42×55 cm)
// Photo: Travertine stone-effect rectangular cabinet with 2 smooth push-to-open
// side doors, open central media bay with 1 horizontal middle shelf and round
// cable grommet hole in the back, and 4 matching cylindrical legs!
// ---------------------------------------------------------------------------
function jyskKrondalTv(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const legH = 0.15;
  const bodyH = h - legH;
  const t = 0.022;
  const doorW = w * 0.34;
  const centerW = w - doorW * 2;

  // 4 cylindrical matching legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(cylinder(0.017, 0.015, legH, primary, 16), sx * (w / 2 - 0.14), legH / 2, sz * (d / 2 - 0.07)));
    }
  }

  // Top, bottom, sides, and back panel
  g.add(place(box(w, t, d, primary), 0, legH + bodyH - t / 2, 0));
  g.add(place(box(w, t, d, primary), 0, legH + t / 2, 0));
  for (const sx of [-1, 1]) {
    g.add(place(box(t, bodyH, d, primary), sx * (w / 2 - t / 2), legH + bodyH / 2, 0));
    g.add(place(box(t, bodyH - t * 2, d - 0.02, primary), sx * (centerW / 2), legH + bodyH / 2, -0.01));
  }
  g.add(place(box(w - t * 2, bodyH - t * 2, 0.016, primary), 0, legH + bodyH / 2, -d / 2 + 0.01));

  // Open center shelf + dark cable grommet hole on back panel
  g.add(place(box(centerW, t, d - 0.03, primary), 0, legH + bodyH * 0.5, -0.005));
  const grommet = cylinder(0.028, 0.028, 0.01, darkMetal(), 20);
  grommet.rotation.x = Math.PI / 2;
  g.add(place(grommet, -centerW * 0.16, legH + bodyH * 0.64, -d / 2 + 0.02));

  // 2 smooth handleless push-to-open side doors (left and right)
  for (const sx of [-1, 1]) {
    g.add(place(roundedBox(doorW - 0.008, bodyH - 0.01, 0.02, 0.003, primary), sx * (w / 2 - doorW / 2), legH + bodyH / 2, d / 2 - 0.006));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 17. Ambianța Living DUET TV Stand (120×42×46 cm)
// Photo: Modern 1.2m TV cabinet with 2 open upper media niches, 2 lower
// cabinet doors with vertical slim bar handles, and low corner plinth glides.
// ---------------------------------------------------------------------------
function ambiantaDuetTv(i: BuildInput): THREE.Group {
  const { w, d, h, primary, accent } = i;
  const g = new THREE.Group();
  const footH = 0.035;
  const bodyH = h - footH;
  const t = 0.022;
  const lowerH = bodyH * 0.58;

  // Low corner feet
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(place(box(0.06, footH, 0.06, darkMetal()), sx * (w / 2 - 0.05), footH / 2, sz * (d / 2 - 0.05)));
    }
  }

  // Outer carcass: top, bottom, sides, middle horizontal divider & center vertical divider
  g.add(place(box(w, t, d, primary), 0, footH + bodyH - t / 2, 0));
  g.add(place(box(w, t, d, primary), 0, footH + t / 2, 0));
  g.add(place(box(w - t * 2, t, d - 0.02, primary), 0, footH + lowerH, -0.01));
  g.add(place(box(t, bodyH - t * 2, d - 0.02, primary), 0, footH + bodyH / 2, -0.01));
  for (const sx of [-1, 1]) {
    g.add(place(box(t, bodyH, d, primary), sx * (w / 2 - t / 2), footH + bodyH / 2, 0));
  }
  g.add(place(box(w - t * 2, bodyH - t * 2, 0.014, primary), 0, footH + bodyH / 2, -d / 2 + 0.01));

  // 2 lower cabinet doors with centered vertical slim bar handles
  const doorW = (w - t * 2) / 2;
  for (const sx of [-1, 1]) {
    const dx = sx * (doorW / 2);
    g.add(place(roundedBox(doorW - 0.008, lowerH - t, 0.02, 0.003, accent), dx, footH + lowerH / 2, d / 2 - 0.006));
    g.add(place(box(0.012, lowerH * 0.66, 0.016, darkMetal()), dx, footH + lowerH / 2, d / 2 + 0.012));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 18. Ambianța TORINO Glass Display Wardrobe / Cabinet (120×42×210 cm)
// Photo: Crisp white outer cabinet surround with 2 full-height dark tinted
// glass doors framed in slim black aluminum with 3 horizontal panes per door
// and visible interior shelves inside!
// ---------------------------------------------------------------------------
function ambiantaTorinoCabinet(i: BuildInput): THREE.Group {
  const { w, d, h, primary } = i;
  const g = new THREE.Group();
  const t = 0.032;
  const plinthH = 0.05;
  const blackFrame = darkMetal();
  const glass = tintedGlass();

  // White architectural outer surround
  g.add(place(box(w, t, d, primary), 0, h - t / 2, 0));
  g.add(place(box(w, plinthH, d, primary), 0, plinthH / 2, 0));
  for (const sx of [-1, 1]) {
    g.add(place(box(t, h, d, primary), sx * (w / 2 - t / 2), h / 2, 0));
  }
  g.add(place(box(w - t * 2, h - plinthH - t, 0.018, primary), 0, plinthH + (h - plinthH - t) / 2, -d / 2 + 0.01));

  // Visible interior shelves behind the smoked glass
  const innerH = h - plinthH - t;
  const shelfCount = 4;
  for (let k = 1; k <= shelfCount; k++) {
    const sy = plinthH + (innerH * k) / (shelfCount + 1);
    g.add(place(box(w - t * 2 - 0.01, 0.02, d - 0.06, primary), 0, sy, -0.015));
  }

  // 2 smoked-glass doors with slim black aluminum frames & 2 horizontal mullions each
  const doorW = (w - t * 2 - 0.012) / 2;
  const doorH = innerH - 0.012;
  const doorY = plinthH + innerH / 2;
  const bar = 0.022;

  for (const sx of [-1, 1]) {
    const dx = sx * (doorW / 2 + 0.004);
    const doorZ = d / 2 - 0.012;
    // Tinted glass sheet
    g.add(place(makeMesh(new THREE.BoxGeometry(doorW - bar, doorH - bar, 0.008), glass, false), dx, doorY, doorZ));
    // Black aluminum perimeter frame
    g.add(place(box(doorW, bar, 0.022, blackFrame), dx, doorY + doorH / 2 - bar / 2, doorZ));
    g.add(place(box(doorW, bar, 0.022, blackFrame), dx, doorY - doorH / 2 + bar / 2, doorZ));
    g.add(place(box(bar, doorH, 0.022, blackFrame), dx - doorW / 2 + bar / 2, doorY, doorZ));
    g.add(place(box(bar, doorH, 0.022, blackFrame), dx + doorW / 2 - bar / 2, doorY, doorZ));
    // 2 horizontal black mullions dividing each door into 3 panes
    g.add(place(box(doorW - bar, 0.014, 0.02, blackFrame), dx, doorY + doorH * 0.16, doorZ));
    g.add(place(box(doorW - bar, 0.014, 0.02, blackFrame), dx, doorY - doorH * 0.16, doorZ));
  }

  return g;
}

// ---------------------------------------------------------------------------
// 19. JYSK ODON Geometric Cream & Black Rug (135×190 cm)
// Photo: Shaggy cream/ivory rug with bold asymmetric intersecting black lines!
// ---------------------------------------------------------------------------
function jyskOdonRug(i: BuildInput): THREE.Group {
  const { w, d, h, primaryHex, accentHex, product } = i;
  const g = new THREE.Group();
  const isPhotoDefault = primaryHex.toLowerCase() === (product.colors[0]?.hex.toLowerCase() ?? '#cec7b8');

  let rugMat: THREE.Material;
  if (isPhotoDefault) {
    rugMat = materials.custom('odon-rug-real-photo', () => {
      const loader = new THREE.TextureLoader();
      const tex = loader.load('./textures/real/md-jysk-odon-rug.jpg');
      tex.colorSpace = THREE.SRGBColorSpace;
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

  // Use BoxGeometry so top face has exact 0..1 UVs matching the 1:1 cropped rug photo!
  const body = makeMesh(new THREE.BoxGeometry(w, h, d), rugMat, false);
  body.receiveShadow = true;
  g.add(place(body, 0, h / 2, 0));
  return g;
}

// ---------------------------------------------------------------------------
// 20. JYSK KONGERSLEV Organic Asymmetric Pebble Wall Mirror (68×120 cm)
// Photo: Organic pebble/bean-shaped wall mirror with thin natural oak wood rim!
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

  // Thin natural oak outer pebble frame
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

  // Reflective pebble glass face
  const glassShape = makePebble(0.935);
  const glassGeo = new THREE.ShapeGeometry(glassShape, 36);
  const glassMesh = makeMesh(glassGeo, mirrorGlass(), false);
  glassMesh.position.z = Math.max(0.024, d) + 0.005;
  g.add(glassMesh);

  return g;
}

// ---------------------------------------------------------------------------
// 21. JYSK OBSTRUP Full-Length White Leaning Floor Mirror (68×152 cm)
// Photo: Tall slender white-framed full-length mirror leaning cleanly back!
// ---------------------------------------------------------------------------
function jyskObstrupMirror(i: BuildInput): THREE.Group {
  const { w, d, h, accent } = i;
  const g = new THREE.Group();
  const tilt = new THREE.Group();
  const rim = 0.028;
  const depth = Math.max(0.032, d);

  // Crisp narrow white outer frame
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

  // Natural 7-degree leaning posture
  tilt.rotation.x = -0.12;
  tilt.position.z = 0.06;
  g.add(tilt);
  return g;
}

// ---------------------------------------------------------------------------
// 22. JYSK KRISTOF Dome Lamp
// Photo: Modern mushroom/dome lamp with circular disc base, slim metal stem,
// hemispherical dome shade, and warm downward light glow!
// ---------------------------------------------------------------------------
function jyskKristofLamp(i: BuildInput): THREE.Group {
  const { w, h, primary, accent } = i;
  const g = new THREE.Group();
  const r = Math.min(0.22, w / 2);

  // Circular weighted disc base
  g.add(place(cylinder(r * 0.56, r * 0.6, 0.028, primary, 40), 0, 0.014, 0));
  // Slim vertical stem
  const stemH = h * 0.72;
  g.add(place(cylinder(0.01, 0.01, stemH, accent, 16), 0, stemH / 2 + 0.02, 0));

  // Hemispherical dome shade
  const domePts: Array<[number, number]> = [];
  const domeH = Math.min(0.24, h * 0.3);
  for (let k = 0; k <= 16; k++) {
    const t = (k / 16) * (Math.PI / 2);
    domePts.push([Math.sin(t) * r, Math.cos(t) * domeH]);
  }
  const domeMat = materials.custom(`${primary.name}|ds`, () => {
    const m = primary.clone();
    m.side = THREE.DoubleSide;
    return m;
  });
  const dome = lathe(domePts, domeMat, 48);
  g.add(place(dome, 0, h - domeH, 0));

  // Warm bulb inside dome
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

export const REAL_PRODUCT_BUILDERS: Record<string, Builder> = {
  'md-jysk-balka-sofa': jyskBalkaSofa,
  'md-jysk-ildved-sofa': jyskIldvedSofa,
  'md-jysk-harndrup-sofa': jyskHarndrupSofa,
  'md-tandem-milano-sectional': tandemMilanoSectional,
  'md-confort-milan-sectional': confortMilanSectional,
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
};
