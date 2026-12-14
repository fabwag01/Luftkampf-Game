// Arcade-nahe Flugphysik: Schub, Widerstand, Auftrieb, Strömungsabriss, G-Begrenzung
import * as THREE from 'three';
import { clamp, smoothstep } from '../util.js';

const G = 9.81;
const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _vl = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _w = new THREE.Vector3();

export function prepStats(st) {
  // Widerstandsbeiwert so, dass bei Vollgas vmax erreicht wird
  st.k = st.thrust / (st.vmax * st.vmax);
  st.abThrust = st.vab ? st.thrust * (st.vab / st.vmax) ** 2 : st.thrust;
  st.maxThr = st.vab ? 1.12 : 1.0;
  return st;
}

export function stepFlight(e, dt) {
  const st = e.stats, c = e.ctl;
  const vel = e.vel, q = e.quat;
  let v = vel.length();
  _f.set(0, 0, -1).applyQuaternion(q);
  _u.set(0, 1, 0).applyQuaternion(q);

  // Steuerwirksamkeit über Geschwindigkeit
  const eff = smoothstep(st.stall * 0.45, st.stall * 1.35, v);
  let rollK = 1;
  if (st.compress) rollK = 1 - 0.55 * smoothstep(st.compress[0], st.compress[1], v);
  const qMax = Math.min(st.pitchRate, (st.maxG * G) / Math.max(v, 1));
  const dmgK = e.hp < e.maxHp * 0.35 ? 0.8 : 1;
  const tq = c.pitch * qMax * (0.25 + 0.75 * eff) * dmgK * (c.pitch < 0 ? 0.7 : 1);
  const tp = c.roll * st.rollRate * (0.2 + 0.8 * eff) * rollK * dmgK;
  const tr = c.yaw * st.yawRate * (0.3 + 0.7 * eff);
  const resp = Math.min(1, dt * 7);
  e.rate.x += (tq - e.rate.x) * resp;
  e.rate.y += (tr - e.rate.y) * resp;
  e.rate.z += (tp - e.rate.z) * Math.min(1, dt * 9);

  // Windfahnen-Stabilität (Nase folgt dem Fahrtvektor, besonders bei wenig Fahrt)
  let aoa = 0, beta = 0;
  if (v > 1) {
    _qi.copy(q).invert();
    _vl.copy(vel).applyQuaternion(_qi).divideScalar(v);
    aoa = Math.atan2(-_vl.y, -_vl.z);
    beta = Math.atan2(_vl.x, -_vl.z);
  }
  const wv = 1.2 + 2.5 * (1 - eff);
  const pitchR = e.rate.x - aoa * wv * (1 - eff * 0.75);
  const yawR = e.rate.y + beta * wv * 0.8;
  // Rumpfgeschwindigkeit -> Quaternion
  _w.set(pitchR, -yawR, -e.rate.z);
  const ang = _w.length() * dt;
  if (ang > 1e-7) {
    _q.setFromAxisAngle(_w.normalize(), ang);
    q.multiply(_q).normalize();
  }
  _f.set(0, 0, -1).applyQuaternion(q);
  _u.set(0, 1, 0).applyQuaternion(q);

  // Schub
  let thr = clamp(c.throttle, 0, st.maxThr);
  let T;
  if (thr <= 1) T = thr * st.thrust;
  else T = st.thrust + (st.abThrust - st.thrust) * ((thr - 1) / (st.maxThr - 1));
  const alt = e.pos.y;
  if (alt > st.ceiling) T *= clamp(1 - (alt - st.ceiling) / 2500, 0.15, 1);
  vel.addScaledVector(_f, T * dt);
  // Widerstand + induzierter Widerstand in Kurven
  if (v > 0.1) {
    const drag = st.k * v * v + 0.07 * Math.abs(e.rate.x) * v + 0.4 * Math.abs(beta) * v * 0.1;
    vel.addScaledVector(_d.copy(vel).divideScalar(v), -drag * dt);
  }
  // Schwerkraft
  vel.y -= G * dt;
  // Auftrieb: kompensiert Gewicht je nach Lage
  const cl = clamp((v / st.stall) ** 2, 0, 1);
  vel.addScaledVector(_u, G * cl * Math.max(_u.y, 0) * dt);
  // Fahrtvektor zur Längsachse ausrichten (Auftrieb erzeugt Kurvenflug)
  v = vel.length();
  if (v > 0.5) {
    const al = st.align * cl * (e.dying ? 0.2 : 1);
    _d.copy(vel).divideScalar(v).lerp(_f, Math.min(1, al * dt)).normalize();
    vel.copy(_d).multiplyScalar(v);
  }
  // Tempo begrenzen
  const vlim = (st.vab ?? st.vmax) * 1.45;
  if (v > vlim) vel.multiplyScalar(vlim / v);

  e.pos.addScaledVector(vel, dt);
  e.speed = vel.length();
  e.aoa = aoa;
  e.gload = _u.y + (e.rate.x * e.speed) / G;
  e.stalled = e.speed < st.stall * 0.95;
}

// Autopilot: lenkt in eine Weltrichtung. Liefert pitch/roll/yaw in [-1,1]
const _l = new THREE.Vector3(), _rgt = new THREE.Vector3(), _up = new THREE.Vector3();
export function steerToward(e, dir, out, opts = {}) {
  _qi.copy(e.quat).invert();
  _l.copy(dir).normalize().applyQuaternion(_qi);
  const off = Math.acos(clamp(-_l.z, -1, 1));
  _rgt.set(1, 0, 0).applyQuaternion(e.quat);
  _up.set(0, 1, 0).applyQuaternion(e.quat);
  // gewünschte Querlage: Ziel in die Hochachse drehen
  let rollErr = Math.atan2(_l.x, _l.y);
  // bei kleinem Ablagewinkel: Flügel eher gerade halten
  const w = smoothstep(0.03, 0.25, off);
  const level = clamp(_rgt.y * 2.0, -1, 1) + (_up.y < 0 ? 1 : 0);
  let roll = w * clamp(rollErr * 1.6, -1, 1) + (1 - w) * (level * 0.6 + clamp(_l.x * 6, -0.4, 0.4));
  const pitchErr = Math.atan2(_l.y, -_l.z);
  let pitch = clamp(pitchErr * (opts.pitchGain ?? 3.2), opts.minPitch ?? -0.35, 1);
  if (Math.abs(rollErr) > 1.7 && off > 0.5) pitch = Math.max(pitch, 0.6); // hinter uns: ziehen
  const yaw = clamp(Math.atan2(_l.x, -_l.z) * 2.5, -1, 1) * (1 - w * 0.6);
  out.pitch = pitch; out.roll = clamp(roll, -1, 1); out.yaw = yaw;
  return off;
}
