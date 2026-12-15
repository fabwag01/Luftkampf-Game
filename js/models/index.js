// Modell-Fabrik mit Cache + animierte Instanz
import * as THREE from 'three';
import { buildSpitfire, buildBf109, buildP51, buildZero } from './ww2.js';
import { buildFalke, buildHabicht, buildAdler } from './jets.js';
import { clamp } from '../util.js';
import { setDetail } from './builder.js';

const BUILDERS = {
  spitfire: buildSpitfire, bf109: buildBf109, p51: buildP51, zero: buildZero,
  falke: buildFalke, habicht: buildHabicht, adler: buildAdler,
};
const JETS = new Set(['falke', 'habicht', 'adler']);
const cache = new Map();

export function getTemplate(type, team = 'blue', detail = 1) {
  const key = (JETS.has(type) ? `${type}|${team}` : type) + '|' + detail;
  if (!cache.has(key)) {
    setDetail(detail);
    try { cache.set(key, BUILDERS[type](team)); } finally { setDetail(1); }
  }
  return cache.get(key);
}

const _v = new THREE.Vector3();

export class AircraftModel {
  constructor(type, team = 'blue', opts = {}) {
    const tpl = getTemplate(type, team, opts.detail ?? 1);
    this.type = type;
    this.root = tpl.clone(true);
    this.info = tpl.userData.model;
    this.controls = [];
    this.missiles = [];
    this.flames = [];
    this.nozzles = [];
    this.glows = [];
    this.parts = { wL: [], wR: [], t: [] };
    this.cockpitHide = [];
    this.root.traverse((o) => {
      if (o.userData.ctrl) {
        this.controls.push({ obj: o, ...o.userData.ctrl, axisV: new THREE.Vector3().fromArray(o.userData.ctrl.axis), cur: 0 });
      }
      if (o.name === 'prop') this.prop = o;
      if (o.name === 'propdisc') { this.disc = o; o.material = o.material.clone(); }
      if (o.name === 'flame') this.flames.push(o);
      if (o.name === 'petals') this.nozzles.push(o);
      if (o.name === 'nozzleGlow') { o.material = o.material.clone(); this.glows.push(o); }
      if (o.name === 'missile') this.missiles[o.userData.hp] = o;
      if (o.name === 'pilot') this.pilot = o;
      if (o.name === 'head') this.head = o;
      if (o.name === 'pilot' || o.name === 'canopyFrame' || o.name === 'cockpitInt') this.cockpitHide.push(o);
    });
    for (const o of this.root.children) if (o.userData.part) this.parts[o.userData.part].push(o);
    // Kleinteile (Antennen, Staurohre, Waffen, Pilot …) für entfernte Flugzeuge ausblendbar
    const managed = new Set();
    for (const o of [this.prop, this.disc, this.pilot, ...this.flames, ...this.nozzles, ...this.glows, ...this.missiles, ...this.cockpitHide]) o?.traverse?.((c) => managed.add(c));
    this.smalls = [];
    this.root.traverse((o) => {
      if (!o.isMesh || managed.has(o)) return;
      const tris = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      if (tris < 400) this.smalls.push(o);
    });
    this.far = false;
    this.propAngle = Math.random() * 6;
    this.t = Math.random() * 10;
    this.headYaw = 0; this.headPitch = 0;
    this.broken = false;
  }

  setFar(far) {
    if (far === this.far || this.broken) return;
    this.far = far;
    if (far) for (const o of this.smalls) { o.userData.vis0 = o.visible; o.visible = false; }
    else for (const o of this.smalls) o.visible = o.userData.vis0 ?? true;
    if (this.pilot) this.pilot.visible = !far && !this.cockpit;
  }

  animate(ctl, dt, thr, ext = {}) {
    this.t += dt;
    for (const c of this.controls) {
      let a = 0;
      switch (c.role) {
        case 'aileron': a = -ctl.roll * 0.35; break;
        case 'flaperon': a = -ctl.roll * 0.18 + (ext.aoa > 0.25 ? 0.25 : 0); break;
        case 'elevator': a = -ctl.pitch * 0.42 * c.side; break;
        case 'stab': a = -ctl.pitch * 0.3 * c.side - ctl.roll * 0.1; break;
        case 'canard': a = ctl.pitch * 0.3 * c.side; break;
        case 'elevon': a = -ctl.pitch * 0.3 * c.side - ctl.roll * 0.28; break;
        case 'rudder': a = ctl.yaw * 0.42; break;
        case 'airbrake': a = ext.airbrake ? -0.95 : 0; break;
        default: a = 0;
      }
      c.cur += (a - c.cur) * Math.min(1, dt * (c.role === 'airbrake' ? 3 : 12));
      c.obj.quaternion.setFromAxisAngle(c.axisV, c.cur);
    }
    if (this.prop) {
      const rpm = 0.25 + clamp(thr, 0, 1) * 0.75;
      this.propAngle += dt * (6 + rpm * 26);
      this.prop.rotation.z = -this.propAngle;
      if (this.disc) this.disc.material.opacity = clamp((rpm - 0.3) * 1.4, 0, 0.9);
    }
    const ab = thr > 1.001;
    const k = clamp((thr - 1) / 0.12, 0.2, 1);
    for (const f of this.flames) {
      f.visible = ab;
      if (ab) {
        const fl = 0.9 + 0.2 * Math.sin(this.t * 53) + 0.1 * Math.sin(this.t * 97);
        f.scale.set(1, 1, k * fl);
      }
    }
    // Düsenklappen: im Leerlauf und bei Nachbrenner weiter offen, bei Militärleistung geschlossen
    const open = ab ? 1.1 + 0.05 * k : 1.04 - 0.1 * clamp(thr, 0, 1);
    for (const n of this.nozzles) { n.scale.x += (open - n.scale.x) * Math.min(1, dt * 4); n.scale.y = n.scale.x; }
    for (const g of this.glows) g.material.opacity = clamp(0.1 + 0.35 * clamp(thr, 0, 1) + (ab ? 0.4 : 0), 0, 0.95) * (0.9 + 0.1 * Math.sin(this.t * 40));
    // Kopf des Piloten
    if (this.head) {
      let ty = 0, tp = 0;
      if (ext.dying) { tp = -0.5; ty = 0.3 * Math.sin(this.t * 3); }
      else if (ext.look) {
        _v.copy(ext.look).normalize();
        ty = clamp(Math.atan2(-_v.x, -_v.z), -1.9, 1.9);
        tp = clamp(Math.asin(clamp(_v.y, -1, 1)), -0.5, 0.9);
      } else ty = -ctl.roll * 0.35;
      this.headYaw += (ty - this.headYaw) * Math.min(1, dt * 4);
      this.headPitch += (tp - this.headPitch) * Math.min(1, dt * 4);
      this.head.rotation.set(this.headPitch, this.headYaw, 0, 'YXZ');
    }
  }

  // Bauteil abreißen: wird in die Welt übernommen und fliegt eigenständig weiter
  breakOff(brk, scene, fx, vel) {
    const list = this.parts[brk];
    if (!list?.length) return;
    this.broken = true;
    const side = brk === 'wL' ? -1 : brk === 'wR' ? 1 : 0;
    for (const o of list) {
      if (!scene || !fx) { o.visible = false; continue; }
      this.root.updateMatrixWorld(true);
      scene.attach(o);
      const imp = new THREE.Vector3(side * 12, 6, brk === 't' ? 10 : 2).applyQuaternion(this.root.quaternion);
      fx.addPart(o, vel, imp);
    }
    this.parts[brk] = [];
  }

  setMissile(i, visible) { if (this.missiles[i]) this.missiles[i].visible = visible; }
  resetMissiles() { for (const m of this.missiles) if (m) m.visible = true; }
  setCockpit(on) { this.cockpit = on; for (const o of this.cockpitHide) o.visible = !on; }
}

export const PLANE_TYPES = Object.keys(BUILDERS);
