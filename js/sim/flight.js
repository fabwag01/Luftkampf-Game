// Arcade-Flugmodell
// - Knüppel kommandiert Drehraten (Nicken, Rollen, Gieren) mit kurzer, überschwingfreier Verzögerung.
//   Ohne Knüppel hält das Flugzeug seine Lage: kein Pendeln, keine Phygoide.
// - Die Flugbahn folgt der Nase über eine Auftriebs-/Seitenkraft, begrenzt durch das verfügbare
//   Lastvielfache (Auftrieb bei der aktuellen Fahrt bzw. G-Grenze). Daraus ergeben sich
//   Eckgeschwindigkeit, Energieverlust im Kurvenkampf und Sinken bei zu wenig Fahrt.
// - Rollen um den Fahrtvektor (kein Schieben beim Rollen unter Last).
// - Anstellwinkel-Begrenzer: statt Abkippen/Trudeln senkt sich die Nase sanft zur Flugbahn.
// - ISA-Atmosphäre, Kolbenmotor mit Volldruckhöhe, Strahltriebwerk mit Nachbrenner und Hochlaufzeit,
//   Widerstandspolare mit induziertem Widerstand und Kompressibilität.
import * as THREE from 'three';
import { clamp, smoothstep, DEG } from '../util.js';

const G = 9.81, RHO0 = 1.225;
// Zeitkonstanten der Drehraten (s): kurz = direkt, aber ohne Ruck
const TAU_P = 0.08, TAU_Q = 0.1, TAU_R = 0.15;
// Arcade-Wendigkeit: etwas mehr Auftrieb als real (angezeigte G-Last bleibt die reale Grenze)
const ARC = 1.15;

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
  st.jet = !a.power;
  // Anstellwinkel-Grenze: Jets per Fly-by-Wire, Propellerjäger knapp vor dem Abriss
  st.aLimit = a.fbw ? Math.min(a.alphaLimit * DEG, a.aStall * 1.05) : a.aStall * 0.95;
  return st;
}

export function initFlight(e) {
  e.w = { p: 0, q: 0, r: 0 };
  e.alpha = 0; e.beta = 0;
  e.spool = e.ctl.throttle;
  e.gload = 1; e.aoa = 0; e.mach = 0;
  e.comp ??= { engine: 1, wingL: 1, wingR: 1, tail: 1 };
  e.lim = null;
}

function machMult(M, jet) {
  if (!jet) { const t = smoothstep(0.66, 0.86, M); return 1 + 4 * t * t; }
  return 1 + 2.4 * smoothstep(0.85, 1.05, M) - 0.7 * smoothstep(1.15, 1.8, M);
}

function engineFactor(x) { return x > 0.66 ? 1 : x > 0.33 ? 0.75 : x > 0.02 ? 0.4 : 0; }

const _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _vh = new THREE.Vector3();
const _perp = new THREE.Vector3(), _ld = new THREE.Vector3(), _sd = new THREE.Vector3(), _acc = new THREE.Vector3();
const _vb = new THREE.Vector3(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion();
const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0);

export function stepFlight(e, dtTotal) {
  if (!e.w) initFlight(e);
  const n = Math.max(1, Math.ceil(dtTotal / 0.01));
  const dt = dtTotal / n;
  for (let i = 0; i < n; i++) substep(e, dt);
}

function substep(e, dt) {
  const st = e.stats, a = st.aero, c = e.ctl, comp = e.comp, w = e.w;
  const vel = e.vel;
  const V = vel.length();
  const h = e.pos.y;
  const rho = airDensity(h);
  const sos = speedOfSound(h);
  const M = V / sos;
  const qd = 0.5 * rho * V * V;
  const W = a.mass * G;

  // ---------------- Triebwerk
  const thrCmd = clamp(c.throttle, 0, st.maxThr);
  e.spool += (thrCmd - e.spool) * Math.min(1, dt * (st.jet ? (thrCmd > e.spool ? 1.1 : 1.8) : 3));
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

  // ---------------- Lage relativ zur Flugbahn
  _f.set(0, 0, -1).applyQuaternion(e.quat);
  _u.set(0, 1, 0).applyQuaternion(e.quat);
  _r.set(1, 0, 0).applyQuaternion(e.quat);
  if (V > 1) _vh.copy(vel).divideScalar(V); else _vh.copy(_f);
  const alpha = Math.asin(clamp(-_vh.dot(_u), -1, 1));   // Nase über der Flugbahn = positiv
  const beta = Math.asin(clamp(_vh.dot(_r), -1, 1));

  // ---------------- Verfügbares Lastvielfache
  const wingK = 0.5 * (comp.wingL + comp.wingR);
  const tailK = 0.4 + 0.6 * comp.tail;
  const nLift = (qd * a.S * a.CLmax * (0.6 + 0.4 * wingK)) / W;
  // schwere Ruder bei hoher Fahrt (WW2): weniger G, Bf 109/Zero stärker
  const heavy = st.jet ? 0 : (0.2 + (1 - (a.elevHeavy ?? 1)) * 1.2) * smoothstep(140, 205, V);
  const gEff = a.gLimit * (1 - heavy);
  const nPos = Math.min(gEff, nLift) * ARC, nNeg = Math.min(gEff * 0.5, nLift * 0.7) * ARC;
  const Vs = Math.max(V, 25);
  const effLow = smoothstep(0.3 * st.stall, 1.05 * st.stall, V);

  // ---------------- Drehraten-Kommandos
  const qMax = Math.max(((nPos * G) / Vs) * 1.08 + 0.04, 0.22) * tailK;
  const qNeg = Math.max(((nNeg * G) / Vs) * 1.05 + 0.04, 0.18) * tailK;
  const fade = 1 - (a.rollFade ?? 0.3) * smoothstep(a.vRoll, a.vRoll * 1.7, V);
  const pMax = a.rollMax * (0.25 + 0.75 * effLow) * fade * (0.4 + 0.6 * Math.min(comp.wingL, comp.wingR));
  const rMax = 0.32 * (0.3 + 0.7 * effLow) * tailK;
  e.lim = { qMax, qNeg, pMax, rMax };

  const sp = clamp(c.pitch, -1, 1);
  let qCmd = sp >= 0 ? sp * qMax : sp * qNeg;
  let pCmd = clamp(c.roll, -1, 1) * pMax + (comp.wingL - comp.wingR) * 1.1;
  let rCmd = clamp(c.yaw, -1, 1) * rMax;
  if (e.dying) { qCmd = -0.18; pCmd = (e.spin || 1) * 2.2; rCmd = 0.1 * (e.spin || 1); }
  // Anstellwinkel-Begrenzer (auch negativ): Nase folgt der Flugbahn statt abzukippen
  const aLim = st.aLimit * (0.7 + 0.3 * wingK);
  if (alpha > aLim * 0.85) qCmd = Math.min(qCmd, (aLim - alpha) * 5);
  if (alpha < -aLim * 0.6) qCmd = Math.max(qCmd, (-aLim * 0.7 - alpha) * 5);
  // bei sehr wenig Fahrt senkt sich die Nase (Hochzieh-Ende, Hammerhead)
  if (V < st.stall * 0.75 && !e.dying) {
    const k = 1 - V / (st.stall * 0.75);
    const noseUp = _f.y;
    qCmd -= k * 0.6 * Math.max(0, noseUp + 0.3) * Math.sign(_u.y || 1);
  }
  w.q += (qCmd - w.q) * (1 - Math.exp(-dt / TAU_Q));
  w.p += (pCmd - w.p) * (1 - Math.exp(-dt / TAU_P));
  w.r += (rCmd - w.r) * (1 - Math.exp(-dt / TAU_R));

  // ---------------- Kräfte: Auftrieb/Seitenkraft drehen die Flugbahn zur Nase
  _acc.set(0, -G, 0).addScaledVector(_f, T / a.mass);
  let aLift = 0;
  if (V > 5) {
    // Ausrichtungsrate aus der Auftriebskurve (etwas verstärkt für direkteres Arcade-Gefühl)
    const kLin = (qd * a.S * a.CLa) / (a.mass * V);
    const kAl = clamp(kLin * 1.6, 1.4, 7) * (0.6 + 0.4 * wingK);
    _ld.copy(_u).addScaledVector(_vh, -_vh.dot(_u)).normalize();   // Auftriebsrichtung ⟂ Flugbahn
    _sd.copy(_r).addScaledVector(_vh, -_vh.dot(_r)).normalize();
    const capP = nPos * G * (e.dying ? 0.35 : 1), capN = nNeg * G;
    aLift = clamp(kAl * alpha * V, -capN, capP);
    const capS = 1.3 * G * (0.3 + 0.7 * effLow);
    const aSide = clamp(-kAl * 0.8 * beta * V, -capS, capS);
    _acc.addScaledVector(_ld, aLift).addScaledVector(_sd, aSide);
    // Widerstand
    const CL = (aLift * a.mass) / Math.max(qd * a.S, 1);
    const CD = a.CD0 * machMult(M, st.jet) + a.k * 0.8 * CL * CL + 0.35 * beta * beta
      + (e.airbrake ? 0.06 : 0) + (1 - wingK) * 0.012 + smoothstep(aLim * 0.9, aLim * 1.3, Math.abs(alpha)) * 0.12;
    _acc.addScaledVector(_vh, -(qd * a.S * CD) / a.mass);
  }
  vel.addScaledVector(_acc, dt);
  const Vn = vel.length();
  if (Vn > 950) vel.multiplyScalar(950 / Vn);
  e.pos.addScaledVector(vel, dt);

  // ---------------- Drehung: Nicken/Gieren um Körperachsen, Rollen um den Fahrtvektor
  _qi.copy(e.quat).invert();
  _vb.copy(_vh).applyQuaternion(_qi);                  // Flugbahn im Flugzeugsystem (≈ 0,0,-1)
  _vb.negate();                                         // Achse nach vorne-hinten: Rollen rechts = +p
  e.quat.multiply(_q.setFromAxisAngle(AX, w.q * dt));
  e.quat.multiply(_q.setFromAxisAngle(AY, -w.r * dt));
  e.quat.multiply(_q.setFromAxisAngle(_vb.normalize(), -w.p * dt)).normalize();

  e.alpha = alpha; e.beta = beta;
  e.speed = Vn;
  e.mach = Vn / sos;
  e.aoa = alpha;
  e.gload = V > 5 ? (aLift / G / ARC) * Math.max(0, _ld.dot(_u)) : 1;
  e.thrust = T;
  e.stalled = !e.dying && (Vn < st.stall * 0.8 || alpha > aLim * 0.97);
  e.aStall = aLim;
}

// Autopilot ("Instruktor"): lenkt die Nase in eine Weltrichtung. Liefert pitch/roll/yaw in [-1,1].
// Regler sind auf die Drehraten-Verzögerung abgestimmt (kritisch gedämpft, kein Überschwingen).
// Nahe am Ziel wird die Querlage gehalten und mit Nicken/Gieren fein korrigiert; fliegt das
// Flugzeug ohne Last geradeaus, richtet es die Flügel langsam auf.
const _l = new THREE.Vector3(), _ub = new THREE.Vector3(), _qa = new THREE.Quaternion();
const _dn = new THREE.Vector3(), _cx = new THREE.Vector3(), _wb = new THREE.Vector3();
const DEF_LIM = { qMax: 0.5, qNeg: 0.3, pMax: 2, rMax: 0.3 };
export function steerToward(e, dir, out, opts = {}) {
  const lim = e.lim ?? DEF_LIM;
  _dn.copy(dir).normalize();
  _qa.copy(e.quat).invert();
  _l.copy(_dn).applyQuaternion(_qa);
  _ub.set(0, 1, 0).applyQuaternion(_qa); // Welt-oben im Flugzeugsystem
  const off = Math.acos(clamp(-_l.z, -1, 1));

  // --- Vorsteuerung: Drehrate der Zielrichtung (geglättet), damit die Nase einem kurvenden Ziel
  //     ohne Nachlauf folgt
  const dt = opts.dt ?? 0;
  let ffq = 0, ffr = 0, ffRoll = 0, wm = 0;
  if (dt > 0) {
    e._ffw ??= new THREE.Vector3();
    if (e._pd) {
      _cx.crossVectors(e._pd, _dn);
      const ang = Math.asin(clamp(_cx.length(), 0, 1));
      if (ang < 0.15) _cx.divideScalar(dt); else _cx.set(0, 0, 0);
      if (_cx.lengthSq() > 1) _cx.setLength(1);
      e._ffw.lerp(_cx, 1 - Math.exp(-dt / 0.12));
    } else e._pd = new THREE.Vector3();
    e._pd.copy(_dn);
    _wb.copy(e._ffw).applyQuaternion(_qa);
    ffq = _wb.x; ffr = -_wb.y;
    wm = Math.hypot(_wb.x, _wb.y);
    // Querlage so, dass die Zielbewegung reines Ziehen wird (koordinierte Kurve)
    if (_wb.x > -0.03) ffRoll = clamp(Math.atan2(-_wb.y, Math.max(_wb.x, 0.002)), -1.3, 1.3) * smoothstep(0.02, 0.1, wm);
  }

  // --- Rollen: Auftriebsvektor zum Ziel; Ziel vorne und mäßig tiefer → aufrecht bleiben und drücken
  const bias = (opts.levelBias ?? 0.05) + 0.6 * smoothstep(0.0, -0.2, _l.y) * smoothstep(0.84, 0.93, -_l.z);
  let rollErr = Math.atan2(_l.x + _ub.x * bias, _l.y + _ub.y * bias);
  // Hysterese: Ziel fast genau "unter" uns → Rollrichtung beibehalten statt hin- und herzuwechseln
  if (e._rs && Math.abs(rollErr) > 2.4 && Math.sign(rollErr) !== e._rs) rollErr = e._rs * (2 * Math.PI - Math.abs(rollErr));
  e._rs = Math.abs(rollErr) > 0.4 ? Math.sign(rollErr) : 0;
  const rollW = smoothstep(0.012, 0.07, off);
  let pDes = rollErr * (opts.rollK ?? 3.0) * rollW + ffRoll * 2.2 * (1 - 0.6 * rollW);
  // ruhiger Geradeausflug: Flügel langsam waagrecht
  const calm = (1 - rollW) * (1 - smoothstep(0.04, 0.12, Math.abs(e.w?.q ?? 0))) * (1 - smoothstep(0.02, 0.07, wm));
  if (calm > 0) pDes += clamp(Math.atan2(_ub.x, _ub.y) * 0.9, -1.2, 1.2) * calm;
  out.roll = clamp(pDes / lim.pMax, -1, 1);

  // --- Nicken: erst rollen, dann ziehen
  const pitchErr = Math.atan2(_l.y, -_l.z);
  const align = 1 - 0.85 * smoothstep(0.5, 1.4, Math.abs(rollErr) * rollW);
  const near = 1 - smoothstep(0.15, 0.5, off);
  const qDes = pitchErr * (opts.pitchK ?? 2.5) * align + ffq * near;
  out.pitch = qDes >= 0 ? clamp(qDes / lim.qMax, 0, 1) : clamp(qDes / lim.qNeg, opts.minPitch ?? -0.35, 0);

  // --- Gieren: Feinkorrektur nahe am Ziel
  const yawErr = Math.atan2(_l.x, -_l.z);
  const yw = 1 - smoothstep(0.08, 0.3, off);
  out.yaw = clamp(((yawErr * (opts.yawK ?? 1.6) + ffr) * yw) / lim.rMax, -1, 1);
  return off;
}
