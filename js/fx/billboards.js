// Instanzierte Billboards: Partikel (Rauch, Feuer, Funken) und Wolken – ein Draw-Call je System
import * as THREE from 'three';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

const VERT = `
attribute vec3 iPos;
attribute vec4 iColor;
attribute vec3 iSRF; // size, rotation, frame
varying vec2 vUv;
varying vec4 vColor;
varying float vFog;
varying float vFrame;
uniform float uFogDensity;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vUv = uv; vColor = iColor; vFrame = iSRF.z;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float c = cos(iSRF.y), s = sin(iSRF.y);
  vec2 off = position.xy * iSRF.x;
  mv.xy += vec2(c*off.x - s*off.y, s*off.x + c*off.y);
  gl_Position = projectionMatrix * mv;
  float d = length(mv.xyz);
  float fd = uFogDensity * d;
  vFog = 1.0 - exp(-fd*fd);
  #include <logdepthbuf_vertex>
}`;

const FRAG = `
uniform sampler2D map;
uniform vec3 uFogColor;
uniform float uAtlas;
uniform float uAdditive;
varying vec2 vUv;
varying vec4 vColor;
varying float vFog;
varying float vFrame;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  vec2 uv = vec2((vUv.x + vFrame) / uAtlas, vUv.y);
  vec4 t = texture2D(map, uv);
  vec4 col = vec4(vColor.rgb * t.rgb, vColor.a * t.a);
  if (col.a < 0.004) discard;
  if (uAdditive > 0.5) { col.rgb *= col.a * (1.0 - vFog); col.a = 1.0; }
  else col.rgb = mix(col.rgb, uFogColor, vFog);
  gl_FragColor = col;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function makeBillboardMaterial(tex, atlas, additive, fog) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: tex }, uAtlas: { value: atlas }, uAdditive: { value: additive ? 1 : 0 },
      uFogColor: { value: fog.color }, uFogDensity: { value: fog.density },
    },
    vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false,
    blending: additive ? THREE.CustomBlending : THREE.NormalBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
  });
}

export function quadGeo(max) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('iColor', new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('iSRF', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.instanceCount = 0;
  return g;
}

// ---------------------------------------------------------------- Texturen
let _smoke, _fire, _cloudAtlas;
export function smokeAtlas() {
  if (_smoke) return _smoke;
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let f = 0; f < 4; f++) {
    const ox = f * 128;
    for (let i = 0; i < 18; i++) {
      const a = rnd() * Math.PI * 2, r = rnd() * 26;
      const x = ox + 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r;
      const rr = 18 + rnd() * 26;
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      const v = 200 + rnd() * 55;
      gr.addColorStop(0, `rgba(${v},${v},${v},0.5)`);
      gr.addColorStop(0.6, `rgba(${v - 20},${v - 20},${v - 20},0.22)`);
      gr.addColorStop(1, 'rgba(180,180,180,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
    }
  }
  _smoke = new THREE.CanvasTexture(c);
  _smoke.colorSpace = THREE.SRGBColorSpace;
  return _smoke;
}
export function fireTex() {
  if (_fire) return _fire;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.25)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  _fire = new THREE.CanvasTexture(c);
  _fire.colorSpace = THREE.SRGBColorSpace;
  return _fire;
}
export function cloudAtlas() {
  if (_cloudAtlas) return _cloudAtlas;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  let seed = 1234; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let f = 0; f < 4; f++) {
    const ox = f * 256;
    for (let i = 0; i < 34; i++) {
      const x = ox + 128 + (rnd() - 0.5) * 150, y = 128 + (rnd() - 0.5) * 70 - (i / 34) * 18;
      const r = 26 + rnd() * 46;
      const gr = g.createRadialGradient(x, y - r * 0.25, 0, x, y, r);
      const sh = 238 + rnd() * 17;
      gr.addColorStop(0, `rgba(${sh},${sh},${sh},0.6)`);
      gr.addColorStop(0.55, `rgba(${sh - 14},${sh - 12},${sh - 6},0.3)`);
      gr.addColorStop(1, 'rgba(225,228,236,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // Unterseite abdunkeln
    g.save(); g.globalCompositeOperation = 'source-atop';
    const lg = g.createLinearGradient(0, 100, 0, 200);
    lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(125,135,155,0.45)');
    g.fillStyle = lg; g.fillRect(ox, 0, 256, 256); g.restore();
  }
  _cloudAtlas = new THREE.CanvasTexture(c);
  _cloudAtlas.colorSpace = THREE.SRGBColorSpace;
  return _cloudAtlas;
}

// ---------------------------------------------------------------- Partikelsystem
export class ParticleSystem {
  constructor(scene, { max = 3000, texture, atlas = 1, additive = false, fog }) {
    this.max = max;
    this.geo = quadGeo(max);
    this.mat = makeBillboardMaterial(texture, atlas, additive, fog);
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 6 : 5;
    scene.add(this.mesh);
    this.atlas = atlas;
    const F = (k) => new Float32Array(max * k);
    this.p = F(3); this.v = F(3); this.age = F(1); this.life = F(1); this.s = F(2); this.c0 = F(4); this.c1 = F(4);
    this.drag = F(1); this.grav = F(1); this.rot = F(2); this.frame = F(1);
    this.n = 0;
  }
  spawn(o) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p[i * 3] = o.x; this.p[i * 3 + 1] = o.y; this.p[i * 3 + 2] = o.z;
    this.v[i * 3] = o.vx ?? 0; this.v[i * 3 + 1] = o.vy ?? 0; this.v[i * 3 + 2] = o.vz ?? 0;
    this.age[i] = 0; this.life[i] = o.life ?? 1;
    this.s[i * 2] = o.s0 ?? 1; this.s[i * 2 + 1] = o.s1 ?? o.s0 ?? 1;
    const c0 = o.c0 ?? [1, 1, 1, 1], c1 = o.c1 ?? c0;
    this.c0.set(c0, i * 4); this.c1.set(c1, i * 4);
    this.drag[i] = o.drag ?? 0; this.grav[i] = o.grav ?? 0;
    this.rot[i * 2] = o.rot ?? Math.random() * 6.28; this.rot[i * 2 + 1] = o.rotv ?? (Math.random() - 0.5);
    this.frame[i] = o.frame ?? Math.floor(Math.random() * this.atlas);
  }
  clear() { this.n = 0; this.geo.instanceCount = 0; }
  update(dt) {
    const P = this.geo.attributes.iPos.array, C = this.geo.attributes.iColor.array, S = this.geo.attributes.iSRF.array;
    let i = 0;
    while (i < this.n) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        const j = --this.n;
        if (i !== j) this._move(j, i);
        continue;
      }
      const t = this.age[i] / this.life[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.v[i * 3] *= dr; this.v[i * 3 + 1] = this.v[i * 3 + 1] * dr + this.grav[i] * dt; this.v[i * 3 + 2] *= dr;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      this.rot[i * 2] += this.rot[i * 2 + 1] * dt;
      P[i * 3] = this.p[i * 3]; P[i * 3 + 1] = this.p[i * 3 + 1]; P[i * 3 + 2] = this.p[i * 3 + 2];
      for (let k = 0; k < 4; k++) C[i * 4 + k] = this.c0[i * 4 + k] + (this.c1[i * 4 + k] - this.c0[i * 4 + k]) * t;
      // sanftes Ein-/Ausblenden
      C[i * 4 + 3] *= Math.min(1, t * 12) ;
      S[i * 3] = this.s[i * 2] + (this.s[i * 2 + 1] - this.s[i * 2]) * Math.sqrt(t);
      S[i * 3 + 1] = this.rot[i * 2];
      S[i * 3 + 2] = this.frame[i];
      i++;
    }
    this.geo.instanceCount = this.n;
    this.geo.attributes.iPos.needsUpdate = true;
    this.geo.attributes.iColor.needsUpdate = true;
    this.geo.attributes.iSRF.needsUpdate = true;
    this.geo.attributes.iPos.clearUpdateRanges?.();
  }
  _move(j, i) {
    this.p.copyWithin(i * 3, j * 3, j * 3 + 3); this.v.copyWithin(i * 3, j * 3, j * 3 + 3);
    this.age[i] = this.age[j]; this.life[i] = this.life[j];
    this.s.copyWithin(i * 2, j * 2, j * 2 + 2); this.c0.copyWithin(i * 4, j * 4, j * 4 + 4); this.c1.copyWithin(i * 4, j * 4, j * 4 + 4);
    this.drag[i] = this.drag[j]; this.grav[i] = this.grav[j]; this.rot.copyWithin(i * 2, j * 2, j * 2 + 2); this.frame[i] = this.frame[j];
  }
}

// ---------------------------------------------------------------- Wolken (statisch, sortiert)
export class CloudField {
  // Haufenwolken: flache, dunklere Basis + hellere Türme, sonnenseitig aufgehellt.
  // Positionen folgen derselben Bedeckungsfunktion wie die Wolkenschatten auf dem Terrain.
  constructor(scene, map, fog, rng, quality = 1, cover = null, sunDir = new THREE.Vector3(0, 1, 0)) {
    const cl = map.clouds;
    const clusters = Math.round(cl.count * quality);
    const items = [];
    const ext = 16000;
    const tint = new THREE.Color(cl.tint);
    const sunC = new THREE.Color(map.sky.sunColor);
    const sxz = new THREE.Vector2(sunDir.x, sunDir.z).normalize();
    const base = (cl.min + cl.max) / 2;
    let made = 0, tries = 0;
    while (made < clusters && tries < clusters * 40) {
      tries++;
      const cx = (rng() - 0.5) * 2 * ext, cz = (rng() - 0.5) * 2 * ext;
      const cov = cover ? cover(cx, cz) : 1;
      if (cover && cov < 0.6) continue;
      made++;
      const cy = base + (rng() - 0.5) * (cl.max - cl.min) * 0.4;
      const big = cover ? Math.min(1.6, 0.7 + (cov - 0.6) * 4) : 1;
      const spread = (300 + rng() * 380) * big;
      // Basis
      const nb = 4 + Math.floor(rng() * 4);
      for (let i = 0; i < nb; i++) {
        const ox = (rng() - 0.5) * spread * 2, oz = (rng() - 0.5) * spread * 1.4;
        const size = (cl.size[0] + rng() * (cl.size[1] - cl.size[0])) * 0.9 * big;
        const sh = 0.7 + 0.08 * (ox * sxz.x + oz * sxz.y) / spread;
        items.push({ x: cx + ox, y: cy + rng() * 30, z: cz + oz, s: size, r: (rng() - 0.5) * 0.25, f: Math.floor(rng() * 4), c: [tint.r * sh * 0.95, tint.g * sh * 0.97, tint.b * sh * 1.04, 0.85] });
      }
      // Türme
      const nt = 3 + Math.floor(rng() * 5 * big);
      for (let i = 0; i < nt; i++) {
        const ox = (rng() - 0.5) * spread * 1.1, oz = (rng() - 0.5) * spread * 0.8;
        const up = 70 + rng() * 220 * big;
        const size = (cl.size[0] * 0.7 + rng() * (cl.size[1] - cl.size[0]) * 0.7) * big;
        const sun = (ox * sxz.x + oz * sxz.y) / spread;
        const sh = 0.86 + 0.14 * clamp01(up / 250) + 0.1 * sun;
        const warm = clamp01(0.25 + 0.3 * sun);
        items.push({
          x: cx + ox, y: cy + up, z: cz + oz, s: size, r: (rng() - 0.5) * 0.4, f: Math.floor(rng() * 4),
          c: [(tint.r * (1 - warm) + sunC.r * warm) * sh, (tint.g * (1 - warm) + sunC.g * warm) * sh, (tint.b * (1 - warm) + sunC.b * warm) * sh, 0.8 + rng() * 0.15],
        });
      }
    }
    this.items = items;
    this.geo = quadGeo(items.length);
    this.mat = makeBillboardMaterial(cloudAtlas(), 4, false, fog);
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
    this.timer = 0;
    this.sort(new THREE.Vector3());
  }
  sort(cam) {
    for (const it of this.items) it.d = (it.x - cam.x) ** 2 + (it.y - cam.y) ** 2 + (it.z - cam.z) ** 2;
    this.items.sort((a, b) => b.d - a.d);
    const P = this.geo.attributes.iPos.array, C = this.geo.attributes.iColor.array, S = this.geo.attributes.iSRF.array;
    this.items.forEach((it, i) => {
      P[i * 3] = it.x; P[i * 3 + 1] = it.y; P[i * 3 + 2] = it.z;
      C[i * 4] = it.c[0]; C[i * 4 + 1] = it.c[1]; C[i * 4 + 2] = it.c[2];
      // nahe Wolken ausblenden, damit die Kamera nicht "in" einer Fläche steckt
      const d = Math.sqrt(it.d);
      C[i * 4 + 3] = it.c[3] * Math.min(1, Math.max(0, (d - it.s * 0.25) / (it.s * 0.6)));
      S[i * 3] = it.s; S[i * 3 + 1] = it.r; S[i * 3 + 2] = it.f;
    });
    this.geo.instanceCount = this.items.length;
    for (const k of ['iPos', 'iColor', 'iSRF']) this.geo.attributes[k].needsUpdate = true;
  }
  update(dt, cam) {
    this.timer -= dt;
    if (this.timer <= 0) { this.timer = 0.25; this.sort(cam); }
  }
}

// ---------------------------------------------------------------- Leuchtspuren (gestreckte Quads)
const TV = `
attribute vec3 iA; attribute vec3 iB; attribute vec4 iC; attribute float iW;
varying vec2 vUv; varying vec4 vC; varying float vFog;
uniform float uFogDensity;
#include <common>
#include <logdepthbuf_pars_vertex>
void main(){
  vUv = uv; vC = iC;
  vec4 a = modelViewMatrix * vec4(iA, 1.0);
  vec4 b = modelViewMatrix * vec4(iB, 1.0);
  vec4 p = mix(a, b, position.y);
  vec2 d = b.xy - a.xy;
  float l = length(d);
  vec2 nrm = l > 1e-4 ? vec2(-d.y, d.x) / l : vec2(1.0, 0.0);
  float w = max(iW * 1.4, -p.z * 0.0034);
  p.xy += nrm * position.x * w;
  gl_Position = projectionMatrix * p;
  float fd = uFogDensity * length(p.xyz);
  vFog = 1.0 - exp(-fd*fd);
  #include <logdepthbuf_vertex>
}`;
const TF = `
varying vec2 vUv; varying vec4 vC; varying float vFog;
#include <common>
#include <logdepthbuf_pars_fragment>
void main(){
  #include <logdepthbuf_fragment>
  float e = 1.0 - abs(vUv.x * 2.0 - 1.0);
  float a = pow(e, 1.6) * vC.a * (0.35 + 0.65 * vUv.y) * (1.0 - vFog);
  gl_FragColor = vec4(vC.rgb * a * 3.0 + vec3(a * 0.9 * e * e), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
export class TracerRenderer {
  constructor(scene, fog, max = 2000) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iC', new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('iW', new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    this.geo = g; this.max = max;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uFogDensity: { value: fog.density } }, vertexShader: TV, fragmentShader: TF,
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    scene.add(this.mesh);
    this.n = 0;
  }
  begin() { this.n = 0; }
  add(ax, ay, az, bx, by, bz, r, g, b, a, w) {
    if (this.n >= this.max) return;
    const i = this.n++;
    const A = this.geo.attributes.iA.array, B = this.geo.attributes.iB.array, C = this.geo.attributes.iC.array, W = this.geo.attributes.iW.array;
    A[i * 3] = ax; A[i * 3 + 1] = ay; A[i * 3 + 2] = az;
    B[i * 3] = bx; B[i * 3 + 1] = by; B[i * 3 + 2] = bz;
    C[i * 4] = r; C[i * 4 + 1] = g; C[i * 4 + 2] = b; C[i * 4 + 3] = a;
    W[i] = w;
  }
  end() {
    this.geo.instanceCount = this.n;
    for (const k of ['iA', 'iB', 'iC', 'iW']) this.geo.attributes[k].needsUpdate = true;
  }
}
