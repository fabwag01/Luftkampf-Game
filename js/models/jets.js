// Moderne Kampfjets (eigene, fiktive Entwürfe): Falke, Habicht, Adler
import * as THREE from 'three';
import { PlaneKit, makeProfile, paint, cyl, box, lathe, loft, tube } from './kit.js';
import { Simplex2, DEG, clamp, smoothstep } from '../util.js';
import { teamRoundel, textTex } from './textures.js';

const nz = new Simplex2(777);
const TEAMC = { blue: 0x2d5fa8, red: 0xa83232 };

function lofted(k, keys, fn, o = {}) {
  const g = loft(makeProfile(keys), { nLong: o.nLong ?? 40, nRad: o.nRad ?? 32, capStart: o.capStart, capEnd: o.capEnd, thetaStart: o.t0, thetaEnd: o.t1 });
  if (o.x) g.translate(o.x, 0, 0);
  return k.painted(g, fn);
}

function intakePaint(zFront, base) {
  return (p, n) => (n.z < -0.9 && p.z < zFront + 0.03 ? 0x050607 : (typeof base === 'function' ? base(p, n) : base));
}

function strake(k, def, fn, angle, offset) {
  const m = new THREE.Matrix4().makeRotationZ(angle);
  m.premultiply(new THREE.Matrix4().makeTranslation(...offset));
  k.wingPair({ ...def, single: true, matrix: m }, fn, {}, 'strake' + Math.random());
}

function tipMissile(k, W, s) {
  const p = W[s].point(1, 0.5, 'c');
  k.hardpoint([p.x + s * 0.1, p.y + 0.09, p.z], 'ir', 0.0, true);
}
function pylon(k, W, s, sp, kind) {
  const p = W[s].point(sp, 0.45, false);
  k.hardpoint([p.x, p.y, p.z], kind, kind === 'rdr' ? 0.22 : 0.18);
}

function teamDecals(k, team, wingKey, fusProf, z, y, size) {
  const tex = teamRoundel(team);
  k.decalWing(wingKey, -1, { s: 0.6, u: 0.5, sx: size, sz: size, upper: true }, tex);
  k.decalWing(wingKey, 1, { s: 0.6, u: 0.5, sx: size, sz: size, upper: false }, tex);
  if (fusProf) k.decalFus(fusProf, z, y, size * 0.7, size * 0.7, tex);
}

// Staurohr, Anstellwinkelgeber, Antennen, Formationsleuchten, Täuschkörperwerfer, IRST, Tankstutzen
function jetDetails(k, o) {
  k.rod([0, o.noseY, o.noseZ + 0.05], [0, o.noseY, o.noseZ - 0.9], 0.018, 0xb8b8b8);
  k.rod([0, o.noseY, o.noseZ - 0.6], [0, o.noseY, o.noseZ - 0.95], 0.009, 0x9a9a9a);
  for (const sd of [1, -1]) {
    k.add(box(0.12, 0.02, 0.05, sd * o.vaneW, o.noseY + 0.05, o.vaneZ), k.mats.dark);
    k.formationLight(sd * (o.sideW + 0.02), 0.25, o.sideZ, 0.7, 0.07, sd * Math.PI / 2);
    k.add(box(0.18, 0.08, 0.45, sd * 0.35, o.rearY, o.rearZ), k.mats.dark);
  }
  k.blade(0, o.topY, o.topZ, 0.16, 0.3, 0x3a3f44);
  k.blade(0, o.botY, o.botZ, 0.14, 0.28, 0x3a3f44, true);
  if (o.finX) for (const sd of [1, -1]) k.formationLight(sd * (o.finX + 0.03), o.finY * 0.55, o.finZ, 0.08, 0.9, sd * Math.PI / 2);
  else for (const sd of [1, -1]) k.formationLight(sd * 0.04, o.finY * 0.55 + 0.6, o.finZ, 0.08, 0.9, sd * Math.PI / 2);
  if (o.irst) {
    const g = new THREE.SphereGeometry(0.12, 14, 10); g.translate(...o.irst);
    k.add(g, k.mats.glass);
  }
  if (o.probe) {
    k.add(tube([[0.48, 0.45, -4.6], [0.5, 0.55, -5.4], [0.42, 0.6, -6.1]], 0.035, 6), k.mats.dark);
  }
}

// ======================================================================= Falke (leichter Mehrzweckjäger)
export function buildFalke(team = 'blue') {
  const k = new PlaneKit({ roughness: 0.55, metalness: 0.2, panel: 1.1, panelStrength: 0.2 });
  const UP = 0x6f7a83, LO = 0x9ba4ab, SIDE = 0x85909a, RAD = 0x59616a, AG = 0x383d42;
  const body = (p, n) => {
    if (p.z < -6.4) return RAD;
    if (p.z < -5.6 && p.z > -6.4 && p.y > 0.3 && Math.abs(p.x) < 0.35) return AG;
    if (n.y < -0.25) return LO;
    if (n.y > 0.5) return UP;
    return SIDE;
  };
  const prof = k.fuselage([
    { z: -7.6, w: 0.02, ht: 0.02, hb: 0.02, yc: 0.05, n: 2 },
    { z: -6.8, w: 0.32, ht: 0.3, hb: 0.3, yc: 0.05, n: 2.1 },
    { z: -5.6, w: 0.55, ht: 0.48, hb: 0.45, yc: 0.05, n: 2.4 },
    { z: -4.2, w: 0.68, ht: 0.62, hb: 0.55, yc: 0.05, n: 2.8 },
    { z: -2.8, w: 0.85, ht: 0.62, hb: 0.6, yc: 0.05, n: 3.0 },
    { z: -1.0, w: 0.95, ht: 0.6, hb: 0.65, yc: 0.0, n: 3.2 },
    { z: 1.5, w: 0.92, ht: 0.6, hb: 0.65, yc: 0.0, n: 3.0 },
    { z: 4.0, w: 0.75, ht: 0.62, hb: 0.6, yc: 0.05, n: 2.6 },
    { z: 6.0, w: 0.58, ht: 0.56, hb: 0.55, yc: 0.05, n: 2.2 },
    { z: 6.7, w: 0.52, ht: 0.52, hb: 0.52, yc: 0.05, n: 2.0 },
  ], body, { capEnd: false, nLong: 90 });
  lofted(k, [
    { z: -2.6, w: 0.35, ht: 0.18, hb: 0.01, yc: 0.62, n: 2.2 }, { z: 0.0, w: 0.42, ht: 0.2, hb: 0.01, yc: 0.6, n: 2.4 },
    { z: 3.5, w: 0.3, ht: 0.1, hb: 0.01, yc: 0.62, n: 2.2 }, { z: 5.2, w: 0.08, ht: 0.01, hb: 0.01, yc: 0.6, n: 2 },
  ], () => UP, { t0: -Math.PI / 2, t1: Math.PI / 2 });
  // Seiten-Lufteinläufe
  for (const s of [1, -1]) {
    lofted(k, [
      { z: -2.7, w: 0.32, ht: 0.42, hb: 0.42, yc: -0.12, n: 3.2 }, { z: -1.5, w: 0.34, ht: 0.44, hb: 0.44, yc: -0.12, n: 3.2 },
      { z: 1.0, w: 0.28, ht: 0.4, hb: 0.42, yc: -0.12, n: 3 }, { z: 2.6, w: 0.08, ht: 0.3, hb: 0.3, yc: -0.12, n: 2.5 },
    ], intakePaint(-2.7, body), { x: s * 0.98, capStart: true });
  }
  k.canopy([
    { z: -5.7, w: 0.38, ht: 0.02, hb: 0.01, yc: 0.5, n: 2.4 }, { z: -4.9, w: 0.44, ht: 0.42, hb: 0.01, yc: 0.5, n: 2.2 },
    { z: -4.0, w: 0.46, ht: 0.55, hb: 0.01, yc: 0.5, n: 2.1 }, { z: -3.0, w: 0.42, ht: 0.45, hb: 0.01, yc: 0.5, n: 2.1 },
    { z: -2.2, w: 0.3, ht: 0.15, hb: 0.01, yc: 0.5, n: 2.1 }, { z: -1.7, w: 0.15, ht: 0.02, hb: 0.01, yc: 0.5, n: 2.1 },
  ], [-4.9], { frameR: 0.03, framePaint: () => 0x2a2e33 });
  k.cockpit(-5.2, -3.0, 0.62, 0.4);
  k.pilot([0, 0.45, -3.9], 'jet');
  k.add(box(0.34, 0.4, 0.26, 0, 0.68, -3.45), k.mats.dark); // Schleudersitz-Kopfstütze

  const W = k.wingPair({
    x0: 0.85, span: 4.2, y0: -0.05, dihedral: -2 * DEG, chord: (s) => 4.6 - 3.3 * s, le: (s) => -2.2 + 3.52 * s,
    thick: 0.05, camber: 0, nSpan: 30, nChord: 18, tipCluster: 1.0,
    cuts: [{ s0: 0.42, s1: 0.92, frac: 0.78, name: 'aileron' }],
  }, (p, n) => (n.y < 0 ? LO : UP), {}, 'wing');
  k.wingPair({ x0: 0.75, span: 0.55, y0: -0.02, chord: (s) => 2.8 * (1 - s) + 0.3, le: (s) => -4.3 + 2.45 * s, thick: 0.03, nSpan: 8, nChord: 12, tipCluster: 1 },
    (p, n) => (n.y < 0 ? LO : UP), {}, 'lerx');
  k.allMoving({ x0: 0.75, span: 2.3, y0: -0.1, dihedral: -6 * DEG, chord: (s) => 2.3 - 1.5 * s, le: (s) => 4.4 + 1.9 * s, thick: 0.04, nSpan: 14, nChord: 12, tipCluster: 1 },
    (p, n) => (n.y < 0 ? LO : UP), 'stab', 'stab');
  k.fin({
    x0: 0.6, span: 3.0, chord: (s) => 3.6 - 2.4 * s, le: (s) => 3.0 + 2.6 * s, thick: 0.045, nSpan: 18, nChord: 14, tipCluster: 1,
    cuts: [{ s0: 0.08, s1: 0.85, frac: 0.72, name: 'rudder' }],
  }, (p) => (p.y > 3.0 ? TEAMC[team] : SIDE));
  for (const s of [1, -1]) {
    strake(k, { x0: 0.0, span: 0.55, chord: (t) => 1.2 - 0.6 * t, le: (t) => 4.4 + 0.5 * t, thick: 0.05, nSpan: 4, nChord: 8, tipCluster: 1 },
      () => LO, -Math.PI / 2 + s * 0.35, [s * 0.5, -0.5, 0]);
  }
  k.nozzle(0, 0.05, 6.65, 1.0, 0.54, 0.47, { petals: 18 });
  // Waffen
  k.guns.push({ pos: [-0.78, 0.38, -3.5], kind: 'gun20m' });
  k.add(box(0.05, 0.08, 0.5, -0.74, 0.38, -3.3), k.mats.black);
  for (const s of [1, -1]) { tipMissile(k, W, s); pylon(k, W, s, 0.68, 'ir'); pylon(k, W, s, 0.36, 'rdr'); }

  teamDecals(k, team, 'wing', prof, 3.6, 0.15, 1.1);
  k.decalFus(prof, -5.0, -0.1, 0.62, 0.3, textTex('207', '#2a2f34', { w: 256, h: 128, size: 100 }));
  const wl = W[-1].point(1, 0.3, 'c'), wr = W[1].point(1, 0.3, 'c');
  k.navLights([wl.x, wl.y + 0.05, wl.z - 0.5], [wr.x, wr.y + 0.05, wr.z - 0.5], [0, 3.6, 6.0]);
  jetDetails(k, { noseZ: -7.6, noseY: 0.05, vaneZ: -6.2, vaneW: 0.42, topY: 0.82, topZ: -1.2, botY: -0.62, botZ: -0.5, rearZ: 5.0, rearY: -0.5, finX: 0, finY: 3.0, finZ: 5.6, sideW: 0.8, sideZ: -1.0 });
  k.airbrake(-0.6, 1.6, 0.8, 0.8, body);
  return k.finish({ engine: [0, 0.1, 5.0], tail: [0, 0.5, 6.5], hitR: 6.5, length: 15.2, span: 10.1, jet: true, fusW: 1.35, lerx: [[0.95, 0.1, -3.0], [-0.95, 0.1, -3.0]] });
}

// ======================================================================= Habicht (Canard-Delta)
export function buildHabicht(team = 'blue') {
  const k = new PlaneKit({ roughness: 0.55, metalness: 0.2, panel: 1.15, panelStrength: 0.2 });
  const S1 = 0x5d6f80, S2 = 0x7f909e, S3 = 0x9eabb5, LO = 0xb5bec5, RAD = 0x505a64;
  const lines = [[0.7, 0.7, 0.4], [-0.6, 0.8, -1.4], [0.9, -0.4, 1.8], [0.1, 1, 2.6], [-0.95, 0.3, 0.6], [0.5, -0.86, -2.4]];
  const splinter = (a, b) => [S1, S2, S3][lines.reduce((acc, [x, y, d]) => acc + (a * x + b * y > d ? 1 : 0), 0) % 3];
  const body = (p, n) => {
    if (p.z < -6.6) return RAD;
    if (n.y < -0.3) return LO;
    return splinter(p.x * 1.6 + p.y, p.z * 0.6);
  };
  const prof = k.fuselage([
    { z: -7.8, w: 0.02, ht: 0.02, hb: 0.02, yc: 0.1, n: 2 },
    { z: -6.9, w: 0.3, ht: 0.3, hb: 0.28, yc: 0.1, n: 2 },
    { z: -5.6, w: 0.5, ht: 0.5, hb: 0.42, yc: 0.1, n: 2.4 },
    { z: -4.2, w: 0.62, ht: 0.62, hb: 0.5, yc: 0.1, n: 2.8 },
    { z: -2.5, w: 0.7, ht: 0.6, hb: 0.55, yc: 0.05, n: 3.0 },
    { z: 0.0, w: 0.72, ht: 0.6, hb: 0.7, yc: 0.0, n: 3.2 },
    { z: 3.0, w: 0.7, ht: 0.6, hb: 0.65, yc: 0.0, n: 3.0 },
    { z: 5.5, w: 0.6, ht: 0.58, hb: 0.56, yc: 0.05, n: 2.4 },
    { z: 6.7, w: 0.52, ht: 0.52, hb: 0.52, yc: 0.05, n: 2.0 },
  ], body, { capEnd: false, nLong: 90 });
  lofted(k, [
    { z: -2.6, w: 0.32, ht: 0.2, hb: 0.01, yc: 0.62, n: 2.2 }, { z: 1.0, w: 0.34, ht: 0.18, hb: 0.01, yc: 0.6, n: 2.4 },
    { z: 4.0, w: 0.2, ht: 0.06, hb: 0.01, yc: 0.6, n: 2.2 }, { z: 5.5, w: 0.05, ht: 0.01, hb: 0.01, yc: 0.6, n: 2 },
  ], (p) => splinter(p.x * 1.6, p.z * 0.6), { t0: -Math.PI / 2, t1: Math.PI / 2 });
  // Kinn-Einlauf
  lofted(k, [
    { z: -3.7, w: 0.5, ht: 0.12, hb: 0.5, yc: -0.55, n: 3.5 }, { z: -2.5, w: 0.55, ht: 0.15, hb: 0.52, yc: -0.55, n: 3.5 },
    { z: 0.5, w: 0.5, ht: 0.15, hb: 0.4, yc: -0.5, n: 3 }, { z: 2.0, w: 0.2, ht: 0.1, hb: 0.1, yc: -0.4, n: 2.5 },
  ], intakePaint(-3.7, LO), { capStart: true });
  k.painted(box(0.9, 0.03, 0.9, 0, -0.42, -3.35), () => LO);

  k.canopy([
    { z: -5.9, w: 0.36, ht: 0.02, hb: 0.01, yc: 0.55, n: 2.4 }, { z: -5.1, w: 0.42, ht: 0.42, hb: 0.01, yc: 0.55, n: 2.2 },
    { z: -4.2, w: 0.44, ht: 0.52, hb: 0.01, yc: 0.55, n: 2.1 }, { z: -3.2, w: 0.38, ht: 0.4, hb: 0.01, yc: 0.55, n: 2.1 },
    { z: -2.4, w: 0.25, ht: 0.12, hb: 0.01, yc: 0.55, n: 2.1 }, { z: -1.9, w: 0.1, ht: 0.01, hb: 0.01, yc: 0.55, n: 2.1 },
  ], [-5.1, -3.3], { frameR: 0.03, framePaint: () => 0x2a2e33 });
  k.cockpit(-5.4, -3.2, 0.7, 0.38);
  k.pilot([0, 0.5, -4.1], 'jet');
  k.add(box(0.32, 0.36, 0.26, 0, 0.76, -3.65), k.mats.dark);

  const W = k.wingPair({
    x0: 0.65, span: 4.3, y0: -0.3, dihedral: -1.5 * DEG, chord: (s) => 7.0 - 6.1 * s, le: (s) => -2.4 + 5.7 * s,
    thick: 0.045, camber: 0, nSpan: 32, nChord: 20, tipCluster: 1.0,
    cuts: [{ s0: 0.12, s1: 0.88, frac: 0.82, name: 'elevon' }],
  }, (p, n) => (n.y < 0 ? LO : splinter(p.x, p.z * 0.8)), { elevon: 'elevon' }, 'wing');
  k.allMoving({ x0: 0.55, span: 1.55, y0: 0.2, dihedral: 6 * DEG, chord: (s) => 1.7 - 1.15 * s, le: (s) => -4.35 + 1.25 * s, thick: 0.04, nSpan: 10, nChord: 10, tipCluster: 1 },
    (p, n) => (n.y < 0 ? LO : (Math.abs(p.x) > 1.9 ? TEAMC[team] : S2)), 'canard', 'canard', 0.45);
  k.fin({
    x0: 0.62, span: 3.0, chord: (s) => 4.0 - 3.0 * s, le: (s) => 2.4 + 3.3 * s, thick: 0.045, nSpan: 18, nChord: 14, tipCluster: 1,
    cuts: [{ s0: 0.06, s1: 0.78, frac: 0.72, name: 'rudder' }],
  }, (p) => (p.y > 3.1 ? TEAMC[team] : splinter(p.y, p.z * 0.6)));
  k.nozzle(0, 0.05, 6.7, 1.0, 0.52, 0.46, { petals: 16 });

  k.guns.push({ pos: [0.85, -0.2, -2.7], kind: 'gun27m' });
  k.add(box(0.06, 0.08, 0.6, 0.82, -0.2, -2.4), k.mats.black);
  for (const s of [1, -1]) { tipMissile(k, W, s); pylon(k, W, s, 0.62, 'ir'); pylon(k, W, s, 0.3, 'rdr'); }

  teamDecals(k, team, 'wing', prof, 4.2, 0.1, 1.2);
  k.decalFus(prof, -5.2, 0.0, 0.55, 0.27, textTex('11', '#1e2328', { w: 256, h: 128, size: 100 }));
  const wl = W[-1].point(1, 0.3, 'c'), wr = W[1].point(1, 0.3, 'c');
  k.navLights([wl.x, wl.y + 0.05, wl.z - 0.4], [wr.x, wr.y + 0.05, wr.z - 0.4], [0, 3.6, 6.2]);
  jetDetails(k, { noseZ: -7.8, noseY: 0.1, vaneZ: -6.4, vaneW: 0.38, topY: 0.82, topZ: -1.5, botY: -0.95, botZ: 0.5, rearZ: 5.2, rearY: -0.55, finX: 0, finY: 3.1, finZ: 5.4, sideW: 0.7, sideZ: -0.5, irst: [0.25, 0.78, -5.75], probe: true });
  k.airbrake(-0.9, 1.4, 0.72, 0.8, body);
  return k.finish({ engine: [0, 0.1, 5.2], tail: [0, 0.5, 6.6], hitR: 6.4, length: 15.0, span: 9.9, jet: true, fusW: 0.95, lerx: [[1.4, -0.1, -1.5], [-1.4, -0.1, -1.5]] });
}

// ======================================================================= Adler (schwerer Zweistrahler)
export function buildAdler(team = 'blue') {
  const k = new PlaneKit({ roughness: 0.5, metalness: 0.22, panel: 1.2, panelStrength: 0.2 });
  const A = 0x8ea1b4, B = 0x6a7f93, Cc = 0xb3c2ce, LO = 0xc3ced6, RAD = 0x56606a;
  const camo = (a, b) => {
    const v = nz.noise(a * 0.22, b * 0.22) + 0.5 * nz.noise(a * 0.6 + 4, b * 0.6);
    const c = new THREE.Color(A).lerp(new THREE.Color(B), smoothstep(0.3, 0.4, v));
    return c.lerp(new THREE.Color(Cc), smoothstep(-0.25, -0.35, v));
  };
  const body = (p, n) => {
    if (p.z < -7.4) return RAD;
    if (n.y < -0.3) return LO;
    return camo(p.x + p.y, p.z);
  };
  const prof = k.fuselage([
    { z: -8.6, w: 0.02, ht: 0.02, hb: 0.02, yc: 0.25, n: 2 },
    { z: -7.6, w: 0.35, ht: 0.33, hb: 0.3, yc: 0.25, n: 2 },
    { z: -6.0, w: 0.62, ht: 0.56, hb: 0.45, yc: 0.25, n: 2.4 },
    { z: -4.4, w: 0.75, ht: 0.7, hb: 0.5, yc: 0.25, n: 2.8 },
    { z: -2.5, w: 0.9, ht: 0.65, hb: 0.45, yc: 0.2, n: 3.2 },
    { z: 0.5, w: 1.0, ht: 0.5, hb: 0.3, yc: 0.2, n: 3.5 },
    { z: 4.0, w: 0.7, ht: 0.4, hb: 0.25, yc: 0.2, n: 3.0 },
    { z: 6.8, w: 0.4, ht: 0.3, hb: 0.2, yc: 0.2, n: 2.5 },
    { z: 8.3, w: 0.12, ht: 0.12, hb: 0.1, yc: 0.2, n: 2.2 },
  ], body, { nLong: 90 });
  lofted(k, [
    { z: -2.9, w: 0.4, ht: 0.25, hb: 0.01, yc: 0.82, n: 2.2 }, { z: 1.0, w: 0.45, ht: 0.15, hb: 0.01, yc: 0.68, n: 2.4 },
    { z: 5.0, w: 0.25, ht: 0.05, hb: 0.01, yc: 0.55, n: 2.2 }, { z: 7.0, w: 0.08, ht: 0.01, hb: 0.01, yc: 0.45, n: 2 },
  ], (p) => camo(p.x, p.z), { t0: -Math.PI / 2, t1: Math.PI / 2 });
  // Triebwerksgondeln mit Einläufen
  for (const s of [1, -1]) {
    lofted(k, [
      { z: -3.4, w: 0.5, ht: 0.4, hb: 0.45, yc: -0.3, n: 4 }, { z: -2.6, w: 0.56, ht: 0.48, hb: 0.5, yc: -0.28, n: 3.8 },
      { z: 1.0, w: 0.6, ht: 0.55, hb: 0.5, yc: -0.15, n: 3.2 }, { z: 5.0, w: 0.58, ht: 0.55, hb: 0.5, yc: -0.1, n: 2.6 },
      { z: 7.7, w: 0.52, ht: 0.5, hb: 0.5, yc: -0.08, n: 2.0 },
    ], intakePaint(-3.4, body), { x: s * 1.25, capStart: true, nLong: 50 });
    k.nozzle(s * 1.25, -0.08, 7.65, 1.0, 0.5, 0.44, { petals: 18 });
  }
  k.canopy([
    { z: -6.6, w: 0.4, ht: 0.02, hb: 0.01, yc: 0.8, n: 2.4 }, { z: -5.6, w: 0.46, ht: 0.45, hb: 0.01, yc: 0.8, n: 2.2 },
    { z: -4.6, w: 0.48, ht: 0.55, hb: 0.01, yc: 0.8, n: 2.1 }, { z: -3.5, w: 0.42, ht: 0.42, hb: 0.01, yc: 0.8, n: 2.1 },
    { z: -2.6, w: 0.3, ht: 0.15, hb: 0.01, yc: 0.8, n: 2.1 }, { z: -2.1, w: 0.12, ht: 0.01, hb: 0.01, yc: 0.8, n: 2.1 },
  ], [-5.6, -3.7], { frameR: 0.03, framePaint: () => 0x2a2e33 });
  k.cockpit(-6.0, -3.6, 0.95, 0.42);
  k.pilot([0, 0.75, -4.6], 'jet');
  k.add(box(0.34, 0.38, 0.26, 0, 1.02, -4.1), k.mats.dark);

  const W = k.wingPair({
    x0: 0.6, span: 6.3, y0: 0.18, dihedral: -1 * DEG, chord: (s) => 5.6 - 4.2 * s, le: (s) => -1.6 + 5.4 * s,
    thick: 0.045, camber: 0, nSpan: 36, nChord: 18, tipCluster: 1.0,
    cuts: [{ s0: 0.1, s1: 0.5, frac: 0.8, name: 'flap' }, { s0: 0.52, s1: 0.93, frac: 0.78, name: 'aileron' }],
  }, (p, n) => (n.y < 0 ? LO : camo(p.x, p.z)), { flap: 'flaperon', aileron: 'aileron' }, 'wing');
  k.wingPair({ x0: 0.6, span: 0.9, y0: 0.22, chord: (s) => 5.0 * (1 - s) + 0.6, le: (s) => -6.8 + 5.8 * s, thick: 0.03, nSpan: 10, nChord: 14, tipCluster: 1 },
    (p, n) => (n.y < 0 ? LO : camo(p.x, p.z)), {}, 'lerx');
  k.allMoving({ x0: 1.6, span: 2.6, y0: -0.15, dihedral: -3 * DEG, chord: (s) => 2.9 - 1.9 * s, le: (s) => 5.9 + 2.0 * s, thick: 0.04, nSpan: 14, nChord: 12, tipCluster: 1 },
    (p, n) => (n.y < 0 ? LO : camo(p.x, p.z)), 'stab', 'stab');
  for (const s of [1, -1]) {
    k.fin({
      x0: 0.35, span: 3.2, chord: (t) => 3.8 - 2.6 * t, le: (t) => 4.2 + 2.7 * t, thick: 0.045, nSpan: 18, nChord: 14, tipCluster: 1,
      cuts: [{ s0: 0.08, s1: 0.85, frac: 0.7, name: 'rudder' }],
    }, (p) => (p.y > 3.2 ? TEAMC[team] : camo(p.y, p.z)), s * 15 * DEG, s * 1.3, s > 0 ? 'finR' : 'finL');
  }

  k.guns.push({ pos: [0.95, 0.35, -3.3], kind: 'gun30m' });
  k.add(box(0.06, 0.08, 0.5, 0.92, 0.35, -3.05), k.mats.black);
  for (const s of [1, -1]) { tipMissile(k, W, s); pylon(k, W, s, 0.72, 'ir'); pylon(k, W, s, 0.45, 'rdr'); }
  k.hardpoint([0, -0.1, -1.6], 'rdr', 0.12);
  k.hardpoint([0, -0.08, 2.4], 'rdr', 0.12);

  teamDecals(k, team, 'wing', null, 0, 0, 1.4);
  const tn = textTex('27', '#20252a', { w: 256, h: 160, size: 120 });
  k.decalWing('finR', 1, { s: 0.45, u: 0.4, sx: 0.5, sz: 0.8, upper: false, hint: new THREE.Vector3(1, 0, 0), rotate: true, flipX: true }, tn);
  k.decalWing('finL', 1, { s: 0.45, u: 0.4, sx: 0.5, sz: 0.8, upper: true, hint: new THREE.Vector3(-1, 0, 0), rotate: true }, tn);
  const wl = W[-1].point(1, 0.3, 'c'), wr = W[1].point(1, 0.3, 'c');
  k.navLights([wl.x, wl.y + 0.05, wl.z - 0.5], [wr.x, wr.y + 0.05, wr.z - 0.5]);
  jetDetails(k, { noseZ: -8.6, noseY: 0.25, vaneZ: -7.2, vaneW: 0.45, topY: 0.95, topZ: -1.0, botY: -0.12, botZ: -3.5, rearZ: 6.6, rearY: 0.0, finX: 1.62, finY: 3.4, finZ: 6.8, sideW: 0.85, sideZ: -3.6, irst: [0.28, 1.0, -6.8] });
  k.airbrake(-0.8, 2.3, 1.1, 0.72, body);
  return k.finish({ engine: [0, 0.2, 6.0], tail: [0, 0.5, 8.0], hitR: 7.5, length: 17.5, span: 13.8, jet: true, fusW: 2.0, lerx: [[0.95, 0.35, -4.2], [-0.95, 0.35, -4.2]] });
}
