// Spielzustand: Flugzeuge, Mission (Team-Deathmatch), Treffer, Respawn, Netzwerk-Synchronisation
import * as THREE from 'three';
import { World } from './world/world.js';
import { Effects } from './fx/effects.js';
import { Weapons } from './sim/weapons.js';
import { BotBrain } from './sim/bots.js';
import { stepFlight, prepStats, initFlight } from './sim/flight.js';
import { AircraftModel } from './models/index.js';
import { AIRCRAFT, ERA_PLANES, ERA_INFO, GUNS, MISSILES, BOT_NAMES } from './config.js';
import { clamp, rand, DEG } from './util.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const TEAM_COL = { blue: '#5aa9ff', red: '#ff5a4f' };
const r1 = (x) => Math.round(x * 10) / 10;
const r3 = (x) => Math.round(x * 1000) / 1000;
// Anteil der Gesamt-Trefferpunkte, den eine Baugruppe aushält
const ZONE_F = { engine: 0.55, wingL: 0.5, wingR: 0.5, tail: 0.45 };
const packComp = (c) => Math.round(c.engine * 9) * 1000 + Math.round(c.wingL * 9) * 100 + Math.round(c.wingR * 9) * 10 + Math.round(c.tail * 9);
const unpackComp = (n, c) => { c.engine = Math.floor(n / 1000) / 9; c.wingL = (Math.floor(n / 100) % 10) / 9; c.wingR = (Math.floor(n / 10) % 10) / 9; c.tail = (n % 10) / 9; };

export class Entity {
  constructor(game, o) {
    this.game = game;
    this.id = o.id; this.name = o.name; this.team = o.team; this.isBot = !!o.isBot; this.isLocal = !!o.isLocal;
    this.era = game.era;
    this.kills = o.kills ?? 0; this.deaths = o.deaths ?? 0;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.quat = new THREE.Quaternion();
    this.rate = new THREE.Vector3();
    this.ctl = { pitch: 0, roll: 0, yaw: 0, throttle: 0.85 };
    this.alive = false; this.dying = false; this.respawnT = 0;
    this.net = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), pq: new THREE.Quaternion(), w: new THREE.Vector3(), t: 0, has: false };
    this.comp = { engine: 1, wingL: 1, wingR: 1, tail: 1 };
    this.bo = 0; this.ro = 0; // Blackout / Redout
    this.smokeT = 0;
    this.setType(o.type);
  }

  setType(type, force = false) {
    if (this.type === type && this.model && !force) return;
    this.type = type;
    this.stats = prepStats({ ...AIRCRAFT[type] });
    this.maxHp = this.stats.hp;
    this.hp = this.hp ?? this.maxHp;
    if (this.model) this.game.world.scene.remove(this.model.root);
    this.model = new AircraftModel(type, this.team, { detail: this.game.app?.quality?.modelDetail ?? 1 });
    this.model.root.visible = this.alive;
    this.game.world.scene.add(this.model.root);
    this.hitR = this.model.info.hitR * 0.8;
    this.gunKinds = [...new Set(this.model.info.guns.map((g) => g.kind))];
    this.resetLoadout();
  }

  resetLoadout() {
    this.ammo = {};
    for (const k of this.gunKinds) this.ammo[k] = GUNS[k].ammo * this.model.info.guns.filter((g) => g.kind === k).length;
    this.missiles = this.model.info.hardpoints.map((h, i) => ({ kind: h.kind, avail: true, i }));
    this.model.resetMissiles();
    this.flares = this.era === 'jet' ? 12 : 0;
    this.reloadT = 0;
    this.reloading = false;
  }

  hasMissile(kind) { return this.missiles.some((m) => m.avail && m.kind === kind); }
  countMissiles(kind) { return this.missiles.filter((m) => m.avail && m.kind === kind).length; }
  takeMissile(kind) {
    const m = this.missiles.find((x) => x.avail && x.kind === kind);
    if (!m) return -1;
    m.avail = false; this.model.setMissile(m.i, false);
    return m.i;
  }

  spawnAt(sp) {
    if (this.model?.broken) this.setType(this.type, true);
    this.comp = { engine: 1, wingL: 1, wingR: 1, tail: 1 };
    this.bo = 0; this.ro = 0; this.airbrake = false;
    this.pos.set(sp.x, sp.y, sp.z);
    this.quat.setFromUnitVectors(new THREE.Vector3(0, 0, -1), new THREE.Vector3(sp.dx, 0, sp.dz).normalize());
    this.vel.set(sp.dx, 0, sp.dz).normalize().multiplyScalar(sp.speed);
    this.rate.set(0, 0, 0);
    this.ctl.throttle = this.era === 'jet' ? 0.9 : 0.85;
    this.alive = true; this.dying = false; this.hp = this.maxHp; this.wrecked = false;
    this.lastAttacker = null;
    this.resetLoadout();
    this.model.root.visible = true;
    this.model.root.position.copy(this.pos); this.model.root.quaternion.copy(this.quat);
    this.net.pos.copy(this.pos); this.net.vel.copy(this.vel); this.net.quat.copy(this.quat); this.net.has = false;
    initFlight(this);
    this._pd = null; this._ffw?.set(0, 0, 0); this._rs = 0;
    if (this.brain) this.brain.dirS = null;
  }

  get auth() { return this.isLocal || (this.isBot && this.game.isHost); }
}

export class Game {
  constructor(app, o) {
    this.app = app;
    this.era = o.era; this.mapId = o.mapId; this.mode = o.mode;
    this.settings = o.settings;
    this.isHost = o.mode !== 'client';
    this.net = o.net ?? null;
    this.roomCode = o.roomCode ?? null;
    this.world = new World(app.renderer, o.mapId, app.quality, o.era);
    this.fx = new Effects(this.world.scene, this.world.fogInfo);
    this.weapons = new Weapons(this);
    this.audio = app.audio;
    this.hud = app.hud;
    this.entities = new Map();
    this.aliveList = [];
    this.score = { blue: 0, red: 0 };
    this.timeLeft = (o.settings.timeLimit ?? 10) * 60;
    this.feed = [];
    this.bigMsg = null;
    this.ffa = false;
    this.boundary = ERA_INFO[o.era].boundary;
    this.me = null;
    this.selWeapon = 'gun';
    this.lock = null;
    this.ended = false;
    this.botSeq = 0; this.clientSeq = 0;
    this.peerToEnt = new Map();
    this.sendT = 0;
    this.time = 0;
    this.outOfBounds = 0;
    this.camMode = 0;
    if (this.net) {
      this.net.onMessage = (m, from) => this.onNet(m, from);
      this.net.onConnect = (pid) => { /* warten auf hello */ };
      this.net.onLeave = (pid) => this.onPeerLeave(pid);
    }
  }

  // ------------------------------------------------------------ Aufbau
  start(myName, myType, teamPref) {
    if (this.isHost) {
      const team = teamPref === 'red' || teamPref === 'blue' ? teamPref : 'blue';
      this.me = this.addEntity({ id: 'h', name: myName, team, type: myType, isLocal: true });
      this.rebalance();
      for (const e of this.entities.values()) if (e.isBot) this.spawn(e);
      this.spawn(this.me);
      this.started = true;
      this.message('Mission: Luftüberlegenheit', `Erreicht ${this.settings.scoreLimit} Abschüsse für Team ${this.me.team === 'blue' ? 'Blau' : 'Rot'}!`, '#ffe28a', 5);
    }
  }

  addEntity(o) {
    const e = new Entity(this, o);
    this.entities.set(e.id, e);
    if (e.isBot) e.brain = new BotBrain(e, this.settings.difficulty);
    return e;
  }

  removeEntity(id) {
    const e = this.entities.get(id);
    if (!e) return;
    this.world.scene.remove(e.model.root);
    this.entities.delete(id);
  }

  teamCount(team, humansOnly = false) {
    let n = 0;
    for (const e of this.entities.values()) if (e.team === team && (!humansOnly || !e.isBot)) n++;
    return n;
  }
  humanCount() { let n = 0; for (const e of this.entities.values()) if (!e.isBot) n++; return n; }

  rebalance() {
    if (!this.isHost) return;
    const planes = ERA_PLANES[this.era];
    const used = new Set([...this.entities.values()].map((e) => e.name));
    for (const team of ['blue', 'red']) {
      const humans = this.teamCount(team, true);
      const want = Math.max(0, this.settings.botsPerTeam - humans);
      let bots = [...this.entities.values()].filter((e) => e.isBot && e.team === team);
      while (bots.length > want) {
        const b = bots.pop();
        this.removeEntity(b.id);
        this.broadcast({ t: 'leave', id: b.id });
      }
      while (bots.length < want) {
        let name;
        do { name = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)]; } while (used.has(name) && used.size < BOT_NAMES.length);
        used.add(name);
        const type = planes[Math.floor(Math.random() * planes.length)];
        const b = this.addEntity({ id: 'b' + ++this.botSeq, name, team, type, isBot: true });
        bots.push(b);
        if (this.started) this.spawn(b);
        this.broadcast({ t: 'join', ...this.rosterEntry(b) });
      }
    }
  }

  spawnPoint(e) {
    const s = this.world.map.spawns[e.team];
    const era = ERA_INFO[this.era];
    const side = new THREE.Vector3(-s.dz, 0, s.dx);
    const off = rand(-1, 1) * (this.era === 'jet' ? 2500 : 1400);
    const back = rand(0, 600);
    const lim = this.boundary - 700;
    const x = clamp(s.x + side.x * off - s.dx * back, -lim, lim), z = clamp(s.z + side.z * off - s.dz * back, -lim, lim);
    const y = Math.max(era.spawnAlt + this.world.map.altBonus + rand(-150, 250), this.world.ground(x, z) + 500);
    return { x, y, z, dx: s.dx, dz: s.dz, speed: era.spawnSpeed };
  }

  spawn(e, type) {
    if (type && type !== e.type) e.setType(type);
    e.spawnAt(this.spawnPoint(e));
    if (e === this.me) {
      this.app.onLocalSpawn?.();
      if (this.net) this.emit({ t: 'spawn', id: e.id, type: e.type });
    } else if (this.isHost) this.broadcast({ t: 'spawn', id: e.id, type: e.type, p: e.pos.toArray().map(r1) });
  }

  // ------------------------------------------------------------ Kampf
  // Trefferzone aus der Lage des Treffpunkts im Flugzeug-Koordinatensystem
  hitZone(t, p) {
    _v.copy(p).sub(t.pos).applyQuaternion(_q.copy(t.quat).invert());
    const inf = t.model.info;
    const fw = inf.fusW ?? (inf.jet ? 1.2 : 0.6);
    const tailZ = inf.tail[2];
    if (_v.z > tailZ - 1.3 && Math.abs(_v.x) < inf.span * 0.32) return 'tail';
    if (Math.abs(_v.x) > fw) return _v.x > 0 ? 'wingR' : 'wingL';
    if (inf.jet ? _v.z > inf.engine[2] - 3 : _v.z < inf.engine[2] + 1.2) return 'engine';
    return 'body';
  }

  bulletHit(attackerId, target, dmg, pos, weapon) {
    this.fx.hit(pos, target.vel);
    const a = this.entities.get(attackerId);
    if (a === this.me) { this.hud.hitFlash = 0.25; this.audio.hitConfirm(); }
    this.dealDamage(attackerId, target.id, dmg, weapon, this.hitZone(target, pos));
  }

  dealDamage(attackerId, targetId, dmg, weapon, zone = 'body') {
    if (this.isHost) this.applyDamage(attackerId, targetId, dmg, weapon, zone);
    else this.net.send({ t: 'hit', a: attackerId, v: targetId, d: Math.round(dmg * 10) / 10, w: weapon, z: zone });
  }

  applyDamage(attackerId, targetId, dmg, weapon, zone = 'body') {
    const t = this.entities.get(targetId);
    if (!t || !t.alive || t.dying) return;
    t.hp -= dmg;
    if (ZONE_F[zone]) t.comp[zone] = Math.max(0, t.comp[zone] - dmg / (t.maxHp * ZONE_F[zone]));
    t.lastAttacker = attackerId; t.lastAttackT = this.time;
    if (t === this.me) this.onMeHurt();
    const brk = t.comp.wingL <= 0 ? 'wL' : t.comp.wingR <= 0 ? 'wR' : t.comp.tail <= 0 ? 't' : null;
    if (t.hp <= 0 || brk) this.kill(t.id, attackerId, weapon, brk);
  }

  kill(victimId, killerId, weapon, brk = null) {
    // nur Host
    const v = this.entities.get(victimId);
    if (!v || v.dying || !v.alive) return;
    if (!brk && weapon !== 'Absturz' && weapon !== 'Kollision' && Math.random() < 0.35) brk = Math.random() < 0.5 ? 'wL' : 'wR';
    this.applyKill(victimId, killerId, weapon, brk);
    this.broadcast({ t: 'kill', v: victimId, k: killerId, w: weapon, b: brk });
    if (!this.ended && (this.score.blue >= this.settings.scoreLimit || this.score.red >= this.settings.scoreLimit)) this.endMatch();
  }

  applyKill(victimId, killerId, weapon, brk = null) {
    const v = this.entities.get(victimId);
    if (!v) return;
    // Bruchstücke / Trudeln
    if (brk === 'wL') v.comp.wingL = 0; else if (brk === 'wR') v.comp.wingR = 0; else if (brk === 't') v.comp.tail = 0;
    else { v.comp.engine = 0; if (Math.random() < 0.5) v.comp.wingL *= 0.45; else v.comp.wingR *= 0.45; }
    if (brk && v.alive && this.fx.near(v.pos, 4000)) v.model.breakOff(brk, this.world.scene, this.fx, v.vel);
    else if (brk && v.alive) v.model.breakOff(brk, null, null, v.vel);
    const k = killerId ? this.entities.get(killerId) : null;
    v.deaths++;
    if (k && k !== v) {
      k.kills++;
      if (k.team !== v.team || this.ffa) this.score[k.team]++;
    }
    v.dying = true; v.dyingT = 0; v.hp = 0;
    v.spin = rand(-1, 1) > 0 ? 1 : -1;
    // Killfeed
    const parts = k && k !== v
      ? [[k.name, TEAM_COL[k.team]], ['✈ ' + (weapon || ''), '#c9d2da'], [v.name, TEAM_COL[v.team]]]
      : [[v.name, TEAM_COL[v.team]], [weapon === 'Absturz' ? 'ist abgestürzt' : weapon === 'Kollision' ? 'kollidierte' : 'wurde abgeschossen', '#c9d2da']];
    this.feed.push({ parts, t: 6 });
    if (v === this.me) {
      this.message(k && k !== v ? `Abgeschossen von ${k.name}` : 'Abgestürzt', 'Neustart in wenigen Sekunden …', '#ff7a6a', 4);
      this.killCam = k && k !== v ? k : null;
    } else if (k === this.me) {
      this.message('Abschuss!', v.name, '#ffe28a', 2.2);
    }
  }

  crash(e, reason = 'Absturz') {
    if (!e.alive) return;
    const killer = e.lastAttacker && this.time - (e.lastAttackT ?? -99) < 15 ? e.lastAttacker : null;
    if (!e.dying) {
      if (this.isHost) this.kill(e.id, killer, reason);
      else { this.net.send({ t: 'crash', v: e.id, w: reason }); e.dying = true; e.dyingT = 0; }
    }
    this.wreck(e);
  }

  wreck(e) {
    if (!e.alive) return;
    const g = this.world.ground(e.pos.x, e.pos.z);
    const low = e.pos.y - g < 30;
    if (low) { _v.set(e.pos.x, g + 2, e.pos.z); this.fx.groundBoom(_v, g <= this.world.waterLevel + 0.1); }
    else this.fx.explosion(e.pos, 1.6, e.vel);
    this.audio.explosion(e.pos, 1.4);
    e.alive = false; e.dying = false;
    e.model.root.visible = false;
    e.respawnT = e.isBot ? 4 : 3;
    if (e.auth) this.emit({ t: 'wreck', id: e.id, p: e.pos.toArray().map(r1) });
  }

  missileEnded(m, hit) {
    if (hit) {
      const f = clamp(1.1 - (hit.dist / m.spec.fuse) * 0.35, 0.45, 1.1);
      const t = this.entities.get(hit.id);
      if (t) {
        this.fx.hit(m.pos, t.vel);
        if (m.owner === this.me?.id) { this.hud.hitFlash = 0.4; this.audio.hitConfirm(); }
      }
      this.dealDamage(m.owner, hit.id, m.spec.dmg * f, m.spec.short === 'IR' ? 'IR-Rakete' : 'Radar-Rakete', t ? this.hitZone(t, m.pos) : 'body');
    }
    this.emit({ t: 'mx', id: m.id, p: m.pos.toArray().map(r1) });
  }

  onMeHurt() {
    this.hud.hurtFlash = 0.5;
    this.audio.hurt();
    this.app.shake = Math.min(1, (this.app.shake ?? 0) + 0.4);
  }

  message(text, sub, color, t = 3) { this.bigMsg = { text, sub, color, t }; }

  endMatch() {
    this.ended = true;
    const winner = this.score.blue > this.score.red ? 'blue' : this.score.red > this.score.blue ? 'red' : 'draw';
    this.broadcast({ t: 'end', winner, sc: [this.score.blue, this.score.red] });
    this.app.showEnd(winner);
  }

  restart() {
    if (!this.isHost) return;
    this.resetRound();
    this.broadcast({ t: 'restart' });
    for (const e of this.entities.values()) if (e.isBot || e === this.me) this.spawn(e);
  }

  resetRound() {
    this.ended = false;
    this.score = { blue: 0, red: 0 };
    this.timeLeft = (this.settings.timeLimit ?? 10) * 60;
    for (const e of this.entities.values()) { e.kills = 0; e.deaths = 0; }
    this.weapons.clear();
    this.app.hideEnd();
  }

  // ------------------------------------------------------------ Aufschaltung (lokal)
  updateLock(dt) {
    const me = this.me;
    if (!me || !me.alive || me.dying || this.era !== 'jet' || this.selWeapon === 'gun') { this.lock = null; return; }
    const spec = MISSILES[this.selWeapon];
    if (!me.hasMissile(this.selWeapon)) { this.lock = null; return; }
    _v.set(0, 0, -1).applyQuaternion(me.quat);
    let best = null, ba = spec.cone * DEG;
    for (const e of this.aliveList) {
      if (e === me || e.dying || (e.team === me.team && !this.ffa)) continue;
      _w.copy(e.pos).sub(me.pos);
      const d = _w.length();
      if (d > spec.range || d < 150) continue;
      const a = Math.acos(clamp(_v.dot(_w.divideScalar(d)), -1, 1));
      if (a < ba) { ba = a; best = e; }
    }
    if (!best) { this.lock = this.lock?.target ? { target: null, progress: 0 } : null; return; }
    if (!this.lock || this.lock.target !== best) this.lock = { target: best, t: 0, progress: 0, locked: false };
    this.lock.t += dt;
    this.lock.progress = clamp(this.lock.t / spec.lockTime, 0, 1);
    this.lock.locked = this.lock.progress >= 1;
  }

  fireMissile(e, kind, targetId) {
    const hp = e.takeMissile(kind);
    if (hp < 0) return;
    const m = this.weapons.launchMissile(e, kind, targetId, hp, true);
    this.emit({ t: 'msl', id: m.id, o: e.id, k: kind, tg: targetId, hp, p: m.pos.toArray().map(r1), v: m.vel.toArray().map(r1) });
  }

  // ------------------------------------------------------------ Update
  update(dt) {
    this.time += dt;
    const w = this.world;
    this.aliveList = [];
    for (const e of this.entities.values()) if (e.alive) this.aliveList.push(e);

    if (this.isHost && !this.ended) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) { this.timeLeft = 0; this.endMatch(); }
    }
    if (this.bigMsg) this.bigMsg.t -= dt;

    const me = this.me;
    this.updateLock(dt);

    // Missile-Warnung
    this.missileWarn = null;
    if (me && me.alive) {
      let bd = 1e9;
      for (const m of this.weapons.missiles) if (m.target === me.id && m.alive && !m.decoy) { const d = m.pos.distanceTo(me.pos); if (d < bd) { bd = d; this.missileWarn = m; } }
    }

    for (const e of this.entities.values()) {
      if (!e.alive) {
        // Respawn-Timer
        if (e.auth && e.respawnT > 0) {
          e.respawnT -= dt;
          if (e.respawnT <= 0 && !this.ended) {
            if (e.isBot) {
              // Bots wechseln gelegentlich das Flugzeug
              const planes = ERA_PLANES[this.era];
              this.spawn(e, Math.random() < 0.3 ? planes[Math.floor(Math.random() * planes.length)] : e.type);
            } else this.app.requestRespawn?.();
          }
        }
        continue;
      }
      if (e.auth) this.updateAuth(e, dt);
      else this.updateRemote(e, dt);
      e.model.root.position.copy(e.pos);
      e.model.root.quaternion.copy(e.quat);
      // Kopf des Piloten schaut zum Gegner / in die Kurve
      let look = null;
      const tgt = e.isBot ? e.brain?.target : e === this.me ? (this.lock?.target ?? null) : null;
      if (tgt && tgt.alive) look = _w.copy(tgt.pos).sub(e.pos).applyQuaternion(_q.copy(e.quat).invert());
      else if (e === this.me && this.aimDir) look = _w.copy(this.aimDir).applyQuaternion(_q.copy(e.quat).invert());
      e.model.animate(e.ctl, dt, e.dying ? 0.2 : (e.spool ?? e.ctl.throttle), { airbrake: e.airbrake, look, aoa: e.aoa ?? 0, dying: e.dying });
      const near = this.fx.near(e.pos, 7000);
      if (near) this.trailFx(e, dt);
    }

    this.weapons.update(dt);
    this.terrainWarn = false;
    if (me && me.alive && !me.dying) {
      _v.copy(me.pos).addScaledVector(me.vel, 3.5);
      if (_v.y < w.ground(_v.x, _v.z) + 40 && me.vel.y < -5) this.terrainWarn = true;
    }

    // Netzwerk senden (20 Hz)
    if (this.net) {
      this.sendT -= dt;
      if (this.sendT <= 0) {
        this.sendT = 0.05;
        if (this.isHost) this.sendSnapshot();
        else if (me && (me.alive || me.dying)) this.net.send({ t: 'st', s: this.packState(me) });
      }
    }
  }

  // Rauch, Feuer, Treibstofffahnen, Auspuffflammen, Wirbel
  trailFx(e, dt) {
    const fx = this.fx, inf = e.model.info, c = e.comp;
    e.smokeT -= dt;
    if (e.smokeT > 0) return;
    e.smokeT = 0.03;
    const hpLvl = 1 - e.hp / e.maxHp;
    const engLvl = e.dying ? 1 : Math.max(1 - c.engine, hpLvl * 0.75);
    if (engLvl > 0.3) {
      _v.fromArray(inf.engine).applyQuaternion(e.quat).add(e.pos);
      fx.damageSmoke(_v, e.vel, engLvl);
    }
    for (const [side, val] of [[-1, c.wingL], [1, c.wingR]]) {
      if (val < 0.7) {
        _v.set(side * inf.span * 0.28, 0, 0.3).applyQuaternion(e.quat).add(e.pos);
        if (val < 0.01) fx.damageSmoke(_v, e.vel, 0.9); else fx.leak(_v, e.vel, 1 - val);
      }
    }
    if (!fx.near(e.pos, 650) || e.dying) return;
    if (inf.exhausts?.length && (e.spool ?? 0) > 0.2) {
      const ex = inf.exhausts[Math.floor(Math.random() * inf.exhausts.length)];
      _v.fromArray(ex).applyQuaternion(e.quat).add(e.pos);
      _w.set(Math.sign(ex[0]) * 6, -1, 8).applyQuaternion(e.quat).add(e.vel);
      fx.exhaust(_v, _w, e.spool);
    }
    if (inf.lerx && (e.aoa ?? 0) > 0.2 && e.speed > 110) {
      for (const lx of inf.lerx) { _v.fromArray(lx).applyQuaternion(e.quat).add(e.pos); fx.wingVapor(_v, e.vel, 1.6); }
    }
    if (e.gload > 5.5 && e.speed > 110 && Math.random() < 0.7) {
      const span = inf.span * 0.48;
      for (const sd of [-1, 1]) { _v.set(sd * span, 0, 0.5).applyQuaternion(e.quat).add(e.pos); fx.wingVapor(_v, e.vel); }
    }
    if (e.era === 'jet' && e.pos.y > 7500 && Math.random() < 0.8) {
      for (const n of inf.nozzles) { _v.fromArray(n).applyQuaternion(e.quat).add(e.pos); fx.smoke.spawn({ x: _v.x, y: _v.y, z: _v.z, life: 6, s0: 2, s1: 9, c0: [1, 1, 1, 0.45], c1: [1, 1, 1, 0], drag: 0.2 }); }
    }
  }

  updateAuth(e, dt) {
    const w = this.world;
    if (e.dying) {
      e.dyingT += dt;
      e.ctl.roll = 0; e.ctl.pitch = 0; e.ctl.yaw = 0.3 * e.spin; e.ctl.throttle = 0;
      stepFlight(e, dt);
      if (e.pos.y < w.ground(e.pos.x, e.pos.z) + 2 || e.dyingT > 6) this.wreck(e);
      return;
    }
    if (e.isBot) {
      e.brain.update(dt, this);
      if (e.fireMissile) { this.fireMissile(e, e.fireMissile.kind, e.fireMissile.target); e.fireMissile = null; }
    }
    stepFlight(e, dt);
    if (e === this.me) {
      const tol = e.era === 'jet' ? 8.6 : 7.0;
      if (e.gload > tol) e.bo += (e.gload - tol) * 0.16 * dt; else e.bo = Math.max(0, e.bo - dt * (e.bo > 1 ? 0.18 : 0.35));
      if (e.gload < -2.5) e.ro += (-2.5 - e.gload) * 0.35 * dt; else e.ro = Math.max(0, e.ro - dt * 0.5);
      e.bo = Math.min(e.bo, 1.6); e.ro = Math.min(e.ro, 1.3);
    }
    // Kanonen
    if (e.firing) {
      this.weapons.fireGuns(e, dt, true);
      if (e.gunKinds.every((k) => e.ammo[k] <= 0) && !e.reloading) { e.reloading = true; e.reloadT = 6; }
    } else e.gunTimers && (e.gunTimers = {});
    if (e.reloading) {
      e.reloadT -= dt;
      if (e.reloadT <= 0) {
        e.reloading = false;
        for (const k of e.gunKinds) e.ammo[k] = GUNS[k].ammo * e.model.info.guns.filter((g) => g.kind === k).length;
      }
    }
    if (e.dropFlares) {
      e.dropFlares = false;
      if (e.flares > 0) { e.flares--; this.weapons.deployFlares(e); this.emit({ t: 'fl', id: e.id }); }
    }
    // Boden
    const g = w.ground(e.pos.x, e.pos.z);
    if (e.pos.y < g + 1.5) { e.pos.y = g + 1.5; this.crash(e, 'Absturz'); return; }
    // Grenze
    if (e === this.me) {
      if (Math.abs(e.pos.x) > this.boundary || Math.abs(e.pos.z) > this.boundary) {
        this.outOfBounds = this.outOfBounds > 0 ? this.outOfBounds - dt : 10;
        if (this.outOfBounds <= 0.01) { this.outOfBounds = 0; this.crash(e, 'Absturz'); }
      } else this.outOfBounds = 0;
    } else if (Math.abs(e.pos.x) > this.boundary + 3000 || Math.abs(e.pos.z) > this.boundary + 3000) this.crash(e);
    // Kollisionen in der Luft
    for (const o of this.aliveList) {
      if (o === e || o.dying) continue;
      const r = (e.hitR + o.hitR) * 0.45;
      if (o.pos.distanceToSquared(e.pos) < r * r) {
        if (e.auth) this.crash(e, 'Kollision');
        if (o.auth) this.crash(o, 'Kollision');
        break;
      }
    }
  }

  updateRemote(e, dt) {
    const n = e.net;
    if (!n.has) { e.pos.addScaledVector(e.vel, dt); return; }
    const age = Math.min(this.time - n.t, 0.4);
    _v.copy(n.pos).addScaledVector(n.vel, age);
    // Koppelnavigation: mit eigener Geschwindigkeit weiterfliegen, Fehler sanft abbauen
    e.vel.lerp(n.vel, 1 - Math.exp(-dt * 8));
    e.pos.addScaledVector(e.vel, dt);
    const err = _v.distanceTo(e.pos);
    if (err > 250) e.pos.copy(_v);
    else e.pos.lerp(_v, 1 - Math.exp(-dt * 6));
    // Lage: letzte Lage + geschätzte Drehrate × Alter
    const wl = n.w.length();
    _q.copy(n.quat);
    if (wl > 1e-3) _q.premultiply(_q2.setFromAxisAngle(_w.copy(n.w).divideScalar(wl), wl * age));
    e.quat.slerp(_q, 1 - Math.exp(-dt * 14));
    e.speed = e.vel.length();
    e.gload = 1;
    if (e.firing && !e.dying) this.weapons.fireGuns(e, dt, false);
    else e.gunTimers = {};
  }

  // ------------------------------------------------------------ Netzwerk
  packState(e) {
    const flags = (e.alive ? 1 : 0) | (e.dying ? 2 : 0) | (e.firing ? 4 : 0) | (e.airbrake ? 8 : 0);
    return [e.id, r1(e.pos.x), r1(e.pos.y), r1(e.pos.z), r3(e.quat.x), r3(e.quat.y), r3(e.quat.z), r3(e.quat.w),
      r1(e.vel.x), r1(e.vel.y), r1(e.vel.z), Math.round(e.ctl.throttle * 100) / 100, flags, Math.round(e.hp * 10) / 10,
      Math.round(e.ctl.pitch * 100) / 100, Math.round(e.ctl.roll * 100) / 100, Math.round(e.ctl.yaw * 100) / 100, packComp(e.comp)];
  }

  applyState(e, s) {
    const n = e.net;
    const dtn = this.time - n.t;
    n.pq.copy(n.quat);
    n.pos.set(s[1], s[2], s[3]); n.quat.set(s[4], s[5], s[6], s[7]).normalize(); n.vel.set(s[8], s[9], s[10]);
    // Drehrate aus zwei Schnappschüssen schätzen (für glatte Vorhersage zwischen den Paketen)
    if (n.has && dtn > 0.02 && dtn < 0.5) {
      _q.copy(n.quat).multiply(_q2.copy(n.pq).invert());
      if (_q.w < 0) { _q.x = -_q.x; _q.y = -_q.y; _q.z = -_q.z; _q.w = -_q.w; }
      const ang = 2 * Math.acos(Math.min(1, _q.w)), sn = Math.sqrt(Math.max(1e-9, 1 - _q.w * _q.w));
      _v.set(_q.x / sn, _q.y / sn, _q.z / sn).multiplyScalar(Math.min(ang / dtn, 5));
      n.w.lerp(_v, 0.6);
    } else n.w.set(0, 0, 0);
    n.t = this.time;
    if (!n.has) { e.pos.copy(n.pos); e.quat.copy(n.quat); e.vel.copy(n.vel); }
    n.has = true;
    e.ctl.throttle = s[11]; e.firing = !!(s[12] & 4); e.airbrake = !!(s[12] & 8);
    if (s[17] !== undefined && !this.isHost) unpackComp(s[17], e.comp);
    e.ctl.pitch = s[14] ?? 0; e.ctl.roll = s[15] ?? 0; e.ctl.yaw = s[16] ?? 0;
    const alive = !!(s[12] & 1);
    if (alive && !e.alive && !(s[12] & 2)) { e.alive = true; e.dying = false; e.model.root.visible = true; }
  }

  sendSnapshot() {
    const arr = [];
    for (const e of this.entities.values()) if (e.alive || e.dying) arr.push(this.packState(e));
    this.net.broadcast({ t: 'snap', e: arr, sc: [this.score.blue, this.score.red], tl: Math.round(this.timeLeft) });
  }

  rosterEntry(e) { return { id: e.id, name: e.name, team: e.team, type: e.type, isBot: e.isBot, kills: e.kills, deaths: e.deaths, alive: e.alive }; }

  broadcast(msg) { if (this.net && this.isHost) this.net.broadcast(msg); }
  emit(msg) {
    if (!this.net) return;
    if (this.isHost) this.net.broadcast(msg);
    else this.net.send(msg);
  }

  onPeerLeave(pid) {
    if (!this.isHost) { this.app.connectionLost(); return; }
    const id = this.peerToEnt.get(pid);
    if (!id) return;
    const e = this.entities.get(id);
    this.peerToEnt.delete(pid);
    if (e) this.feed.push({ parts: [[e.name, TEAM_COL[e.team]], ['hat das Spiel verlassen', '#c9d2da']], t: 5 });
    this.removeEntity(id);
    this.broadcast({ t: 'leave', id });
    this.rebalance();
  }

  onNet(m, from) {
    switch (m.t) {
      // ---------------- Host empfängt
      case 'hello': {
        if (!this.isHost) return;
        const pref = m.team === 'red' || m.team === 'blue' ? m.team : (this.teamCount('blue', true) <= this.teamCount('red', true) ? 'blue' : 'red');
        const id = 'p' + ++this.clientSeq;
        let name = String(m.name || 'Pilot').slice(0, 18);
        if ([...this.entities.values()].some((e) => e.name === name)) name += ' ' + this.clientSeq;
        const e = this.addEntity({ id, name, team: pref, type: ERA_PLANES[this.era][0] });
        this.peerToEnt.set(from, id);
        this.net.sendTo(from, {
          t: 'welcome', id, era: this.era, map: this.mapId, settings: this.settings, sc: [this.score.blue, this.score.red], tl: this.timeLeft,
          roster: [...this.entities.values()].map((x) => this.rosterEntry(x)),
        });
        this.broadcast({ t: 'join', ...this.rosterEntry(e) });
        this.feed.push({ parts: [[name, TEAM_COL[pref]], ['ist beigetreten', '#c9d2da']], t: 5 });
        this.rebalance();
        break;
      }
      case 'st': {
        const e = this.entities.get(m.s[0]);
        if (!e || e.auth) return;
        if (this.isHost && this.peerToEnt.get(from) !== e.id) return;
        this.applyState(e, m.s);
        break;
      }
      case 'hit':
        if (this.isHost) this.applyDamage(m.a, m.v, m.d, m.w, m.z);
        break;
      case 'crash': {
        if (!this.isHost) return;
        const e = this.entities.get(m.v);
        if (!e) return;
        const killer = e.lastAttacker && this.time - (e.lastAttackT ?? -99) < 15 ? e.lastAttacker : null;
        this.kill(e.id, killer, m.w);
        break;
      }
      // ---------------- beide Richtungen (Host leitet weiter)
      case 'spawn': {
        const e = this.entities.get(m.id);
        if (!e || e.isLocal) return;
        if (m.type) e.setType(m.type);
        if (this.isHost) { e.hp = e.maxHp; this.net.broadcast(m, from); }
        e.alive = true; e.dying = false; e.hp = e.maxHp; e.model.root.visible = true; e.resetLoadout();
        if (m.p) { e.pos.fromArray(m.p); e.net.has = false; }
        e.net.has = false;
        break;
      }
      case 'wreck': {
        const e = this.entities.get(m.id);
        if (this.isHost) this.net.broadcast(m, from);
        if (!e || e.auth || !e.alive) return;
        e.pos.fromArray(m.p);
        this.wreck(e);
        break;
      }
      case 'msl': {
        if (this.isHost) this.net.broadcast(m, from);
        const e = this.entities.get(m.o);
        if (!e || e.auth) return;
        if (m.hp >= 0) { const hp = e.missiles[m.hp]; if (hp) { hp.avail = false; e.model.setMissile(m.hp, false); } }
        this.weapons.launchMissile(e, m.k, m.tg, m.hp, false, m.id, m.p, m.v);
        break;
      }
      case 'mx': {
        if (this.isHost) this.net.broadcast(m, from);
        const ms = this.weapons.findMissile(m.id);
        if (ms && !ms.auth) this.weapons.explodeMissile(ms, new THREE.Vector3().fromArray(m.p), null);
        break;
      }
      case 'fl': {
        if (this.isHost) this.net.broadcast(m, from);
        const e = this.entities.get(m.id);
        if (e && !e.auth) this.weapons.deployFlares(e);
        break;
      }
      // ---------------- Client empfängt
      case 'snap': {
        if (this.isHost) return;
        this.score.blue = m.sc[0]; this.score.red = m.sc[1]; this.timeLeft = m.tl;
        for (const s of m.e) {
          const e = this.entities.get(s[0]);
          if (!e) continue;
          if (e.isLocal) {
            const hp = s[13];
            if (hp < e.hp - 0.01 && !e.dying) this.onMeHurt();
            if (!e.dying) { e.hp = hp; if (s[17] !== undefined) unpackComp(s[17], e.comp); }
            continue;
          }
          e.hp = s[13];
          this.applyState(e, s);
        }
        break;
      }
      case 'join': {
        if (this.isHost || this.entities.has(m.id)) return;
        const e = this.addEntity({ ...m, isLocal: false });
        e.isBot = m.isBot;
        if (!m.isBot) this.feed.push({ parts: [[m.name, TEAM_COL[m.team]], ['ist beigetreten', '#c9d2da']], t: 5 });
        break;
      }
      case 'leave':
        if (!this.isHost) this.removeEntity(m.id);
        break;
      case 'kill':
        if (!this.isHost) {
          const v = this.entities.get(m.v);
          const wasAlive = v?.alive;
          if (v) v.dying = false;
          this.applyKill(m.v, m.k, m.w, m.b);
          if (v && !wasAlive) v.dying = false; // lokal bereits zerschellt
        }
        break;
      case 'end':
        if (!this.isHost) { this.ended = true; this.score.blue = m.sc[0]; this.score.red = m.sc[1]; this.app.showEnd(m.winner); }
        break;
      case 'restart':
        if (!this.isHost) { this.resetRound(); this.app.requestRespawn?.(true); }
        break;
      default: break;
    }
  }

  // Client: Welcome verarbeiten
  initFromWelcome(m, myName) {
    this.score.blue = m.sc[0]; this.score.red = m.sc[1]; this.timeLeft = m.tl;
    for (const r of m.roster) {
      const e = this.addEntity({ ...r, isLocal: r.id === m.id });
      if (r.id === m.id) this.me = e;
    }
  }

  dispose() {
    this.net?.close();
    this.weapons.clear();
    this.fx.clear();
    // GPU-Ressourcen freigeben (geteilte Modelle werden bei Bedarf automatisch neu hochgeladen)
    const done = new Set();
    this.world.scene.traverse((o) => {
      if (o.geometry && !done.has(o.geometry)) { done.add(o.geometry); o.geometry.dispose(); }
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) if (!done.has(m)) { done.add(m); m.dispose(); }
    });
    this.world.scene.environment?.dispose();
    this.app.renderer.renderLists.dispose();
  }
}
