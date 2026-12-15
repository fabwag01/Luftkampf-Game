// Bot-KI: Zielwahl, Vorhalt-Verfolgung, Ausweichen, Raketen, Täuschkörper, Bodenvermeidung
import * as THREE from 'three';
import { steerToward } from './flight.js';
import { GUNS, MISSILES, DIFFICULTY, ERA_INFO } from '../config.js';
import { clamp, rand, DEG } from '../util.js';
import { ballisticTof } from './weapons.js';

const _f = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _t = new THREE.Vector3(), _r = new THREE.Vector3();

export class BotBrain {
  constructor(e, diffKey) {
    this.e = e;
    this.diff = DIFFICULTY[diffKey] ?? DIFFICULTY.normal;
    this.target = null;
    this.retarget = 0;
    this.evadeT = 0;
    this.evadeDir = new THREE.Vector3();
    this.missileCD = rand(5, 9);
    this.flareCD = 0;
    this.lockT = 0;
    this.noise = new THREE.Vector3();
    this.noiseTgt = new THREE.Vector3();
    this.noiseT = 0;
    this.react = 0;
    this.jinkT = rand(2, 6);
  }

  pickTarget(game) {
    const e = this.e;
    _f.set(0, 0, -1).applyQuaternion(e.quat);
    let best = null, bs = Infinity;
    for (const t of game.aliveList) {
      if (t === e || t.dying || (t.team === e.team && !game.ffa)) continue;
      _d.copy(t.pos).sub(e.pos);
      const dist = _d.length();
      const ang = Math.acos(clamp(_f.dot(_d.divideScalar(dist || 1)), -1, 1));
      const score = dist * (1 + ang * 0.7) * (t.isBot ? 1 : 0.85) * (t === this.target ? 0.7 : 1);
      if (score < bs) { bs = score; best = t; }
    }
    this.target = best;
  }

  update(dt, game) {
    const e = this.e, d = this.diff, w = game.world;
    const c = e.ctl;
    const jet = e.era === 'jet';
    const era = ERA_INFO[e.era];
    e.firing = false;
    e.fireMissile = null;
    e.airbrake = false;
    this.retarget -= dt; this.missileCD -= dt; this.flareCD -= dt; this.noiseT -= dt; this.jinkT -= dt;
    if (this.retarget <= 0 || !this.target || !this.target.alive || this.target.dying) {
      this.pickTarget(game);
      this.retarget = rand(1.5, 3.5);
    }
    if (this.noiseT <= 0) {
      this.noiseT = rand(0.4, 1.0);
      this.noiseTgt.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(d.aimErr);
    }
    // Zielfehler gleitet statt zu springen (sonst zuckt das Flugzeug)
    this.noise.lerp(this.noiseTgt, 1 - Math.exp(-dt * 3));
    _f.set(0, 0, -1).applyQuaternion(e.quat);
    const speed = e.speed || e.vel.length();
    let desired = null;
    let throttle = 1;
    let mode = 'cruise';
    let pitchGain = 3.2;

    // --- Bodenvermeidung (höchste Priorität)
    const agl = e.pos.y - w.ground(e.pos.x, e.pos.z);
    const look = jet ? 5 : 4.5;
    let danger = false;
    for (const tt of [1.2, 2.5, look]) {
      _p.copy(e.pos).addScaledVector(e.vel, tt);
      const gh = w.ground(_p.x, _p.z);
      if (_p.y - gh < (jet ? 160 : 90) + tt * 12) { danger = true; break; }
    }
    if (danger || agl < (jet ? 220 : 120)) {
      desired = _d.copy(_f).setY(0).normalize();
      desired.y = agl < 60 ? 1.6 : 0.9;
      desired.normalize();
      mode = 'pullup';
      pitchGain = 5;
    }

    // --- Kollisionsvermeidung (Frontalanflüge, Formation)
    if (!desired) {
      for (const o of game.aliveList) {
        if (o === e || o.dying) continue;
        _t.copy(o.pos).sub(e.pos);
        if (_t.lengthSq() > 600 * 600) continue;
        _r.copy(o.vel).sub(e.vel);
        const rv2 = _r.lengthSq();
        if (rv2 < 1) continue;
        const tc = -_t.dot(_r) / rv2;
        if (tc < 0 || tc > 1.6) continue;
        const closing = Math.sqrt(rv2);
        _p.copy(_t).addScaledVector(_r, tc);
        const miss = _p.length();
        if (miss < 28 && (closing > 50 || _t.length() < 45)) {
          // vom Kollisionspunkt weg, bevorzugt nach oben/unten je nach Lage
          desired = _d.copy(_p).negate();
          if (desired.lengthSq() < 1) desired.set(0, 1, 0).applyQuaternion(e.quat);
          desired.normalize().multiplyScalar(1.2).add(_f).normalize();
          desired.y += e.pos.y > o.pos.y ? 0.35 : -0.25;
          desired.normalize();
          mode = 'avoid';
          pitchGain = 5;
          break;
        }
      }
    }

    // --- Spielfeldgrenze
    const B = era.boundary * 0.88;
    if (!desired && (Math.abs(e.pos.x) > B || Math.abs(e.pos.z) > B)) {
      desired = _d.set(-e.pos.x, 0, -e.pos.z).normalize();
      desired.y = 0.1;
      mode = 'bounds';
    }

    // --- Bedrohungen: Raketen
    let incoming = null;
    for (const m of game.weapons.missiles) {
      if (m.target === e.id && m.alive) {
        const dist = m.pos.distanceTo(e.pos);
        if (dist < 3500 && (!incoming || dist < incoming.dist)) incoming = { m, dist };
      }
    }
    if (incoming && !desired) {
      this.react += dt;
      if (this.react > d.react) {
        _t.copy(incoming.m.pos).sub(e.pos).normalize();
        // senkrecht zur Raketenrichtung abdrehen ("beaming")
        desired = _d.crossVectors(_t, new THREE.Vector3(0, 1, 0)).normalize();
        if (desired.dot(_f) < 0) desired.negate();
        desired.y = agl > 600 ? -0.25 : 0.1;
        desired.normalize();
        mode = 'evadeMsl';
        throttle = jet ? 1.12 : 1;
        if (incoming.dist < 1800 && this.flareCD <= 0 && e.flares > 0 && Math.random() < d.flareP) {
          e.dropFlares = true;
          this.flareCD = rand(1.8, 3.0);
        }
      }
    } else this.react = 0;

    // --- Bedrohung: Gegner am Heck
    if (!desired && this.evadeT > 0) {
      this.evadeT -= dt;
      desired = this.evadeDir;
      mode = 'evade';
      throttle = jet ? 1.12 : 1;
    }
    if (!desired && Math.random() < dt * 1.2) {
      for (const t of game.aliveList) {
        if (t.team === e.team && !game.ffa || t === e || t.dying) continue;
        _t.copy(e.pos).sub(t.pos);
        const dist = _t.length();
        if (dist > (jet ? 1400 : 700)) continue;
        _r.set(0, 0, -1).applyQuaternion(t.quat);
        const aim = _r.dot(_t.divideScalar(dist));
        const behind = _f.dot(_t) > 0.3; // Gegner liegt hinter uns
        if (aim > 0.93 && behind && Math.random() < d.evade) {
          // Break-Turn: scharf zur Seite + leicht nach unten/oben
          const side = Math.random() < 0.5 ? 1 : -1;
          _r.set(side, rand(-0.3, 0.5), -0.2).applyQuaternion(e.quat).normalize();
          this.evadeDir.copy(_r);
          this.evadeT = rand(1.5, 3.2);
          break;
        }
      }
    }

    // --- Angriff
    const tgt = this.target;
    if (!desired && tgt) {
      _t.copy(tgt.pos).sub(e.pos);
      const dist = _t.length();
      const gun = GUNS[e.gunKinds[0]];
      const tof = Math.min(ballisticTof(gun, dist, speed * 0.9), 3);
      _p.copy(tgt.pos).addScaledVector(tgt.vel, tof).sub(e.vel.clone().multiplyScalar(tof * 0.05));
      _p.y += 0.5 * 9.81 * tof * tof;
      const aimDir = _d.copy(_p).sub(e.pos).normalize().add(this.noise).normalize();
      desired = aimDir;
      mode = 'attack';
      pitchGain = dist < 600 ? 5 : 3.2;
      // Energie: bei großer Entfernung etwas Höhe halten
      if (dist > 2500 && e.pos.y < tgt.pos.y + 200) desired.y += 0.08;
      const ang = Math.acos(clamp(_f.dot(aimDir), -1, 1));
      if (jet) throttle = dist > 3000 ? 1.12 : dist < 500 ? 0.85 : 1;
      else if (dist < 250 && _t.dot(tgt.vel) < 0) throttle = 0.55;
      // Kurvenkampf: Fahrt auf Eckgeschwindigkeit reduzieren, um enger zu drehen
      const corner = e.stats.corner;
      if (dist < 900 && ang > 0.4 && speed > corner * 1.2) { throttle = Math.min(throttle, 0.45); if (jet && speed > corner * 1.5) e.airbrake = true; }
      if (speed < e.stats.stall * 1.5) throttle = jet ? 1.12 : 1;
      // Überschießen vermeiden: nah dran und deutlich schneller
      const closing = -_t.clone().normalize().dot(_r.copy(tgt.vel).sub(e.vel));
      if (dist < 350 && closing > 45 && ang < 0.5) { throttle = 0.2; if (jet) e.airbrake = true; }
      if (ang < d.fireCone * DEG && dist < era.gunRange) e.firing = true;
      // Raketen
      if (jet && e.missiles?.length) {
        const kind = dist > 2600 && e.hasMissile('rdr') ? 'rdr' : e.hasMissile('ir') ? 'ir' : e.hasMissile('rdr') ? 'rdr' : null;
        if (kind) {
          const s = MISSILES[kind];
          const angT = Math.acos(clamp(_f.dot(_t.clone().normalize()), -1, 1));
          if (angT < s.cone * DEG && dist < s.range * 0.85 && dist > 400) {
            this.lockT += dt;
            if (this.lockT > s.lockTime * (1.6 - d.skill) && this.missileCD <= 0) {
              e.fireMissile = { kind, target: tgt.id };
              this.missileCD = rand(11, 19) * (1.4 - d.skill * 0.5);
              this.lockT = 0;
            }
          } else this.lockT = Math.max(0, this.lockT - dt);
        }
      }
    }

    if (!desired) {
      desired = _d.set(-e.pos.x, 0, -e.pos.z).normalize();
      desired.y = e.pos.y < 900 + w.map.altBonus ? 0.15 : 0;
      desired.normalize();
    }
    // gelegentliches Wackeln
    if (this.jinkT < 0) { this.jinkT = rand(3, 8); }
    this.mode = mode;
    // Richtungswechsel zwischen Modi weich überblenden
    this.dirS ??= desired.clone();
    if (this.dirS.dot(desired) < 0.2 || mode === 'pullup' || mode === 'avoid') this.dirS.copy(desired);
    else this.dirS.lerp(desired, 1 - Math.exp(-dt * (mode === 'attack' ? 14 : 4))).normalize();
    steerToward(e, this.dirS, c, { minPitch: mode === 'pullup' ? 0 : -0.6, dt, pitchK: pitchGain > 4 ? 3 : 2.5 });
    if (mode === 'pullup' && agl < 200) c.roll *= 1.4;
    c.throttle = throttle;
    c.roll = clamp(c.roll, -1, 1);
  }
}
