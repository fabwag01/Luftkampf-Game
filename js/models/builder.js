// Geometrie-Baukasten für prozedurale Flugzeugmodelle
// Konvention: Nase zeigt nach -Z, oben = +Y, rechts = +X. Einheiten: Meter.
import * as THREE from 'three';
import { clamp } from '../util.js';

// ---------------------------------------------------------------- Profile (Rumpf-Querschnitte)
// keys: [{z, w, ht, hb, yc, n}] – Halbbreite, Höhe über/unter Mitte, Mittel-Y, Superellipsen-Exponent
// Detailstufe der Modell-Unterteilung (1 = voll; Niedrig/Mittel: gröber, deutlich weniger Dreiecke)
let DET = 1;
export function setDetail(f) { DET = f; }
const segN = (n, min, step = 1) => Math.max(min, Math.round((n * DET) / step) * step);

export function makeProfile(keys) {
  keys = keys.slice().sort((a, b) => a.z - b.z);
  const props = ['w', 'ht', 'hb', 'yc', 'n'];
  const N = keys.length;
  const tang = keys.map((k, i) => {
    const t = {};
    const a = keys[Math.max(0, i - 1)], b = keys[Math.min(N - 1, i + 1)];
    for (const p of props) {
      const dz = b.z - a.z;
      t[p] = dz > 1e-6 ? (b[p] - a[p]) / dz : 0;
    }
    return t;
  });
  const f = (z) => {
    if (z <= keys[0].z) return { ...keys[0], z };
    if (z >= keys[N - 1].z) return { ...keys[N - 1], z };
    let i = 0;
    while (keys[i + 1].z < z) i++;
    const k1 = keys[i], k2 = keys[i + 1];
    const h = k2.z - k1.z;
    const t = (z - k1.z) / h, t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    const o = { z };
    for (const p of props) {
      // Tangenten begrenzen gegen Überschwingen
      let m1 = tang[i][p], m2 = tang[i + 1][p];
      const d = (k2[p] - k1[p]) / h;
      if (d === 0) { m1 = 0; m2 = 0; }
      o[p] = h00 * k1[p] + h10 * h * m1 + h01 * k2[p] + h11 * h * m2;
    }
    o.w = Math.max(o.w, 0.002); o.ht = Math.max(o.ht, 0.002); o.hb = Math.max(o.hb, 0.002);
    o.n = Math.max(o.n, 1.2);
    return o;
  };
  f.keys = keys;
  return f;
}

export function sePoint(pr, theta) {
  const s = Math.sin(theta), c = Math.cos(theta);
  const e = 2 / pr.n;
  const x = pr.w * Math.sign(s) * Math.pow(Math.abs(s), e);
  const h = c >= 0 ? pr.ht : pr.hb;
  const y = pr.yc + h * Math.sign(c) * Math.pow(Math.abs(c), e);
  return [x, y];
}

// x-Koordinate auf der Superellipse bei gegebener Höhe y (für anliegende Abziehbilder)
export function seXAt(pr, y) {
  const h = y >= pr.yc ? pr.ht : pr.hb;
  const v = clamp(Math.abs(y - pr.yc) / h, 0, 0.995);
  return pr.w * Math.pow(1 - Math.pow(v, pr.n), 1 / pr.n);
}

// Rumpf durch Querschnitte "loften"
export function loft(profile, o = {}) {
  const z0 = o.z0 ?? profile.keys[0].z, z1 = o.z1 ?? profile.keys[profile.keys.length - 1].z;
  const nL = segN(o.nLong ?? 60, 10), nR = segN(o.nRad ?? 40, 12, 4);
  const pos = [], idx = [];
  const zs = [];
  for (let i = 0; i <= nL; i++) {
    let t = i / nL;
    if (o.ease) t = 0.5 - 0.5 * Math.cos(Math.PI * t);
    zs.push(z0 + (z1 - z0) * t);
  }
  const t0 = o.thetaStart ?? 0, t1 = o.thetaEnd ?? Math.PI * 2;
  for (let i = 0; i <= nL; i++) {
    const pr = profile(zs[i]);
    for (let j = 0; j <= nR; j++) {
      const th = t0 + (t1 - t0) * (j / nR);
      const [x, y] = sePoint(pr, th);
      pos.push(x, y, zs[i]);
    }
  }
  const W = nR + 1;
  for (let i = 0; i < nL; i++) {
    for (let j = 0; j < nR; j++) {
      const a = i * W + j, b = (i + 1) * W + j, c = i * W + j + 1, d = (i + 1) * W + j + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // Naht glätten
  if (t1 - t0 >= Math.PI * 2 - 1e-6) {
    const n = geo.attributes.normal;
    for (let i = 0; i <= nL; i++) {
      const a = i * W, b = i * W + nR;
      const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
      const l = Math.hypot(x, y, z) || 1;
      n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l);
    }
  }
  const parts = [geo];
  if (o.capStart) parts.push(capRing(profile(z0), z0, nR, true));
  if (o.capEnd) parts.push(capRing(profile(z1), z1, nR, false));
  if (parts.length > 1) geo = mergeGeos(parts);
  return geo;
}

function capRing(pr, z, nR, front) {
  const pos = [pr.w * 0, pr.yc, z];
  const nrm = [0, 0, front ? -1 : 1];
  for (let j = 0; j <= nR; j++) {
    const [x, y] = sePoint(pr, (j / nR) * Math.PI * 2);
    pos.push(x, y, z); nrm.push(0, 0, front ? -1 : 1);
  }
  const idx = [];
  for (let j = 0; j < nR; j++) {
    if (front) idx.push(0, j + 1, j + 2); else idx.push(0, j + 2, j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

// ---------------------------------------------------------------- Tragflächen
export function airfoil(u, t, m) {
  u = clamp(u, 0, 1);
  const yt = 5 * t * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u * u * u - 0.1036 * u * u * u * u);
  const p = 0.4;
  const yc = m === 0 ? 0 : (u < p ? (m / (p * p)) * (2 * p * u - u * u) : (m / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * u - u * u));
  return [yc + yt, yc - yt, yc];
}

/**
 * Flügel/Leitwerk erzeugen.
 * o: { side:±1, x0, span, chord(s), le(s), y0, dihedral, thick(s), camber, twist(s),
 *      nSpan, nChord, cuts:[{s0,s1,frac,name}], tipCap, rootCap, matrix (Matrix4), sweepY(s) }
 * Rückgabe: { geo, surfaces:[{name, geo, hingeA, hingeB}], point(s,u,upper) }
 */
export function buildWing(o) {
  const side = o.side ?? 1;
  const nSpan = segN(o.nSpan ?? 36, 8), nChord = segN(o.nChord ?? 18, 8);
  const thick = typeof o.thick === 'function' ? o.thick : () => o.thick ?? 0.12;
  const twist = o.twist ?? (() => 0);
  const camber = o.camber ?? 0.0;
  const dih = Math.tan(o.dihedral ?? 0);
  const yExtra = o.yOff ?? (() => 0);
  const mat = o.matrix ?? null;
  const tipPow = o.tipCluster ?? 1.5;

  const tmp = new THREE.Vector3();
  function point(s, u, upper) {
    const c = o.chord(s);
    const zLE = o.le(s);
    const sp = s * o.span;
    const yB = (o.y0 ?? 0) + sp * dih + yExtra(s);
    const [yu, yl] = airfoil(u, thick(s), camber);
    const ya = upper === 'c' ? (yu + yl) / 2 : upper ? yu : yl;
    let z = zLE + u * c, y = yB + ya * c;
    const tw = twist(s);
    if (tw) {
      const zq = zLE + 0.25 * c;
      const dz = z - zq, dy = y - yB;
      z = zq + dz * Math.cos(tw) + dy * Math.sin(tw);
      y = yB + dy * Math.cos(tw) - dz * Math.sin(tw);
    }
    tmp.set(side * ((o.x0 ?? 0) + sp), y, z);
    if (mat) tmp.applyMatrix4(mat);
    return tmp.clone();
  }

  // Stationen
  const cuts = o.cuts ?? [];
  const sBase = [];
  for (let i = 0; i <= nSpan; i++) {
    const u = i / nSpan;
    sBase.push(1 - Math.pow(1 - u, tipPow));
  }
  const bounds = [];
  for (const c of cuts) { bounds.push({ s: c.s0, type: 'start', c }); bounds.push({ s: c.s1, type: 'end', c }); }
  const inCut = (s) => cuts.find((c) => s > c.s0 + 1e-5 && s < c.s1 - 1e-5);
  const stations = [];
  const all = sBase.filter((s) => !bounds.some((b) => Math.abs(b.s - s) < 1e-3)).map((s) => ({ s, type: 'base' }))
    .concat(bounds).sort((a, b) => a.s - b.s);
  for (const e of all) {
    if (e.type === 'base') {
      const c = inCut(e.s);
      stations.push({ s: e.s, a: 0, b: c ? c.frac : 1 });
    } else if (e.type === 'start') {
      stations.push({ s: e.s, a: 0, b: 1 }, { s: e.s, a: 0, b: e.c.frac });
    } else {
      stations.push({ s: e.s, a: 0, b: e.c.frac }, { s: e.s, a: 0, b: 1 });
    }
  }

  function sectionGeo(sts, closeRoot, closeTip) {
    const N = nChord;
    const M = 2 * (N + 1);
    const pos = [], idx = [];
    for (const st of sts) {
      const ua = st.a, ub = st.b;
      // obere Seite: Hinterkante -> Vorderkante
      for (let k = 0; k <= N; k++) {
        const t = 1 - k / N;
        const u = ua + (ub - ua) * (0.5 - 0.5 * Math.cos(Math.PI * t));
        const p = point(st.s, u, true); pos.push(p.x, p.y, p.z);
      }
      // untere Seite: Vorderkante -> Hinterkante
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        const u = ua + (ub - ua) * (0.5 - 0.5 * Math.cos(Math.PI * t));
        const p = point(st.s, u, false); pos.push(p.x, p.y, p.z);
      }
    }
    const flip = (side < 0) !== (mat ? mat.determinant() < 0 : false);
    for (let i = 0; i < sts.length - 1; i++) {
      for (let k = 0; k < M; k++) {
        const k2 = (k + 1) % M;
        const a = i * M + k, b = (i + 1) * M + k, c = i * M + k2, d = (i + 1) * M + k2;
        if (!flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
      }
    }
    let geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const caps = [geo];
    const cap = (i, outward) => {
      const base = i * M;
      const cp = [], ci = [];
      let cx = 0, cy = 0, cz = 0;
      for (let k = 0; k < M; k++) { cx += pos[(base + k) * 3]; cy += pos[(base + k) * 3 + 1]; cz += pos[(base + k) * 3 + 2]; }
      cp.push(cx / M, cy / M, cz / M);
      for (let k = 0; k < M; k++) cp.push(pos[(base + k) * 3], pos[(base + k) * 3 + 1], pos[(base + k) * 3 + 2]);
      for (let k = 0; k < M; k++) {
        const k2 = (k + 1) % M;
        if (outward !== flip) ci.push(0, k2 + 1, k + 1); else ci.push(0, k + 1, k2 + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
      g.setIndex(ci);
      g.computeVertexNormals();
      caps.push(g);
    };
    if (closeRoot) cap(0, false);
    if (closeTip) cap(sts.length - 1, true);
    if (caps.length > 1) geo = mergeGeos(caps);
    return geo;
  }

  const geo = sectionGeo(stations, !!o.rootCap, o.tipCap !== false);
  const surfaces = [];
  for (const c of cuts) {
    const sts = [{ s: c.s0, a: c.frac, b: 1 }];
    for (const s of sBase) if (s > c.s0 + 1e-3 && s < c.s1 - 1e-3) sts.push({ s, a: c.frac, b: 1 });
    sts.push({ s: c.s1, a: c.frac, b: 1 });
    const sg = sectionGeo(sts, true, true);
    const hingeA = point(c.s0, c.frac, 'c');
    const hingeB = point(c.s1, c.frac, 'c');
    surfaces.push({ name: c.name, geo: sg, hingeA, hingeB });
  }
  return { geo, surfaces, point };
}

// ---------------------------------------------------------------- Hilfsfunktionen
export function mergeGeos(geos) {
  // einfache Zusammenführung (position, normal, color optional)
  let total = 0, totalIdx = 0;
  const hasColor = geos.every((g) => g.attributes.color);
  const hasUv = geos.every((g) => g.attributes.uv);
  for (const g of geos) {
    if (!g.attributes.normal) g.computeVertexNormals();
    total += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(total * 3), nrm = new Float32Array(total * 3);
  const col = hasColor ? new Float32Array(total * 3) : null;
  const uvs = hasUv ? new Float32Array(total * 2) : null;
  const idx = new Uint32Array(totalIdx);
  let vo = 0, io = 0;
  for (const g of geos) {
    const p = g.attributes.position, n = g.attributes.normal;
    pos.set(p.array.subarray(0, p.count * 3), vo * 3);
    nrm.set(n.array.subarray(0, n.count * 3), vo * 3);
    if (col) col.set(g.attributes.color.array.subarray(0, p.count * 3), vo * 3);
    if (uvs) uvs.set(g.attributes.uv.array.subarray(0, p.count * 2), vo * 2);
    if (g.index) { for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + vo; }
    else { for (let i = 0; i < p.count; i++) idx[io++] = i + vo; }
    vo += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uvs) out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

// Vertexfarben per Malfunktion: fn(p:Vector3, n:Vector3) -> THREE.Color | hex
const _c = new THREE.Color();
export function paint(geo, fn) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const vp = new THREE.Vector3(), vn = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    vp.fromBufferAttribute(p, i); vn.fromBufferAttribute(n, i);
    const r = fn(vp, vn);
    if (r instanceof THREE.Color) _c.copy(r); else _c.set(r);
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

export function solid(geo, hex) { return paint(geo, () => hex); }

// Farbmischung mit Hex-Werten -> THREE.Color (linear)
export function mix(h1, h2, t) {
  const a = new THREE.Color(h1), b = new THREE.Color(h2);
  return a.lerp(b, clamp(t, 0, 1));
}

export function lathe(points, segs = 32, phiStart = 0, phiLength = Math.PI * 2) {
  // points: [[r, z]] entlang der Achse (z). Achse = Z.
  const v2 = points.map(([r, z]) => new THREE.Vector2(Math.max(r, 0.0001), z));
  const g = new THREE.LatheGeometry(v2, segN(segs, 6), phiStart, phiLength);
  // Lathe dreht um Y – auf Z drehen
  g.rotateX(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

// Röhre zwischen Punkten
export function tube(points, r = 0.02, seg = 6, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => (p.isVector3 ? p : new THREE.Vector3(...p))), closed);
  return new THREE.TubeGeometry(curve, segN(Math.max(8, points.length * 6), 4), r, segN(seg, 4), closed);
}

export function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

export function cyl(rTop, rBot, len, seg = 12, axis = 'z') {
  const g = new THREE.CylinderGeometry(rTop, rBot, len, segN(seg, 5));
  if (axis === 'z') g.rotateX(-Math.PI / 2); // +Y -> -Z : rTop vorne (Richtung -Z)
  if (axis === 'x') g.rotateZ(-Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------- Materialien
export function skinMaterial(opts = {}) {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: opts.roughness ?? 0.62,
    metalness: opts.metalness ?? 0.15,
    envMapIntensity: opts.env ?? 0.8,
  });
  const panel = opts.panel ?? 0.9; // Abstand der Blechstöße
  const strength = opts.panelStrength ?? 0.22;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPanel = { value: panel };
    sh.uniforms.uPanelStr = { value: strength };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMPos = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vMPos;
uniform float uPanel; uniform float uPanelStr;
float pline(float v, float s){ float fw = fwidth(v); float d = 0.5*s - abs(fract(v / s) - 0.5) * s; float w = fw * 0.9 + 0.006; return (1.0 - smoothstep(0.0, w, d)) * (1.0 - smoothstep(0.015, 0.05, fw)); }
float h3(vec3 p){ p = fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
 return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float gPanel; float gRivet;
float bandDist(float v, float s){ return abs(fract(v / s + 0.5) - 0.5) * s; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float lz = pline(vMPos.z + 0.37, uPanel);
  float lx = pline(vMPos.x + 0.21, uPanel * 0.8);
  float l = max(lz, lx * 0.8);
  float wear = vnoise(vMPos * 5.0) * 0.5 + vnoise(vMPos * 19.0) * 0.5;
  // Nietreihen parallel zu den Blechstößen
  float dz = bandDist(vMPos.z + 0.37, uPanel), dx = bandDist(vMPos.x + 0.21, uPanel * 0.8);
  float band = max(1.0 - smoothstep(0.012, 0.02, abs(min(dz, dx) - 0.028)), 0.0);
  vec3 rq = fract(vMPos / 0.055) - 0.5;
  float rv = (1.0 - smoothstep(0.08, 0.16, length(rq))) * band;
  float fw = fwidth(vMPos.z);
  gRivet = rv * (1.0 - smoothstep(0.004, 0.012, fw));
  gPanel = l;
  diffuseColor.rgb *= (1.0 - l * uPanelStr) * (0.93 + 0.12 * wear) * (1.0 - 0.12 * gRivet);
}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float hgt = -gPanel * 0.0016 + gRivet * 0.0007;
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec2 dh = vec2(dFdx(hgt), dFdy(hgt));
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  normal = normalize(abs(det) * normal - grad);
}`);
  };
  m.customProgramCacheKey = () => 'skin2_' + panel + '_' + strength;
  return m;
}

export const MATS = {};
export function sharedMats() {
  if (MATS.glass) return MATS;
  MATS.glass = new THREE.MeshStandardMaterial({ color: 0x86a6bd, roughness: 0.04, metalness: 0.55, transparent: true, opacity: 0.42, envMapIntensity: 2.2, depthWrite: false });
  MATS.dark = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: 0.55, metalness: 0.6 });
  MATS.gun = new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 0.35, metalness: 0.85 });
  MATS.exhaust = new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 0.9, metalness: 0.4 });
  MATS.black = new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: 0.9, metalness: 0.0 });
  MATS.vcol = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 });
  MATS.vcolShiny = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.6 });
  MATS.nozzle = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.9 });
  MATS.nozzleDS = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.85, side: THREE.DoubleSide });
  MATS.intake = new THREE.MeshStandardMaterial({ color: 0x070809, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  MATS.flame = new THREE.MeshBasicMaterial({ color: 0xffa860, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  MATS.flameCore = new THREE.MeshBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  MATS.nav = {
    red: new THREE.MeshBasicMaterial({ color: 0xff2a2a }),
    green: new THREE.MeshBasicMaterial({ color: 0x2aff5a }),
    white: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };
  return MATS;
}

// Mesh-Helfer
export function mesh(geo, mat, name) {
  const m = new THREE.Mesh(geo, mat);
  if (name) m.name = name;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

// Steuerfläche mit Drehachse als Pivot-Gruppe
export function hingePart(surface, mat, name) {
  const g = new THREE.Group();
  g.name = name || surface.name;
  g.position.copy(surface.hingeA);
  const geo = surface.geo.clone();
  geo.translate(-surface.hingeA.x, -surface.hingeA.y, -surface.hingeA.z);
  const m = mesh(geo, mat);
  g.add(m);
  g.userData.axis = surface.hingeB.clone().sub(surface.hingeA).normalize();
  return g;
}

// Abziehbild, das der Rumpfoberfläche folgt (Seitenansicht). side=±1
export function fuselageDecal(profile, side, zc, yc, wz, hy, material, nz = 10, ny = 8) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= nz; i++) {
    for (let j = 0; j <= ny; j++) {
      const z = zc + (i / nz - 0.5) * wz;
      const y = yc + (j / ny - 0.5) * hy;
      const pr = profile(z);
      const x = (seXAt(pr, y) + 0.008) * side;
      pos.push(x, y, z);
      // auf der rechten Seite (side=+1) läuft "vorwärts" nach -z -> Bild soll nach vorne lesbar sein
      uv.push(side > 0 ? 1 - i / nz : i / nz, j / ny);
    }
  }
  const W = ny + 1;
  for (let i = 0; i < nz; i++) for (let j = 0; j < ny; j++) {
    const a = i * W + j, b = (i + 1) * W + j, c = i * W + j + 1, d = (i + 1) * W + j + 1;
    if (side > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, material);
  m.receiveShadow = true;
  return m;
}

// Abziehbild auf Flügel (oben/unten), nutzt wing.point(s,u,upper)
// o: {s, u, sx, sz, upper, hint:Vector3, rotate, flipU}
export function wingDecal(wing, wingDef, o, material, n = 8) {
  const pos = [], uv = [], idx = [];
  const span = wingDef.span;
  const hint = o.hint ?? new THREE.Vector3(0, o.upper ? 1 : -1, 0);
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const dx = (i / n - 0.5) * o.sx, dz = (j / n - 0.5) * o.sz;
      const s = clamp(o.s + dx / span, 0, 1);
      const c = wingDef.chord(s);
      const u = clamp(o.u + dz / c, 0.002, 0.998);
      const p = wing.point(s, u, o.upper);
      const p2 = wing.point(clamp(s + 0.01, 0, 1), u, o.upper);
      const p3 = wing.point(s, clamp(u + 0.01, 0, 1), o.upper);
      const nrm = p2.clone().sub(p).cross(p3.clone().sub(p)).normalize();
      if (nrm.dot(hint) < 0) nrm.negate();
      p.addScaledVector(nrm, 0.012);
      pos.push(p.x, p.y, p.z);
      let uu = i / n, vv = 1 - j / n;
      if (o.rotate) { const t = uu; uu = 1 - vv; vv = t; }
      if (o.flipX) uu = 1 - uu;
      uv.push(uu, vv);
    }
  }
  const W = n + 1;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = i * W + j, b = (i + 1) * W + j, c = i * W + j + 1, d = (i + 1) * W + j + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mat = material.clone();
  mat.side = THREE.DoubleSide;
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

export function decalMaterial(tex) {
  return new THREE.MeshStandardMaterial({
    map: tex, transparent: true, roughness: 0.6, metalness: 0.1, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
}
