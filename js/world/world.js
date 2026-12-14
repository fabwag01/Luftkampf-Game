// Baut die Spielwelt einer Karte: Terrain, Wasser, Himmel, Licht, Wolken, Vegetation, Siedlungen, Sonderobjekte
import * as THREE from 'three';
import { getMap } from './maps.js';
import { CloudField } from '../fx/billboards.js';
import { mulberry32, clamp, smoothstep } from '../util.js';
import { makeProfile, loft, paint, mergeGeos, lathe, sharedMats } from '../models/builder.js';
import { deckTex } from '../models/textures.js';

export const QUALITY = {
  low: { seg: 260, trees: 1500, houses: 0.5, clouds: 0.5, shadows: false, pixel: 0.75 },
  medium: { seg: 340, trees: 4500, houses: 0.8, clouds: 0.8, shadows: true, pixel: 1 },
  high: { seg: 420, trees: 9000, houses: 1, clouds: 1, shadows: true, pixel: 1.5 },
};

const SKY_VERT = `
varying vec3 vDir;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){ vDir = position; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}`;
const SKY_FRAG = `
uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround; uniform vec3 uSunDir; uniform vec3 uSunColor;
varying vec3 vDir;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(smoothstep(-0.02, 0.75, h), 0.6));
  col = mix(col, uGround, smoothstep(0.0, -0.25, h));
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sd, 1400.0) * 30.0 + pow(sd, 90.0) * 0.6 + pow(sd, 8.0) * 0.18);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function skyMaterial(sky, fogColor) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: new THREE.Color(sky.zenith) }, uHorizon: { value: new THREE.Color(sky.horizon) },
      uGround: { value: new THREE.Color(fogColor) }, uSunDir: { value: new THREE.Vector3(...sky.sun).normalize() },
      uSunColor: { value: new THREE.Color(sky.sunColor) },
    },
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
  });
}

function terrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aField;\nvarying float vField;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = aField;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vField; varying vec3 vWPos;
float th(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(th(i),th(i+vec2(1.0,0.0)),f.x), mix(th(i+vec2(0.0,1.0)),th(i+vec2(1.0,1.0)),f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 xz = vWPos.xz;
  float d1 = tn(xz * 0.012), d2 = tn(xz * 0.09), d3 = tn(xz * 0.7);
  diffuseColor.rgb *= 0.84 + 0.17 * d1 + 0.14 * d2 + 0.08 * d3;
  if (vField > 0.01) {
    vec2 q = mat2(0.94, -0.34, 0.34, 0.94) * xz;
    vec2 cs = vec2(230.0, 165.0);
    vec2 cell = floor(q / cs);
    float h = th(cell);
    vec3 fc = h < 0.22 ? vec3(0.50, 0.40, 0.11) : h < 0.5 ? vec3(0.13, 0.24, 0.05) : h < 0.75 ? vec3(0.22, 0.31, 0.08) : vec3(0.27, 0.18, 0.08);
    fc *= 0.82 + 0.3 * th(cell + 3.1);
    fc *= 0.9 + 0.1 * sin((h > 0.5 ? q.x : q.y) * 1.3);
    vec2 f = fract(q / cs) * cs;
    float edge = min(min(f.x, cs.x - f.x), min(f.y, cs.y - f.y));
    float fw = fwidth(edge);
    float hedge = (1.0 - smoothstep(2.0, 5.0 + fw * 1.5, edge)) * (1.0 - smoothstep(6.0, 18.0, fw));
    fc = mix(fc, vec3(0.035, 0.07, 0.02), hedge * 0.9);
    diffuseColor.rgb = mix(diffuseColor.rgb, fc * (0.85 + 0.25 * d2), vField);
  }
}`);
  };
  m.customProgramCacheKey = () => 'terrain1';
  return m;
}

function waterNormalTex() {
  const S = 256;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const waves = [];
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 14; i++) waves.push([Math.floor(rnd() * 9) - 4 || 1, Math.floor(rnd() * 9) - 4, rnd() * 6.28, 0.6 / (1 + i * 0.25)]);
  const h = (x, y) => { let s = 0; for (const [kx, ky, ph, a] of waves) s += a * Math.sin(((kx * x + ky * y) / S) * Math.PI * 2 + ph); return s; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
    const n = new THREE.Vector3(-dx * 1.2, -dy * 1.2, 1).normalize();
    const k = (y * S + x) * 4;
    img.data[k] = (n.x * 0.5 + 0.5) * 255; img.data[k + 1] = (n.y * 0.5 + 0.5) * 255; img.data[k + 2] = (n.z * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- Vegetation
function treeGeos() {
  const C = (h) => new THREE.Color(h);
  const trunk = (h, r, col) => { const g = new THREE.CylinderGeometry(r * 0.7, r, h, 6); g.translate(0, h / 2, 0); return paint(g, () => col); };
  const jitter = (g, a, seed) => {
    const p = g.attributes.position; let s = seed;
    for (let i = 0; i < p.count; i++) { s = (s * 16807) % 2147483647; p.setXYZ(i, p.getX(i) * (1 + (s / 2147483647 - 0.5) * a), p.getY(i), p.getZ(i) * (1 + (((s * 7) % 1000) / 1000 - 0.5) * a)); }
    g.computeVertexNormals(); return g;
  };
  const shade = (g, c1, c2) => paint(g, (p) => C(c1).lerp(C(c2), clamp(p.y / 12, 0, 1)));
  const oakC = jitter(new THREE.IcosahedronGeometry(3.4, 1), 0.35, 5); oakC.scale(1, 0.85, 1); oakC.translate(0, 6.2, 0);
  const oak = mergeGeos([trunk(4, 0.35, 0x4a3a2a), shade(oakC, 0x2c4a1e, 0x5d7f34)]);
  const pc1 = new THREE.ConeGeometry(2.6, 6, 7); pc1.translate(0, 6, 0);
  const pc2 = new THREE.ConeGeometry(1.9, 5, 7); pc2.translate(0, 9.5, 0);
  const pine = mergeGeos([trunk(4, 0.3, 0x4d3a28), shade(pc1, 0x1f3a1c, 0x3a5a2a), shade(pc2, 0x24401f, 0x45652f)]);
  const fs = [];
  for (let i = 0; i < 4; i++) { const g = new THREE.ConeGeometry(2.4 - i * 0.5, 4.5, 8); g.translate(0, 3.5 + i * 3.1, 0); fs.push(shade(g, 0x152a17, 0x2d4a28)); }
  const fir = mergeGeos([trunk(3, 0.28, 0x3d2e22), ...fs]);
  // Palme
  const pts = []; for (let i = 0; i <= 6; i++) pts.push(new THREE.Vector3(Math.sin(i / 6 * 1.2) * 1.6, i * 2.2, 0));
  const pt = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.25, 5); paint(pt, () => 0x7a6548);
  const fronds = [];
  const top = pts[6];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.ConeGeometry(0.9, 6, 4, 1); g.scale(1, 1, 0.15); g.rotateZ(-Math.PI / 2 - 0.5); g.translate(3, -0.9, 0);
    g.rotateY((i / 8) * Math.PI * 2); g.translate(top.x, top.y, top.z);
    fronds.push(paint(g, (p) => C(0x2f5a1c).lerp(C(0x5f8a2c), clamp((p.y - top.y + 2) / 3, 0, 1))));
  }
  const palm = mergeGeos([pt, ...fronds]);
  const j1 = jitter(new THREE.IcosahedronGeometry(4.6, 1), 0.4, 9); j1.scale(1, 0.6, 1); j1.translate(0, 9, 0);
  const j2 = jitter(new THREE.IcosahedronGeometry(3.2, 1), 0.4, 13); j2.scale(1, 0.7, 1); j2.translate(2.2, 7, 1.5);
  const jungle = mergeGeos([trunk(7, 0.4, 0x4a3b2a), shade(j1, 0x1f4419, 0x3f6e28), shade(j2, 0x24501d, 0x4a7a2e)]);
  return { oak, pine, fir, palm, jungle };
}

function houseGeos() {
  const C = (h) => new THREE.Color(h);
  const mk = (w, h, d, wall, roof, roofH, upper) => {
    const b = new THREE.BoxGeometry(w, h, d); b.translate(0, h / 2, 0);
    paint(b, (p) => (upper && p.y > h * 0.5 ? C(upper) : C(wall)));
    const shape = new THREE.Shape(); shape.moveTo(-w / 2 - 0.5, 0); shape.lineTo(w / 2 + 0.5, 0); shape.lineTo(0, roofH); shape.lineTo(-w / 2 - 0.5, 0);
    const r = new THREE.ExtrudeGeometry(shape, { depth: d + 1, bevelEnabled: false }); r.translate(0, h, -d / 2 - 0.5);
    paint(r, () => roof);
    // Fenster
    const win = [];
    for (const sx of [-1, 1]) for (let k = -1; k <= 1; k += 2) {
      const g = new THREE.PlaneGeometry(0.9, 1.1); g.rotateY(sx * Math.PI / 2); g.translate(sx * (w / 2 + 0.02), h * 0.55, k * d * 0.25);
      win.push(paint(g, () => 0x22262a));
    }
    return mergeGeos([b, r, ...win]);
  };
  return {
    brick: mk(7, 5, 9, 0x9b5a45, 0x3e3a3a, 3.2),
    brick2: mk(6, 6, 7, 0xcfc8b8, 0x7a3a2a, 3),
    chalet: mk(8, 6, 10, 0xe6e1d6, 0x4a3a30, 2.8, 0x7a5636),
    hut: mk(5, 3, 6, 0x8a6a48, 0xb8a070, 2.6),
  };
}

// ---------------------------------------------------------------- Sonderobjekte
function shipGeo(L, B, kind) {
  const geos = [];
  const hull = makeProfile([
    { z: -L / 2, w: 0.3, ht: 3, hb: 5, yc: 1, n: 2.2 }, { z: -L / 2 + L * 0.15, w: B * 0.38, ht: 3.4, hb: 5, yc: 1, n: 3 },
    { z: -L / 2 + L * 0.4, w: B / 2, ht: 3.6, hb: 5, yc: 1, n: 3.5 }, { z: L / 2 - L * 0.15, w: B / 2, ht: 3.6, hb: 5, yc: 1, n: 3.5 },
    { z: L / 2, w: B * 0.38, ht: 3.8, hb: 3, yc: 1, n: 3 },
  ]);
  const hg = loft(hull, { nLong: 30, nRad: 20, capStart: true, capEnd: true });
  paint(hg, (p) => (p.y < -0.2 ? 0x6a2a24 : kind === 'freighter' ? 0x3a3c3e : 0x5d656d));
  geos.push(hg);
  const deck = new THREE.BoxGeometry(B * 0.9, 0.4, L * 0.8); deck.translate(0, 4.4, 0); paint(deck, () => (kind === 'freighter' ? 0x6a5a48 : 0x6a7178)); geos.push(deck);
  const sup = new THREE.BoxGeometry(B * 0.55, kind === 'freighter' ? 8 : 6, L * 0.14);
  sup.translate(0, 8, kind === 'freighter' ? L * 0.28 : -L * 0.12); paint(sup, () => (kind === 'freighter' ? 0xd8d2c4 : 0x6f7880)); geos.push(sup);
  const fun = new THREE.CylinderGeometry(B * 0.1, B * 0.12, 7, 10); fun.translate(0, 12, kind === 'freighter' ? L * 0.32 : 0); paint(fun, () => 0x2a2a2a); geos.push(fun);
  if (kind === 'destroyer') {
    const f2 = fun.clone(); f2.translate(0, 0, L * 0.12); geos.push(f2);
    for (const z of [-L * 0.34, -L * 0.24, L * 0.3]) {
      const t = new THREE.BoxGeometry(3, 1.6, 4); t.translate(0, 5.4, z); paint(t, () => 0x59616a); geos.push(t);
      const b = new THREE.CylinderGeometry(0.15, 0.15, 5, 6); b.rotateX(Math.PI / 2); b.translate(0, 5.6, z - (z < 0 ? 4 : -4)); paint(b, () => 0x2a2a2a); geos.push(b);
    }
    const mast = new THREE.CylinderGeometry(0.2, 0.3, 14, 6); mast.translate(0, 13, -L * 0.1); paint(mast, () => 0x444); geos.push(mast);
  } else {
    for (const z of [-L * 0.25, L * 0.05]) { const m = new THREE.CylinderGeometry(0.25, 0.3, 16, 6); m.translate(0, 12, z); paint(m, () => 0x3a3a3a); geos.push(m); }
    for (const z of [-L * 0.33, -L * 0.15, 0.0, L * 0.15]) { const h = new THREE.BoxGeometry(B * 0.6, 1.2, L * 0.1); h.translate(0, 5.2, z); paint(h, () => 0x4a4a3e); geos.push(h); }
  }
  return mergeGeos(geos);
}

function carrierGroup() {
  const g = new THREE.Group();
  const L = 250, B = 30;
  const geos = [];
  const hull = makeProfile([
    { z: -L / 2, w: 0.5, ht: 6, hb: 8, yc: 2, n: 2.2 }, { z: -L / 2 + 40, w: B * 0.42, ht: 7, hb: 8, yc: 2, n: 3 },
    { z: 0, w: B / 2, ht: 8, hb: 8, yc: 2, n: 4 }, { z: L / 2 - 20, w: B / 2, ht: 8, hb: 7, yc: 2, n: 4 }, { z: L / 2, w: B * 0.4, ht: 8, hb: 4, yc: 2, n: 3 },
  ]);
  const hg = loft(hull, { nLong: 40, nRad: 24, capStart: true, capEnd: true });
  paint(hg, (p) => (p.y < 0 ? 0x6a2a24 : 0x56606a));
  geos.push(hg);
  for (const z of [-60, 0, 60]) { const s = new THREE.BoxGeometry(B * 1.25, 4, 50); s.translate(0, 12, z); paint(s, () => 0x4e5760); geos.push(s); }
  g.add(new THREE.Mesh(mergeGeos(geos), sharedMats().vcol));
  const deck = new THREE.Mesh(new THREE.BoxGeometry(B * 1.35, 1, L * 0.98), new THREE.MeshStandardMaterial({ map: deckTex(), roughness: 0.9 }));
  deck.position.y = 14.5; g.add(deck);
  const isl = [];
  const i1 = new THREE.BoxGeometry(6, 14, 30); i1.translate(B * 0.62, 22, 10); paint(i1, () => 0x5d6770); isl.push(i1);
  const i2 = new THREE.CylinderGeometry(3, 3.5, 10, 10); i2.translate(B * 0.62, 32, 4); paint(i2, () => 0x2a2a2a); isl.push(i2);
  const i3 = new THREE.CylinderGeometry(0.4, 0.5, 20, 6); i3.translate(B * 0.62, 38, 18); paint(i3, () => 0x3a3a3a); isl.push(i3);
  for (const z of [-90, -40, 40, 90]) for (const s of [1, -1]) {
    const aa = new THREE.BoxGeometry(3, 1.5, 3); aa.translate(s * (B * 0.68 + 1), 13, z); paint(aa, () => 0x555d64); isl.push(aa);
  }
  g.add(new THREE.Mesh(mergeGeos(isl), sharedMats().vcol));
  g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
  return g;
}

function lighthouseGeo() {
  const g = lathe([[4, 0], [3.6, 6], [2.8, 22], [2.6, 24]], 16);
  g.rotateX(-Math.PI / 2);
  paint(g, (p) => (Math.floor(p.y / 4) % 2 ? 0xb8302a : 0xf0ece4));
  const lan = new THREE.CylinderGeometry(2, 2, 3, 12); lan.translate(0, 25.5, 0); paint(lan, () => 0xfff2a0);
  const cap = new THREE.ConeGeometry(2.6, 2.5, 12); cap.translate(0, 28.2, 0); paint(cap, () => 0x2a2a2a);
  const house = new THREE.BoxGeometry(8, 4, 6); house.translate(6, 2, 0); paint(house, () => 0xece8de);
  return mergeGeos([g, lan, cap, house]);
}

function radarGeo() {
  const geos = [];
  for (let i = 0; i < 4; i++) {
    const t = new THREE.CylinderGeometry(0.6, 2.4, 110, 4); t.translate(i * 85 - 127, 55, 0); paint(t, () => 0x55585a); geos.push(t);
    for (let k = 1; k < 6; k++) { const a = new THREE.BoxGeometry(14, 0.6, 0.6); a.translate(i * 85 - 127, k * 18, 0); paint(a, () => 0x4a4d50); geos.push(a); }
  }
  const hut = new THREE.BoxGeometry(14, 4, 8); hut.translate(0, 2, 30); paint(hut, () => 0x6a6a5a); geos.push(hut);
  return mergeGeos(geos);
}

function churchGeo(style) {
  const C = (h) => new THREE.Color(h);
  const wall = style === 'chalet' ? 0xece6d8 : 0x9a8d7a;
  const nave = new THREE.BoxGeometry(9, 8, 20); nave.translate(0, 4, 0); paint(nave, () => wall);
  const shape = new THREE.Shape(); shape.moveTo(-5, 0); shape.lineTo(5, 0); shape.lineTo(0, 5); shape.lineTo(-5, 0);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: 20.5, bevelEnabled: false }); roof.translate(0, 8, -10.25); paint(roof, () => 0x4a3a34);
  const tower = new THREE.BoxGeometry(5, 22, 5); tower.translate(0, 11, -12); paint(tower, () => wall);
  const parts = [nave, roof, tower];
  if (style === 'chalet') {
    const dome = new THREE.SphereGeometry(3.2, 12, 10); dome.scale(1, 1.25, 1); dome.translate(0, 25, -12); paint(dome, () => 0x3a5a4a); parts.push(dome);
    const sp = new THREE.ConeGeometry(0.8, 6, 8); sp.translate(0, 31, -12); paint(sp, () => 0x3a5a4a); parts.push(sp);
  } else {
    const sp = new THREE.ConeGeometry(3.4, 12, 4); sp.rotateY(Math.PI / 4); sp.translate(0, 28, -12); paint(sp, () => 0x3e3a3a); parts.push(sp);
  }
  return mergeGeos(parts);
}

function castleGeo() {
  const geos = [];
  const C = 0xb8ad98;
  const keep = new THREE.BoxGeometry(16, 32, 16); keep.translate(0, 16, 0); paint(keep, () => C); geos.push(keep);
  const kr = new THREE.ConeGeometry(12, 10, 4); kr.rotateY(Math.PI / 4); kr.translate(0, 37, 0); paint(kr, () => 0x5a3a30); geos.push(kr);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const t = new THREE.CylinderGeometry(5, 5.5, 22, 10); t.translate(Math.cos(a) * 36, 11, Math.sin(a) * 36); paint(t, () => C); geos.push(t);
    const r = new THREE.ConeGeometry(6.5, 8, 10); r.translate(Math.cos(a) * 36, 26, Math.sin(a) * 36); paint(r, () => 0x5a3a30); geos.push(r);
    const b = (i / 4) * Math.PI * 2;
    const w = new THREE.BoxGeometry(50, 14, 4); w.rotateY(-b); w.translate(Math.cos(b) * 25.5, 7, Math.sin(b) * 25.5);
    w.rotateY(Math.PI / 4); paint(w, () => 0xa89d88); geos.push(w);
  }
  return mergeGeos(geos);
}

function hangarGeo() {
  const geos = [];
  for (let i = 0; i < 3; i++) {
    const h = new THREE.CylinderGeometry(14, 14, 36, 16, 1, false, 0, Math.PI); h.rotateZ(Math.PI / 2); h.rotateY(Math.PI / 2);
    h.translate(i * 40 - 40, 0, 0); paint(h, () => 0x6a6a5c); geos.push(h);
  }
  const tw = new THREE.BoxGeometry(6, 14, 6); tw.translate(80, 7, 0); paint(tw, () => 0x8a8070); geos.push(tw);
  const tw2 = new THREE.BoxGeometry(8, 3, 8); tw2.translate(80, 15.5, 0); paint(tw2, () => 0x40484c); geos.push(tw2);
  return mergeGeos(geos);
}

// ======================================================================= World
export class World {
  constructor(renderer, mapId, quality = QUALITY.medium, era = 'ww2') {
    this.map = getMap(mapId);
    this.era = era;
    const map = this.map;
    this.scene = new THREE.Scene();
    const fogColor = new THREE.Color(map.sky.fog);
    const density = map.sky.fogDensity * (era === 'jet' ? 0.78 : 1);
    this.scene.fog = new THREE.FogExp2(fogColor, density);
    this.fogInfo = { color: fogColor, density };
    this.scene.background = fogColor.clone();
    this.waterLevel = map.waterLevel;
    this.rng = mulberry32(map.id.length * 977 + 13);

    // Himmel
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(52000, 32, 16), skyMaterial(map.sky, map.sky.fog));
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // Licht
    this.sunDir = new THREE.Vector3(...map.sky.sun).normalize();
    this.sun = new THREE.DirectionalLight(map.sky.sunColor, map.sky.sunI);
    this.sun.position.copy(this.sunDir).multiplyScalar(1000);
    this.scene.add(this.sun, this.sun.target);
    if (quality.shadows) {
      this.sun.castShadow = true;
      const s = this.sun.shadow;
      s.mapSize.set(2048, 2048);
      s.camera.left = -45; s.camera.right = 45; s.camera.top = 45; s.camera.bottom = -45;
      s.camera.near = 10; s.camera.far = 2500;
      s.bias = -0.0004; s.normalBias = 0.04;
    }
    this.hemi = new THREE.HemisphereLight(map.sky.hemiSky, map.sky.hemiGround, map.sky.hemiI);
    this.scene.add(this.hemi);

    // Umgebungs-Reflexionen
    const pm = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Scene();
    const es = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMaterial(map.sky, map.sky.hemiGround));
    env.add(es);
    this.scene.environment = pm.fromScene(env, 0.02, 0.1, 200).texture;
    pm.dispose();

    this.buildTerrain(quality);
    this.buildWater();
    this.clouds = new CloudField(this.scene, map, this.fogInfo, this.rng, quality.clouds);
    this.buildVegetation(quality);
    this.buildVillages(quality);
    this.buildSpecials();
    this.time = 0;
  }

  height(x, z) { return this.map.height(x, z); }
  ground(x, z) { return Math.max(this.map.height(x, z), this.waterLevel); }

  buildTerrain(q) {
    const map = this.map;
    const N = q.seg, H = 30000, a = 0.3;
    const cnt = (N + 1) * (N + 1);
    const pos = new Float32Array(cnt * 3);
    const coord = (i) => { const u = (i / N) * 2 - 1; return H * (a * u + (1 - a) * u * u * u); };
    const xs = new Float32Array(N + 1);
    for (let i = 0; i <= N; i++) xs[i] = coord(i);
    let k = 0;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const x = xs[i], z = xs[j];
      pos[k++] = x; pos[k++] = map.height(x, z); pos[k++] = z;
    }
    const idx = new Uint32Array(N * N * 6);
    k = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const p = j * (N + 1) + i;
      idx[k++] = p; idx[k++] = p + N + 1; idx[k++] = p + 1;
      idx[k++] = p + 1; idx[k++] = p + N + 1; idx[k++] = p + N + 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const nrm = g.attributes.normal.array;
    const col = new Float32Array(cnt * 3), fld = new Float32Array(cnt);
    for (let v = 0; v < cnt; v++) {
      const { c, f } = map.color(pos[v * 3], pos[v * 3 + 2], pos[v * 3 + 1], nrm[v * 3 + 1]);
      col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2];
      fld[v] = f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aField', new THREE.BufferAttribute(fld, 1));
    g.computeBoundingSphere();
    this.terrain = new THREE.Mesh(g, terrainMaterial());
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
  }

  buildWater() {
    const w = this.map.water;
    const tex = waterNormalTex();
    tex.repeat.set(1800, 1800);
    this.waterTex = tex;
    const mat = new THREE.MeshStandardMaterial({
      color: w.color, roughness: w.rough, metalness: 0.05, normalMap: tex, normalScale: new THREE.Vector2(0.55, 0.55),
      transparent: true, opacity: w.opacity, envMapIntensity: 1.3,
    });
    const g = new THREE.PlaneGeometry(140000, 140000, 1, 1);
    g.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(g, mat);
    this.water.position.y = this.waterLevel;
    this.water.renderOrder = 1;
    this.water.receiveShadow = true;
    this.scene.add(this.water);
  }

  slopeAt(x, z) {
    const h = this.map.height(x, z), hx = this.map.height(x + 8, z), hz = this.map.height(x, z + 8);
    const nx = -(hx - h) / 8, nz = -(hz - h) / 8;
    return { h, ny: 1 / Math.sqrt(nx * nx + nz * nz + 1) };
  }

  buildVegetation(q) {
    const geos = treeGeos();
    const map = this.map, rng = this.rng;
    const lists = { oak: [], pine: [], fir: [], palm: [], jungle: [] };
    const ext = 9500;
    let placed = 0, tries = 0;
    while (placed < q.trees && tries < q.trees * 10) {
      tries++;
      const x = (rng() - 0.5) * 2 * ext, z = (rng() - 0.5) * 2 * ext;
      const { h, ny } = this.slopeAt(x, z);
      if (h < this.waterLevel + 1) continue;
      const t = map.treeAt(x, z, h, ny, rng());
      if (!t) continue;
      // Gruppen: einige Nachbarn
      const n = 1 + Math.floor(rng() * 4);
      for (let i = 0; i < n && placed < q.trees; i++) {
        const xx = x + (rng() - 0.5) * 60, zz = z + (rng() - 0.5) * 60;
        const hh = map.height(xx, zz);
        if (hh < this.waterLevel + 1) continue;
        lists[t].push([xx, hh - 0.3, zz, 0.75 + rng() * 0.6, rng() * 6.28]);
        placed++;
      }
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const col = new THREE.Color();
    for (const [type, arr] of Object.entries(lists)) {
      if (!arr.length) continue;
      const im = new THREE.InstancedMesh(geos[type], mat, arr.length);
      arr.forEach(([x, y, z, s, r], i) => {
        qt.setFromAxisAngle(up, r); sc.set(s, s * (0.85 + (r % 1) * 0.3), s); ps.set(x, y, z);
        m4.compose(ps, qt, sc); im.setMatrixAt(i, m4);
        col.setRGB(0.8 + (r % 0.4), 0.85 + ((r * 3) % 0.3), 0.8 + ((r * 7) % 0.3)); im.setColorAt(i, col);
      });
      im.receiveShadow = true;
      im.computeBoundingSphere();
      this.scene.add(im);
    }
  }

  buildVillages(q) {
    const geos = houseGeos();
    const rng = this.rng, map = this.map;
    const lists = { brick: [], brick2: [], chalet: [], hut: [] };
    const churches = [];
    for (const v of map.villages) {
      const n = Math.round(v.n * q.houses);
      for (let i = 0; i < n; i++) {
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * v.r;
        const x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r;
        const { h, ny } = this.slopeAt(x, z);
        if (h < this.waterLevel + 1.5 || ny < 0.88) continue;
        const style = v.style === 'brick' ? (rng() < 0.5 ? 'brick' : 'brick2') : v.style;
        lists[style].push([x, h - 0.5, z, 0.85 + rng() * 0.35, a + (rng() < 0.5 ? 0 : Math.PI / 2)]);
      }
      if (v.church) { const h = map.height(v.x, v.z); if (h > this.waterLevel + 1) churches.push([v.x, h - 0.5, v.z, v.style, rng() * 6.28]); }
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (const [type, arr] of Object.entries(lists)) {
      if (!arr.length) continue;
      const im = new THREE.InstancedMesh(geos[type], mat, arr.length);
      arr.forEach(([x, y, z, s, r], i) => { qt.setFromAxisAngle(up, r); sc.set(s, s, s); ps.set(x, y, z); m4.compose(ps, qt, sc); im.setMatrixAt(i, m4); });
      im.castShadow = false; im.receiveShadow = true;
      im.computeBoundingSphere();
      this.scene.add(im);
    }
    const cg = { brick: churchGeo('brick'), chalet: churchGeo('chalet'), hut: null };
    for (const [x, y, z, st, r] of churches) {
      if (!cg[st]) continue;
      const m = new THREE.Mesh(cg[st], mat); m.position.set(x, y, z); m.rotation.y = r; m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  buildSpecials() {
    const mats = sharedMats();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15 });
    const shipCache = {};
    this.emitters = [];
    for (const s of this.map.specials) {
      let obj = null;
      const gy = this.map.height(s.x, s.z);
      switch (s.kind) {
        case 'lighthouse': obj = new THREE.Mesh(lighthouseGeo(), mat); obj.position.set(s.x, gy - 0.5, s.z); break;
        case 'radar': obj = new THREE.Mesh(radarGeo(), mat); obj.position.set(s.x, gy - 1, s.z); break;
        case 'castle': obj = new THREE.Mesh(castleGeo(), mat); obj.position.set(s.x, gy - 2, s.z); break;
        case 'hangars': obj = new THREE.Mesh(hangarGeo(), mat); obj.position.set(s.x, gy - 0.5, s.z - 160); break;
        case 'pier': {
          const g = new THREE.BoxGeometry(8, 3, 220); g.translate(0, 1, -100); paint(g, () => 0x6a655c);
          obj = new THREE.Mesh(g, mat); obj.position.set(s.x, this.waterLevel, s.z); break;
        }
        case 'freighter': case 'destroyer': {
          const L = s.kind === 'freighter' ? 120 : 110, B = s.kind === 'freighter' ? 17 : 11;
          shipCache[s.kind] ||= shipGeo(L, B, s.kind);
          obj = new THREE.Group();
          obj.add(new THREE.Mesh(shipCache[s.kind], mat));
          obj.add(this.wake(L, B));
          obj.position.set(s.x, this.waterLevel, s.z);
          this.emitters.push({ kind: 'funnel', obj, local: new THREE.Vector3(0, 16, s.kind === 'freighter' ? L * 0.32 : 0) });
          break;
        }
        case 'carrier': {
          obj = carrierGroup(); obj.add(this.wake(250, 30)); obj.position.set(s.x, this.waterLevel, s.z);
          this.emitters.push({ kind: 'funnel', obj, local: new THREE.Vector3(30 * 0.62, 38, 4) });
          break;
        }
        default: break;
      }
      if (obj) { obj.rotation.y = s.rot ?? 0; obj.traverse((o) => { if (o.isMesh) o.receiveShadow = true; }); this.scene.add(obj); }
    }
    if (this.map.volcano) { const v = this.map.volcano; this.emitters.push({ kind: 'volcano', pos: new THREE.Vector3(v.x, this.map.height(v.x, v.z) + 40, v.z) }); }
  }

  wake(L, B) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath(); g.moveTo(26, 0); g.lineTo(38, 0); g.lineTo(64, 256); g.lineTo(0, 256); g.fill();
    const tex = new THREE.CanvasTexture(c);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(B * 3.5, L * 2.2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: true }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.4, L * 0.5 + L * 1.1 - 5);
    m.renderOrder = 2;
    return m;
  }

  update(dt, camPos, fx, focus) {
    this.time += dt;
    this.sky.position.copy(camPos);
    this.waterTex.offset.x += dt * 0.004;
    this.waterTex.offset.y += dt * 0.0025;
    this.clouds.update(dt, camPos);
    if (focus) {
      this.sun.target.position.copy(focus);
      this.sun.position.copy(focus).addScaledVector(this.sunDir, 1000);
    }
    // Rauch aus Schornsteinen und Vulkan
    if (fx) {
      this._em = (this._em ?? 0) + dt;
      if (this._em > 0.12) {
        this._em = 0;
        for (const e of this.emitters) {
          if (e.kind === 'volcano') {
            fx.smoke.spawn({ x: e.pos.x + (Math.random() - 0.5) * 120, y: e.pos.y, z: e.pos.z + (Math.random() - 0.5) * 120, vx: 4 + Math.random() * 3, vy: 14 + Math.random() * 8, vz: 2, life: 40, s0: 160, s1: 900, c0: [0.45, 0.43, 0.42, 0.5], c1: [0.7, 0.7, 0.72, 0.0], drag: 0.02 });
          } else if (camPos.distanceToSquared(e.obj.position) < 6000 * 6000) {
            const p = e.local.clone().applyQuaternion(e.obj.quaternion).add(e.obj.position);
            fx.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: 2, vy: 4, vz: 1, life: 14, s0: 8, s1: 70, c0: [0.25, 0.25, 0.26, 0.5], c1: [0.55, 0.55, 0.57, 0], drag: 0.05 });
          }
        }
      }
    }
  }
}
