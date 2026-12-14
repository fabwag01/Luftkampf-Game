// Bordwaffen (Geschosse + Leuchtspur), Lenkflugkörper, Täuschkörper
import * as THREE from 'three';
import { GUNS, MISSILES } from '../config.js';
import { TracerRenderer } from '../fx/billboards.js';
import { PlaneKit } from '../models/kit.js';
import { sharedMats } from '../models/builder.js';
import { clamp, rand } from '../util.js';
import { airDensity } from './flight.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), FWD = new THREE.Vector3(0, 0, -1);

function segPointDist2(ax, ay, az, bx, by, bz, px, py, pz) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const ab2 = abx * abx + aby * aby + abz * abz;
  let t = ab2 > 0 ? (apx * abx + apy * aby + apz * abz) / ab2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = ax + abx * t - px, dy = ay + aby * t - py, dz = az + abz * t - pz;
  return dx * dx + dy * dy + dz * dz;
}

// Flugzeit eines Geschosses mit quadratischem Luftwiderstand (v' = -k·v²): t = (e^{k·d} − 1)/(k·v0)
export function ballisticTof(gun, dist, extraSpeed = 0) {
  const k = gun.bc ?? 0.0005, v0 = gun.speed + extraSpeed;
  return (Math.exp(k * dist) - 1) / (k * v0);
}

export class Weapons {
  constructor(game) {
    this.game = game;
    this.bullets = [];
    this.pool = [];
    this.missiles = [];
    this.flares = [];
    this.tracers = new TracerRenderer(game.world.scene, game.world.fogInfo, 3000);
    if (!PlaneKit._mg) PlaneKit._mg = { ir: PlaneKit.missileGeo('ir'), rdr: PlaneKit.missileGeo('rdr') };
    this.mGeo = PlaneKit._mg;
    this.mMat = sharedMats().vcolShiny;
    this.seq = 0;
  }

  // ------------------------------------------------------------ Kanonen
  fireGuns(e, dt, auth) {
    const model = e.model;
    if (!model) return;
    const guns = model.info.guns;
    const conv = e.era === 'jet' ? 600 : 320;
    e.gunTimers ??= {};
    let fired = false;
    for (const kind of e.gunKinds) {
      const g = GUNS[kind];
      if (e.ammo[kind] <= 0) continue;
      e.gunTimers[kind] = (e.gunTimers[kind] ?? 0) + dt;
      const iv = 1 / g.rof;
      let shots = 0;
      while (e.gunTimers[kind] >= iv && shots < 4) {
        e.gunTimers[kind] -= iv;
        shots++;
        for (const gun of guns) {
          if (gun.kind !== kind || e.ammo[kind] <= 0) continue;
          if (auth) e.ammo[kind]--;
          _a.fromArray(gun.pos).applyQuaternion(e.quat).add(e.pos);
          _b.set(0, 0, -conv).applyQuaternion(e.quat).add(e.pos).sub(_a).normalize();
          _b.x += rand(-g.spread, g.spread); _b.y += rand(-g.spread, g.spread); _b.z += rand(-g.spread, g.spread);
          _b.normalize();
          e.shotCount = (e.shotCount ?? 0) + 1;
          this.spawnBullet(e, _a, _b, g, auth, e.shotCount % g.tracer === 0);
          if (this.game.fx.near(_a, 900)) this.game.fx.muzzle(_a, e.vel, g.width * 5);
        }
        fired = true;
        this.game.audio?.gunshot(e, g.snd);
      }
    }
    return fired;
  }

  spawnBullet(owner, pos, dir, gun, auth, tracer) {
    const b = this.pool.pop() ?? {};
    b.x = pos.x; b.y = pos.y; b.z = pos.z;
    b.vx = dir.x * gun.speed + owner.vel.x; b.vy = dir.y * gun.speed + owner.vel.y; b.vz = dir.z * gun.speed + owner.vel.z;
    b.life = 2.6; b.age = 0;
    b.owner = owner.id; b.team = owner.team; b.dmg = gun.dmg; b.auth = auth; b.tracer = tracer; b.gun = gun;
    this.bullets.push(b);
  }

  // ------------------------------------------------------------ Lenkflugkörper
  launchMissile(e, kind, targetId, hp, auth, mid, pos, vel) {
    const spec = MISSILES[kind];
    const m = {
      id: mid ?? `${e.id}:${++this.seq}`, owner: e.id, team: e.team, kind, spec, target: targetId, auth,
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), age: 0, decoy: null, alive: true,
    };
    if (pos) { m.pos.fromArray(pos); m.vel.fromArray(vel); }
    else {
      const p = e.model?.info.hardpoints[hp]?.pos ?? [0, -1, 0];
      m.pos.fromArray(p).applyQuaternion(e.quat).add(e.pos);
      m.vel.copy(e.vel).addScaledVector(_a.set(0, -1, 0).applyQuaternion(e.quat), 6);
    }
    m.mesh = new THREE.Mesh(this.mGeo[kind], this.mMat);
    m.mesh.position.copy(m.pos);
    this.game.world.scene.add(m.mesh);
    this.missiles.push(m);
    this.game.audio?.missileLaunch(m.pos);
    return m;
  }

  findMissile(id) { return this.missiles.find((m) => m.id === id); }

  explodeMissile(m, pos, hitTarget) {
    if (!m.alive) return;
    m.alive = false;
    if (pos) m.pos.copy(pos);
    this.game.world.scene.remove(m.mesh);
    this.game.fx.explosion(m.pos, 0.8, m.vel.clone().multiplyScalar(0.2));
    this.game.audio?.explosion(m.pos, 0.7);
    if (m.auth) this.game.missileEnded(m, hitTarget);
  }

  deployFlares(e) {
    const n = 6;
    _q.copy(e.quat);
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1;
      const ej = new THREE.Vector3(side * rand(15, 30), rand(-25, -10), rand(5, 20)).applyQuaternion(_q);
      this.flares.push({
        pos: e.pos.clone().add(_a.set(0, -1, 3).applyQuaternion(_q)), vel: e.vel.clone().multiplyScalar(0.7).add(ej),
        life: 3.6, owner: e.id, delay: i * 0.12,
      });
    }
    // Täuschung prüfen (nur für Flugkörper, die hier berechnet werden)
    for (const m of this.missiles) {
      if (!m.alive || !m.auth || m.target !== e.id || m.decoy) continue;
      const d = m.pos.distanceTo(e.pos);
      // Fackeln sind nur wirksam, solange Ziel und Fackel gemeinsam im Suchkopf liegen (nicht zu nah)
      const chance = m.spec.decoy * (d < 200 ? 0.25 : d < 600 ? 0.7 : d > 4000 ? 0.75 : 1);
      if (Math.random() < chance) m.decoy = this.flares[this.flares.length - 1 - Math.floor(Math.random() * n)];
    }
  }

  // ------------------------------------------------------------ Update
  update(dt) {
    const game = this.game;
    const world = game.world;
    const ents = game.aliveList;
    const tr = this.tracers;
    tr.begin();
    const B = this.bullets;
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i];
      const ox = b.x, oy = b.y, oz = b.z;
      const sp0 = Math.hypot(b.vx, b.vy, b.vz);
      const dragF = 1 / (1 + b.gun.bc * sp0 * dt);
      b.vx *= dragF; b.vy = b.vy * dragF - 9.81 * dt; b.vz *= dragF;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.age += dt;
      let dead = b.age >= b.life;
      if (!dead && b.auth) {
        for (const t of ents) {
          if (t.id === b.owner || (t.team === b.team && !game.ffa) || t.dying) continue;
          const dx = t.pos.x - b.x, dy = t.pos.y - b.y, dz = t.pos.z - b.z;
          if (dx * dx + dy * dy + dz * dz > 90000) continue;
          const r = t.hitR;
          if (segPointDist2(ox, oy, oz, b.x, b.y, b.z, t.pos.x, t.pos.y, t.pos.z) < r * r) {
            // Trefferpunkt = nächster Punkt der Flugbahn zum Ziel
            _a.set(b.x - ox, b.y - oy, b.z - oz);
            const l2 = _a.lengthSq();
            const tt = l2 > 0 ? clamp(((t.pos.x - ox) * _a.x + (t.pos.y - oy) * _a.y + (t.pos.z - oz) * _a.z) / l2, 0, 1) : 0;
            _a.set(ox + _a.x * tt, oy + _a.y * tt, oz + _a.z * tt);
            game.bulletHit(b.owner, t, b.dmg, _a, b.gun.name);
            dead = true;
            break;
          }
        }
      }
      if (!dead && b.y < world.waterLevel + 60) {
        const g = world.ground(b.x, b.z);
        if (b.y < g) {
          _a.set(b.x, g, b.z);
          game.fx.impact(_a, g <= world.waterLevel + 0.01);
          dead = true;
        }
      }
      if (dead) { B[i] = B[B.length - 1]; B.pop(); this.pool.push(b); continue; }
      if (b.tracer) {
        const sp = Math.hypot(b.vx, b.vy, b.vz);
        const len = Math.min(b.age * sp, sp * 0.024) / sp;
        const fade = b.age > b.life - 0.4 ? (b.life - b.age) / 0.4 : 1;
        const c = b.gun.color;
        tr.add(b.x - b.vx * len, b.y - b.vy * len, b.z - b.vz * len, b.x, b.y, b.z, c[0], c[1], c[2], fade, b.gun.width);
      }
    }

    // Lenkflugkörper: Proportionalnavigation (Vorbild LAG), Schub/Masse, Widerstand, Lastgrenze
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      if (!m.alive) { this.missiles.splice(i, 1); continue; }
      const s = m.spec;
      m.age += dt;
      const V = Math.max(m.vel.length(), 1);
      _d.copy(m.vel).divideScalar(V); // Flugrichtung
      // Ziel bestimmen (Täuschkörper oder Flugzeug)
      let tgtPos = null, tgtVel = null;
      if (m.decoy && m.decoy.life > 0) { tgtPos = m.decoy.pos; tgtVel = m.decoy.vel; }
      else if (!m.lost) {
        const t = game.entities.get(m.target);
        if (t && t.alive && !t.dying) { tgtPos = t.pos; tgtVel = t.vel; }
      }
      _c.set(0, 0, 0); // Querbeschleunigung
      let dist = Infinity;
      if (tgtPos && m.age > 0.3) {
        _a.copy(tgtPos).sub(m.pos);              // Sichtlinie r
        dist = _a.length();
        const los = _b.copy(tgtVel).sub(m.vel);  // Relativgeschwindigkeit
        const Vc = -_a.dot(los) / Math.max(dist, 1);
        // Kardanwinkel des Suchkopfs
        if (Math.acos(clamp(_d.dot(_a.clone().divideScalar(dist)), -1, 1)) > s.gimbal * Math.PI / 180) m.lost = true;
        if (!m.lost) {
          const omega = _a.clone().cross(los).divideScalar(Math.max(dist * dist, 1)); // Drehrate der Sichtlinie
          const N = s.N * Math.max(0.45, 1 - m.age / s.life);
          _c.copy(omega).cross(_a.clone().divideScalar(dist)).multiplyScalar(N * Math.max(Vc, 60));
          _c.y += 9.81; // Schwerkraft-Kompensation
        }
        // Abstand wächst seit > 1,5 s → verfehlt
        if (m.age > 1.5) {
          if (dist > (m.lastDist ?? Infinity)) m.opening = (m.opening ?? 0) + dt; else m.opening = 0;
          if (m.opening > 1.5) m.lost = true;
        }
        m.lastDist = dist;
      }
      // nur senkrecht zur Flugrichtung, auf nMax begrenzt
      _c.addScaledVector(_d, -_c.dot(_d));
      const aLat = _c.length(), aMaxL = s.nMax * 9.81 * clamp(V / 400, 0.3, 1);
      if (aLat > aMaxL) _c.multiplyScalar(aMaxL / aLat);
      const rho = airDensity(m.pos.y);
      const area = Math.PI * (s.diam / 2) ** 2;
      const mass = s.mass * (m.age < s.burn ? 1 - 0.25 * (m.age / s.burn) : 0.75);
      const ind = 1 + 1.2 * (Math.min(aLat, aMaxL) / (s.nMax * 9.81)) ** 2;
      const drag = 0.5 * rho * V * V * s.cD * area * ind;
      const thrust = m.age < s.burn ? s.thrust : 0;
      m.vel.addScaledVector(_c, dt).addScaledVector(_d, ((thrust - drag) / mass) * dt);
      m.vel.y -= 9.81 * dt;
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.quaternion.setFromUnitVectors(FWD, _d.copy(m.vel).normalize());
      if (game.fx.near(m.pos, 6000)) game.fx.missileTrail(_b.copy(m.pos).addScaledVector(_d, s.diam > 0.15 ? 1.9 : 1.5), m.vel, m.age < s.burn);
      // Zünder
      if (m.auth && m.age > 0.5) {
        let hitId = null, hd = Infinity;
        if (!m.decoy && tgtPos && dist < s.fuse) { hitId = m.target; hd = dist; }
        else if (!m.decoy) {
          for (const t of ents) {
            if ((t.team === m.team && !game.ffa) || t.id === m.owner || t.dying) continue;
            const d2 = t.pos.distanceToSquared(m.pos);
            if (d2 < (s.fuse * 0.7) ** 2) { hitId = t.id; hd = Math.sqrt(d2); break; }
          }
        }
        if (hitId) { this.explodeMissile(m, null, { id: hitId, dist: hd }); continue; }
        if (m.decoy && m.decoy.life > 0 && m.pos.distanceTo(m.decoy.pos) < 8) { this.explodeMissile(m, null, null); continue; }
      }
      const g = world.ground(m.pos.x, m.pos.z);
      const vNow = m.vel.length();
      const dead = m.pos.y < g || m.age > s.life || (m.age > s.burn && vNow < s.vMin) || (m.lost && m.age > s.burn + 1.5);
      if (dead) {
        if (m.auth) this.explodeMissile(m, null, null);
        else if (m.age > s.life + 2) { m.alive = false; world.scene.remove(m.mesh); }
      }
    }

    // Täuschkörper
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      if (f.delay > 0) { f.delay -= dt; continue; }
      f.life -= dt;
      f.vel.multiplyScalar(1 - 1.2 * dt);
      f.vel.y -= 9.81 * dt * 0.5;
      f.pos.addScaledVector(f.vel, dt);
      if (game.fx.near(f.pos, 5000)) game.fx.flare(f.pos, f.vel);
      if (f.life <= 0) this.flares.splice(i, 1);
    }
    tr.end();
  }

  clear() {
    for (const m of this.missiles) this.game.world.scene.remove(m.mesh);
    this.missiles = []; this.bullets = []; this.flares = [];
  }
}
