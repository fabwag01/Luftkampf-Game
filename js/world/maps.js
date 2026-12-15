// Drei Karten: Höhenfunktion, Einfärbung, Vegetation, Siedlungen, Sonderobjekte
import * as THREE from 'three';
import { Simplex2, smoothstep, clamp, lerp } from '../util.js';

const L = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

// ======================================================================= Kanalküste
function makeKanal() {
  const n = new Simplex2(11);
  const coastE = (x) => -2600 + 520 * n.noise(x / 3200, 0.5) + 160 * n.noise(x / 800, 3.3);
  const coastF = (x) => 3900 + 600 * n.noise(x / 3600, 9.1) + 170 * n.noise(x / 900, 5.7);
  const SAND = L(0xcbbd8f), CHALK = L(0xe9e7de), GRASS = L(0x5c7a38), GRASS2 = L(0x6f8a42), FOREST = L(0x2f4a26),
    ROCK = L(0x7d7a6c), DEEP = L(0x1c3a44), SHALLOW = L(0x9a9a78), TOWN = L(0x7a7266);

  function height(x, z) {
    let h = -26 - 8 * n.noise(x / 2000, z / 2000);
    const dE = coastE(x) - z;
    if (dE > -500) {
      const bay = Math.exp(-(((x - 1800) / 450) ** 2));
      const cliffH = 95 * (1 - 0.9 * bay);
      let land = cliffH * smoothstep(0, 70, dE) + (110 * n.fbm(x / 2600, z / 2600, 4) + 70) * smoothstep(100, 1400, dE)
        + 22 * n.noise(x / 600, z / 600) * smoothstep(0, 300, dE);
      land = Math.max(land, 3 * smoothstep(0, 70, dE));
      const sea = -4 - 22 * smoothstep(0, 450, -dE);
      h = lerp(sea, land, smoothstep(-15, 8, dE));
    }
    const dF = z - coastF(x);
    if (dF > -500) {
      let land = 4 * smoothstep(0, 90, dF) + (70 * n.fbm(x / 3000 + 7, z / 3000, 4) + 48) * smoothstep(150, 1800, dF)
        + 12 * n.noise(x / 500, z / 500) * smoothstep(40, 400, dF);
      land = Math.max(land, 2.5 * smoothstep(0, 90, dF));
      const sea = -3 - 23 * smoothstep(0, 600, -dF);
      h = lerp(sea, land, smoothstep(-20, 10, dF));
    }
    return h;
  }
  function forest(x, z) { return n.noise(x / 1100 + 40, z / 1100) + 0.35 * n.noise(x / 300, z / 300); }

  function color(x, z, h, ny) {
    if (h < 0) return { c: mixc(SHALLOW, DEEP, smoothstep(-1, -22, h)), f: 0 };
    const dE = coastE(x) - z, dF = z - coastF(x);
    const coast = Math.min(Math.abs(dE), Math.abs(dF));
    if (h < 1.8 && coast < 160) return { c: SAND, f: 0 };
    if (ny < 0.82 && dE > -10 && dE < 140 && h < 130) return { c: mixc(CHALK, ROCK, n.noise(x / 40, z / 40) * 0.2 + 0.1), f: 0 };
    const v = 0.5 + 0.5 * n.noise(x / 700, z / 700);
    let c = mixc(GRASS, GRASS2, v);
    if (ny < 0.9) c = mixc(c, ROCK, smoothstep(0.9, 0.75, ny));
    const fo = forest(x, z);
    if (fo > 0.38) return { c: FOREST, f: -smoothstep(0.38, 0.5, fo) };
    const f = smoothstep(150, 400, coast) * smoothstep(0.32, 0.2, fo) * smoothstep(0.85, 0.95, ny);
    return { c, f };
  }

  function treeAt(x, z, h, ny, r) {
    if (h < 6 || ny < 0.85) return null;
    const fo = forest(x, z);
    if (fo > 0.38) return r < 0.85 ? 'oak' : 'pine';
    if (r < 0.025) return 'oak'; // Einzelbäume / Hecken
    return null;
  }

  const villages = [];
  const vr = new Simplex2(99);
  const vx = [-5200, -3000, -600, 1800, 3900, 5600, -4300, -1600, 1200, 4300, 6200, -6000];
  for (let i = 0; i < vx.length; i++) {
    const north = i < 6;
    const x = vx[i];
    const z = north ? coastE(x) - 500 - 900 * (0.5 + 0.5 * vr.noise(i, 1)) : coastF(x) + 500 + 1200 * (0.5 + 0.5 * vr.noise(i, 2));
    villages.push({ x, z, r: 160 + 120 * (0.5 + 0.5 * vr.noise(i, 3)), n: 18 + (i % 4) * 7, style: 'brick', church: i % 2 === 0 });
  }
  villages.push({ x: 1800, z: coastE(1800) - 120, r: 280, n: 45, style: 'brick', church: true }); // Hafenstadt

  const specials = [
    { kind: 'lighthouse', x: -2700, z: coastE(-2700) - 60 },
    { kind: 'lighthouse', x: 2700, z: coastF(2700) + 70 },
    { kind: 'radar', x: 3600, z: coastE(3600) - 900, rot: 0.2 },
    { kind: 'pier', x: 1800, z: coastE(1800) + 60, rot: 0 },
  ];
  // Low-Poly-Ausstattung: Bunker an der Steilküste, Bauernhöfe, Fischerboote, Pappelreihen
  const extras = [];
  for (let x = -6600; x <= 6600; x += 620) {
    if (Math.abs(x - 1800) < 550) continue;
    const xx = x + 120 * vr.noise(x / 500, 4);
    extras.push({ kind: 'bunker', x: xx, z: coastE(xx) - 105, rot: 0 });
  }
  villages.forEach((v, i) => {
    if (v.n > 40) return;
    for (let k = 0; k < 2; k++) {
      const a = i * 2.3 + k * 3.1, d = v.r + 260 + 220 * (0.5 + 0.5 * vr.noise(i, k + 7));
      extras.push({ kind: 'farm', x: v.x + Math.cos(a) * d, z: v.z + Math.sin(a) * d, rot: a * 1.7, mill: (i + k) % 2 === 0 });
    }
    const a = i * 1.3 + 0.7, d = v.r + 120;
    extras.push({ kind: 'poplars', x: v.x + Math.cos(a) * d, z: v.z + Math.sin(a) * d, rot: a + Math.PI / 2, n: 9 });
  });
  for (let i = 0; i < 10; i++) extras.push({ kind: 'boat', x: 1800 + (i - 4.5) * 34 + 10 * vr.noise(i, 9), z: coastE(1800) + 120 + (i % 3) * 55, rot: Math.PI / 2 + 0.4 * vr.noise(i, 11) + (i % 2 ? Math.PI : 0) });
  const sr = new Simplex2(5);
  for (let i = 0; i < 7; i++) {
    specials.push({ kind: i % 3 === 0 ? 'destroyer' : 'freighter', x: -5500 + i * 1700 + 300 * sr.noise(i, 0), z: 200 + 1600 * sr.noise(i, 7), rot: Math.PI / 2 + (i % 2 ? Math.PI : 0) + 0.2 * sr.noise(i, 3) });
  }

  return {
    id: 'kanal', name: 'Kanalküste', sub: 'Ärmelkanal · Sommernachmittag',
    desc: 'Weiße Kreidefelsen, Felder mit Hecken, Hafenstädte und Frachtkonvois im Kanal. Klassisches Luftschlacht-Terrain.',
    waterLevel: 0, altBonus: 0,
    sky: { zenith: 0x3b6db3, horizon: 0xc0d5e6, sun: [0.5, 0.62, -0.6], sunColor: 0xfff0d2, sunI: 3.0, hemiSky: 0xbcd6f0, hemiGround: 0x56663f, hemiI: 1.0, fog: 0xbcd0e0, fogDensity: 0.000046 },
    beach: { color: 0xcfc296, h: 2.2 },
    water: { color: 0x24566c, shallow: 0x4d8a83, deep: 0x163e52, opacity: 1, rough: 0.12 },
    clouds: { count: 48, min: 1300, max: 2100, size: [380, 700], tint: 0xffffff },
    height, color, treeAt, villages, specials, extras,
    rocks: { n: 500, minH: 1, maxH: 150, steep: [0.45, 0.86], tint: 0xd8d2c4 },
    spawns: { blue: { x: 0, z: -6000, dx: 0, dz: 1 }, red: { x: 0, z: 6000, dx: 0, dz: -1 } },
  };
}

// ======================================================================= Pazifik-Atolle
function makePazifik() {
  const n = new Simplex2(23);
  const ISL = [
    { type: 'volcano', x: 2600, z: -1800, r: 2300, h: 880 },
    { type: 'atoll', x: -3800, z: 2300, R: 1700, w: 170 },
    { type: 'atoll', x: -1200, z: -4900, R: 1000, w: 140 },
    { type: 'jungle', x: 4700, z: 3900, r: 1700, h: 260 },
    { type: 'jungle', x: -5400, z: -1800, r: 1150, h: 190 },
    { type: 'jungle', x: 800, z: 1100, r: 420, h: 30 },
    { type: 'jungle', x: -700, z: 5600, r: 480, h: 40 },
    { type: 'jungle', x: 6300, z: -4400, r: 600, h: 70 },
    { type: 'jungle', x: -6600, z: 4800, r: 520, h: 55 },
  ];
  const SAND = L(0xe0d3a4), WSAND = L(0xd8cc98), JUNGLE = L(0x22451a), JUNGLE2 = L(0x2f5e27), ROCK = L(0x5a4e46), DARK = L(0x2b2522),
    DEEP = L(0x0f2c3a), REEF = L(0xc9c6a0), STRIP = L(0x8a7c5c);
  const AF = 160; // Höhe des Flugplatz-Plateaus
  const islandProf = (rr, R, H, pw) => (rr < R ? -6 + (H + 6) * Math.pow(1 - rr / R, pw) : -6 - 50 * smoothstep(R, R + 700, rr));

  function height(x, z) {
    let h = -55 + 8 * n.noise(x / 3000, z / 3000);
    for (const I of ISL) {
      const dx = x - I.x, dz = z - I.z;
      const r = Math.hypot(dx, dz);
      if (r > (I.r ?? I.R) + 1400) continue;
      const ang = Math.atan2(dz, dx);
      if (I.type === 'volcano') {
        const rr = r * (1 + 0.16 * n.noise(Math.cos(ang) * 1.6 + 3, Math.sin(ang) * 1.6));
        let v = islandProf(rr, I.r, I.h, 1.5);
        if (v > 0) v *= 0.82 + 0.36 * n.ridged(x / 900, z / 900, 4);
        v -= 170 * Math.exp(-((r / 250) ** 2));
        h = Math.max(h, v);
      } else if (I.type === 'jungle') {
        const rr = r * (1 + 0.22 * n.noise(Math.cos(ang) * 1.3 + I.x, Math.sin(ang) * 1.3));
        let v = islandProf(rr, I.r, I.h, 0.8);
        if (v > 0) v *= 0.7 + 0.6 * (0.5 + 0.5 * n.fbm(x / 600, z / 600, 3));
        h = Math.max(h, v);
      } else {
        const rr = Math.abs(r - I.R);
        const ring = 6 * Math.exp(-((rr / I.w) ** 2)) * (0.55 + 0.9 * (0.5 + 0.5 * n.noise(Math.cos(ang) * 3 + I.x, Math.sin(ang) * 3))) - 2.5;
        const inner = r < I.R ? -5 + 1.5 * n.noise(x / 300, z / 300) : -4 - 50 * smoothstep(I.R, I.R + 500, r);
        h = Math.max(h, ring, inner);
      }
    }
    // Feldflugplatz
    // Feldflugplatz auf einem Plateau (Piste + Vorfeld) mit flachen Böschungen
    const sx = smoothstep(3820, 4040, x) * smoothstep(5600, 5380, x) * smoothstep(3480, 3680, z) * smoothstep(4020, 3860, z);
    const sa = smoothstep(4250, 4450, x) * smoothstep(5200, 5010, x) * smoothstep(3700, 3850, z) * smoothstep(4160, 3970, z); // Vorfeld
    const sf = Math.max(sx, sa);
    if (sf > 0 && h > 2) h = lerp(h, AF, sf);
    return h;
  }

  function color(x, z, h, ny) {
    if (h < 0) return { c: mixc(REEF, DEEP, smoothstep(-1.5, -28, h)), f: 0 };
    if (((x > 3960 && x < 5440 && z > 3650 && z < 3850) || (x > 4450 && x < 5010 && z > 3840 && z < 3960)) && Math.abs(h - AF) < 1.5) return { c: STRIP, f: 0 };
    if (h < 1.6) return { c: h < 1.0 ? WSAND : SAND, f: 0 };
    let c = mixc(JUNGLE, JUNGLE2, 0.5 + 0.5 * n.noise(x / 400, z / 400));
    if (h > 380) c = mixc(c, ROCK, smoothstep(380, 560, h));
    if (ny < 0.8) c = mixc(c, ROCK, smoothstep(0.8, 0.6, ny));
    const dv = Math.hypot(x - 2600, z + 1800);
    if (dv < 420) c = mixc(c, DARK, smoothstep(420, 200, dv));
    return { c, f: -smoothstep(6, 14, h) * (1 - smoothstep(330, 450, h)) * smoothstep(0.75, 0.88, ny) };
  }

  function treeAt(x, z, h, ny, r) {
    if (h < 1.2 || ny < 0.7) return null;
    if (h < 9) return r < 0.55 ? 'palm' : null;
    if (h > 480) return null;
    if (x > 3940 && x < 5460 && z > 3620 && z < 3880) return null;
    if (x > 4380 && x < 5080 && z > 3800 && z < 4010) return null;
    return r < 0.6 ? 'jungle' : r < 0.85 ? 'palm' : null;
  }

  const villages = [
    { x: 4300, z: 4300, r: 120, n: 14, style: 'hut' },
    { x: -5200, z: -1400, r: 110, n: 12, style: 'hut' },
    { x: 1500, z: -400, r: 130, n: 14, style: 'hut' },
  ];
  const specials = [
    { kind: 'carrier', x: 300, z: 2900, rot: -0.35 },
    { kind: 'destroyer', x: 1300, z: 2300, rot: -0.35 },
    { kind: 'destroyer', x: -900, z: 3500, rot: -0.35 },
    { kind: 'freighter', x: -2400, z: 900, rot: 1.2 },
    { kind: 'hangars', x: 4700, z: 3922, rot: 0 },
  ];
  const extras = [
    { kind: 'tower', x: 4500, z: 3915, rot: 0 },
    { kind: 'radar', x: 4470, z: 3975, rot: 0 },
    { kind: 'tank', x: 4985, z: 3885, rot: 0 }, { kind: 'tank', x: 4985, z: 3940, rot: 0 },
    { kind: 'crates', x: 4600, z: 3880, rot: 0.3 }, { kind: 'crates', x: 4880, z: 3955, rot: 1.2 }, { kind: 'crates', x: 4560, z: 3955, rot: 2.2 },
  ];
  for (let i = 0; i < 8; i++) extras.push({ kind: 'tent', x: 4880 + (i % 4) * 22, z: 3870 + Math.floor(i / 4) * 30, rot: Math.PI / 2 });
  for (const [x, z] of [[3900, 3600], [3900, 3900], [5500, 3600], [5500, 3900], [4720, 3600], [4300, 4000], [5150, 4030]]) extras.push({ kind: 'flak', x, z, rot: Math.atan2(x - 4700, z - 3750) });
  return {
    id: 'pazifik', name: 'Pazifik-Atolle', sub: 'Südsee · Mittag',
    desc: 'Türkise Lagunen, ein rauchender Vulkan, Dschungelinseln mit Feldflugplatz und ein Flugzeugträger-Verband.',
    waterLevel: 0, altBonus: 0,
    sky: { zenith: 0x2a68c2, horizon: 0xbfe0f0, sun: [0.25, 0.9, 0.3], sunColor: 0xfffaf0, sunI: 3.3, hemiSky: 0xc4e2ff, hemiGround: 0x3f6a54, hemiI: 1.1, fog: 0xbfe0ef, fogDensity: 0.00004 },
    beach: { color: 0xe3d6a8, h: 3.2 },
    water: { color: 0x1a7d93, shallow: 0x2aa9a6, deep: 0x0a4570, opacity: 1, rough: 0.1 },
    clouds: { count: 55, min: 900, max: 1500, size: [300, 620], tint: 0xffffff },
    height, color, treeAt, villages, specials, extras, volcano: { x: 2600, z: -1800, h: 700 },
    rocks: { n: 450, minH: 0.5, maxH: 900, steep: [0.4, 0.9], tint: 0x9a8c80 },
    spawns: { blue: { x: 0, z: 6000, dx: 0, dz: -1 }, red: { x: 0, z: -6000, dx: 0, dz: 1 } },
  };
}

// ======================================================================= Alpenpass
function makeAlpen() {
  const n = new Simplex2(37);
  const zv = (x) => 1800 * Math.sin(x / 3800) + 600 * Math.sin(x / 1300 + 1);
  const floorH = (x) => 560 + 120 * Math.sin(x / 5200 + 0.5);
  const WATER = 450;
  const MEADOW = L(0x5f8a3a), MEADOW2 = L(0x7a9a46), FOREST = L(0x263f24), ALP = L(0x84904e), ROCK = L(0x6f6a64), ROCK2 = L(0x8d877f),
    SNOW = L(0xf1f4f8), GRAVEL = L(0x8a8270), DEEP = L(0x203a3a);

  function mask(x, z) {
    const d1 = Math.abs(z - zv(x));
    let m = smoothstep(450, 2700, d1);
    if (z < zv(x)) {
      const sx = 2600 + 700 * Math.sin(z / 2400);
      m = Math.min(m, smoothstep(350, 2000, Math.abs(x - sx)));
    } else {
      const sx = -2400 + 600 * Math.sin(z / 2100);
      m = Math.min(m, smoothstep(400, 2200, Math.abs(x - sx)) * 0.7 + 0.3 * m);
    }
    return m;
  }
  function height(x, z) {
    const m = mask(x, z);
    const ridge = n.ridged(x / 7600, z / 7600, 4, 2.0, 0.45);
    const mount = 2300 * Math.pow(ridge, 1.25) + 650 * n.fbm(x / 3400 + 3, z / 3400, 4) + 520;
    let h = floorH(x) + m * mount + 55 * n.fbm(x / 900, z / 900, 3) * (0.3 + m);
    const lake = Math.exp(-(((x + 3200) / 1500) ** 2)) * Math.exp(-(((z - zv(x)) / 600) ** 2));
    h -= 150 * lake;
    return h;
  }
  function color(x, z, h, ny) {
    if (h < WATER + 1) return { c: mixc(GRAVEL, DEEP, smoothstep(WATER, WATER - 40, h)), f: 0 };
    const snowLine = 2250 + 220 * n.noise(x / 1200, z / 1200);
    const treeLine = 1750 + 150 * n.noise(x / 900 + 5, z / 900);
    const steep = smoothstep(0.78, 0.6, ny);
    let c, forest = 0;
    if (h < treeLine) {
      const m = mask(x, z);
      if (m < 0.12 && ny > 0.93) {
        c = mixc(MEADOW, MEADOW2, 0.5 + 0.5 * n.noise(x / 500, z / 500));
        return { c, f: smoothstep(0.12, 0.04, m) * 0.85 };
      }
      const fo = n.noise(x / 700, z / 700);
      c = fo > -0.35 ? FOREST : MEADOW;
      forest = smoothstep(-0.35, -0.2, fo) * smoothstep(0.68, 0.8, ny) * (1 - smoothstep(treeLine - 120, treeLine, h));
    } else c = mixc(ALP, ROCK, smoothstep(treeLine, snowLine, h) * 0.7);
    c = mixc(c, mixc(ROCK, ROCK2, 0.5 + 0.5 * n.noise(x / 150, z / 150)), steep);
    if (h > snowLine) c = mixc(c, SNOW, smoothstep(0.3, 0.55, ny) * smoothstep(snowLine, snowLine + 120, h));
    else if (h > snowLine - 350 && ny > 0.7) c = mixc(c, SNOW, 0.45 * smoothstep(snowLine - 350, snowLine, h));
    return { c, f: -forest * (1 - steep) };
  }
  function treeAt(x, z, h, ny, r) {
    if (h < WATER + 4 || ny < 0.68) return null;
    const treeLine = 1750 + 150 * n.noise(x / 900 + 5, z / 900);
    if (h > treeLine) return null;
    const m = mask(x, z);
    if (m < 0.12 && ny > 0.93) return r < 0.02 ? 'oak' : null;
    if (n.noise(x / 700, z / 700) > -0.35) return r < 0.9 ? 'fir' : 'pine';
    return r < 0.05 ? 'fir' : null;
  }
  const villages = [];
  const xs = [-6200, -4600, -1500, 300, 2100, 4200, 6100];
  xs.forEach((x, i) => villages.push({ x, z: zv(x) + (i % 2 ? 260 : -260), r: 170 + (i % 3) * 50, n: 20 + (i % 3) * 8, style: 'chalet', church: true }));
  villages.push({ x: 2700, z: -2600, r: 120, n: 12, style: 'chalet', church: true });
  const specials = [
    { kind: 'castle', x: 900, z: zv(900) - 700, rot: 0.3 },
    { kind: 'dam', x: -4450, z: zv(-4450), rot: 0 },
  ];
  // Seilbahn vom Dorf bei x=2100 den Hang hinauf
  const cz = zv(2100);
  const extras = [{ kind: 'cablecar', x: 2080, z: cz + 480, x2: 2230, z2: cz + 2250 }];
  return {
    id: 'alpen', name: 'Alpenpass', sub: 'Hochgebirge · Abendlicht',
    desc: 'Enge Täler zwischen 3000ern, ein Bergsee, Dörfer mit Zwiebeltürmen und eine Burg. Ideal für Tiefflug-Duelle.',
    waterLevel: WATER, altBonus: 2700,
    sky: { zenith: 0x355a9a, horizon: 0xf2d2b0, sun: [-0.75, 0.32, -0.35], sunColor: 0xffd7a8, sunI: 2.8, hemiSky: 0xb7c8ea, hemiGround: 0x4f5440, hemiI: 0.95, fog: 0xd6d4d4, fogDensity: 0.000036 },
    beach: { color: 0x8c8474, h: 1.4 },
    water: { color: 0x1f5560, shallow: 0x3d6a5a, deep: 0x123a46, opacity: 1, rough: 0.15 },
    clouds: { count: 40, min: 3900, max: 4700, size: [420, 800], tint: 0xfff2e6 },
    height, color, treeAt, villages, specials, extras,
    rocks: { n: 1100, minH: WATER + 5, maxH: 3200, steep: [0.42, 0.85], tint: 0xc8c2ba },
    huts: 70, valley: zv, treeLineAt: (x, z) => 1750 + 150 * n.noise(x / 900 + 5, z / 900),
    spawns: { blue: { x: -6200, z: zv(-6200), dx: 1, dz: 0 }, red: { x: 6200, z: zv(6200), dx: -1, dz: 0 } },
  };
}

const factories = { kanal: makeKanal, pazifik: makePazifik, alpen: makeAlpen };
const built = {};
export function getMap(id) {
  if (!built[id]) built[id] = factories[id]();
  return built[id];
}
export const MAP_IDS = ['kanal', 'pazifik', 'alpen'];

// Vorschaubild (Draufsicht) als Canvas
export function mapPreview(id, size = 192, extent = 9000) {
  const map = getMap(id);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  const wl = map.waterLevel;
  const wc = new THREE.Color(map.water.color);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const x = (i / size - 0.5) * 2 * extent, z = (j / size - 0.5) * 2 * extent;
      const h = map.height(x, z);
      const hx = map.height(x + 30, z), hz = map.height(x, z + 30);
      const nx = -(hx - h) / 30, nz = -(hz - h) / 30;
      const ny = 1 / Math.sqrt(nx * nx + nz * nz + 1);
      let { c: col } = map.color(x, z, h, ny);
      let shade = clamp(0.75 + (nx * -0.6 + nz * -0.5) * 0.9, 0.35, 1.3);
      let r = col[0] * shade, gg = col[1] * shade, b = col[2] * shade;
      if (h < wl) { const t = 0.75; r = r * (1 - t) + wc.r * t; gg = gg * (1 - t) + wc.g * t; b = b * (1 - t) + wc.b * t; }
      const k = (j * size + i) * 4;
      img.data[k] = Math.pow(clamp(r, 0, 1), 1 / 2.2) * 255;
      img.data[k + 1] = Math.pow(clamp(gg, 0, 1), 1 / 2.2) * 255;
      img.data[k + 2] = Math.pow(clamp(b, 0, 1), 1 / 2.2) * 255;
      img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
