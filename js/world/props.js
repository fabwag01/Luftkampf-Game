// Low-Poly-Objekte für die Karten: flächig eingefärbte (facettierte) Geometrien mit Vertexfarben.
// Alles wird instanziert gezeichnet (ein Draw-Call pro Objektart), Material mit flatShading.
import * as THREE from 'three';
import { clamp } from '../util.js';

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const _c = new THREE.Color(), _c2 = new THREE.Color();
const _A = new THREE.Vector3(), _B = new THREE.Vector3(), _C = new THREE.Vector3(), _n = new THREE.Vector3(), _ctr = new THREE.Vector3(), _t = new THREE.Vector3();

// ------------------------------------------------------------------ Grundbausteine
// Flächenweise einfärben: col = Farbe oder fn(Mittelpunkt, Normale) → Farbe. vary = Helligkeitsstreuung je Fläche
function facet(geo, col, vary = 0.1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i += 3) {
    _A.fromBufferAttribute(p, i); _B.fromBufferAttribute(p, i + 1); _C.fromBufferAttribute(p, i + 2);
    _ctr.copy(_A).add(_B).add(_C).divideScalar(3);
    _n.subVectors(_B, _A).cross(_t.subVectors(_C, _A)).normalize();
    const base = typeof col === 'function' ? col(_ctr, _n) : col;
    if (base instanceof THREE.Color) _c.copy(base); else _c.set(base);
    _c.multiplyScalar(1 + (rnd() - 0.5) * vary);
    for (let k = 0; k < 3; k++) { arr[(i + k) * 3] = _c.r; arr[(i + k) * 3 + 1] = _c.g; arr[(i + k) * 3 + 2] = _c.b; }
  }
  for (const name of Object.keys(g.attributes)) if (name !== 'position') g.deleteAttribute(name);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
function merge(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}
// Ecken mit gleicher Position gleich verschieben (Polyeder in three.js sind nicht indiziert)
function jit(g, a, ay = a) {
  const p = g.attributes.position, m = new Map();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let o = m.get(k);
    if (!o) { o = [1 + (rnd() - 0.5) * a, 1 + (rnd() - 0.5) * ay, 1 + (rnd() - 0.5) * a]; m.set(k, o); }
    p.setXYZ(i, x * o[0], y * o[1], z * o[2]);
  }
  return g;
}
const at = (g, x, y, z, ry = 0, rx = 0, rz = 0) => { if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); if (ry) g.rotateY(ry); g.translate(x, y, z); return g; };
const box = (w, h, d, x, y, z, col, ry = 0, v = 0.06) => facet(at(new THREE.BoxGeometry(w, h, d), x, y, z, ry), col, v);
const cyl = (rt, rb, h, s, x, y, z, col, v = 0.08) => facet(at(new THREE.CylinderGeometry(rt, rb, h, s), x, y, z), col, v);
const cone = (r, h, s, x, y, z, col, ry = 0, v = 0.1) => facet(at(new THREE.ConeGeometry(r, h, s), x, y, z, ry), col, v);
const C = (hex) => new THREE.Color(hex);
const mixC = (a, b, t) => _c2.copy(C(a)).lerp(C(b), clamp(t, 0, 1)).clone();

// Satteldach (First entlang z), Unterkante bei y = 0
function gable(w, h, d, over, col) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2 - over, 0); s.lineTo(w / 2 + over, 0); s.lineTo(0, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d + 2 * over, bevelEnabled: false });
  g.translate(0, 0, -d / 2 - over);
  return g;
}
const roof = (w, h, d, over, y, col, ry = 0) => facet(at(gable(w, h, d, over), 0, y, 0, ry), col, 0.07);
// Walmdach / Pyramide über Rechteck w × d
function hip(w, h, d, y, col, sides = 4) {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, h, sides); g.rotateY(Math.PI / 4); g.scale(w, 1, d); g.translate(0, y + h / 2, 0);
  return facet(g, col, 0.08);
}
// Sparmodus: Fenster als flache Vierecke ohne Rahmen/Blumenkästen, Bäume aus gröberen Polyedern
let LITE = false;
const quad = (w, h, x, y, z, ry, col) => facet(at(new THREE.PlaneGeometry(w, h), x, y, z, ry), col, 0.04);
// Fenster an den Längsseiten (±x) und Giebelseiten (±z) eines Hauses
function windows(list, w, d, floors, glass, frame, opt = {}) {
  if (LITE) return windowsLite(list, w, d, floors, glass, opt);
  const fh = opt.fh ?? 2.8, y0 = opt.y0 ?? 1.5, ww = opt.ww ?? 0.9, wh = opt.wh ?? 1.15;
  for (let f = 0; f < floors; f++) {
    const y = y0 + f * fh;
    const nx = Math.max(1, Math.floor(d / 3));
    for (let i = 0; i < nx; i++) {
      const z = -d / 2 + (i + 0.5) * (d / nx);
      for (const sx of [-1, 1]) {
        if (opt.door && f === 0 && sx === 1 && i === Math.floor(nx / 2)) continue;
        if (frame) list.push(box(0.1, wh + 0.25, ww + 0.25, sx * (w / 2 + 0.03), y, z, frame, 0, 0));
        list.push(box(0.1, wh, ww, sx * (w / 2 + 0.07), y, z, glass, 0, 0.05));
        if (opt.flowers && f === 0) list.push(box(0.35, 0.3, ww + 0.2, sx * (w / 2 + 0.2), y - wh / 2 - 0.15, z, opt.flowers, 0, 0.2));
      }
    }
    if (opt.gableWin !== false) for (const sz of [-1, 1]) {
      if (frame) list.push(box(ww + 0.25, wh + 0.25, 0.1, 0, y, sz * (d / 2 + 0.03), frame, 0, 0));
      list.push(box(ww, wh, 0.1, 0, y, sz * (d / 2 + 0.07), glass, 0, 0.05));
    }
  }
  if (opt.door) list.push(box(0.12, 2.1, 1.1, w / 2 + 0.06, 1.05, 0, opt.door, 0, 0.05));
}

function windowsLite(list, w, d, floors, glass, opt) {
  const fh = opt.fh ?? 2.8, y0 = opt.y0 ?? 1.5, ww = opt.ww ?? 0.9, wh = opt.wh ?? 1.15;
  for (let f = 0; f < floors; f++) {
    const y = y0 + f * fh, nx = Math.max(1, Math.floor(d / 3));
    for (let i = 0; i < nx; i++) {
      const z = -d / 2 + (i + 0.5) * (d / nx);
      for (const sx of [-1, 1]) {
        if (opt.door && f === 0 && sx === 1 && i === Math.floor(nx / 2)) continue;
        list.push(quad(ww, wh, sx * (w / 2 + 0.05), y, z, sx * Math.PI / 2, glass));
      }
    }
    if (opt.gableWin !== false) for (const sz of [-1, 1]) list.push(quad(ww, wh, 0, y, sz * (d / 2 + 0.05), sz > 0 ? 0 : Math.PI, glass));
  }
  if (opt.door) list.push(quad(1.1, 2.1, w / 2 + 0.05, 1.05, 0, Math.PI / 2, opt.door));
}

// ------------------------------------------------------------------ Vegetation
export function treeGeos(lite = false) {
  seed = 4242;
  const D1 = lite ? 0 : 1; // Kronen-Detail
  const trunk = (h, r, col, s = 5) => cyl(r * 0.6, r, h, s, 0, h / 2, 0, col, 0.12);
  const leafy = (dark, light) => (p, n) => mixC(dark, light, 0.5 + 0.5 * n.y + (rnd() - 0.5) * 0.25);
  const blob = (r, d, x, y, z, sy, dark, light, a = 0.35) => facet(at(jit(new THREE.IcosahedronGeometry(r, d), a, a * 0.8).scale(1, sy, 1), x, y, z), leafy(dark, light), 0.14);
  const out = {};
  // Laubbaum: Hauptkrone + zwei Nebenkronen, kleiner Ast
  out.oak = merge([trunk(4.4, 0.42, 0x5a4330), box(0.25, 0.25, 2.2, 0.9, 3.6, 0, 0x5a4330, 0.6, 0.1),
    blob(3.2, D1, 0, 6.9, 0, 0.85, 0x2b4a1d, 0x6c9a3d), blob(2.2, 0, 1.9, 7.4, 0.9, 0.85, 0x2f521f, 0x76a443), blob(2.1, 0, -1.7, 7.0, -1.0, 0.85, 0x2b4a1d, 0x6a983c)]);
  // runder Laubbaum (etwas gelblicher)
  out.oak2 = merge([trunk(3.8, 0.38, 0x5e4632), blob(3.4, D1, 0, 6.6, 0, 0.92, 0x3a521d, 0x8aa645), blob(1.8, 0, 1.2, 8.8, -0.6, 0.9, 0x3d5720, 0x92ad4c)]);
  // Pappel: schmal und hoch
  out.poplar = merge([trunk(2.6, 0.3, 0x6b5a44), blob(1.8, D1, 0, 7.8, 0, 2.7, 0x2e4d1f, 0x6f9b3c, 0.25)]);
  // Waldkiefer: hoher Stamm, flache Schirmkrone
  out.pine = merge([trunk(9, 0.32, 0x8a5536), blob(2.6, 0, 0.3, 9.6, 0, 0.5, 0x1f3a1b, 0x4b6c31), blob(1.9, 0, -1.1, 8.6, 0.7, 0.5, 0x1f3a1b, 0x48682f)]);
  // Fichte: gestufte Kegel
  const firTiers = (snow) => {
    const l = [trunk(2.6, 0.3, 0x3f2e22)];
    const tiers = lite ? 3 : 4;
    for (let i = 0; i < tiers; i++) {
      const r = 2.7 - i * (lite ? 0.75 : 0.55), h = 3.6 - i * 0.3, y = 3.0 + i * (lite ? 2.8 : 2.15);
      const g = jit(new THREE.ConeGeometry(r, h, lite ? 6 : 7), 0.16, 0.05); g.rotateY(rnd() * 3); g.translate(0, y, 0);
      l.push(facet(g, (p, n) => (snow && n.y > 0.3 && rnd() < 0.85 ? C(0xe6edf2) : mixC(0x15301a, 0x3b6136, 0.35 + 0.5 * n.y + (p.y - y) * 0.08)), 0.12));
    }
    return merge(l);
  };
  out.fir = firTiers(false);
  out.firSnow = firTiers(true);
  // Palme: gebogener, geringelter Stamm, gefaltete Wedel, Kokosnüsse
  {
    const l = [];
    let x = 0, y = 0;
    for (let i = 0; i < 5; i++) {
      const tilt = 0.12 + i * 0.06;
      const g = new THREE.CylinderGeometry(0.22, 0.27, 2.4, 5); g.rotateZ(-tilt); g.translate(x + Math.sin(tilt) * 1.2, y + Math.cos(tilt) * 1.2, 0);
      l.push(facet(g, i % 2 ? 0x7b6548 : 0x68553c, 0.1));
      x += Math.sin(tilt) * 2.35; y += Math.cos(tilt) * 2.35;
    }
    const top = new THREE.Vector3(x, y, 0);
    const nf = lite ? 5 : 7, ns = lite ? 2 : 3;
    for (let k = 0; k < nf; k++) {
      const ang = (k / nf) * Math.PI * 2 + rnd() * 0.3, len = 5.2 + rnd() * 1.2, lift = 0.5 + rnd() * 0.5;
      const pts = [], pos = [];
      for (let j = 0; j <= ns; j++) { const t = j / ns; pts.push([t * len, lift * Math.sin(t * Math.PI * 0.9) * 1.6 - t * t * 2.6, Math.sin(t * Math.PI) * 0.85 * (1 - t * 0.3)]); }
      for (let j = 0; j < ns; j++) {
        const [x0, y0, w0] = pts[j], [x1, y1, w1] = pts[j + 1];
        const fold = 0.25;
        const S0 = [x0, y0, 0], S1 = [x1, y1, 0], L0 = [x0, y0 - fold * w0, w0], L1 = [x1, y1 - fold * w1, w1], R0 = [x0, y0 - fold * w0, -w0], R1 = [x1, y1 - fold * w1, -w1];
        for (const tri of [[S0, L0, S1], [L0, L1, S1], [S0, S1, R0], [R0, S1, R1]]) {
          for (const v of tri) pos.push(...v);
          for (const v of [tri[0], tri[2], tri[1]]) pos.push(...v); // Rückseite
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.rotateY(ang); g.translate(top.x, top.y, top.z);
      l.push(facet(g, (p, n) => mixC(0x2e5a1c, 0x86ab3c, 0.3 + 0.5 * Math.abs(n.y) + (p.y - top.y) * 0.1), 0.12));
    }
    for (let k = 0; k < (lite ? 0 : 3); k++) l.push(facet(at(new THREE.IcosahedronGeometry(0.42, 0), top.x + Math.cos(k * 2.1) * 0.4, top.y - 0.5, Math.sin(k * 2.1) * 0.4), 0x5a4020, 0.1));
    out.palm = merge(l);
  }
  // Urwaldriese: Brettwurzeln, breite flache Krone
  out.jungle = merge([trunk(8, 0.45, 0x52412e),
    box(0.15, 2.2, 1.6, 0.6, 1.1, 0, 0x52412e, 0), box(0.15, 2.0, 1.4, -0.5, 1.0, 0.3, 0x52412e, 2.1), box(0.15, 1.8, 1.4, 0, 0.9, -0.6, 0x52412e, 4.2),
    blob(4.6, D1, 0, 9.4, 0, 0.45, 0x163a14, 0x3f7429), blob(3.0, 0, 2.6, 7.6, 1.6, 0.55, 0x1a4417, 0x4a7f2e), blob(2.8, 0, -2.4, 8.2, -1.3, 0.55, 0x1a4417, 0x467a2b)]);
  // Busch
  out.bush = merge([blob(1.6, 0, 0, 0.9, 0, 0.7, 0x2d4a1e, 0x6a8f3c, 0.4), blob(1.1, 0, 1.0, 0.7, 0.5, 0.75, 0x31501f, 0x6f963f, 0.4)]);
  return out;
}

export function rockGeos() {
  seed = 777;
  const rc = (p, n) => mixC(0x6a655e, 0xa7a196, 0.45 + 0.45 * n.y);
  return {
    rock: merge([facet(jit(new THREE.DodecahedronGeometry(1, 0), 0.45, 0.4).scale(1.3, 0.75, 1).translate(0, 0.35, 0), rc, 0.14)]),
    rock2: merge([facet(jit(new THREE.IcosahedronGeometry(1, 0), 0.5, 0.4).scale(1, 0.9, 1.2).translate(0, 0.4, 0), rc, 0.14),
      facet(jit(new THREE.DodecahedronGeometry(0.6, 0), 0.4).translate(1.0, 0.2, 0.5), rc, 0.14)]),
  };
}

// ------------------------------------------------------------------ Gebäude
const GLASS = 0x2a3542, WHITE = 0xece8de;
export function buildingGeos(lite = false) {
  seed = 99;
  LITE = lite;
  const g = {};
  // --- Kanalküste
  const cottage = (w, h, d, wall, roofCol, opt = {}) => {
    const l = [box(w, h, d, 0, h / 2, 0, wall, 0, 0.05)];
    if (opt.hip) l.push(hip(w + 1.0, opt.rh ?? 3.2, d + 1.0, h, roofCol));
    else l.push(roof(w, opt.rh ?? 3.2, d, 0.45, h, roofCol));
    const chimX = opt.hip ? 0 : w * 0.18;
    l.push(box(0.8, 2.4, 0.8, chimX, h + (opt.rh ?? 3.2) * 0.75, -d * 0.3, opt.chim ?? 0x7a4a3a, 0, 0.05));
    windows(l, w, d, h > 5.5 ? 2 : 1, GLASS, opt.frame ?? WHITE, { door: opt.door ?? 0x3a2a20, fh: 2.8, flowers: opt.flowers });
    return merge(l);
  };
  g.kBrick = cottage(7, 5.6, 9, 0x9a5a44, 0x4c525a);
  g.kWhite = cottage(6.5, 5.6, 8, 0xe6dfcd, 0xa4503a, { chim: 0xb0a89a });
  g.kCottage = cottage(6, 3.2, 9, 0xe0d2b0, 0xa88d55, { hip: true, rh: 3.6, frame: 0x5a4632 });
  {
    const l = [box(6.5, 7.5, 18, 0, 3.75, 0, 0xa06b55, 0, 0.04), roof(6.5, 2.8, 18, 0.3, 7.5, 0x4a5058)];
    for (const z of [-6, 0, 6]) { l.push(box(0.12, 7.6, 0.4, 3.3, 3.8, z + 3, 0xd8d0c0, 0, 0)); l.push(box(0.9, 2, 0.9, 1.2, 9.4, z, 0x7a4a3a, 0, 0.05)); }
    windows(l, 6.5, 18, 2, GLASS, WHITE, { door: 0x2a3a4a, gableWin: false });
    g.kTerrace = merge(l);
  }
  // Scheune mit Mansarddach
  {
    const s = new THREE.Shape(); const w = 5.5;
    s.moveTo(-w - 0.4, 0); s.lineTo(w + 0.4, 0); s.lineTo(w * 0.62, 3.2); s.lineTo(0, 5.2); s.lineTo(-w * 0.62, 3.2); s.closePath();
    const r = new THREE.ExtrudeGeometry(s, { depth: 17, bevelEnabled: false }); r.translate(0, 5, -8.5);
    g.barn = merge([box(11, 5, 16, 0, 2.5, 0, 0x8e3b2c, 0, 0.05), facet(r, (p, n) => (Math.abs(n.z) > 0.9 ? C(0x8e3b2c) : C(0x55585a)), 0.06),
      box(3.6, 3.8, 0.15, 0, 1.9, 8.05, 0x5a3424, 0, 0.03), box(0.12, 3.9, 0.2, 0, 1.95, 8.15, WHITE, 0, 0), box(3.7, 0.15, 0.2, 0, 3.9, 8.15, WHITE, 0, 0)]);
  }
  g.hay = merge([facet(at(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 7), 0, 0.75, 0, 0, Math.PI / 2), 0xd6bb6a, 0.12)]);
  // Windmühle (Rotor separat, dreht sich)
  {
    const l = [cyl(2.6, 3.8, 12, 8, 0, 6, 0, 0xe3dccb, 0.06), cyl(4.4, 4.4, 0.5, 8, 0, 4.5, 0, 0x6a4a30, 0.05),
      cone(3.1, 3.6, 8, 0, 13.8, 0, 0x4a4038, 0, 0.08), box(1.2, 2.2, 0.2, 0, 1.1, 3.6, 0x4a3424, 0, 0)];
    for (let i = 0; i < 3; i++) l.push(box(0.8, 1.0, 0.2, Math.sin(i * 2.1) * 3.1, 3 + i * 3.2, Math.cos(i * 2.1) * 3.1, GLASS, i * 2.1, 0));
    g.windmill = merge(l);
    const r = [cyl(0.5, 0.5, 1.4, 6, 0, 0, 0, 0x3a3028).rotateX(Math.PI / 2)];
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const arm = box(0.35, 7.5, 0.25, 0, 4.2, 0, 0x5a4a3a, 0, 0); arm.rotateZ(a); r.push(arm);
      const sail = box(1.6, 6, 0.08, 1.0, 4.8, 0.15, 0xeee6d2, 0, 0.04); sail.rotateZ(a); r.push(sail);
    }
    g.windRotor = merge(r);
  }
  // Bunker (Sechseck, Sehschlitz)
  g.bunker = merge([cyl(3.2, 3.6, 2.6, 6, 0, 1.3, 0, 0x8f8b80, 0.08), cyl(3.9, 3.9, 0.5, 6, 0, 2.8, 0, 0x7d7a70, 0.05),
    box(5.6, 0.35, 0.6, 0, 1.9, 3.0, 0x1a1a1a, 0, 0), box(5.6, 0.35, 0.6, 0, 1.9, -3.0, 0x1a1a1a, Math.PI / 3, 0)]);
  // Fischerboot
  {
    const h = new THREE.BoxGeometry(3.2, 1.6, 10, 1, 1, 2); const p = h.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = p.getZ(i), y = p.getY(i); if (z < -4.9) p.setX(i, p.getX(i) * 0.08); if (y < 0) p.setX(i, p.getX(i) * 0.55); }
    h.translate(0, 0.5, 0);
    g.boat = merge([facet(h, (q, n) => (q.y < 0.3 ? C(0x3a4a5a) : C(0xb8442e)), 0.08), box(2.2, 1.8, 2.6, 0, 2.2, 1.8, WHITE, 0, 0.05),
      box(2.5, 0.2, 3.0, 0, 3.2, 1.8, 0x3a3a3a, 0, 0), cyl(0.1, 0.12, 6, 4, 0, 4, -1.5, 0x4a3a2a, 0)]);
  }
  // Steinkirche mit Turmhelm
  {
    const wall = 0x9d968a;
    const l = [box(9, 8, 20, 0, 4, 0, wall, 0, 0.05), roof(9, 5, 20, 0.4, 8, 0x4a4f57), box(5.5, 20, 5.5, 0, 10, -12.5, wall, 0, 0.05),
      cone(4.1, 12, 4, 0, 26, -12.5, 0x3e4248, Math.PI / 4, 0.06), box(1.6, 1.6, 0.2, 0, 16, -15.3, WHITE, 0, 0)];
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) l.push(box(0.12, 3, 1.2, s * 4.56, 4.2, -7 + i * 3.5, 0x3a4a5a, 0, 0));
    g.church = merge(l);
  }
  // --- Alpen
  const chalet = (w, d, lower, upper, roofC, flowers) => {
    const l = [box(w, 2.8, d, 0, 1.4, 0, lower, 0, 0.05), box(w + 0.2, 2.8, d + 0.2, 0, 4.2, 0, upper, 0, 0.06), roof(w, 2.4, d, 1.6, 5.6, roofC)];
    // Balkon an der Giebelseite
    l.push(box(w * 0.9, 0.2, 1.3, 0, 3.05, d / 2 + 0.75, 0x5a3820, 0, 0), box(w * 0.9, 0.9, 0.12, 0, 3.6, d / 2 + 1.35, 0x6a4428, 0, 0.05));
    windows(l, w, d, 2, GLASS, WHITE, { door: 0x4a2e1a, fh: 2.8, y0: 1.5, flowers });
    l.push(box(0.7, 1.8, 0.7, w * 0.2, 7.2, -d * 0.25, 0xb0a89a, 0, 0.05));
    return merge(l);
  };
  g.aChalet = chalet(8, 10, 0xa39b8e, 0x7a4e2e, 0x5b5048, 0xc0343a);
  g.aChalet2 = chalet(7, 9, 0xe8e2d4, 0x6e4426, 0x6a5a4e, 0xd85a8a);
  g.aBarn = merge([box(4.5, 3.2, 5.5, 0, 1.6, 0, 0x5e3f28, 0, 0.12), roof(4.5, 1.8, 5.5, 0.6, 3.2, 0x6a625a), box(0.12, 1.8, 1.4, 2.3, 0.9, 0, 0x3a2818, 0, 0)]);
  {
    const wall = 0xeee9de;
    const l = [box(8, 9, 16, 0, 4.5, 0, wall, 0, 0.04), roof(8, 4, 16, 0.4, 9, 0x5a4a40), box(5, 18, 5, 0, 9, -10.5, wall, 0, 0.04)];
    const on = new THREE.LatheGeometry([[0.01, 0], [2.9, 0.4], [3.4, 1.8], [2.6, 3.4], [1.0, 4.6], [0.5, 5.6], [0.5, 6.4], [0.01, 6.6]].map(([r, y]) => new THREE.Vector2(r, y)), 8);
    on.translate(0, 18, -10.5);
    l.push(facet(on, 0x3f6b58, 0.06), cyl(0.12, 0.12, 2.5, 4, 0, 25.8, -10.5, 0xc8a040, 0), box(1.5, 1.5, 0.2, 0, 14.5, -13.1, 0x2a2a2a, 0, 0));
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) l.push(box(0.12, 2.6, 1.1, s * 4.06, 5, -5 + i * 3.6, 0x3a4a5a, 0, 0));
    g.onionChurch = merge(l);
  }
  g.pylon = merge([facet(at(new THREE.CylinderGeometry(0.5, 1.8, 22, 4), 0, 11, 0, Math.PI / 4), 0x8a8e92, 0.06), box(7, 0.6, 1, 0, 22, 0, 0x6a6e72, 0, 0.04)]);
  g.station = merge([box(10, 6, 12, 0, 3, 0, 0xb8b0a2, 0, 0.05), roof(10, 2.5, 12, 0.8, 6, 0x5a5048), box(9, 3, 0.2, 0, 3, 6.1, GLASS, 0, 0)]);
  g.gondola = merge([box(2.4, 2.2, 3.2, 0, -3.2, 0, 0xc03a2e, 0, 0.05), box(2.45, 0.8, 3.25, 0, -2.8, 0, GLASS, 0, 0), cyl(0.06, 0.06, 2.4, 4, 0, -1.1, 0, 0x3a3a3a, 0)]);
  // --- Pazifik
  const stilts = (l, w, d, hgt) => { for (const sx of [-1, 1]) for (const sz of [-1, 1]) l.push(cyl(0.15, 0.18, hgt, 4, sx * (w / 2 - 0.3), hgt / 2, sz * (d / 2 - 0.3), 0x5a4630, 0.1)); };
  {
    const l = []; stilts(l, 5, 5, 1.8);
    l.push(box(6, 0.3, 6, 0, 1.9, 0, 0x8a6a44, 0, 0.08), box(4.6, 2.4, 4.6, 0, 3.25, 0, 0xc9a86a, 0, 0.08), hip(6.6, 3.2, 6.6, 4.45, 0xb09358), box(1, 1.7, 0.12, 0, 2.9, 2.36, 0x3a2a1a, 0, 0));
    g.pStilt = merge(l);
  }
  {
    const l = []; stilts(l, 5, 11, 1.6);
    l.push(box(5.6, 0.3, 11.6, 0, 1.75, 0, 0x8a6a44, 0, 0.08), box(4.6, 2.2, 10.4, 0, 3.0, 0, 0xc2a064, 0, 0.08), roof(4.6, 3.6, 10.4, 0.8, 4.1, 0xaa8e52));
    g.pLong = merge(l);
  }
  g.pHut = merge([cyl(2.4, 2.6, 2.4, 8, 0, 1.2, 0, 0xc9a86a, 0.08), cone(3.6, 3.4, 8, 0, 4.1, 0, 0xb09358, 0, 0.1), box(1, 1.7, 0.12, 0, 0.85, 2.5, 0x3a2a1a, 0, 0)]);
  {
    const h = new THREE.BoxGeometry(0.9, 0.5, 6.5, 1, 1, 2); const p = h.attributes.position;
    for (let i = 0; i < p.count; i++) { const z = Math.abs(p.getZ(i)); if (z > 3.2) p.setX(i, p.getX(i) * 0.1); if (p.getY(i) < 0) p.setX(i, p.getX(i) * 0.6); }
    h.translate(0, 0.25, 0);
    g.canoe = merge([facet(h, 0x6a4a2c, 0.1), box(0.08, 0.08, 4, 1.4, 0.35, 0, 0x5a4630, 0, 0), box(1.4, 0.08, 0.08, 0.7, 0.35, -1.2, 0x5a4630, 0, 0), box(1.4, 0.08, 0.08, 0.7, 0.35, 1.2, 0x5a4630, 0, 0)]);
  }
  g.tower = merge([box(5, 9, 5, 0, 4.5, 0, 0xc8c0aa, 0, 0.05), box(6.4, 2.8, 6.4, 0, 10.4, 0, GLASS, 0, 0.05), box(7.2, 0.5, 7.2, 0, 12.05, 0, 0x5a5a50, 0, 0),
    box(7.4, 0.25, 7.4, 0, 9, 0, 0x6a6a60, 0, 0), cyl(0.08, 0.08, 4, 4, 2.5, 14.2, 2.5, 0x3a3a3a, 0)]);
  g.tent = merge([roof(4.5, 2.6, 6, 0.1, 0, 0x6b6a48), box(0.1, 1.6, 1.2, 0, 0.8, 3.06, 0x3a3a2a, 0, 0)]);
  g.tank = merge([cyl(3.5, 3.5, 5, 10, 0, 2.5, 0, 0xb8b4a8, 0.05), cone(3.6, 0.8, 10, 0, 5.4, 0, 0x9a968a, 0, 0.05)]);
  {
    const ring = new THREE.TorusGeometry(3.4, 0.7, 4, 9); ring.rotateX(Math.PI / 2); ring.translate(0, 0.5, 0);
    const l = [facet(ring, 0xa89a72, 0.12), cyl(0.7, 0.9, 1.2, 6, 0, 0.9, 0, 0x4a5040, 0.05), box(1.4, 0.8, 1.4, 0, 1.7, 0, 0x4a5040, 0, 0.05)];
    for (const s of [-1, 1]) l.push(at(cyl(0.09, 0.09, 4, 4, 0, 0, 0, 0x2a2c2a, 0), s * 0.35, 2.6, -1.6, 0, -1.0));
    g.flak = merge(l);
  }
  g.crates = merge([box(1.6, 1.2, 1.6, 0, 0.6, 0, 0x7a6a44, 0, 0.12), box(1.6, 1.2, 1.6, 1.75, 0.6, 0.2, 0x6f6040, 0.15, 0.12), box(1.6, 1.2, 1.6, 0.8, 1.8, 0.1, 0x7a6a44, -0.1, 0.12),
    cyl(0.45, 0.45, 1.1, 7, -1.4, 0.55, 0.6, 0x5a6a4a, 0.1), cyl(0.45, 0.45, 1.1, 7, -1.4, 0.55, -0.5, 0x6a4a3a, 0.1)]);
  g.radarBase = merge([facet(at(new THREE.CylinderGeometry(0.6, 2.4, 12, 4), 0, 6, 0, Math.PI / 4), 0x7a7e6e, 0.06), box(3, 2, 3, 0, 13, 0, 0x5a5e50, 0, 0.05), box(8, 2.8, 5, 5, 1.4, 4, 0x6a6a5a, 0, 0.05)]);
  {
    const d = new THREE.SphereGeometry(4, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2.6); d.rotateX(-Math.PI / 2); d.translate(0, 0, 1.2);
    const dd = facet(d, 0xc8ccc8, 0.06); const back = dd.clone(); // Rückseite sichtbar machen
    const pb = back.attributes.position.array; for (let i = 0; i < pb.length; i += 9) for (let k = 0; k < 3; k++) { const t = pb[i + 3 + k]; pb[i + 3 + k] = pb[i + 6 + k]; pb[i + 6 + k] = t; }
    g.radarDish = merge([dd, back, box(0.3, 0.3, 2.2, 0, 0, 1.6, 0x3a3a3a, 0, 0), cyl(0.4, 0.4, 1.2, 6, 0, -0.8, 0, 0x4a4a4a, 0)]);
  }
  LITE = false;
  return g;
}

// Leuchtturm, Burg, Staumauer-Segment
export function landmarkGeos() {
  seed = 31;
  const g = {};
  {
    const l = [];
    const H = 26;
    for (let i = 0; i < 6; i++) {
      const y0 = (i / 6) * H, y1 = ((i + 1) / 6) * H, r0 = 4 - (i / 6) * 1.5, r1 = 4 - ((i + 1) / 6) * 1.5;
      l.push(cyl(r1, r0, y1 - y0, 8, 0, (y0 + y1) / 2, 0, i % 2 ? 0xb8302a : 0xf0ece4, 0.04));
    }
    l.push(cyl(3.4, 3.4, 0.4, 8, 0, H + 0.2, 0, 0x2a2a2a, 0), cyl(1.9, 1.9, 2.8, 8, 0, H + 1.8, 0, 0xffe9a0, 0), cone(2.4, 2.2, 8, 0, H + 4.3, 0, 0x2a2a2a, 0, 0));
    l.push(box(8, 4, 6, 7, 2, 0, WHITE, 0, 0.04), roof(6, 2.2, 8, 0.3, 4, 0xa4503a, Math.PI / 2).translate(7, 0, 0));
    g.lighthouse = merge(l);
  }
  {
    const l = [], W = 0xb8ad98, Wd = 0xa59a86, R = 0x5a3a30;
    l.push(box(16, 32, 16, 0, 16, 0, W, 0, 0.05), hip(16.5, 10, 16.5, 32, R));
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const tx = Math.cos(a) * 36, tz = Math.sin(a) * 36;
      l.push(cyl(5, 5.5, 22, 8, tx, 11, tz, W, 0.05), cone(6.5, 9, 8, tx, 26.5, tz, R, 0, 0.06));
      const b = (k / 4) * Math.PI * 2;
      const cx = Math.cos(b + Math.PI / 4) * 25.5, cz = Math.sin(b + Math.PI / 4) * 25.5;
      const wall = box(4, 14, 48, 0, 7, 0, Wd, 0, 0.05); wall.rotateY(-(b + Math.PI / 4)); wall.translate(cx, 0, cz); l.push(wall);
      for (let m = -5; m <= 5; m++) {
        const cr = box(1.6, 1.6, 2.4, 0, 14.8, m * 4.2, Wd, 0, 0.06); cr.rotateY(-(b + Math.PI / 4)); cr.translate(cx, 0, cz); l.push(cr);
      }
    }
    for (let m = 0; m < 4; m++) for (const s of [-1, 1]) l.push(box(1.8, 1.6, 2.4, s * 8.3, 32.6, -6 + m * 4, W, 0, 0.06));
    l.push(box(2.4, 3.2, 0.3, 0, 12, 8.05, GLASS, 0, 0), box(2.4, 3.2, 0.3, 0, 22, 8.05, GLASS, 0, 0));
    g.castle = merge(l);
  }
  return g;
}

// ------------------------------------------------------------------ Instanzierung
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
export class PropSet {
  constructor(scene, mat) { this.scene = scene; this.mat = mat; this.items = new Map(); this.meshes = {}; }
  add(key, geo, x, y, z, ry = 0, s = 1, col = null, sy = s) {
    let it = this.items.get(key);
    if (!it) { it = { geo, list: [] }; this.items.set(key, it); }
    it.list.push([x, y, z, ry, s, sy, col]);
    return it.list.length - 1;
  }
  build() {
    const color = new THREE.Color();
    for (const [key, it] of this.items) {
      const im = new THREE.InstancedMesh(it.geo, this.mat, it.list.length);
      it.list.forEach(([x, y, z, ry, s, sy, col], i) => {
        _q.setFromAxisAngle(_up, ry); _s.set(s, sy, s); _p.set(x, y, z);
        _m4.compose(_p, _q, _s); im.setMatrixAt(i, _m4);
        if (col !== null) im.setColorAt(i, col instanceof THREE.Color ? col : color.set(col));
        else im.setColorAt(i, color.setRGB(1, 1, 1));
      });
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.scene.add(im);
      this.meshes[key] = im;
    }
  }
}
