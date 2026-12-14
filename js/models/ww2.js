// WW2-Propellerjäger: Spitfire Mk IX, Bf 109 G-6, P-51D Mustang, A6M2 Zero
import * as THREE from 'three';
import { PlaneKit, makeProfile, paint, cyl, box, lathe, tube, loft, mergeGeos } from './kit.js';
import { Simplex2, DEG, clamp, smoothstep } from '../util.js';
import { roundelRAF, finFlashRAF, balkenkreuz, starAndBar, hinomaru, textTex } from './textures.js';

const C = (h) => new THREE.Color(h);
const nz = new Simplex2(4242);
const blend = (v, a, b, w = 0.045) => C(a).lerp(C(b), smoothstep(-w, w, v));

// Rußfahnen hinter den Auspuffstutzen
function soot(base, p, z0, z1, y0) {
  const f = 0.6 * Math.exp(-Math.pow((p.y - y0) / 0.13, 2)) * smoothstep(z1, z0, p.z) * smoothstep(0.15, 0.3, Math.abs(p.x));
  return C(base).lerp(C(0x2a2622), clamp(f, 0, 0.75));
}

const sd1 = (x) => x;

function finDecals(k, s, u, sx, sz, tex, text = false) {
  k.decalWing('fin', 1, { s, u, sx, sz, upper: true, hint: new THREE.Vector3(-1, 0, 0), rotate: true }, tex);
  k.decalWing('fin', 1, { s, u, sx, sz, upper: false, hint: new THREE.Vector3(1, 0, 0), rotate: true, flipX: text }, tex);
}

function navLightsFromWing(k) {
  const w = k.wings.wing.res;
  const r = w[1].point(0.995, 0.45, 'c'), l = w[-1].point(0.995, 0.45, 'c');
  k.navLights(l.toArray(), r.toArray());
}

// ======================================================================= Spitfire Mk IX
export function buildSpitfire() {
  const k = new PlaneKit({ roughness: 0.7, metalness: 0.08, panel: 0.82 });
  const GREEN = 0x3c4a2f, GREY = 0x6b7174, MSG = 0x8d9497, SKY = 0xb3c19f, YEL = 0xe0b11c;
  const camo = (a, b) => blend(nz.noise(a * 0.42 + 3.1, b * 0.42) + 0.45 * nz.noise(a * 1.1, b * 1.1 + 7) - 0.05, GREY, GREEN);

  const prof = k.fuselage([
    { z: -3.6, w: 0.33, ht: 0.34, hb: 0.36, yc: 0.02, n: 2.1 },
    { z: -3.3, w: 0.38, ht: 0.4, hb: 0.47, yc: 0.02, n: 2.2 },
    { z: -2.6, w: 0.42, ht: 0.44, hb: 0.55, yc: 0.02, n: 2.3 },
    { z: -1.6, w: 0.46, ht: 0.47, hb: 0.6, yc: 0.03, n: 2.3 },
    { z: -0.7, w: 0.48, ht: 0.5, hb: 0.62, yc: 0.03, n: 2.3 },
    { z: 0.3, w: 0.47, ht: 0.52, hb: 0.6, yc: 0.03, n: 2.4 },
    { z: 1.2, w: 0.42, ht: 0.5, hb: 0.56, yc: 0.05, n: 2.4 },
    { z: 2.4, w: 0.32, ht: 0.42, hb: 0.46, yc: 0.09, n: 2.3 },
    { z: 3.6, w: 0.21, ht: 0.34, hb: 0.32, yc: 0.15, n: 2.2 },
    { z: 4.7, w: 0.11, ht: 0.25, hb: 0.17, yc: 0.22, n: 2.1 },
    { z: 5.35, w: 0.03, ht: 0.12, hb: 0.05, yc: 0.28, n: 2.0 },
  ], (p) => {
    if (p.z > 3.45 && p.z < 3.85) return SKY;
    const dem = -0.04 + 0.05 * Math.sin(p.z * 1.7);
    const base = C(camo(p.z, p.y * 1.4)).lerp(C(MSG), smoothstep(dem + 0.03, dem - 0.03, p.y));
    return soot(base, p, -1.95, 1.2, 0.13);
  });

  // Rumpfrücken hinter der Haube
  const spine = makeProfile([
    { z: 0.9, w: 0.3, ht: 0.33, hb: 0.01, yc: 0.52, n: 2.3 },
    { z: 1.7, w: 0.24, ht: 0.17, hb: 0.01, yc: 0.52, n: 2.3 },
    { z: 2.5, w: 0.1, ht: 0.01, hb: 0.01, yc: 0.52, n: 2.3 },
  ]);
  k.painted(loft(spine, { nLong: 16, nRad: 24, thetaStart: -Math.PI / 2, thetaEnd: Math.PI / 2 }), (p) => camo(p.z, p.y * 1.4));

  k.canopy([
    { z: -0.58, w: 0.3, ht: 0.02, hb: 0.01, yc: 0.53, n: 2.6 },
    { z: -0.18, w: 0.29, ht: 0.33, hb: 0.01, yc: 0.53, n: 2.6 },
    { z: 0.3, w: 0.32, ht: 0.37, hb: 0.01, yc: 0.53, n: 2.3 },
    { z: 0.86, w: 0.31, ht: 0.34, hb: 0.01, yc: 0.53, n: 2.3 },
    { z: 1.0, w: 0.3, ht: 0.32, hb: 0.01, yc: 0.53, n: 2.3 },
  ], [-0.57, -0.18, 0.86], { framePaint: () => GREEN });
  k.cockpit(-0.5, 0.7, 0.55, 0.3);
  k.pilot([0, 0.42, 0.28], 'ww2');

  // Tragflächen (elliptisch)
  const SR = 5.62;
  const chord = (s) => { const x = 0.4 + s * 5.22; return Math.max(0.12, 2.45 * Math.sqrt(Math.max(0, 1 - (x / SR) ** 2))); };
  const le = (s) => -0.62 - 0.3 * chord(s);
  const wdef = {
    x0: 0.4, span: 5.22, y0: -0.36, dihedral: 6 * DEG, chord, le, thick: (s) => 0.13 - 0.07 * s, camber: 0.02,
    twist: (s) => -2 * DEG * s, nSpan: 44, nChord: 20, tipCluster: 2.2,
    cuts: [{ s0: 0.556, s1: 0.92, frac: 0.74, name: 'aileron' }],
  };
  const wingPaint = (p, n) => {
    const ax = Math.abs(p.x);
    const s = clamp((ax - 0.4) / 5.22, 0, 1);
    const u = (p.z - le(s)) / chord(s);
    if (ax > 2.6 && ax < 5.3 && u < 0.06) return YEL;
    if (n.y < 0) return MSG;
    return camo(p.x, p.z);
  };
  const W = k.wingPair(wdef, wingPaint, { aileron: 'aileron' }, 'wing');

  // Höhenleitwerk
  const tR = 1.68;
  const tchord = (s) => { const x = 0.08 + s * 1.55; return Math.max(0.1, 1.15 * Math.sqrt(Math.max(0, 1 - (x / tR) ** 2))); };
  k.wingPair({
    x0: 0.08, span: 1.55, y0: 0.22, chord: tchord, le: (s) => 4.62 - 0.35 * tchord(s), thick: 0.1, nSpan: 20, nChord: 12, tipCluster: 2,
    cuts: [{ s0: 0.06, s1: 0.94, frac: 0.62, name: 'elevator' }],
  }, (p, n) => (n.y < 0 ? MSG : camo(p.x, p.z)), { elevator: 'elevator' }, 'stab');

  // Seitenleitwerk
  const fle = (s) => 4.02 + 0.8 * Math.pow(s, 1.7);
  const fte = (s) => 5.5 - 0.55 * Math.pow(s, 2.4);
  const fchord = (s) => Math.max(0.1, (fte(s) - fle(s)) * Math.sqrt(Math.max(0.02, 1 - Math.pow(s, 6))));
  k.fin({
    x0: 0.2, span: 1.5, chord: fchord, le: (s) => fle(s) + ((fte(s) - fle(s)) - fchord(s)) * 0.5, thick: 0.1, nSpan: 22, nChord: 12, tipCluster: 1.5,
    cuts: [{ s0: 0.04, s1: 0.97, frac: 0.6, name: 'rudder' }],
  }, (p) => camo(p.z, p.y));

  // Spinner + Propeller
  k.propeller({
    z: -3.85, y: 0.02, blades: 4, radius: 1.63, chordRoot: 0.15, chordMax: 0.12,
    spinner: [[0, -4.35], [0.09, -4.29], [0.18, -4.15], [0.25, -3.98], [0.3, -3.8], [0.33, -3.64], [0.335, -3.58]],
    spinnerColor: SKY, bladeColor: 0x141516, tipColor: YEL,
  });

  k.exhausts(prof, [-3.05, -2.83, -2.61, -2.39, -2.17, -1.95], 0.14);

  // Kühler unter den Flächen
  const rp = makeProfile([
    { z: -0.55, w: 0.16, ht: 0.03, hb: 0.04, yc: 0, n: 3.5 }, { z: -0.3, w: 0.2, ht: 0.03, hb: 0.24, yc: 0, n: 3.5 },
    { z: 0.8, w: 0.2, ht: 0.03, hb: 0.22, yc: 0, n: 3.5 }, { z: 1.25, w: 0.17, ht: 0.03, hb: 0.06, yc: 0, n: 3 },
  ]);
  for (const s of [1, -1]) {
    const yl = W[s].point(0.22, 0.4, false).y + 0.02;
    const g = loft(rp, { nLong: 20, nRad: 20, capStart: true, capEnd: true });
    g.translate(s * 1.55, yl, 0);
    k.painted(g, () => MSG);
    k.add(box(0.36, 0.2, 0.02, s * 1.55, yl - 0.13, -0.31), k.mats.black);
  }
  // Vergaser-Lufteinlass
  const ci = makeProfile([{ z: -2.3, w: 0.1, ht: 0.02, hb: 0.02, yc: -0.6, n: 3 }, { z: -2.1, w: 0.13, ht: 0.03, hb: 0.12, yc: -0.6, n: 3 }, { z: -1.2, w: 0.1, ht: 0.03, hb: 0.03, yc: -0.6, n: 3 }]);
  k.painted(loft(ci, { nLong: 12, nRad: 16, capStart: true }), () => MSG);

  // Bordwaffen: 2x 20 mm Hispano, 4x .303 Browning
  for (const s of [1, -1]) {
    const sx = (2.05 - 0.4) / 5.22;
    const p = W[s].point(sx, 0.03, 'c');
    k.guns.push({ pos: k.gunBarrel([p.x, p.y, p.z + 0.05], 0.6, 0.024, 0.055), kind: 'cannon20' });
    for (const x of [2.9, 3.25]) {
      const q = W[s].point((x - 0.4) / 5.22, 0.0, 'c');
      k.guns.push({ pos: [q.x * s / s, q.y, q.z - 0.02], kind: 'mg303' });
    }
  }
  // Antennenmast + Draht
  k.add(box(0.03, 0.46, 0.1, 0, 0.84, 2.05), k.mats.dark);
  k.add(tube([[0, 1.05, 2.06], [0, 1.4, 3.6], [0, 1.66, 4.75]], 0.004, 4), k.mats.dark);

  // Abzeichen
  k.decalFus(prof, 2.05, 0.08, 0.82, 0.82, roundelRAF('C1'));
  k.decalFus(prof, 1.05, 0.04, 0.8, 0.38, textTex('ZX', '#b9c4ab', { w: 256, h: 128, size: 112 }));
  k.decalFus(prof, 2.95, 0.1, 0.36, 0.36, textTex('K', '#b9c4ab', { w: 128, h: 128, size: 112 }));
  for (const s of [1, -1]) {
    k.decalWing('wing', s, { s: 0.62, u: 0.45, sx: 1.15, sz: 1.15, upper: true }, roundelRAF('B'));
    k.decalWing('wing', s, { s: 0.6, u: 0.45, sx: 0.9, sz: 0.9, upper: false }, roundelRAF('C'));
  }
  finDecals(k, 0.3, 0.22, 0.6, 0.5, finFlashRAF());
  navLightsFromWing(k);
  // Details: Flügelwurzel-Verkleidung, Rückspiegel, Staurohr, Kanonen-Beulen, IFF-Draht
  k.rootFillet(prof, -1.35, 1.15, -0.36, (p, n) => (n.y < 0 || p.y < -0.05 ? MSG : camo(p.z, p.y * 1.4)), 0.12);
  k.add(box(0.16, 0.035, 0.06, 0, 0.9, -0.28), k.mats.dark);
  k.rod([0, 0.86, -0.22], [0, 0.9, -0.28], 0.01, 0x222222);
  { const p = W[-1].point(0.72, 0.02, 'c'); k.rod([p.x, p.y - 0.05, p.z], [p.x, p.y - 0.05, p.z - 0.55], 0.012, 0x777777); }
  for (const sd of [1, -1]) {
    const q = W[sd].point((2.05 - 0.4) / 5.22, 0.22, true);
    const b = new THREE.SphereGeometry(1, 12, 8); b.scale(0.08, 0.04, 0.22); b.translate(q.x, q.y + 0.01, q.z);
    k.painted(b, () => (camo(q.x, q.z)));
  }
  k.add(tube([[0, -0.3, 2.6], [sd1(1.3), 0.18, 4.95]], 0.003, 4), k.mats.dark);
  k.add(tube([[0, -0.3, 2.6], [sd1(-1.3), 0.18, 4.95]], 0.003, 4), k.mats.dark);

  return k.finish({ engine: [0, 0.1, -2.4], tail: [0, 0.3, 5.0], hitR: 5.2, length: 9.5, span: 11.2, fusW: 0.6 });
}

// ======================================================================= Messerschmitt Bf 109 G-6
export function buildBf109() {
  const k = new PlaneKit({ roughness: 0.66, metalness: 0.1, panel: 0.78 });
  const C74 = 0x4a5056, C75 = 0x60636a, C76 = 0xa7b3bd, C04 = 0xdba60c, C02 = 0x7a7a66, C70 = 0x29302a;
  const lines = [[0.8, 0.6, 0.5], [-0.5, 0.86, -0.8], [0.95, -0.3, 1.6], [0.2, 0.98, 0.2], [-0.9, 0.4, 2.4], [0.6, -0.8, -1.9]];
  const splinter = (a, b) => (lines.reduce((acc, [x, y, d]) => acc + (a * x + b * y > d ? 1 : 0), 0) % 2 ? C74 : C75);
  const mottle = (p) => {
    const m = nz.noise(p.z * 2.2 + (p.x > 0 ? 10 : 0), p.y * 2.2) + 0.4 * nz.noise(p.z * 5, p.y * 5 + 3);
    const thr = 0.6 - p.y * 0.5;
    if (m < -thr - 0.15) return blend(m + thr + 0.25, C02, C76, 0.08);
    return blend(m - thr, C76, C75, 0.08);
  };

  const prof = k.fuselage([
    { z: -3.45, w: 0.3, ht: 0.3, hb: 0.36, yc: 0.0, n: 2.2 },
    { z: -3.1, w: 0.36, ht: 0.37, hb: 0.48, yc: 0.0, n: 2.3 },
    { z: -2.2, w: 0.4, ht: 0.42, hb: 0.56, yc: 0.0, n: 2.3 },
    { z: -1.2, w: 0.43, ht: 0.45, hb: 0.58, yc: 0.0, n: 2.4 },
    { z: -0.4, w: 0.43, ht: 0.46, hb: 0.58, yc: 0.0, n: 2.6 },
    { z: 0.6, w: 0.41, ht: 0.5, hb: 0.55, yc: 0.0, n: 2.6 },
    { z: 1.6, w: 0.34, ht: 0.44, hb: 0.48, yc: 0.04, n: 2.4 },
    { z: 2.8, w: 0.24, ht: 0.36, hb: 0.38, yc: 0.1, n: 2.2 },
    { z: 4.0, w: 0.13, ht: 0.27, hb: 0.25, yc: 0.17, n: 2.1 },
    { z: 4.85, w: 0.03, ht: 0.1, hb: 0.06, yc: 0.24, n: 2.0 },
  ], (p, n) => {
    if (p.z > 3.0 && p.z < 3.35) return C04;
    if (p.z < -1.4 && p.y < -0.22) return C04;
    let base;
    if (n.y > 0.6) base = splinter(p.x * 2, p.z);
    else if (n.y < -0.35 || p.y < -0.15) base = C76;
    else base = mottle(p);
    return soot(base, p, -1.9, 0.9, 0.08);
  });

  k.canopy([
    { z: -0.62, w: 0.29, ht: 0.02, hb: 0.01, yc: 0.45, n: 3.2 },
    { z: -0.25, w: 0.28, ht: 0.31, hb: 0.01, yc: 0.45, n: 3.4 },
    { z: 0.3, w: 0.28, ht: 0.33, hb: 0.01, yc: 0.45, n: 3.6 },
    { z: 0.78, w: 0.27, ht: 0.31, hb: 0.01, yc: 0.45, n: 3.4 },
    { z: 1.15, w: 0.24, ht: 0.18, hb: 0.01, yc: 0.45, n: 3.0 },
    { z: 1.3, w: 0.22, ht: 0.04, hb: 0.01, yc: 0.45, n: 3.0 },
  ], [-0.61, -0.25, 0.27, 0.78, 1.15], { frameR: 0.028, rails: [-Math.PI / 2 + 0.02, Math.PI / 2 - 0.02, -0.78, 0.78], framePaint: () => C74 });
  k.cockpit(-0.55, 0.8, 0.46, 0.28);
  k.pilot([0, 0.32, 0.32], 'ww2');
  // Panzerglas-Kopfschutz
  k.add(box(0.3, 0.22, 0.03, 0, 0.66, 0.66), k.mats.dark);

  // Flügel
  const cU = (s) => 2.05 - 0.95 * s;
  const tipR = (s) => (s < 0.86 ? 1 : Math.sqrt(Math.max(0.03, 1 - ((s - 0.86) / 0.14) ** 2)));
  const chord = (s) => Math.max(0.12, cU(s) * tipR(s));
  const le = (s) => -1.12 + 0.3 * (2.05 - cU(s)) + 0.5 * (cU(s) - chord(s));
  const W = k.wingPair({
    x0: 0.36, span: 4.6, y0: -0.44, dihedral: 6.5 * DEG, chord, le, thick: (s) => 0.14 - 0.05 * s, camber: 0.02,
    twist: (s) => -1.5 * DEG * s, nSpan: 40, nChord: 20, tipCluster: 1.6,
    cuts: [{ s0: 0.53, s1: 0.9, frac: 0.74, name: 'aileron' }],
  }, (p, n) => {
    const s = (Math.abs(p.x) - 0.36) / 4.6;
    if (n.y < 0) return s > 0.84 ? C04 : C76;
    return splinter(p.x, p.z);
  }, {}, 'wing');

  // Leitwerk
  const tch = (s) => (1.0 - 0.38 * s) * (s < 0.8 ? 1 : Math.sqrt(Math.max(0.04, 1 - ((s - 0.8) / 0.2) ** 2)));
  k.wingPair({
    x0: 0.05, span: 1.5, y0: 0.34, chord: tch, le: (s) => 4.05 + 0.18 * s + 0.5 * ((1.0 - 0.38 * s) - tch(s)), thick: 0.1, nSpan: 18, nChord: 12,
    cuts: [{ s0: 0.07, s1: 0.95, frac: 0.62, name: 'elevator' }],
  }, (p, n) => (n.y < 0 ? C76 : splinter(p.x * 2, p.z)), {}, 'stab');
  for (const s of [1, -1]) k.add(tube([[s * 0.68, 0.33, 4.32], [s * 0.13, 0.02, 4.12]], 0.012, 5), k.mats.dark);
  const fle = (s) => 3.85 + 0.55 * Math.pow(s, 1.6), fte = (s) => 4.98 - 0.12 * s;
  const fch = (s) => Math.max(0.1, (fte(s) - fle(s)) * Math.sqrt(Math.max(0.02, 1 - Math.pow(s, 6))));
  k.fin({
    x0: 0.25, span: 1.22, chord: fch, le: (s) => fle(s) + ((fte(s) - fle(s)) - fch(s)) * 0.5, thick: 0.1, nSpan: 20, nChord: 12,
    cuts: [{ s0: 0.03, s1: 0.96, frac: 0.6, name: 'rudder' }],
  }, (p) => mottle(p));

  k.propeller({
    z: -3.7, y: 0.0, blades: 3, radius: 1.5, chordRoot: 0.17, chordMax: 0.1,
    spinner: [[0, -4.15], [0.08, -4.1], [0.16, -3.98], [0.22, -3.82], [0.27, -3.64], [0.3, -3.5], [0.305, -3.44]],
    spinnerPaint: (p) => {
      const a = Math.atan2(p.y, p.x) / (Math.PI * 2);
      const t = (p.z + 0.45) / 0.71;
      const f = (((a + t * 0.85) % 1) + 1) % 1;
      return f < 0.16 && t > 0.03 ? 0xeeeeea : C70;
    },
    bladeColor: C70, tipColor: C70,
  });
  k.exhausts(prof, [-2.9, -2.73, -2.53, -2.36, -2.16, -1.99], 0.08, { r: 0.04 });

  // Ölkühler unter der Nase, Ladeluft-Einlass links, Beulen (MG 131)
  const oc = makeProfile([
    { z: -2.75, w: 0.16, ht: 0.02, hb: 0.02, yc: -0.53, n: 3 }, { z: -2.6, w: 0.2, ht: 0.02, hb: 0.16, yc: -0.53, n: 3.5 },
    { z: -1.95, w: 0.2, ht: 0.02, hb: 0.15, yc: -0.53, n: 3.5 }, { z: -1.75, w: 0.16, ht: 0.02, hb: 0.03, yc: -0.53, n: 3 },
  ]);
  k.painted(loft(oc, { nLong: 14, nRad: 18, capStart: true }), () => C04);
  k.add(box(0.36, 0.13, 0.02, 0, -0.62, -2.61), k.mats.black);
  const sc = cyl(0.07, 0.08, 0.45, 14); sc.translate(-0.44, -0.02, -2.0);
  k.painted(sc, () => C76);
  const scf = new THREE.Mesh(new THREE.CircleGeometry(0.065, 14), k.mats.black);
  scf.position.set(-0.44, -0.02, -2.23); scf.rotation.y = Math.PI; k.root.add(scf);
  for (const s of [1, -1]) {
    const b = new THREE.SphereGeometry(1, 16, 10); b.scale(0.09, 0.07, 0.32); b.translate(s * 0.2, 0.4, -1.25);
    k.painted(b, () => C74);
    k.add(box(0.05, 0.04, 0.7, s * 0.12, 0.36, -2.95), k.mats.black);
  }
  // Kühler unter den Flächen
  const rp = makeProfile([
    { z: -0.35, w: 0.22, ht: 0.03, hb: 0.03, yc: 0, n: 3.5 }, { z: -0.15, w: 0.26, ht: 0.03, hb: 0.15, yc: 0, n: 3.5 },
    { z: 0.6, w: 0.26, ht: 0.03, hb: 0.15, yc: 0, n: 3.5 }, { z: 0.85, w: 0.24, ht: 0.03, hb: 0.03, yc: 0, n: 3 },
  ]);
  for (const s of [1, -1]) {
    const yl = W[s].point(0.215, 0.4, false).y + 0.02;
    const g = loft(rp, { nLong: 16, nRad: 18, capStart: true, capEnd: true });
    g.translate(s * 1.35, yl, 0);
    k.painted(g, () => C76);
  }
  // Waffen: MG 151/20 durch die Nabe, 2x MG 131
  k.guns.push({ pos: [0, 0, -4.2], kind: 'cannon20' });
  k.guns.push({ pos: [0.12, 0.36, -3.32], kind: 'hmg13' }, { pos: [-0.12, 0.36, -3.32], kind: 'hmg13' });
  // Antennenmast
  k.add(box(0.025, 0.34, 0.08, 0, 0.66, 1.55), k.mats.dark);
  k.add(tube([[0, 0.82, 1.56], [0, 1.1, 3.0], [0, 1.4, 4.45]], 0.004, 4), k.mats.dark);

  k.decalFus(prof, 2.35, 0.06, 0.72, 0.72, balkenkreuz(false));
  k.decalFus(prof, 1.4, 0.03, 0.46, 0.46, textTex('7', '#e2b400', { w: 128, h: 128, size: 118, outline: '#111', outlineW: 12 }));
  for (const s of [1, -1]) {
    k.decalWing('wing', s, { s: 0.68, u: 0.42, sx: 0.95, sz: 0.95, upper: true }, balkenkreuz(true));
    k.decalWing('wing', s, { s: 0.66, u: 0.42, sx: 0.95, sz: 0.95, upper: false }, balkenkreuz(false));
  }
  finDecals(k, 0.2, 0.18, 0.12, 0.5, textTex('15382', '#111', { w: 512, h: 128, size: 96 }), true);
  navLightsFromWing(k);
  k.rootFillet(prof, -1.15, 0.95, -0.44, (p, n) => (n.y < 0 || p.y < -0.15 ? C76 : mottle(p)), 0.1);
  // Spornrad, Staurohr, Vorflügel-Fugen
  const tw = new THREE.TorusGeometry(0.11, 0.045, 8, 14); tw.rotateY(Math.PI / 2); tw.translate(0, -0.32, 4.25);
  k.add(tw, k.mats.black);
  k.rod([0, -0.05, 4.1], [0, -0.28, 4.25], 0.025, 0x4a5056);
  { const p = W[-1].point(0.85, 0.02, 'c'); k.rod([p.x, p.y - 0.04, p.z], [p.x, p.y - 0.04, p.z - 0.45], 0.012, 0x777777); }
  for (const sd of [1, -1]) {
    const a = W[sd].point(0.45, 0.16, true), b = W[sd].point(0.88, 0.16, true);
    k.add(tube([[a.x, a.y + 0.004, a.z], [b.x, b.y + 0.004, b.z]], 0.006, 4), k.mats.black);
  }
  return k.finish({ engine: [0, 0.1, -2.3], tail: [0, 0.3, 4.4], hitR: 4.9, length: 9.0, span: 9.9, fusW: 0.58 });
}

// ======================================================================= P-51D Mustang
export function buildP51() {
  const k = new PlaneKit({ roughness: 0.3, metalness: 0.78, panel: 0.75, panelStrength: 0.28, env: 1.1 });
  const NM = 0xc6cacc, OD = 0x4a4a36, BLUE = 0x2a55b0, WH = 0xeeeeea, BK = 0x151515;
  const stripes = (v, v0) => (Math.floor((v - v0) / 0.24) % 2 === 0 ? WH : BK);

  const pKeys = [
    { z: -3.65, w: 0.34, ht: 0.35, hb: 0.4, yc: 0.05, n: 2.2 },
    { z: -3.2, w: 0.4, ht: 0.42, hb: 0.52, yc: 0.05, n: 2.3 },
    { z: -2.2, w: 0.44, ht: 0.46, hb: 0.6, yc: 0.05, n: 2.4 },
    { z: -1.0, w: 0.46, ht: 0.5, hb: 0.65, yc: 0.05, n: 2.5 },
    { z: 0.0, w: 0.46, ht: 0.5, hb: 0.7, yc: 0.05, n: 2.6 },
    { z: 1.2, w: 0.42, ht: 0.45, hb: 0.66, yc: 0.06, n: 2.5 },
    { z: 2.4, w: 0.33, ht: 0.37, hb: 0.52, yc: 0.1, n: 2.4 },
    { z: 3.6, w: 0.22, ht: 0.3, hb: 0.36, yc: 0.16, n: 2.2 },
    { z: 4.7, w: 0.11, ht: 0.22, hb: 0.2, yc: 0.22, n: 2.1 },
    { z: 5.45, w: 0.03, ht: 0.09, hb: 0.06, yc: 0.27, n: 2.0 },
  ];
  const pp = makeProfile(pKeys);
  const prof = k.fuselage(pKeys, (p) => {
    if (p.z < -2.75 + 0.15 * Math.sin(p.y * 9)) return BLUE;
    if (p.z < -0.6 && p.y > 0.32 && Math.abs(p.x) < 0.3) return OD;
    if (p.z > 2.15 && p.z < 3.35 && p.y < pp(p.z).yc - 0.05) return stripes(p.z, 2.15);
    return soot(NM, p, -2.0, 0.6, 0.12);
  });

  k.canopy([
    { z: -0.6, w: 0.3, ht: 0.02, hb: 0.01, yc: 0.53, n: 2.8 },
    { z: -0.2, w: 0.3, ht: 0.32, hb: 0.01, yc: 0.53, n: 2.8 },
    { z: 0.3, w: 0.34, ht: 0.42, hb: 0.01, yc: 0.53, n: 2.1 },
    { z: 0.9, w: 0.33, ht: 0.4, hb: 0.01, yc: 0.53, n: 2.1 },
    { z: 1.5, w: 0.24, ht: 0.22, hb: 0.01, yc: 0.53, n: 2.1 },
    { z: 1.95, w: 0.08, ht: 0.02, hb: 0.01, yc: 0.53, n: 2.1 },
  ], [-0.59, -0.2], { framePaint: () => NM });
  k.cockpit(-0.55, 0.9, 0.55, 0.3);
  k.pilot([0, 0.42, 0.42], 'ww2');
  k.add(box(0.36, 0.3, 0.04, 0, 0.72, 0.85), k.mats.dark);

  // Laminarflügel
  const cU = (s) => 2.65 - 1.45 * s;
  const tipR = (s) => (s < 0.93 ? 1 : Math.sqrt(Math.max(0.05, 1 - ((s - 0.93) / 0.07) ** 2)));
  const chord = (s) => Math.max(0.15, cU(s) * tipR(s));
  const le = (s) => -1.3 + 0.48 * s + 0.5 * (cU(s) - chord(s));
  const W = k.wingPair({
    x0: 0.42, span: 5.22, y0: -0.5, dihedral: 5 * DEG, chord, le, thick: (s) => 0.15 - 0.04 * s, camber: 0.018,
    twist: (s) => -1.5 * DEG * s, nSpan: 56, nChord: 20, tipCluster: 1.4,
    cuts: [{ s0: 0.55, s1: 0.93, frac: 0.75, name: 'aileron' }],
  }, (p, n) => {
    const ax = Math.abs(p.x);
    if (n.y < 0 && ax > 1.9 && ax < 3.1) return stripes(ax, 1.9);
    return NM;
  }, {}, 'wing');

  // Bauchkühler
  const scoop = makeProfile([
    { z: 0.35, w: 0.24, ht: 0.06, hb: 0.03, yc: -0.62, n: 3 }, { z: 0.75, w: 0.3, ht: 0.08, hb: 0.3, yc: -0.62, n: 3.2 },
    { z: 2.0, w: 0.3, ht: 0.08, hb: 0.3, yc: -0.55, n: 3.0 }, { z: 2.9, w: 0.24, ht: 0.06, hb: 0.12, yc: -0.45, n: 2.6 },
    { z: 3.2, w: 0.16, ht: 0.04, hb: 0.02, yc: -0.4, n: 2.4 },
  ]);
  k.painted(loft(scoop, { nLong: 30, nRad: 24, capStart: true, capEnd: true }), (p) => (p.z > 2.15 && p.z < 3.35 ? stripes(p.z, 2.15) : NM));
  k.add(box(0.5, 0.25, 0.02, 0, -0.78, 0.77), k.mats.black);

  // Leitwerk
  const tcu = (s) => 1.3 - 0.6 * s;
  const tch = (s) => tcu(s) * (s < 0.88 ? 1 : Math.sqrt(Math.max(0.05, 1 - ((s - 0.88) / 0.12) ** 2)));
  k.wingPair({
    x0: 0.1, span: 1.95, y0: 0.15, chord: tch, le: (s) => 4.4 + 0.35 * s + 0.5 * (tcu(s) - tch(s)), thick: 0.1, nSpan: 22, nChord: 12,
    cuts: [{ s0: 0.06, s1: 0.95, frac: 0.64, name: 'elevator' }],
  }, () => NM, {}, 'stab');
  const fle = (s) => 3.5 + 1.0 * Math.pow(s, 0.45), fte = (s) => 5.55 - 0.18 * s;
  const fch = (s) => Math.max(0.1, (fte(s) - fle(s)) * Math.sqrt(Math.max(0.02, 1 - Math.pow(s, 5))));
  k.fin({
    x0: 0.22, span: 1.45, chord: fch, le: (s) => fle(s) + ((fte(s) - fle(s)) - fch(s)) * 0.5, thick: 0.1, nSpan: 22, nChord: 12,
    cuts: [{ s0: 0.04, s1: 0.96, frac: 0.6, name: 'rudder' }],
  }, () => NM);

  k.propeller({
    z: -3.85, y: 0.05, blades: 4, radius: 1.7, chordRoot: 0.2, chordMax: 0.12,
    spinner: [[0, -4.35], [0.1, -4.28], [0.2, -4.14], [0.28, -3.96], [0.33, -3.8], [0.36, -3.66], [0.365, -3.6]],
    spinnerColor: BLUE, bladeColor: 0x121314, tipColor: 0xe6be1e,
  });
  k.exhausts(prof, [-3.1, -2.88, -2.66, -2.44, -2.22, -2.0], 0.12, { r: 0.05, len: 0.18 });

  // 6x .50 cal M2
  for (const s of [1, -1]) {
    for (const x of [2.35, 2.58, 2.81]) {
      const p = W[s].point((x - 0.42) / 5.22, 0.02, 'c');
      k.guns.push({ pos: k.gunBarrel([p.x, p.y - 0.02, p.z + 0.04], 0.16, 0.018), kind: 'hmg50' });
    }
  }
  k.add(box(0.02, 0.3, 0.08, 0, 0.7, 2.4), k.mats.dark);

  k.decalFus(prof, 1.72, 0.12, 1.25, 0.62, starAndBar());
  k.decalFus(prof, 0.55, 0.05, 0.62, 0.36, textTex('B7', '#141414', { w: 256, h: 128, size: 110 }));
  k.decalFus(prof, 2.85, 0.14, 0.3, 0.3, textTex('H', '#141414', { w: 128, h: 128, size: 110 }));
  k.decalWing('wing', -1, { s: 0.72, u: 0.45, sx: 1.5, sz: 0.75, upper: true }, starAndBar());
  k.decalWing('wing', 1, { s: 0.72, u: 0.45, sx: 1.5, sz: 0.75, upper: false }, starAndBar());
  finDecals(k, 0.45, 0.25, 0.14, 0.62, textTex('414237', '#141414', { w: 512, h: 128, size: 96 }), true);
  navLightsFromWing(k);
  k.rootFillet(prof, -1.3, 1.4, -0.5, (p, n) => (n.y < 0 && p.z > 2.15 ? stripes(p.z, 2.15) : NM), 0.12);
  // Landescheinwerfer, Staurohr, Antenne, Hülsenauswurf-Schlitze
  { const p = W[-1].point(0.22, 0.01, 'c'); const l = new THREE.SphereGeometry(0.09, 12, 8); l.scale(1, 0.6, 0.4); l.translate(p.x, p.y - 0.04, p.z + 0.02); k.add(l, k.mats.glass); }
  { const p = W[1].point(0.95, 0.03, 'c'); k.rod([p.x, p.y - 0.02, p.z], [p.x, p.y - 0.02, p.z - 0.5], 0.012, 0x888888); }
  for (const sd of [1, -1]) for (const x of [2.35, 2.58, 2.81]) {
    const p = W[sd].point((x - 0.42) / 5.22, 0.35, false);
    k.add(box(0.05, 0.01, 0.16, p.x, p.y - 0.004, p.z), k.mats.black);
  }
  return k.finish({ engine: [0, 0.1, -2.5], tail: [0, 0.3, 5.0], hitR: 5.3, length: 9.8, span: 11.3, fusW: 0.6 });
}

// ======================================================================= A6M2 Zero
export function buildZero() {
  const k = new PlaneKit({ roughness: 0.48, metalness: 0.12, panel: 0.8 });
  const AME = 0xb6b394, COWL = 0x1c1f25;

  const prof = k.fuselage([
    { z: -3.65, w: 0.6, ht: 0.6, hb: 0.6, yc: 0.0, n: 2.0 },
    { z: -3.0, w: 0.62, ht: 0.62, hb: 0.62, yc: 0.0, n: 2.0 },
    { z: -2.4, w: 0.6, ht: 0.6, hb: 0.62, yc: 0.0, n: 2.0 },
    { z: -1.6, w: 0.55, ht: 0.55, hb: 0.62, yc: 0.0, n: 2.1 },
    { z: -0.5, w: 0.52, ht: 0.52, hb: 0.62, yc: 0.0, n: 2.2 },
    { z: 0.6, w: 0.48, ht: 0.5, hb: 0.58, yc: 0.02, n: 2.3 },
    { z: 1.8, w: 0.38, ht: 0.44, hb: 0.48, yc: 0.06, n: 2.3 },
    { z: 3.0, w: 0.26, ht: 0.34, hb: 0.34, yc: 0.12, n: 2.2 },
    { z: 4.2, w: 0.14, ht: 0.24, hb: 0.2, yc: 0.2, n: 2.1 },
    { z: 5.0, w: 0.04, ht: 0.1, hb: 0.06, yc: 0.26, n: 2.0 },
  ], (p) => (p.z < -2.35 ? COWL : soot(AME, p, -2.2, -0.6, -0.3)), { capStart: false });

  // Motorhauben-Lippe und Sternmotor
  const lip = lathe([[0.46, -3.52], [0.5, -3.66], [0.57, -3.7], [0.61, -3.64]], 40);
  k.painted(lip, () => COWL);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.48, 32), k.mats.black);
  face.position.z = -3.4; face.rotation.y = Math.PI; k.root.add(face);
  const cyls = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const g = new THREE.CylinderGeometry(0.075, 0.085, 0.24, 10);
    g.translate(0, 0.31, 0); g.rotateZ(a); g.translate(0, 0, -3.48);
    cyls.push(g);
    for (let f = 0; f < 4; f++) { // Kühlrippen
      const r = new THREE.TorusGeometry(0.088, 0.008, 4, 12); r.rotateX(Math.PI / 2);
      r.translate(0, 0.24 + f * 0.04, 0); r.rotateZ(a); r.translate(0, 0, -3.48); cyls.push(r);
    }
  }
  const cg = mergeGeos(cyls); paint(cg, () => 0x4a4a4c);
  k.add(cg, k.mats.vcolShiny);
  const hub = lathe([[0.0, -3.62], [0.12, -3.6], [0.18, -3.5], [0.19, -3.42]], 24);
  paint(hub, () => 0x55575a); k.add(hub, k.mats.vcolShiny);

  k.canopy([
    { z: -0.75, w: 0.3, ht: 0.02, hb: 0.01, yc: 0.5, n: 2.8 },
    { z: -0.35, w: 0.3, ht: 0.34, hb: 0.01, yc: 0.5, n: 2.6 },
    { z: 0.4, w: 0.32, ht: 0.4, hb: 0.01, yc: 0.5, n: 2.3 },
    { z: 1.1, w: 0.3, ht: 0.36, hb: 0.01, yc: 0.5, n: 2.3 },
    { z: 1.8, w: 0.22, ht: 0.18, hb: 0.01, yc: 0.5, n: 2.3 },
    { z: 2.3, w: 0.12, ht: 0.02, hb: 0.01, yc: 0.5, n: 2.3 },
  ], [-0.74, -0.35, 0.05, 0.4, 0.75, 1.1, 1.45, 1.8], { rails: [-Math.PI / 2 + 0.02, Math.PI / 2 - 0.02, -0.9, 0.9], frameR: 0.02, framePaint: () => AME });
  k.cockpit(-0.7, 0.8, 0.52, 0.3);
  k.pilot([0, 0.38, 0.3], 'ww2');

  const cU = (s) => 2.55 - 1.35 * s;
  const tipR = (s) => (s < 0.78 ? 1 : Math.sqrt(Math.max(0.04, 1 - ((s - 0.78) / 0.22) ** 2)));
  const chord = (s) => Math.max(0.12, cU(s) * tipR(s));
  const le = (s) => -1.25 + 0.32 * s + 0.55 * (cU(s) - chord(s));
  const W = k.wingPair({
    x0: 0.45, span: 5.55, y0: -0.48, dihedral: 6.5 * DEG, chord, le, thick: (s) => 0.15 - 0.06 * s, camber: 0.022,
    twist: (s) => -2.5 * DEG * s, nSpan: 46, nChord: 20, tipCluster: 1.8,
    cuts: [{ s0: 0.55, s1: 0.9, frac: 0.74, name: 'aileron' }],
  }, () => AME, {}, 'wing');

  const tcu = (s) => 1.15 - 0.45 * s;
  const tch = (s) => tcu(s) * (s < 0.75 ? 1 : Math.sqrt(Math.max(0.05, 1 - ((s - 0.75) / 0.25) ** 2)));
  k.wingPair({
    x0: 0.08, span: 2.05, y0: 0.2, chord: tch, le: (s) => 4.05 + 0.3 * s + 0.55 * (tcu(s) - tch(s)), thick: 0.1, nSpan: 22, nChord: 12,
    cuts: [{ s0: 0.06, s1: 0.94, frac: 0.62, name: 'elevator' }],
  }, () => AME, {}, 'stab');
  const fle = (s) => 3.75 + 0.75 * Math.pow(s, 1.2), fte = (s) => 5.05 - 0.25 * s * s;
  const fch = (s) => Math.max(0.1, (fte(s) - fle(s)) * Math.sqrt(Math.max(0.02, 1 - Math.pow(s, 5))));
  k.fin({
    x0: 0.22, span: 1.35, chord: fch, le: (s) => fle(s) + ((fte(s) - fle(s)) - fch(s)) * 0.5, thick: 0.1, nSpan: 20, nChord: 12,
    cuts: [{ s0: 0.03, s1: 0.96, frac: 0.6, name: 'rudder' }],
  }, () => AME);

  k.propeller({
    z: -3.78, y: 0, blades: 3, radius: 1.45, chordRoot: 0.17, chordMax: 0.08,
    spinner: [[0, -4.1], [0.05, -4.06], [0.11, -3.96], [0.16, -3.84], [0.19, -3.74], [0.2, -3.66]],
    spinnerColor: AME, bladeColor: 0x6b5a45, tipColor: 0xb02020, tipBand: 0.1,
  });

  // Abwurftank
  const tank = lathe([[0, -1.0], [0.15, -0.85], [0.26, -0.5], [0.3, 0], [0.26, 0.6], [0.15, 1.05], [0, 1.3]], 24);
  tank.translate(0, -0.95, 0.1);
  k.painted(tank, () => AME);
  k.add(box(0.06, 0.1, 0.8, 0, -0.66, 0.1), k.mats.dark);

  // Auspuff
  k.exhausts(prof, [-2.3, -2.12], -0.32, { r: 0.05, len: 0.2 });

  // 2x 20 mm Typ 99, 2x 7,7 mm Typ 97
  for (const s of [1, -1]) {
    const p = W[s].point((2.35 - 0.45) / 5.55, 0.03, 'c');
    k.guns.push({ pos: k.gunBarrel([p.x, p.y, p.z + 0.05], 0.55, 0.02, 0.045), kind: 'cannon20j' });
    k.add(box(0.05, 0.04, 0.85, s * 0.14, 0.55, -2.88), k.mats.black);
    k.guns.push({ pos: [s * 0.14, 0.56, -2.45], kind: 'mg77' });
  }

  k.decalFus(prof, 2.25, 0.07, 0.78, 0.78, hinomaru(true));
  for (const s of [1, -1]) {
    k.decalWing('wing', s, { s: 0.72, u: 0.42, sx: 1.3, sz: 1.3, upper: true }, hinomaru(false));
    k.decalWing('wing', s, { s: 0.72, u: 0.42, sx: 1.3, sz: 1.3, upper: false }, hinomaru(false));
  }
  finDecals(k, 0.42, 0.42, 0.3, 0.85, textTex('AI-102', '#b02020', { w: 512, h: 160, size: 110 }), true);
  navLightsFromWing(k);
  k.rootFillet(prof, -1.25, 1.35, -0.48, () => AME, 0.13);
  // Funkmast mit Antennendraht, Staurohr, Zylinderköpfe hinter der Haube
  k.add(box(0.025, 0.5, 0.07, 0, 0.95, 2.25), k.mats.dark);
  k.add(tube([[0, 1.18, 2.27], [0, 1.25, 3.6], [0, 1.42, 4.6]], 0.004, 4), k.mats.dark);
  { const p = W[-1].point(0.8, 0.02, 'c'); k.rod([p.x, p.y - 0.03, p.z], [p.x, p.y - 0.03, p.z - 0.7], 0.012, 0x777777); }
  return k.finish({ engine: [0, 0.0, -2.8], tail: [0, 0.3, 4.6], hitR: 5.0, length: 9.1, span: 12.0, fusW: 0.62 });
}
