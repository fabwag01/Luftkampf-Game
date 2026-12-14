// Flugphysik: Punktmassen-Aerodynamik mit Anstellwinkel-Dynamik
// - ISA-Atmosphäre (Dichte, Schallgeschwindigkeit)
// - Auftriebskurve CL(α) mit Strömungsabriss + Flachplatten-Bereich, Auftrieb senkrecht zur Anströmung
// - Widerstandspolare CD = CD0·Mach + K·CL² + Abrisswiderstand (+ Schiebe-, Luftbrems-, Schadensanteile)
// - Kolbenmotor mit Volldruckhöhe und Propellerwirkungsgrad, Strahltriebwerk mit Nachbrenner und Hochlaufzeit
// - Höhenruder kommandiert Anstellwinkel (Trimmung auf 1 G), Kurzperiode skaliert mit Staudruck,
//   Ruderkräfte begrenzen das Lastvielfache (WW2), Fly-by-Wire begrenzt G und α (Jets)
// - Rollrate abhängig von Fahrt, Abkippen beim Abriss, Propeller-Drehmoment, Schadens-Asymmetrie
import * as THREE from 'three';
import { clamp, smoothstep, DEG } from '../util.js';

const G = 9.81, RHO0 = 1.225;

export function airDensity(h) {
  if (h < 11000) return RHO0 * Math.pow(1 - 2.25577e-5 * Math.max(h, -500), 4.2559);
  return 0.3639 * Math.exp(-(h - 11000) / 6341.6);
}
export function speedOfSound(h) {
  const T = h < 11000 ? 288.15 - 0.0065 * h : 216.65;
  return Math.sqrt(401.87 * T);
}

export function prepStats(st) {
  const a = st.aero;
  a.AR = (a.span * a.span) / a.S;
  a.k = 1 / (Math.PI * a.e * a.AR);
  a.CLa = ((2 * Math.PI * a.AR) / (a.AR + 2)) * (a.claF ?? 1);
  a.aStall = (a.CLmax - a.CL0) / a.CLa;
  st.stall = Math.sqrt((2 * a.mass * G) / (RHO0 * a.S * a.CLmax));
  st.corner = st.stall * Math.sqrt(a.gLimit);
  st.maxG = a.gLimit;
  st.maxThr = a.thrustAB ? 1.12 : 1.0;
  st.qRef = 0.5 * RHO0 * st.corner * st.corner;
  st.jet = !a.power;
  return st;
}

export function initFlight(e) {
  e.wq = e.quat.clone();
  e.alpha = 0; e.beta = 0; e.p = 0;
  e.spool = e.ctl.throttle;
  e.dropDir = 0;
  e.gload = 1; e.aoa = 0; e.mach = 0;
  e.comp ??= { engine: 1, wingL: 1, wingR: 1, tail: 1 };
}

// Auftriebsbeiwert mit Abriss
function liftCoef(a, alpha, aStall, CLmax) {
  const x = Math.abs(alpha), sgn = alpha < 0 ? -1 : 1;
  const negK = alpha < 0 ? 0.78 : 1;
  const as = alpha < 0 ? aStall * 0.8 : aStall;
  const clLin = a.CL0 * Math.cos(alpha) + a.CLa * alpha;
  if (x <= as) return clLin;
  const peak = CLmax * negK * sgn;
  const soft = a.fbw ? 0.12 : 0.32; // Deltas/Strakes reißen sanfter ab
  const fall = smoothstep(as, as + 0.1, x);
  const post = peak * (1 - soft * fall);
  const plate = 1.1 * Math.sin(2 * alpha);
  return post + (plate - post) * smoothstep(as + 0.1, as + 0.45, x);
}

function machMult(M, jet) {
  if (!jet) { const t = smoothstep(0.66, 0.86, M); return 1 + 4 * t * t; }
  return 1 + 2.4 * smoothstep(0.85, 1.05, M) - 0.7 * smoothstep(1.15, 1.8, M);
}

function engineFactor(x) { return x > 0.66 ? 1 : x > 0.33 ? 0.75 : x > 0.02 ? 0.4 : 0; }

const _f = new THREE.Vector3(), _wf = new THREE.Vector3(), _wu = new THREE.Vector3(), _wr = new THREE.Vector3();
const _acc = new THREE.Vector3(), _vh = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);

export function stepFlight(e, dtTotal) {
  if (!e.wq) initFlight(e);
  const n = Math.max(1, Math.ceil(dtTotal / 0.01));
  const dt = dtTotal / n;
  for (let i = 0; i < n; i++) substep(e, dt);
}

function substep(e, dt) {
  const st = e.stats, a = st.aero, c = e.ctl, comp = e.comp;
  const vel = e.vel;
  let V = vel.length();
  const h = e.pos.y;
  const rho = airDensity(h);
  const sos = speedOfSound(h);
  const M = V / sos;
  const qd = 0.5 * rho * V * V;
  const qS = Math.max(qd * a.S, 1);
  const W = a.mass * G;

  // ---------------- Triebwerk
  const thrCmd = clamp(c.throttle, 0, st.maxThr);
  e.spool += (thrCmd - e.spool) * Math.min(1, dt * (st.jet ? (thrCmd > e.spool ? 0.9 : 1.6) : 3));
  let T;
  if (!st.jet) {
    const P = a.power * 1000 * Math.min(1, Math.pow(rho / airDensity(a.critAlt), 0.9)) * clamp(e.spool, 0, 1);
    T = (a.propEff * P) / Math.max(V, 55);
  } else {
    const s = e.spool;
    const base = s <= 1 ? s * a.thrustMil : a.thrustMil + (a.thrustAB - a.thrustMil) * ((s - 1) / (st.maxThr - 1));
    T = base * Math.pow(rho / RHO0, 0.75) * (1 + 0.25 * Math.min(M, 1.6));
  }
  T *= engineFactor(comp.engine);
  if (e.dying) T *= 0.05;

  // ---------------- Anstellwinkel-Kommando
  const wingK = 0.5 * (comp.wingL + comp.wingR);
  const CLmaxEff = a.CLmax * (0.6 + 0.4 * wingK);
  const aStall = (CLmaxEff - a.CL0) / a.CLa;
  const tailK = 0.35 + 0.65 * comp.tail;
  const a1g = clamp((W / qS - a.CL0) / a.CLa, -0.05, aStall * 0.92);
  let aMax;
  if (a.fbw) {
    const aG = ((a.gLimit * W) / qS - a.CL0) / a.CLa;
    aMax = Math.min(a.alphaLimit * DEG, aStall * 0.97, Math.max(aG, 0.02));
  } else {
    // Ruderkräfte: oberhalb der Eckgeschwindigkeit begrenzt die Höhenruderwirkung das Lastvielfache
    const qElev = (a.gLimit * W) / (a.S * a.CLmax * 1.15) * (a.elevHeavy ?? 1);
    aMax = aStall * 1.15 * Math.min(1, qElev / qd);
  }
  aMax *= tailK;
  const aMin = Math.max(-0.55 * aMax, -(0.8 * CLmaxEff + a.CL0) / a.CLa);
  const stick = clamp(c.pitch, -1, 1);
  let aCmd = stick >= 0 ? a1g + stick * Math.max(aMax - a1g, 0) : a1g + stick * Math.max(a1g - aMin, 0);
  if (e.dying) aCmd = a1g * 0.3;
  const wn = a.pitchOmega * clamp(Math.sqrt(qd / st.qRef), 0.22, 1.45) * tailK;
  e.alpha += (aCmd - e.alpha) * Math.min(1, dt * wn);

  // ---------------- Schieben (Seitenruder, Windfahnenstabilität)
  const effLow = smoothstep(0.35 * st.stall, 1.2 * st.stall, V);
  let bCmd = clamp(c.yaw, -1, 1) * 0.1 * (0.3 + 0.7 * effLow) * tailK - 0.025 * c.roll * effLow;
  if (!st.jet) bCmd -= 0.035 * e.spool * (1 - smoothstep(55, 120, V)); // P-Faktor
  e.beta += (bCmd - e.beta) * Math.min(1, dt * 2.6 * tailK);

  // ---------------- Rollen
  const fade = 1 - (a.rollFade ?? 0.3) * smoothstep(a.vRoll, a.vRoll * 1.7, V);
  const pMax = a.rollMax * effLow * fade * (0.35 + 0.65 * Math.min(comp.wingL, comp.wingR));
  const pT = e.dying ? 0 : clamp(c.roll, -1, 1) * pMax;
  e.p += (pT - e.p) * Math.min(1, dt * 6);
  e.p += (comp.wingL - comp.wingR) * 2.2 * (0.3 + effLow) * dt;
  const stalled = !a.fbw && e.alpha > aStall * 1.02;
  if (stalled) {
    if (!e.dropDir) e.dropDir = Math.random() < 0.5 ? -1 : 1;
    e.p += e.dropDir * (a.wingDrop ?? 1) * 2.8 * dt * smoothstep(aStall, aStall + 0.12, e.alpha);
  } else e.dropDir = 0;
  if (!st.jet) e.p -= 0.3 * e.spool * (1 - smoothstep(50, 115, V)) * dt; // Motordrehmoment
  e.p = clamp(e.p, -6, 6);

  // ---------------- Kräfte
  _wf.set(0, 0, -1).applyQuaternion(e.wq);
  _wu.set(0, 1, 0).applyQuaternion(e.wq);
  _wr.set(1, 0, 0).applyQuaternion(e.wq);
  _f.set(0, 0, -1).applyQuaternion(e.quat);
  const CL = liftCoef(a, e.alpha, aStall, CLmaxEff) * (0.55 + 0.45 * wingK);
  const L = qd * a.S * CL;
  const x = Math.abs(e.alpha);
  const CDstall = smoothstep(aStall * 0.95, aStall + 0.5, x) * 1.15 * Math.sin(x) * Math.sin(x);
  const CD = a.CD0 * machMult(M, st.jet) + a.k * CL * CL + CDstall + 0.45 * e.beta * e.beta + (e.airbrake ? 0.06 : 0) + (1 - wingK) * 0.012;
  const D = qd * a.S * CD;
  const Y = -qd * a.S * 0.6 * e.beta;
  _acc.set(0, -G, 0)
    .addScaledVector(_f, T / a.mass)
    .addScaledVector(_wu, L / a.mass)
    .addScaledVector(_wr, Y / a.mass)
    .addScaledVector(_wf, -D / a.mass);
  vel.addScaledVector(_acc, dt);
  const Vn = vel.length();
  if (Vn > 950) vel.multiplyScalar(950 / Vn);
  e.pos.addScaledVector(vel, dt);

  // ---------------- Windachsen dem Fahrtvektor nachführen
  if (Vn > 6) {
    _vh.copy(vel).divideScalar(Vn);
    if (_wf.dot(_vh) > -0.5) {
      _q.setFromUnitVectors(_wf, _vh);
      e.wq.premultiply(_q);
    }
  } else {
    // sehr langsam (Hammerhead/Rutschen): Nase fällt nach unten
    _vh.set(0, -1, 0);
    _q.setFromUnitVectors(_wf, _vh);
    _q2.identity().slerp(_q, Math.min(1, dt * 1.2));
    e.wq.premultiply(_q2);
  }
  // Rollen um die Längsachse
  _q.setFromAxisAngle(AZ, -e.p * dt);
  e.wq.multiply(_q).normalize();
  // Körperlage = Windachsen · Schiebewinkel · Anstellwinkel
  e.quat.copy(e.wq).multiply(_q.setFromAxisAngle(AY, e.beta)).multiply(_q2.setFromAxisAngle(AX, e.alpha)).normalize();

  e.speed = Vn;
  e.mach = Vn / sos;
  e.aoa = e.alpha;
  e.gload = L / W;
  e.thrust = T;
  e.stalled = stalled || Vn < st.stall * 0.75;
  e.aStall = aStall;
}

// Autopilot: lenkt in eine Weltrichtung. Liefert pitch/roll/yaw in [-1,1]
// Querlage so, dass der Auftriebsvektor zum Ziel zeigt; nahe am Ziel überwiegt "oben" (Flügel waagrecht).
const _qi = new THREE.Quaternion(), _l = new THREE.Vector3(), _ub = new THREE.Vector3();
export function steerToward(e, dir, out, opts = {}) {
  _qi.copy(e.quat).invert();
  _l.copy(dir).normalize().applyQuaternion(_qi);
  _ub.set(0, 1, 0).applyQuaternion(_qi); // Welt-oben im Flugzeugsystem
  const off = Math.acos(clamp(-_l.z, -1, 1));
  // Ziel vorne und nur mäßig tiefer: aufrecht bleiben und drücken statt in die Rückenlage zu rollen
  const bias = (opts.levelBias ?? 0.05) + 0.6 * smoothstep(0.0, -0.2, _l.y) * smoothstep(0.55, 0.85, -_l.z);
  const Lx = _l.x + _ub.x * bias, Ly = _l.y + _ub.y * bias;
  const rollErr = Math.atan2(Lx, Ly);
  const roll = clamp(rollErr * (opts.rollGain ?? 2.2), -1, 1);
  const pitchErr = Math.atan2(_l.y, -_l.z);
  // erst rollen, dann ziehen: bei großer Querlagen-Abweichung weniger ziehen
  const align = 1 - 0.7 * smoothstep(0.6, 1.6, Math.abs(rollErr));
  let pitch = clamp(pitchErr * (opts.pitchGain ?? 3.2) * align, opts.minPitch ?? -0.35, 1);
  if (off > 0.6 && Math.abs(rollErr) < 0.5) pitch = Math.max(pitch, 0.9);
  const w = smoothstep(0.05, 0.3, off);
  const yaw = clamp(Math.atan2(_l.x, -_l.z) * 5, -1, 1) * (1 - w);
  out.pitch = pitch; out.roll = roll; out.yaw = yaw;
  return off;
}
