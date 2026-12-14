// Prozedurale, kachelbare Detailtexturen (256 px – sparsam für die Leistung)
import * as THREE from 'three';
import { mulberry32, clamp } from '../util.js';

const S = 256;

// periodisches Value-Noise (kachelbar mit Periode p Zellen)
function makeNoise(seed) {
  const rnd = mulberry32(seed);
  const tab = new Float32Array(64 * 64);
  for (let i = 0; i < tab.length; i++) tab[i] = rnd();
  return (x, y, p) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const m = (a) => ((a % p) + p) % p;
    const v = (i, j) => tab[(m(i) % 64) * 64 + (m(j) % 64)];
    const a = v(xi, yi), b = v(xi + 1, yi), c = v(xi, yi + 1), d = v(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
function fbm(n, u, v, base, oct, gain = 0.5) {
  let s = 0, a = 1, t = 0, f = base;
  for (let o = 0; o < oct; o++) { s += a * n(u * f, v * f, f); t += a; a *= gain; f *= 2; }
  return s / t;
}

function toTexture(data, name) {
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  t.name = name;
  t.needsUpdate = true;
  return t;
}

// mittlere Farbe (linear) zur Normalisierung im Shader
function meanLinear(data) {
  let r = 0, g = 0, b = 0;
  const n = data.length / 4;
  const lin = (c) => Math.pow(c / 255, 2.2);
  for (let i = 0; i < data.length; i += 4) { r += lin(data[i]); g += lin(data[i + 1]); b += lin(data[i + 2]); }
  return new THREE.Vector3(r / n, g / n, b / n);
}

function gen(seed, fn) {
  const n = makeNoise(seed), n2 = makeNoise(seed + 17);
  const rnd = mulberry32(seed + 3);
  const d = new Uint8ClampedArray(S * S * 4);
  fn(d, n, n2, rnd);
  return d;
}

let cache = null;
export function terrainTextures() {
  if (cache) return cache;
  // Gras: Büschel, Halme, Farbvariation
  const grass = gen(11, (d, n, n2, rnd) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const a = fbm(n, u, v, 8, 4), b = fbm(n2, u, v, 32, 3);
      const t = 0.55 + 0.35 * (a - 0.5) * 2 + 0.25 * (b - 0.5);
      const k = (y * S + x) * 4;
      d[k] = 110 * t + 25 * b; d[k + 1] = 150 * t + 10 * a; d[k + 2] = 70 * t; d[k + 3] = 255;
    }
    // kurze Halme
    for (let i = 0; i < 2600; i++) {
      const x0 = rnd() * S, y0 = rnd() * S, len = 2 + rnd() * 5, ang = -Math.PI / 2 + (rnd() - 0.5) * 1.2;
      const br = rnd() < 0.5 ? 1.25 : 0.72;
      for (let s = 0; s < len; s++) {
        const x = Math.floor(x0 + Math.cos(ang) * s + S) % S, y = Math.floor(y0 + Math.sin(ang) * s + S) % S;
        const k = (y * S + x) * 4;
        d[k] = clamp(d[k] * br, 0, 255); d[k + 1] = clamp(d[k + 1] * br, 0, 255); d[k + 2] = clamp(d[k + 2] * br, 0, 255);
      }
    }
  });
  // Fels: Schichten + Risse
  const rock = gen(23, (d, n, n2) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const a = fbm(n, u, v, 4, 5, 0.55);
      const strata = 0.5 + 0.5 * Math.sin((v * 9 + a * 2.2) * Math.PI * 2);
      const crack = Math.abs(fbm(n2, u, v, 8, 3) - 0.5) < 0.025 ? 0.55 : 1;
      const t = (0.55 + 0.45 * a) * (0.85 + 0.15 * strata) * crack;
      const k = (y * S + x) * 4;
      d[k] = 150 * t; d[k + 1] = 145 * t; d[k + 2] = 138 * t; d[k + 3] = 255;
    }
  });
  // Sand: feine Körnung + Rippel
  const sand = gen(37, (d, n, n2, rnd) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const a = fbm(n, u, v, 4, 3);
      const rip = 0.5 + 0.5 * Math.sin((u * 14 + a * 1.5 + v * 3) * Math.PI * 2);
      const t = 0.78 + 0.1 * rip + 0.12 * (rnd() - 0.5);
      const k = (y * S + x) * 4;
      d[k] = 210 * t; d[k + 1] = 190 * t; d[k + 2] = 150 * t; d[k + 3] = 255;
    }
  });
  // Schnee: weiche Verwehungen + Glitzer
  const snow = gen(53, (d, n, n2, rnd) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      const a = fbm(n, u, v, 4, 4);
      const t = 0.86 + 0.12 * a;
      const sp = rnd() < 0.004 ? 1.15 : 1;
      const k = (y * S + x) * 4;
      d[k] = clamp(232 * t * sp, 0, 255); d[k + 1] = clamp(238 * t * sp, 0, 255); d[k + 2] = clamp(248 * t * sp, 0, 255); d[k + 3] = 255;
    }
  });
  cache = {
    grass: toTexture(grass, 'grass'), rock: toTexture(rock, 'rock'), sand: toTexture(sand, 'sand'), snow: toTexture(snow, 'snow'),
    means: [meanLinear(grass), meanLinear(rock), meanLinear(sand), meanLinear(snow)],
  };
  return cache;
}

// Fassaden- und Dachtexturen (Canvas, 128–256 px)
let houseCache = null;
export function houseTextures() {
  if (houseCache) return houseCache;
  const mk = (w, h, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  const windows = (g, w, h, frame) => {
    // ein Fenster je 4 m × 3 m Feld
    g.fillStyle = frame; g.fillRect(w * 0.33, h * 0.28, w * 0.34, h * 0.44);
    g.fillStyle = '#2a3440'; g.fillRect(w * 0.36, h * 0.31, w * 0.28, h * 0.38);
    g.fillStyle = 'rgba(160,190,210,0.35)'; g.fillRect(w * 0.37, h * 0.32, w * 0.1, h * 0.16);
    g.fillStyle = frame; g.fillRect(w * 0.495, h * 0.31, w * 0.01, h * 0.38); g.fillRect(w * 0.36, h * 0.49, w * 0.28, h * 0.012);
  };
  const plaster = mk(128, 96, (g, w, h) => {
    g.fillStyle = '#e4dccb'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(${120 + Math.random() * 60},${110 + Math.random() * 50},90,0.06)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    windows(g, w, h, '#f4f1ea');
    g.fillStyle = 'rgba(80,70,60,0.18)'; g.fillRect(0, h - 6, w, 6);
  });
  const brick = mk(128, 96, (g, w, h) => {
    g.fillStyle = '#8a4a38'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 6) for (let x = (y / 6) % 2 ? -6 : 0; x < w; x += 12) {
      g.fillStyle = `rgb(${120 + Math.random() * 40},${55 + Math.random() * 20},${40 + Math.random() * 15})`;
      g.fillRect(x + 1, y + 1, 10, 4);
    }
    windows(g, w, h, '#ece6da');
  });
  const timber = mk(128, 96, (g, w, h) => {
    g.fillStyle = '#6e4a2c'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) { g.fillStyle = `rgba(30,18,8,${0.25 + Math.random() * 0.2})`; g.fillRect(x, 0, 1, h); }
    windows(g, w, h, '#efe6d2');
    g.fillStyle = '#b9472f'; for (let x = w * 0.34; x < w * 0.66; x += 6) g.fillRect(x, h * 0.72, 4, 5); // Blumenkasten
  });
  const tiles = mk(128, 128, (g, w, h) => {
    g.fillStyle = '#7a3428'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) for (let x = (y / 8) % 2 ? -5 : 0; x < w; x += 10) {
      const c = 90 + Math.random() * 40;
      g.fillStyle = `rgb(${c + 20},${c * 0.45},${c * 0.35})`;
      g.beginPath(); g.ellipse(x + 5, y + 5, 5, 4.5, 0, 0, Math.PI); g.fill();
    }
  });
  const slate = mk(128, 128, (g, w, h) => {
    g.fillStyle = '#3d3d42'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 7) for (let x = (y / 7) % 2 ? -6 : 0; x < w; x += 12) {
      const c = 50 + Math.random() * 25;
      g.fillStyle = `rgb(${c},${c},${c + 6})`; g.fillRect(x + 1, y + 1, 10, 5);
    }
  });
  const thatch = mk(128, 128, (g, w, h) => {
    g.fillStyle = '#a58c5c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { const x = Math.random() * w, y = Math.random() * h; g.strokeStyle = `rgba(${90 + Math.random() * 80},${70 + Math.random() * 60},40,0.5)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 3, y + 6 + Math.random() * 6); g.stroke(); }
  });
  houseCache = { plaster, brick, timber, tiles, slate, thatch };
  return houseCache;
}
