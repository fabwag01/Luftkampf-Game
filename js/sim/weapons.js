// Bordwaffen (Geschosse + Leuchtspur), Lenkflugkörper, Täuschkörper
import * as THREE from 'three';
import { GUNS, MISSILES } from '../config.js';
import { TracerRenderer } from '../fx/billboards.js';
import { PlaneKit } from '../models/kit.js';
import { sharedMats } from '../models/builder.js';
import { clamp, rand } from '../util.js';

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
      const chance = m.spec.decoy * (d < 250 ? 0.4 : d > 3500 ? 0.8 : 1);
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
      b.vy -= 9.81 * dt * 0.6;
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
            _a.set(b.x, b.y, b.z);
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
        const len = Math.min(b.age * sp, b.gun.speed > 900 ? 26 : 18) / sp;
        const fade = b.age > b.life - 0.4 ? (b.life - b.age) / 0.4 : 1;
        const c = b.gun.color;
        tr.add(b.x - b.vx * len, b.y - b.vy * len, b.z - b.vz * len, b.x, b.y, b.z, c[0], c[1], c[2], fade, b.gun.width);
      }
    }

    // Lenkflugkörper
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      if (!m.alive) { this.missiles.splice(i, 1); continue; }
      const s = m.spec;
      m.age += dt;
      let tgtPos = null, tgtVel = null;
      if (m.decoy && m.decoy.life > 0) { tgtPos = m.decoy.pos; tgtVel = m.decoy.vel; }
      else {
        const t = game.entities.get(m.target);
        if (t && !t.dying && t.alive) { tgtPos = t.pos; tgtVel = t.vel; }
      }
      const sp = m.vel.length();
      // Antrieb
      let nsp = sp;
      if (m.age < s.burn) nsp = Math.min(s.speed, sp + s.accel * dt);
      else nsp = sp - 28 * dt;
      _a.copy(m.vel).divideScalar(Math.max(sp, 1));
      if (tgtPos && m.age > 0.25) {
        _b.copy(tgtPos).sub(m.pos);
        const dist = _b.length();
        const closing = Math.max(150, nsp - _c.copy(tgtVel).dot(_b) / Math.max(dist, 1));
        const tgo = clamp(dist / closing, 0, 6);
        _b.addScaledVector(tgtVel, tgo).normalize();
        const ang = Math.acos(clamp(_a.dot(_b), -1, 1));
        // Suchkopf-Sichtfeld: Ziel verloren?
        if (ang > 1.3 && m.age > 1) m.lost = true;
        if (!m.lost) {
          const maxT = s.turn * dt * (m.age < s.burn ? 1 : 0.7);
          const k = ang > 1e-5 ? Math.min(1, maxT / ang) : 1;
          _a.lerp(_b, k).normalize();
        }
        if (m.auth && dist < s.fuse) {
          const t = m.decoy ? null : game.entities.get(m.target);
          this.explodeMissile(m, null, t ? { id: t.id, dist } : null);
          continue;
        }
      }
      if (m.auth && !m.decoy) {
        // Annäherungszünder gegen beliebige Gegner
        for (const t of ents) {
          if (t.team === m.team && !game.ffa) continue;
          if (t.id === m.owner || t.dying) continue;
          if (t.pos.distanceToSquared(m.pos) < (s.fuse * 0.6) ** 2) { this.explodeMissile(m, null, { id: t.id, dist: t.pos.distanceTo(m.pos) }); break; }
        }
        if (!m.alive) continue;
      }
      m.vel.copy(_a).multiplyScalar(nsp);
      m.vel.y -= (m.age > s.burn ? 9.81 : 2) * dt;
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.quaternion.setFromUnitVectors(FWD, _d.copy(m.vel).normalize());
      if (game.fx.near(m.pos, 6000)) game.fx.missileTrail(_c.copy(m.pos).addScaledVector(_d, s.speed > 850 ? 1.9 : 1.5), m.vel, m.age < s.burn);
      const g = world.ground(m.pos.x, m.pos.z);
      if (m.pos.y < g || m.age > s.life || nsp < 120) {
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
