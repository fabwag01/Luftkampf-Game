// Baut die Spielwelt einer Karte: Terrain, Wasser, Himmel, Licht, Wolken, Vegetation, Siedlungen, Sonderobjekte
import * as THREE from 'three';
import { getMap } from './maps.js';
import { CloudField } from '../fx/billboards.js';
import { mulberry32, clamp, smoothstep, hash2 } from '../util.js';
import { terrainTextures, houseTextures } from './textures.js';
import { makeProfile, loft, paint, mergeGeos, lathe, sharedMats } from '../models/builder.js';
import { deckTex } from '../models/textures.js';

export const QUALITY = {
  low: { seg: 260, trees: 2000, houses: 0.5, clouds: 0.5, shadows: false, pixel: 0.75, detail: false },
  medium: { seg: 340, trees: 6000, houses: 0.85, clouds: 0.8, shadows: true, pixel: 1, detail: true },
  high: { seg: 420, trees: 11000, houses: 1, clouds: 1, shadows: true, pixel: 1.5, detail: true },
};

// Wolkenbedeckung: identisches Value-Noise in JS und GLSL (für Wolken und ihre Schatten)
export function cloudCover(x, z) {
  const vn = (px, pz) => {
    const ix = Math.floor(px), iz = Math.floor(pz);
    const fx = px - ix, fz = pz - iz;
    const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
    return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
  };
  return 0.65 * vn(x / 1600, z / 1600) + 0.35 * vn(x / 700 + 31.7, z / 700 + 31.7);
}
const CLOUD_GLSL = `
float hashU(ivec2 p){ uint h = uint(p.x) * 374761393u + uint(p.y) * 668265263u; h = (h ^ (h >> 13u)) * 1274126177u; h = h ^ (h >> 16u); return float(h) * (1.0 / 4294967296.0); }
float vnU(vec2 x){ vec2 i = floor(x); vec2 f = x - i; vec2 s = f * f * (3.0 - 2.0 * f); ivec2 ii = ivec2(i);
  float a = hashU(ii), b = hashU(ii + ivec2(1, 0)), c = hashU(ii + ivec2(0, 1)), d = hashU(ii + ivec2(1, 1));
  return a + (b - a) * s.x + (c - a) * s.y + (a - b - c + d) * s.x * s.y; }
float cloudCover(vec2 p){ return 0.65 * vnU(p / 1600.0) + 0.35 * vnU(p / 700.0 + 31.7); }
`;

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

function terrainMaterial(map, sunDir, detail) {
  const tx = terrainTextures();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.45 });
  const cl = map.clouds;
  const uniforms = {
    tGrass: { value: tx.grass }, tRock: { value: tx.rock }, tSand: { value: tx.sand }, tSnow: { value: tx.snow },
    uMeans: { value: tx.means }, uSun: { value: sunDir.clone() }, uCloudAlt: { value: (cl.min + cl.max) / 2 },
    uDetail: { value: detail ? 1 : 0 },
    uWL: { value: map.waterLevel ?? 0 }, uBeach: { value: new THREE.Color(map.beach?.color ?? 0xcfc296) }, uBeachH: { value: map.beach?.h ?? 0 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aField;\nattribute vec4 aSplat;\nvarying float vField;\nvarying vec4 vSplat;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = aField;\nvSplat = aSplat;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = objectNormal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vField; varying vec4 vSplat; varying vec3 vWPos; varying vec3 vWNrm;
uniform sampler2D tGrass; uniform sampler2D tRock; uniform sampler2D tSand; uniform sampler2D tSnow;
uniform vec3 uMeans[4]; uniform vec3 uSun; uniform float uCloudAlt; uniform float uDetail;
uniform float uWL; uniform vec3 uBeach; uniform float uBeachH;
float gDetH; float gRockW;
float th(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(th(i),th(i+vec2(1.0,0.0)),f.x), mix(th(i+vec2(0.0,1.0)),th(i+vec2(1.0,1.0)),f.x), f.y); }
${CLOUD_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 xz = vWPos.xz;
  float dist = length(vViewPosition);
  // Makro-Variation gegen Kachelmuster
  float d1 = tn(xz * 0.012), d2 = tn(xz * 0.09), d3 = tn(xz * 0.7);
  diffuseColor.rgb *= 0.86 + 0.15 * d1 + 0.12 * d2 + 0.06 * d3;
  // Detailtexturen (Splatting) mit Triplanar-Fels
  vec4 w = vSplat / max(vSplat.x + vSplat.y + vSplat.z + vSplat.w, 0.001);
  gRockW = w.y;
  if (uDetail > 0.5) {
    float dk = 1.0 - 0.75 * smoothstep(700.0, 4500.0, dist);
    vec3 g = (texture2D(tGrass, xz / 9.0).rgb * 0.6 + texture2D(tGrass, xz / 41.0).rgb * 0.4) / uMeans[0];
    vec3 bw = pow(abs(normalize(vWNrm)), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
    vec3 r = (texture2D(tRock, vWPos.zy / 16.0).rgb * bw.x + texture2D(tRock, xz / 16.0).rgb * bw.y + texture2D(tRock, vWPos.xy / 16.0).rgb * bw.z) / uMeans[1];
    vec3 sa = texture2D(tSand, xz / 7.0).rgb / uMeans[2];
    vec3 sn = texture2D(tSnow, xz / 12.0).rgb / uMeans[3];
    vec3 det = g * w.x + r * w.y + sa * w.z + sn * w.w;
    det = mix(vec3(1.0), det, dk);
    gDetH = dot(det, vec3(0.333)) * dk;
    diffuseColor.rgb *= det;
  } else gDetH = 0.0;
  // Felder: Parzellen, Furchen in eigener Richtung, Hecken mit Bäumen, Feldwege
  if (vField > 0.01) {
    vec2 q = mat2(0.94, -0.34, 0.34, 0.94) * xz;
    vec2 cs = vec2(230.0, 165.0);
    vec2 cell = floor(q / cs);
    float h = th(cell);
    vec3 fc = h < 0.2 ? vec3(0.52, 0.42, 0.12) : h < 0.42 ? vec3(0.13, 0.24, 0.05) : h < 0.62 ? vec3(0.22, 0.31, 0.08) : h < 0.82 ? vec3(0.28, 0.19, 0.09) : vec3(0.36, 0.36, 0.12);
    fc *= 0.82 + 0.3 * th(cell + 3.1);
    float ang = th(cell + 7.7) * 3.1416;
    float rows = sin(dot(q, vec2(cos(ang), sin(ang))) * 1.6);
    fc *= 0.9 + 0.1 * rows * (1.0 - smoothstep(150.0, 900.0, dist));
    fc *= 0.9 + 0.2 * tn(q * 0.03 + cell);
    vec2 f = fract(q / cs) * cs;
    float edge = min(min(f.x, cs.x - f.x), min(f.y, cs.y - f.y));
    float fw = fwidth(edge);
    float hedgeOn = step(0.25, th(cell + 1.3));
    float hedge = (1.0 - smoothstep(2.0, 5.0 + fw * 1.5, edge)) * (1.0 - smoothstep(6.0, 18.0, fw));
    float treeDots = smoothstep(0.55, 0.75, tn(q * 0.12)) * hedgeOn;
    vec3 hc = mix(vec3(0.04, 0.08, 0.02), vec3(0.03, 0.06, 0.015), treeDots);
    float trackW = (1.0 - smoothstep(1.2, 2.4 + fw, abs(f.y - cs.y * 0.5))) * step(0.85, th(cell + 9.1)) * (1.0 - smoothstep(6.0, 18.0, fw));
    fc = mix(fc, vec3(0.32, 0.28, 0.2), trackW);
    fc = mix(fc, hc, hedge * (0.55 + 0.45 * hedgeOn) * 0.95);
    diffuseColor.rgb = mix(diffuseColor.rgb, fc * (0.85 + 0.25 * d2), vField);
  }
  // Wald/Dschungel: Kronendach mit Baumgruppen und Lichtungen
  if (vField < -0.01) {
    float k = clamp(-vField, 0.0, 1.0);
    float cl = tn(xz * 0.11) * 0.6 + tn(xz * 0.37) * 0.4;
    float gaps = smoothstep(0.22, 0.42, tn(xz * 0.021 + 5.0));
    float near = 1.0 - 0.5 * smoothstep(2500.0, 7000.0, dist);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.3 + 1.15 * cl * cl * 1.6), k * (0.6 + 0.4 * gaps) * near);
    gDetH += cl * 1.4 * k * near;
  }
  // Strand pro Pixel aus der echten Höhe: glatte, leicht unregelmäßige Küstenlinie statt Dreieckskanten
  if (uBeachH > 0.0) {
    float bh = uWL + uBeachH * (1.0 + (tn(xz * 0.017) - 0.5) * 0.9) + (tn(xz * 0.13) - 0.5) * 0.7;
    float bw = (1.0 - smoothstep(bh - 0.45, bh + 0.45, vWPos.y)) * smoothstep(0.5, 0.78, normalize(vWNrm).y);
    vec3 bc = uBeach * (0.9 + 0.18 * tn(xz * 0.5));
    if (uDetail > 0.5) bc *= mix(vec3(1.0), texture2D(tSand, xz / 7.0).rgb / uMeans[2], 1.0 - 0.75 * smoothstep(700.0, 4500.0, dist));
    bc *= mix(0.66, 1.0, smoothstep(uWL + 0.05, uWL + 0.8, vWPos.y)); // nasser Sand an der Wasserlinie
    diffuseColor.rgb = mix(diffuseColor.rgb, bc, bw);
  }
  // Wolkenschatten (gleiche Bedeckungsfunktion wie die Wolken)
  vec2 sp = xz + uSun.xz / max(uSun.y, 0.15) * (uCloudAlt - vWPos.y);
  float cs2 = smoothstep(0.57, 0.74, cloudCover(sp));
  diffuseColor.rgb *= 1.0 - 0.27 * cs2;
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float hgt = gDetH * mix(0.04, 0.16, gRockW);
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec2 dh = vec2(dFdx(hgt), dFdy(hgt));
  normal = normalize(abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2));
}`);
  };
  m.customProgramCacheKey = () => 'terrain3' + (detail ? 'd' : '');
  return m;
}

function waterNormalTex() {
  // Kachelbare Wellen-Höhenkarte: viele Wellenzüge mit ganzzahligen Wellenvektoren,
  // Richtungen um eine Hauptwindrichtung gestreut, Amplitude ~ k^-1.4 (Spektrum-ähnlich)
  const S = 256;
  let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const waves = [];
  for (let i = 0; i < 56; i++) {
    const k = 3 + Math.pow(rnd(), 1.6) * 26;
    const ang = 0.35 + (rnd() - 0.5) * (rnd() < 0.8 ? 1.9 : 5.5);
    let kx = Math.round(Math.cos(ang) * k), ky = Math.round(Math.sin(ang) * k);
    if (!kx && !ky) kx = 3;
    waves.push([kx, ky, rnd() * 6.283, Math.pow(Math.hypot(kx, ky), -1.4)]);
  }
  const H = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let h = 0;
    for (const [kx, ky, ph, a] of waves) {
      const sn = Math.sin(((kx * x + ky * y) / S) * 6.2832 + ph);
      h += a * (sn - 0.35 * sn * sn); // leicht spitze Kämme, flache Täler
    }
    H[y * S + x] = h;
  }
  let mx = 0;
  const D = new Float32Array(S * S * 2);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = H[y * S + ((x + 1) & (S - 1))] - H[y * S + ((x - 1) & (S - 1))];
    const dy = H[((y + 1) & (S - 1)) * S + x] - H[((y - 1) & (S - 1)) * S + x];
    D[(y * S + x) * 2] = dx; D[(y * S + x) * 2 + 1] = dy;
    mx = Math.max(mx, Math.abs(dx), Math.abs(dy));
  }
  const data = new Uint8Array(S * S * 4);
  const sc = 1.0 / mx;
  for (let i = 0; i < S * S; i++) {
    const nx = -D[i * 2] * sc, ny = -D[i * 2 + 1] * sc, l = Math.hypot(nx, ny, 1);
    data[i * 4] = (nx / l * 0.5 + 0.5) * 255; data[i * 4 + 1] = (ny / l * 0.5 + 0.5) * 255;
    data[i * 4 + 2] = (1 / l * 0.5 + 0.5) * 255; data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- Vegetation
function treeGeos() {
  const C = (h) => new THREE.Color(h);
  const trunk = (h, r, col) => { const g = new THREE.CylinderGeometry(r * 0.65, r, h, 6); g.translate(0, h / 2, 0); return paint(g, () => col); };
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const jitter = (g, a) => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (1 + (rnd() - 0.5) * a), p.getY(i) * (1 + (rnd() - 0.5) * a * 0.6), p.getZ(i) * (1 + (rnd() - 0.5) * a));
    g.computeVertexNormals(); return g;
  };
  // Schattierung: unten/innen dunkler (Umgebungsverdeckung), oben heller
  const shade = (g, c1, c2, y0, y1) => paint(g, (p) => C(c1).lerp(C(c2), clamp((p.y - y0) / (y1 - y0), 0, 1)));
  const blob = (r, x, y, z, sy = 0.85) => { const g = jitter(new THREE.IcosahedronGeometry(r, 1), 0.38); g.scale(1, sy, 1); g.translate(x, y, z); return g; };
  // Laubbaum: drei Kronenteile
  const oak = mergeGeos([trunk(4.2, 0.38, 0x4a3a2a),
    shade(blob(3.0, 0, 6.4, 0), 0x223d18, 0x5a7d33, 3.5, 9.5), shade(blob(2.3, 1.7, 7.4, 0.8), 0x2a4a1d, 0x6a8a3a, 5, 9.5), shade(blob(2.2, -1.5, 7.0, -0.9), 0x26431b, 0x638436, 5, 9.5)]);
  // Waldkiefer: hoher Stamm, Schirmkrone
  const pine = mergeGeos([trunk(8, 0.3, 0x7a4a2c), shade(blob(2.4, 0.3, 9.0, 0, 0.55), 0x1c3418, 0x3f5c2b, 8, 10.5), shade(blob(1.8, -0.9, 8.2, 0.6, 0.55), 0x1c3418, 0x3c5a29, 7.5, 9.5)]);
  // Fichte: gestufte Kegel
  const fs = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.ConeGeometry(2.5 - i * 0.42, 3.6, 8); jitter(g, 0.12); g.translate(0, 2.6 + i * 2.3, 0);
    fs.push(shade(g, 0x0f2412, 0x2b4a26, 1 + i * 2.3, 4 + i * 2.3));
  }
  const fir = mergeGeos([trunk(3, 0.28, 0x3d2e22), ...fs]);
  // Palme
  const pts = []; for (let i = 0; i <= 6; i++) pts.push(new THREE.Vector3(Math.sin(i / 6 * 1.2) * 1.6, i * 2.2, 0));
  const pt = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 8, 0.25, 5); paint(pt, (p) => (Math.floor(p.y * 2.5) % 2 ? 0x7a6548 : 0x66543c));
  const fronds = [];
  const top = pts[6];
  for (let i = 0; i < 9; i++) {
    const g = new THREE.ConeGeometry(0.9, 6, 4, 1); g.scale(1, 1, 0.15); g.rotateZ(-Math.PI / 2 - 0.45 - rnd() * 0.25); g.translate(3, -0.9, 0);
    g.rotateY((i / 9) * Math.PI * 2 + rnd() * 0.3); g.translate(top.x, top.y, top.z);
    fronds.push(paint(g, (p) => C(0x2f5a1c).lerp(C(0x6f9a34), clamp((p.y - top.y + 2) / 3, 0, 1))));
  }
  const nuts = new THREE.IcosahedronGeometry(0.5, 0); nuts.translate(top.x, top.y - 0.4, top.z); paint(nuts, () => 0x5a4020);
  const palm = mergeGeos([pt, ...fronds, nuts]);
  const jungle = mergeGeos([trunk(7, 0.4, 0x4a3b2a), shade(blob(4.4, 0, 9, 0, 0.6), 0x1a3c15, 0x3f6e28, 6, 12), shade(blob(3.2, 2.4, 7, 1.5, 0.7), 0x1d4417, 0x4a7a2e, 5, 10), shade(blob(2.8, -2.2, 7.8, -1.2, 0.7), 0x1d4417, 0x477528, 5, 10)]);
  return { oak, pine, fir, palm, jungle };
}

// Haus mit Materialgruppen (0 = Wände, 1 = Dach) und UVs in Metern
function houseGeo(w, h, d, roofH) {
  const b = new THREE.BoxGeometry(w, h, d); b.translate(0, h / 2, 0);
  const uv = b.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / 4, uv.getY(i) * dims[f][1] / 3);
  }
  const shape = new THREE.Shape(); shape.moveTo(-w / 2 - 0.5, 0); shape.lineTo(w / 2 + 0.5, 0); shape.lineTo(0, roofH); shape.lineTo(-w / 2 - 0.5, 0);
  const r = new THREE.ExtrudeGeometry(shape, { depth: d + 1, bevelEnabled: false }); r.translate(0, h, -d / 2 - 0.5);
  const A = b.toNonIndexed(), B = r.index ? r.toNonIndexed() : r;
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = A.attributes[name], c = B.attributes[name];
    const arr = new Float32Array(a.array.length + c.array.length); arr.set(a.array); arr.set(c.array, a.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  out.addGroup(0, A.attributes.position.count, 0);
  out.addGroup(A.attributes.position.count, B.attributes.position.count, 1);
  out.computeBoundingSphere();
  return out;
}

function houseKinds() {
  const t = houseTextures();
  const roofTex = (tex) => { const c = tex.clone(); c.repeat.set(0.28, 0.28); c.needsUpdate = true; return c; };
  const M = (tex, extra = {}) => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, envMapIntensity: 0.6, ...extra });
  return {
    brick: { geo: houseGeo(7, 5, 9, 3.2), mats: [M(t.brick), M(roofTex(t.slate))] },
    brick2: { geo: houseGeo(6, 6, 7, 3), mats: [M(t.plaster), M(roofTex(t.tiles))] },
    chalet: { geo: houseGeo(8, 6, 10, 2.8), mats: [M(t.timber), M(roofTex(t.slate))] },
    hut: { geo: houseGeo(5, 3, 6, 2.6), mats: [M(t.timber), M(roofTex(t.thatch))] },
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

    this.quality = quality;
    this.buildTerrain(quality);
    this.buildWater();
    this.clouds = new CloudField(this.scene, map, this.fogInfo, this.rng, quality.clouds, cloudCover, this.sunDir);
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
    const col = new Float32Array(cnt * 3), fld = new Float32Array(cnt), spl = new Float32Array(cnt * 4);
    const wl = this.waterLevel, snowy = map.id === 'alpen';
    for (let v = 0; v < cnt; v++) {
      const h = pos[v * 3 + 1], ny = nrm[v * 3 + 1];
      const { c, f } = map.color(pos[v * 3], pos[v * 3 + 2], h, ny);
      col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2];
      fld[v] = f;
      // Splat: Gras, Fels, Sand, Schnee
      const rock = smoothstep(0.86, 0.62, ny);
      const sand = smoothstep(wl + 4.5, wl + 1.0, h) * (1 - rock * 0.5);
      const lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      const snow = snowy ? smoothstep(0.42, 0.68, lum) * (1 - rock * 0.6) : 0;
      spl[v * 4] = Math.max(0, 1 - rock - sand - snow); spl[v * 4 + 1] = rock; spl[v * 4 + 2] = sand; spl[v * 4 + 3] = snow;
    }
    // Unterwasser-Stützpunkte etwas absenken: verhindert flache Dreiecke knapp unter der
    // Wasserlinie, die sonst als Treppenkanten durch das Wasser stechen
    for (let v = 0; v < cnt; v++) if (pos[v * 3 + 1] < wl) pos[v * 3 + 1] -= 1.5;
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aField', new THREE.BufferAttribute(fld, 1));
    g.setAttribute('aSplat', new THREE.BufferAttribute(spl, 4));
    g.computeBoundingSphere();
    this.terrain = new THREE.Mesh(g, terrainMaterial(map, this.sunDir, q.detail));
    this.terrain.receiveShadow = true;
    this.scene.add(this.terrain);
  }

  // Tiefenkarte des Wassers (8 bit, 0–40 m) für Farbe, Küstenschaum und Brandung
  buildDepthMap() {
    // R = Wassertiefe (Uferschaum), G = weichgezeichnete Tiefe (Wasserfarbe, keine Treppenkanten)
    const N = 512, E = 11000, wl = this.waterLevel;
    const raw = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = ((i + 0.5) / N * 2 - 1) * E, z = ((j + 0.5) / N * 2 - 1) * E;
      raw[j * N + i] = clamp((wl - this.map.height(x, z)) / 40, 0, 1);
    }
    let a = raw.slice(), b = new Float32Array(N * N);
    for (let pass = 0; pass < 3; pass++) {
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        let s = 0;
        for (let d = -2; d <= 2; d++) s += a[j * N + clamp(i + d, 0, N - 1)];
        b[j * N + i] = s / 5;
      }
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        let s = 0;
        for (let d = -2; d <= 2; d++) s += b[clamp(j + d, 0, N - 1) * N + i];
        a[j * N + i] = s / 5;
      }
    }
    const data = new Uint8Array(N * N * 2);
    for (let k = 0; k < N * N; k++) { data[k * 2] = Math.round(raw[k] * 255); data[k * 2 + 1] = Math.round(a[k] * 255); }
    const t = new THREE.DataTexture(data, N, N, THREE.RGFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.unpackAlignment = 2;
    t.needsUpdate = true;
    return { tex: t, ext: E };
  }

  buildWater() {
    const w = this.map.water;
    const tex = waterNormalTex();
    tex.repeat.set(1100, 1100);
    this.waterTex = tex;
    const dm = this.buildDepthMap();
    const deep = new THREE.Color(w.deep ?? w.color), shallow = new THREE.Color(w.shallow ?? w.color);
    this.waterUniforms = { uDepth: { value: dm.tex }, uDepthExt: { value: dm.ext }, uShallow: { value: shallow }, uDeep: { value: deep }, uTime: { value: 0 } };
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: w.rough, metalness: 0.02, normalMap: tex, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 1.25,
    });
    const U = this.waterUniforms;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWP;
uniform sampler2D uDepth; uniform float uDepthExt; uniform vec3 uShallow; uniform vec3 uDeep; uniform float uTime;
float gFoam;
float wh(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float wn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wh(i), wh(i + vec2(1.0, 0.0)), f.x), mix(wh(i + vec2(0.0, 1.0)), wh(i + vec2(1.0, 1.0)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 duv = vWP.xz / (2.0 * uDepthExt) + 0.5;
  float depth = 40.0, depthS = 40.0;
  if (duv.x > 0.0 && duv.x < 1.0 && duv.y > 0.0 && duv.y < 1.0) { vec2 dd = texture2D(uDepth, duv).rg * 40.0; depth = dd.x; depthS = dd.y; }
  float dj = (wn(vWP.xz * 0.012) - 0.5) * 6.0 + (wn(vWP.xz * 0.05) - 0.5) * 2.0;
  vec3 wc = mix(uShallow, uDeep, smoothstep(0.0, 20.0, max(depthS, depth * 0.6) + dj));
  float n1 = wn(vWP.xz * 0.07 + vec2(uTime * 0.12, uTime * 0.05));
  float n2 = wn(vWP.xz * 0.31 - vec2(uTime * 0.2, 0.0));
  float shore = 1.0 - smoothstep(0.05, 0.85, depth + (n1 - 0.5) * 0.5);
  float surf = smoothstep(0.86, 0.98, sin(depth * 3.0 - uTime * 1.5 + n1 * 4.0) * 0.5 + 0.5) * smoothstep(0.2, 0.5, depth) * (1.0 - smoothstep(1.2, 2.4, depth));
  gFoam = clamp(shore * (0.5 + 0.5 * n2) + surf * 0.45 * n2, 0.0, 1.0) * 0.85 * (1.0 - smoothstep(1200.0, 5000.0, length(vViewPosition)));
  diffuseColor.rgb = mix(wc, vec3(0.9, 0.94, 0.96), gFoam);
}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, gFoam);')
        .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
          `vec3 mapN;
{
  // drei gegeneinander gedrehte Wellenlagen + großräumige Variation gegen sichtbare Kachelung
  vec2 nuv = vNormalMapUv;
  mat2 R1 = mat2(0.8, -0.6, 0.6, 0.8), R2 = mat2(0.28, 0.96, -0.96, 0.28);
  vec3 na = texture2D(normalMap, nuv).xyz * 2.0 - 1.0;
  vec3 nb = texture2D(normalMap, R1 * nuv * 0.27 + vec2(uTime * 0.0019, -uTime * 0.0012)).xyz * 2.0 - 1.0;
  vec3 nc = texture2D(normalMap, R2 * nuv * 1.73 + vec2(-uTime * 0.0042, uTime * 0.0031)).xyz * 2.0 - 1.0;
  float vd = length(vViewPosition);
  float vary = 0.45 + 1.0 * wn(vWP.xz * 0.0035 + vec2(uTime * 0.01, 0.0)) * wn(vWP.xz * 0.0011 - 3.0);
  mapN = na * 0.55 + nb * 0.8 + nc * 0.4 * (1.0 - smoothstep(150.0, 900.0, vd));
  mapN.xy *= vary * 1.2 * mix(1.0, 0.25, gFoam) * mix(1.0, 0.4, smoothstep(600.0, 6000.0, vd));
}`);
    };
    mat.customProgramCacheKey = () => 'water4';
    const g = new THREE.PlaneGeometry(140000, 140000, 1, 1);
    g.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(g, mat);
    this.water.position.y = this.waterLevel;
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
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.5 });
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
    const kinds = houseKinds();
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
    const col = new THREE.Color();
    for (const [type, arr] of Object.entries(lists)) {
      if (!arr.length) continue;
      const k = kinds[type];
      const im = new THREE.InstancedMesh(k.geo, k.mats, arr.length);
      arr.forEach(([x, y, z, s, r], i) => {
        qt.setFromAxisAngle(up, r); sc.set(s, s, s); ps.set(x, y, z); m4.compose(ps, qt, sc); im.setMatrixAt(i, m4);
        const v = 0.85 + ((x * 7.13 + z * 3.7) % 1 + 1) % 1 * 0.25;
        col.setRGB(v, v * (0.96 + 0.04 * ((i * 0.37) % 1)), v * 0.95); im.setColorAt(i, col);
      });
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
    this.waterUniforms.uTime.value = this.time;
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
