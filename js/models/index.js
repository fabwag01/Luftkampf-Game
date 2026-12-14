// Modell-Fabrik mit Cache + animierte Instanz
import * as THREE from 'three';
import { buildSpitfire, buildBf109, buildP51, buildZero } from './ww2.js';
import { buildFalke, buildHabicht, buildAdler } from './jets.js';
import { clamp } from '../util.js';

const BUILDERS = {
  spitfire: buildSpitfire, bf109: buildBf109, p51: buildP51, zero: buildZero,
  falke: buildFalke, habicht: buildHabicht, adler: buildAdler,
};
const JETS = new Set(['falke', 'habicht', 'adler']);
const cache = new Map();

export function getTemplate(type, team = 'blue') {
  const key = JETS.has(type) ? `${type}|${team}` : type;
  if (!cache.has(key)) cache.set(key, BUILDERS[type](team));
  return cache.get(key);
}

export class AircraftModel {
  constructor(type, team = 'blue') {
    const tpl = getTemplate(type, team);
    this.type = type;
    this.root = tpl.clone(true);
    this.info = tpl.userData.model;
    this.controls = [];
    this.missiles = [];
    this.flames = [];
    this.root.traverse((o) => {
      if (o.userData.ctrl) {
        this.controls.push({ obj: o, ...o.userData.ctrl, axisV: new THREE.Vector3().fromArray(o.userData.ctrl.axis), cur: 0 });
      }
      if (o.name === 'prop') this.prop = o;
      if (o.name === 'propdisc') { this.disc = o; o.material = o.material.clone(); }
      if (o.name === 'flame') this.flames.push(o);
      if (o.name === 'missile') this.missiles[o.userData.hp] = o;
      if (o.name === 'pilot') this.pilot = o;
      if (o.name === 'pilot' || o.name === 'canopyFrame' || o.name === 'cockpitInt') (this.cockpitHide ??= []).push(o);
    });
    this.propAngle = Math.random() * 6;
    this.t = Math.random() * 10;
  }

  animate(ctl, dt, thr) {
    this.t += dt;
    for (const c of this.controls) {
      let a = 0;
      switch (c.role) {
        case 'aileron': a = -ctl.roll * 0.35; break;
        case 'flaperon': a = -ctl.roll * 0.18; break;
        case 'elevator': a = -ctl.pitch * 0.42 * c.side; break;
        case 'stab': a = -ctl.pitch * 0.3 * c.side - ctl.roll * 0.1; break;
        case 'canard': a = ctl.pitch * 0.3 * c.side; break;
        case 'elevon': a = -ctl.pitch * 0.3 * c.side - ctl.roll * 0.28; break;
        case 'rudder': a = ctl.yaw * 0.42; break;
        default: a = 0;
      }
      c.cur += (a - c.cur) * Math.min(1, dt * 12);
      c.obj.quaternion.setFromAxisAngle(c.axisV, c.cur);
    }
    if (this.prop) {
      const rpm = 0.25 + clamp(thr, 0, 1) * 0.75;
      this.propAngle += dt * (6 + rpm * 26);
      this.prop.rotation.z = -this.propAngle;
      if (this.disc) this.disc.material.opacity = clamp((rpm - 0.3) * 1.4, 0, 0.9);
    }
    const ab = thr > 1.001;
    for (const f of this.flames) {
      f.visible = ab;
      if (ab) {
        const k = clamp((thr - 1) / 0.12, 0.2, 1);
        const fl = 0.9 + 0.2 * Math.sin(this.t * 53) + 0.1 * Math.sin(this.t * 97);
        f.scale.set(1, 1, k * fl);
      }
    }
  }

  setMissile(i, visible) { if (this.missiles[i]) this.missiles[i].visible = visible; }
  resetMissiles() { for (const m of this.missiles) if (m) m.visible = true; }
  setCockpit(on) { for (const o of this.cockpitHide ?? []) o.visible = !on; }
}

export const PLANE_TYPES = Object.keys(BUILDERS);
