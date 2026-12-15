// Baut die Spielwelt einer Karte: Terrain, Wasser, Himmel, Licht, Wolken, Vegetation, Siedlungen, Sonderobjekte
import * as THREE from 'three';
import { getMap } from './maps.js';
import { CloudField } from '../fx/billboards.js';
import { mulberry32, clamp, smoothstep, hash2 } from '../util.js';
import { terrainTextures } from './textures.js';
import { treeGeos, rockGeos, buildingGeos, landmarkGeos, PropSet } from './props.js';
import { makeProfile, loft, paint, mergeGeos, lathe, sharedMats } from '../models/builder.js';
import { deckTex } from '../models/textures.js';

// Grafikstufen. rich = aufwendige Shader (PBR-Gelände mit Triplanar-Fels und Relief, PBR-Objekte);
// sonst schlanke Lambert-Shader. far = Sichtweite für Bäume/Objekte (danach ausgeblendet).
// shadows: 'planes' = nur Flugzeuge werfen/empfangen Schatten, 'all' = auch Gelände/Objekte
export const QUALITY = {
  low: { seg: 200, trees: 1500, houses: 0.45, clouds: 0.3, rocks: 0.3, shadows: false, pixel: 0.75, detail: false, tex: 64, rich: false, far: 3000, propFar: 4000, aa: false, minPixel: 0.5, modelDetail: 0.45 },
  medium: { seg: 260, trees: 4000, houses: 0.7, clouds: 0.5, rocks: 0.6, shadows: 'planes', pixel: 1, detail: true, tex: 128, rich: false, far: 4500, propFar: 6000, aa: true, minPixel: 0.6, modelDetail: 0.6 },
  high: { seg: 360, trees: 9000, houses: 1, clouds: 0.8, rocks: 1, shadows: 'all', pixel: 1.25, detail: true, tex: 128, rich: true, far: 8000, propFar: 9000, aa: true, minPixel: 0.7, modelDetail: 1 },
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

function terrainMaterial(map, sunDir, detail, texSize = 128) {
  const tx = terrainTextures(texSize);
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

// Schlanker Gelände-Shader (Niedrig/Mittel): Lambert-Licht, Makro-Variation und Wolkenschatten pro
// Eckpunkt, eine Texturabfrage je Bodenart (nur in der Nähe), kein Relief
function terrainMaterialLite(map, sunDir, detail, texSize) {
  const tx = terrainTextures(texSize);
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const cl = map.clouds;
  const uniforms = {
    tGrass: { value: tx.grass }, tRock: { value: tx.rock }, tSand: { value: tx.sand }, tSnow: { value: tx.snow },
    uMeans: { value: tx.means }, uSun: { value: sunDir.clone() }, uCloudAlt: { value: (cl.min + cl.max) / 2 },
    uDetail: { value: detail ? 1 : 0 },
    uWL: { value: map.waterLevel ?? 0 }, uBeach: { value: new THREE.Color(map.beach?.color ?? 0xcfc296) }, uBeachH: { value: map.beach?.h ?? 0 },
  };
  const NOISE = `float th(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(th(i),th(i+vec2(1.0,0.0)),f.x), mix(th(i+vec2(0.0,1.0)),th(i+vec2(1.0,1.0)),f.x), f.y); }`;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aField; attribute vec4 aSplat;
varying float vField; varying vec4 vSplat; varying vec3 vWPos; varying float vShade; varying float vUp;
uniform vec3 uSun; uniform float uCloudAlt;
${NOISE}
${CLOUD_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vField = aField; vSplat = aSplat; vUp = objectNormal.y;
vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vec2 csp = vWPos.xz + uSun.xz / max(uSun.y, 0.15) * (uCloudAlt - vWPos.y);
vShade = (0.88 + 0.2 * tn(vWPos.xz * 0.012)) * (1.0 - 0.27 * smoothstep(0.57, 0.74, cloudCover(csp)));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vField; varying vec4 vSplat; varying vec3 vWPos; varying float vShade; varying float vUp;
uniform sampler2D tGrass; uniform sampler2D tRock; uniform sampler2D tSand; uniform sampler2D tSnow;
uniform vec3 uMeans[4]; uniform float uDetail; uniform float uWL; uniform vec3 uBeach; uniform float uBeachH;
${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 xz = vWPos.xz;
  float dist = length(vViewPosition);
  vec4 w = vSplat / max(vSplat.x + vSplat.y + vSplat.z + vSplat.w, 0.001);
  if (uDetail > 0.5 && dist < 3000.0) {
    vec3 det = texture2D(tGrass, xz / 13.0).rgb / uMeans[0] * w.x + texture2D(tRock, xz / 17.0).rgb / uMeans[1] * w.y;
    det += w.z > 0.02 ? texture2D(tSand, xz / 8.0).rgb / uMeans[2] * w.z : vec3(w.z);
    det += w.w > 0.02 ? texture2D(tSnow, xz / 12.0).rgb / uMeans[3] * w.w : vec3(w.w);
    diffuseColor.rgb *= mix(det, vec3(1.0), smoothstep(400.0, 3000.0, dist));
  }
  if (vField > 0.01) {
    vec2 q = mat2(0.94, -0.34, 0.34, 0.94) * xz;
    vec2 cs = vec2(230.0, 165.0);
    vec2 cell = floor(q / cs);
    float h = th(cell);
    vec3 fc = h < 0.2 ? vec3(0.52, 0.42, 0.12) : h < 0.42 ? vec3(0.13, 0.24, 0.05) : h < 0.62 ? vec3(0.22, 0.31, 0.08) : h < 0.82 ? vec3(0.28, 0.19, 0.09) : vec3(0.36, 0.36, 0.12);
    fc *= 0.82 + 0.3 * th(cell + 3.1);
    float ang = th(cell + 7.7) * 3.1416;
    fc *= 0.92 + 0.08 * sin(dot(q, vec2(cos(ang), sin(ang))) * 1.6) * (1.0 - smoothstep(150.0, 700.0, dist));
    vec2 f = fract(q / cs) * cs;
    float edge = min(min(f.x, cs.x - f.x), min(f.y, cs.y - f.y));
    float fw = fwidth(edge);
    float vis = 1.0 - smoothstep(6.0, 18.0, fw);
    float hedge = (1.0 - smoothstep(2.0, 5.0 + fw * 1.5, edge)) * vis * (0.55 + 0.45 * step(0.25, th(cell + 1.3)));
    float trackW = (1.0 - smoothstep(1.2, 2.4 + fw, abs(f.y - cs.y * 0.5))) * step(0.85, th(cell + 9.1)) * vis;
    fc = mix(fc, vec3(0.32, 0.28, 0.2), trackW);
    fc = mix(fc, vec3(0.035, 0.07, 0.018), hedge * 0.95);
    diffuseColor.rgb = mix(diffuseColor.rgb, fc, vField);
  }
  if (vField < -0.01) {
    float k = clamp(-vField, 0.0, 1.0) * (1.0 - 0.5 * smoothstep(2500.0, 7000.0, dist));
    float c = tn(xz * 0.13);
    diffuseColor.rgb *= mix(1.0, 0.35 + 1.1 * c * c * 1.4, k * 0.85);
  }
  if (uBeachH > 0.0 && vWPos.y < uWL + uBeachH * 2.0 + 1.0) {
    float bh = uWL + uBeachH * (1.0 + (tn(xz * 0.017) - 0.5) * 0.9);
    float bw = (1.0 - smoothstep(bh - 0.45, bh + 0.45, vWPos.y)) * smoothstep(0.5, 0.78, vUp);
    vec3 bc = uBeach * mix(0.66, 1.0, smoothstep(uWL + 0.05, uWL + 0.8, vWPos.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, bc, bw);
  }
  diffuseColor.rgb *= vShade;
}`);
  };
  m.customProgramCacheKey = () => 'terrainLite' + (detail ? 'd' : '');
  return m;
}

function waterNormalTex(S = 256) {
  // Kachelbare Wellen-Höhenkarte: viele Wellenzüge mit ganzzahligen Wellenvektoren,
  // Richtungen um eine Hauptwindrichtung gestreut, Amplitude ~ k^-1.4 (Spektrum-ähnlich)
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

function radarGeo() {
  const geos = [];
  for (let i = 0; i < 4; i++) {
    const t = new THREE.CylinderGeometry(0.6, 2.4, 110, 4); t.translate(i * 85 - 127, 55, 0); paint(t, () => 0x55585a); geos.push(t);
    for (let k = 1; k < 6; k++) { const a = new THREE.BoxGeometry(14, 0.6, 0.6); a.translate(i * 85 - 127, k * 18, 0); paint(a, () => 0x4a4d50); geos.push(a); }
  }
  const hut = new THREE.BoxGeometry(14, 4, 8); hut.translate(0, 2, 30); paint(hut, () => 0x6a6a5a); geos.push(hut);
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

const _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(0, 0, 1);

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
      const n = quality.shadows === 'all' ? 2048 : 1024;
      s.mapSize.set(n, n);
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
    // Low-Poly-Objekte: flach schattiert, instanziert; Bäume wiegen sich im Wind
    this.anim = { t: { value: 0 }, rotors: [], dishes: [], gondolas: [] };
    // Hoch: PBR-Material; sonst günstiges Lambert-Licht. Instanzen jenseits der Sichtweite werden im
    // Vertex-Shader auf null skaliert (keine Pixel- und kaum Rasterkosten für Objekte am Horizont)
    const mk = () => (quality.rich
      ? new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.55 })
      : new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    const tu = this.anim.t;
    const farFade = (mat, far, sway) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = tu;
        sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  transformed *= 1.0 - smoothstep(${(far * 0.8).toFixed(1)}, ${far.toFixed(1)}, distance(instanceMatrix[3].xyz, cameraPosition));
  ${sway ? `float ph = instanceMatrix[3].x * 0.013 + instanceMatrix[3].z * 0.017;
  float sw = max(position.y - 2.0, 0.0) * 0.02;
  transformed.x += sin(uTime * 1.2 + ph) * sw;
  transformed.z += cos(uTime * 0.95 + ph * 1.3) * sw * 0.7;` : ''}
#endif`);
      };
      mat.customProgramCacheKey = () => (sway ? 'treeSway' : 'propFar') + far + (quality.rich ? 'r' : 'l');
      return mat;
    };
    this.lpMat = farFade(mk(), quality.propFar, false);
    this.treeMat = farFade(mk(), quality.far, true);
    this.trees = new PropSet(this.scene, this.treeMat);
    this.props = new PropSet(this.scene, this.lpMat);
    this.bgeo = buildingGeos(!quality.rich);
    this.buildVegetation(quality);
    this.buildVillages(quality);
    this.buildProps(quality);
    this.buildSpecials();
    this.trees.build();
    this.props.build();
    // Schatten nur dort empfangen, wo es die Grafikstufe vorsieht (Flugzeuge kommen später dazu)
    if (quality.shadows !== 'all') this.scene.traverse((o) => { if (o.isMesh) o.receiveShadow = false; });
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
    this.terrain = new THREE.Mesh(g, q.rich ? terrainMaterial(map, this.sunDir, q.detail, q.tex) : terrainMaterialLite(map, this.sunDir, q.detail, q.tex));
    this.terrain.receiveShadow = q.shadows === 'all';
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
    const rich = this.quality.rich;
    const tex = waterNormalTex(rich ? 256 : 128);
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
        .replace('#include <color_fragment>', rich ? `#include <color_fragment>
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
}` : `#include <color_fragment>
{
  vec2 duv = vWP.xz / (2.0 * uDepthExt) + 0.5;
  float depth = 40.0, depthS = 40.0;
  if (duv.x > 0.0 && duv.x < 1.0 && duv.y > 0.0 && duv.y < 1.0) { vec2 dd = texture2D(uDepth, duv).rg * 40.0; depth = dd.x; depthS = dd.y; }
  vec3 wc = mix(uShallow, uDeep, smoothstep(0.0, 20.0, max(depthS, depth * 0.6) + (wn(vWP.xz * 0.012) - 0.5) * 6.0));
  gFoam = 0.0;
  if (depth < 2.5 && length(vViewPosition) < 4000.0) {
    float n1 = wn(vWP.xz * 0.07 + vec2(uTime * 0.12, uTime * 0.05));
    float shore = 1.0 - smoothstep(0.05, 0.85, depth + (n1 - 0.5) * 0.5);
    float surf = smoothstep(0.86, 0.98, sin(depth * 3.0 - uTime * 1.5 + n1 * 4.0) * 0.5 + 0.5) * smoothstep(0.2, 0.5, depth) * (1.0 - smoothstep(1.2, 2.4, depth));
    gFoam = clamp(shore * (0.4 + 0.6 * n1) + surf * 0.4 * n1, 0.0, 1.0) * 0.85;
  }
  diffuseColor.rgb = mix(wc, vec3(0.9, 0.94, 0.96), gFoam);
}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.85, gFoam);')
        .replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', !rich ? `vec3 mapN;
{
  vec2 nuv = vNormalMapUv;
  vec3 na = texture2D(normalMap, nuv).xyz * 2.0 - 1.0;
  vec3 nb = texture2D(normalMap, mat2(0.8, -0.6, 0.6, 0.8) * nuv * 0.27 + vec2(uTime * 0.0019, -uTime * 0.0012)).xyz * 2.0 - 1.0;
  float vd = length(vViewPosition);
  mapN = na * 0.6 + nb * 0.85;
  mapN.xy *= 1.1 * mix(1.0, 0.25, gFoam) * mix(1.0, 0.4, smoothstep(600.0, 6000.0, vd));
}` : `vec3 mapN;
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
    mat.customProgramCacheKey = () => 'water4' + (rich ? 'r' : 'l');
    const g = new THREE.PlaneGeometry(140000, 140000, 1, 1);
    g.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(g, mat);
    this.water.position.y = this.waterLevel;
    this.water.receiveShadow = this.quality.shadows === 'all';
    this.scene.add(this.water);
  }

  slopeAt(x, z) {
    const h = this.map.height(x, z), hx = this.map.height(x + 8, z), hz = this.map.height(x, z + 8);
    const nx = -(hx - h) / 8, nz = -(hz - h) / 8;
    return { h, ny: 1 / Math.sqrt(nx * nx + nz * nz + 1) };
  }

  buildVegetation(q) {
    const geos = this.treeG = treeGeos(!q.rich);
    const map = this.map, rng = this.rng, T = this.trees;
    const ext = 9500;
    const tint = () => new THREE.Color().setRGB(0.86 + rng() * 0.26, 0.88 + rng() * 0.2, 0.84 + rng() * 0.2);
    const kind = (t, x, z, h) => {
      if (t === 'oak') return rng() < 0.35 ? 'oak2' : 'oak';
      if (t === 'fir' && map.treeLineAt && h > map.treeLineAt(x, z) - 260 && rng() < 0.7) return 'firSnow';
      return t;
    };
    let placed = 0, tries = 0;
    while (placed < q.trees && tries < q.trees * 10) {
      tries++;
      const x = (rng() - 0.5) * 2 * ext, z = (rng() - 0.5) * 2 * ext;
      const { h, ny } = this.slopeAt(x, z);
      if (h < this.waterLevel + 1) continue;
      const t = map.treeAt(x, z, h, ny, rng());
      if (!t) continue;
      // Gruppen: im Wald dichte Haine, sonst Einzelbäume
      const grove = t !== 'palm' && map.treeAt(x + 40, z + 40, h, ny, 0.5) === t;
      const n = grove ? 3 + Math.floor(rng() * 6) : 1 + Math.floor(rng() * 3);
      for (let i = 0; i < n && placed < q.trees; i++) {
        const xx = x + (rng() - 0.5) * (grove ? 70 : 40), zz = z + (rng() - 0.5) * (grove ? 70 : 40);
        const hh = map.height(xx, zz);
        if (hh < this.waterLevel + 1) continue;
        const k = kind(t, xx, zz, hh);
        const s = 0.75 + rng() * 0.6;
        T.add(k, geos[k], xx, hh - 0.3, zz, rng() * 6.28, s, tint(), s * (0.88 + rng() * 0.26));
        placed++;
      }
    }
    // Büsche (Feldraine, Waldränder, Inseln)
    const nb = Math.round(q.trees * 0.22);
    for (let i = 0, t = 0; i < nb && t < nb * 8; t++) {
      const x = (rng() - 0.5) * 2 * ext, z = (rng() - 0.5) * 2 * ext;
      const { h, ny } = this.slopeAt(x, z);
      if (h < this.waterLevel + 1.5 || ny < 0.8) continue;
      if (map.treeLineAt && h > map.treeLineAt(x, z) + 150) continue;
      const s = 0.7 + rng() * 0.9;
      T.add('bush', geos.bush, x, h - 0.2, z, rng() * 6.28, s, tint(), s * 0.9);
      i++;
    }
    // Felsen und Findlinge an Hängen und Küsten
    const R = map.rocks;
    if (R) {
      const rg = rockGeos();
      const nr = Math.round(R.n * q.rocks);
      const base = new THREE.Color(R.tint);
      for (let i = 0, t = 0; i < nr && t < nr * 30; t++) {
        const x = (rng() - 0.5) * 2 * ext, z = (rng() - 0.5) * 2 * ext;
        const { h, ny } = this.slopeAt(x, z);
        if (h < R.minH + this.waterLevel * 0 || h > R.maxH || ny < R.steep[0] || ny > R.steep[1]) continue;
        if (h < this.waterLevel - 1) continue;
        const s = 2 + rng() * 6 + (1 - ny) * 8;
        const c = base.clone().multiplyScalar(0.85 + rng() * 0.3);
        const k = rng() < 0.5 ? 'rock' : 'rock2';
        this.props.add(k, rg[k], x, h - s * 0.25, z, rng() * 6.28, s, c, s * (0.7 + rng() * 0.5));
        i++;
      }
    }
  }

  buildVillages(q) {
    const B = this.bgeo, P = this.props;
    const rng = this.rng, map = this.map;
    const sets = {
      brick: ['kBrick', 'kWhite', 'kBrick', 'kCottage', 'kWhite'],
      chalet: ['aChalet', 'aChalet2', 'aChalet', 'aBarn'],
      hut: ['pStilt', 'pHut', 'pStilt', 'pLong'],
    };
    const tint = () => new THREE.Color().setScalar(0.9 + rng() * 0.18);
    for (const v of map.villages) {
      const n = Math.round(v.n * q.houses);
      const list = v.n > 40 ? [...sets[v.style], 'kTerrace', 'kTerrace'] : sets[v.style];
      for (let i = 0; i < n; i++) {
        const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * v.r;
        const x = v.x + Math.cos(a) * r, z = v.z + Math.sin(a) * r;
        const { h, ny } = this.slopeAt(x, z);
        if (h < this.waterLevel + 1.5 || ny < 0.88) continue;
        const k = list[Math.floor(rng() * list.length)];
        const s = 0.85 + rng() * 0.3;
        P.add(k, B[k], x, h - 0.5, z, a + (rng() < 0.5 ? 0 : Math.PI / 2), s, tint());
      }
      if (v.church) {
        const h = map.height(v.x, v.z);
        const k = v.style === 'chalet' ? 'onionChurch' : 'church';
        if (h > this.waterLevel + 1) P.add(k, B[k], v.x, h - 0.5, v.z, rng() * 6.28, 1);
      }
    }
  }

  // Kartenspezifische Ausstattung (Bauernhöfe, Windmühlen, Bunker, Boote, Flugplatz, Seilbahn ...)
  buildProps(q) {
    const B = this.bgeo, P = this.props, T = this.trees, map = this.map, rng = this.rng;
    const H = (x, z) => map.height(x, z);
    const loc = (x, z, r, lx, lz) => [x + lx * Math.cos(r) + lz * Math.sin(r), z - lx * Math.sin(r) + lz * Math.cos(r)];
    const tg = this.treeG;
    for (const e of map.extras ?? []) {
      const gy = H(e.x, e.z);
      switch (e.kind) {
        case 'bunker':
          if (gy > 20) P.add('bunker', B.bunker, e.x, gy - 0.6, e.z, rng() * 6.28, 1);
          break;
        case 'farm': {
          const { ny } = this.slopeAt(e.x, e.z);
          if (gy < 6 || ny < 0.93) break;
          const r = e.rot;
          const put = (k, lx, lz, dr = 0, s = 1) => { const [x, z] = loc(e.x, e.z, r, lx, lz); const h = H(x, z); if (h > 3) P.add(k, B[k], x, h - 0.4, z, r + dr, s); return [x, z, h]; };
          put('barn', 0, 0);
          put(rng() < 0.5 ? 'kWhite' : 'kBrick', 18, 14, Math.PI / 2);
          for (let i = 0; i < 6; i++) put('hay', -16 - (i % 3) * 3.2, -6 + Math.floor(i / 3) * 3.5, 0.2 * i);
          if (e.mill) {
            const [x, z, h] = put('windmill', -34, -24, 0, 1.1);
            const ry = rng() * 6.28;
            // Rotor an der Kappe, dreht sich um die Längsachse
            this.anim.rotors.push({ x: x + Math.sin(ry) * 3.7 * 1.1, y: h - 0.4 + 12.6 * 1.1, z: z + Math.cos(ry) * 3.7 * 1.1, ry, a: rng() * 6, w: 0.5 + rng() * 0.3, s: 1.1 });
            P.items.get('windmill').list.at(-1)[3] = ry;
          }
          break;
        }
        case 'poplars': {
          for (let i = 0; i < (e.n ?? 8); i++) {
            const [x, z] = loc(e.x, e.z, e.rot, 0, (i - e.n / 2) * 14);
            const h = H(x, z);
            if (h > 4) { const s = 0.9 + rng() * 0.25; T.add('poplar', tg.poplar, x, h - 0.3, z, rng() * 6, s, null, s); }
          }
          break;
        }
        case 'boat':
          if (gy < this.waterLevel - 1.5) P.add('boat', B.boat, e.x, this.waterLevel - 0.3, e.z, e.rot, 1, new THREE.Color().setHSL(rng(), 0.35, 0.55).multiplyScalar(1.3));
          break;
        case 'radar': {
          P.add('radarBase', B.radarBase, e.x, gy - 0.3, e.z, e.rot, 1);
          const dish = new THREE.Mesh(B.radarDish, this.lpMat);
          dish.position.set(e.x, gy - 0.3 + 15.2, e.z);
          this.scene.add(dish); this.anim.dishes.push(dish);
          break;
        }
        case 'tower': case 'tank': case 'crates': case 'tent': case 'flak':
          if (gy > 1) P.add(e.kind, B[e.kind], e.x, gy - 0.3, e.z, e.rot ?? 0, 1);
          break;
        case 'cablecar': this.buildCableCar(e); break;
        default: break;
      }
    }
    // Kanus an den Stränden der Dörfer (Pazifik)
    if (map.id === 'pazifik') {
      for (const v of map.villages) {
        let n = 0;
        for (let t = 0; t < 400 && n < 6; t++) {
          const a = rng() * 6.28, d = 80 + rng() * 400;
          const x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d, h = H(x, z);
          if (h > 0.4 && h < 1.6) { P.add('canoe', B.canoe, x, h, z, rng() * 6.28, 1); n++; }
        }
      }
    }
    // Windmühlen-Rotoren: eigenes InstancedMesh, Matrizen werden pro Bild gesetzt
    if (this.anim.rotors.length) {
      const im = new THREE.InstancedMesh(B.windRotor, this.lpMat, this.anim.rotors.length);
      im.frustumCulled = false; im.receiveShadow = true;
      this.scene.add(im); this.rotorMesh = im;
    }
    // Heustadel auf Almwiesen (Alpen)
    if (map.huts) {
      for (let i = 0, t = 0; i < map.huts && t < 6000; t++) {
        const x = (rng() - 0.5) * 18000, z = map.valley(x) + (rng() - 0.5) * 3200;
        const { h, ny } = this.slopeAt(x, z);
        if (h < this.waterLevel + 15 || ny < 0.9 || h > map.treeLineAt(x, z) + 200) continue;
        P.add('aBarn', B.aBarn, x, h - 0.4, z, rng() * 6.28, 0.9 + rng() * 0.3); i++;
      }
    }
  }

  buildCableCar(e) {
    const B = this.bgeo, P = this.props, H = (x, z) => this.map.height(x, z);
    const dx = e.x2 - e.x, dz = e.z2 - e.z, len = Math.hypot(dx, dz);
    const ry = Math.atan2(dx, dz);
    const n = Math.max(2, Math.round(len / 280));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = e.x + dx * t, z = e.z + dz * t, h = H(x, z);
      const end = i === 0 || i === n;
      if (end) P.add('station', B.station, x, h - 0.5, z, ry, 1.4);
      else P.add('pylon', B.pylon, x, h - 0.5, z, ry + Math.PI / 2, 1.6);
      pts.push(new THREE.Vector3(x, h + (end ? 7.5 : 34.5), z));
    }
    // Tragseile: zwei Stränge links/rechts
    const side = new THREE.Vector3(Math.cos(ry), 0, -Math.sin(ry)).multiplyScalar(4.8);
    const geos = [];
    const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const sgn of [-1, 1]) for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i].clone().addScaledVector(side, sgn), b = pts[i + 1].clone().addScaledVector(side, sgn);
      dir.subVectors(b, a); const L = dir.length(); dir.normalize();
      const g = new THREE.CylinderGeometry(0.18, 0.18, L, 3, 1, true); g.applyQuaternion(q.setFromUnitVectors(up, dir)); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      geos.push(g);
    }
    const cable = new THREE.Mesh(mergeGeos(geos), new THREE.MeshBasicMaterial({ color: 0x2a2a2a, fog: true }));
    this.scene.add(cable);
    for (const [k, sgn, t0] of [[0, 1, 0], [1, -1, 0.5]]) {
      const g = new THREE.Mesh(B.gondola, this.lpMat);
      g.scale.setScalar(1.8);
      this.scene.add(g);
      this.anim.gondolas.push({ mesh: g, pts, side: side.clone().multiplyScalar(sgn), t: t0, dir: sgn, ry, k });
    }
  }

  buildDam(s) {
    const top = this.waterLevel + 22, geos = [];
    for (let dz = -900; dz <= 900; dz += 24) {
      const z = s.z + dz, g = this.map.height(s.x, z);
      if (g > top + 2) continue;
      const hgt = top - g + 6;
      const b = new THREE.BoxGeometry(16, hgt, 25); b.translate(s.x, top - hgt / 2, z);
      geos.push(paint(b, (p, n) => (n.y > 0.5 ? 0x9a978e : 0xb7b3a8)));
      const c = new THREE.BoxGeometry(3, 1.2, 25); c.translate(s.x - 7, top + 0.6, z); geos.push(paint(c, () => 0xd0ccc0));
    }
    if (!geos.length) return null;
    return new THREE.Mesh(mergeGeos(geos), this.lpMat);
  }

  buildSpecials() {
    const mats = sharedMats();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15 });
    const shipCache = {};
    const LM = landmarkGeos();
    this.emitters = [];
    for (const s of this.map.specials) {
      let obj = null;
      const gy = this.map.height(s.x, s.z);
      switch (s.kind) {
        case 'lighthouse': obj = new THREE.Mesh(LM.lighthouse, this.lpMat); obj.position.set(s.x, gy - 0.5, s.z); break;
        case 'radar': obj = new THREE.Mesh(radarGeo(), this.lpMat); obj.position.set(s.x, gy - 1, s.z); break;
        case 'castle': obj = new THREE.Mesh(LM.castle, this.lpMat); obj.position.set(s.x, gy - 2, s.z); break;
        case 'hangars': obj = new THREE.Mesh(hangarGeo(), this.lpMat); obj.position.set(s.x, gy - 0.3, s.z); break;
        case 'dam': obj = this.buildDam(s); s.rot = 0; break;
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

  animateProps(dt) {
    const A = this.anim;
    A.t.value = this.time;
    // Windmühlen-Flügel
    if (this.rotorMesh) {
      const im = this.rotorMesh;
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
      A.rotors.forEach((r, i) => {
        r.a += dt * r.w;
        q.setFromAxisAngle(_Y, r.ry).multiply(q2.setFromAxisAngle(_Z, r.a));
        m4.compose(p.set(r.x, r.y, r.z), q, sc.setScalar(r.s)); im.setMatrixAt(i, m4);
      });
      im.instanceMatrix.needsUpdate = true;
    }
    for (const d of A.dishes) d.rotation.y += dt * 0.9;
    // Seilbahn-Gondeln pendeln zwischen Tal und Berg
    for (const g of A.gondolas) {
      g.t += dt * 0.012 * g.dir;
      if (g.t > 1) { g.t = 1; g.dir = -1; } else if (g.t < 0) { g.t = 0; g.dir = 1; }
      const n = g.pts.length - 1, f = g.t * n, i = Math.min(n - 1, Math.floor(f)), u = f - i;
      const a = g.pts[i], b = g.pts[i + 1];
      g.mesh.position.lerpVectors(a, b, u).add(g.side);
      g.mesh.position.y -= Math.sin(u * Math.PI) * 6;
      g.mesh.rotation.y = g.ry;
    }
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
    this.animateProps(dt);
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
