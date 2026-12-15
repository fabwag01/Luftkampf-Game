// Prozedurale, kachelbare Detailtexturen. Erzeugt in 256 px, ausgeliefert verkleinert
// (je nach Grafikstufe 64 oder 128 px) – spart Speicher und Bandbreite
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

// Verkleinern durch Mittelwert über Blöcke (bleibt kachelbar)
function shrink(data, to) {
  if (to >= S) return data;
  const f = S / to, out = new Uint8ClampedArray(to * to * 4);
  for (let y = 0; y < to; y++) for (let x = 0; x < to; x++) for (let c = 0; c < 4; c++) {
    let sum = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) sum += data[((y * f + j) * S + x * f + i) * 4 + c];
    out[(y * to + x) * 4 + c] = sum / (f * f);
  }
  return out;
}

function toTexture(data, name, size = S) {
  const t = new THREE.DataTexture(shrink(data, size), Math.min(size, S), Math.min(size, S), THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 2;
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

const cache = {};
export function terrainTextures(size = 128) {
  if (cache[size]) return cache[size];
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
  cache[size] = {
    grass: toTexture(grass, 'grass', size), rock: toTexture(rock, 'rock', size), sand: toTexture(sand, 'sand', size), snow: toTexture(snow, 'snow', size),
    means: [meanLinear(grass), meanLinear(rock), meanLinear(sand), meanLinear(snow)],
  };
  return cache[size];
}
