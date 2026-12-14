// HUD: WW2-Reflexvisier + Instrumente, modernes Jet-HUD, Marker, Radar/Karte, Meldungen
import * as THREE from 'three';
import { clamp, fmtTime, DEG } from '../util.js';
import { MISSILES, GUNS } from '../config.js';
import { ballisticTof } from '../sim/weapons.js';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3(), _u = new THREE.Vector3(), _r = new THREE.Vector3();
const TEAM_COL = { blue: '#5aa9ff', red: '#ff5a4f' };
const TEAM_NAME = { blue: 'BLAU', red: 'ROT' };

export class Hud {
  constructor(canvas) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.dpr = 1;
    this.hitFlash = 0;
    this.hurtFlash = 0;
    this.time = 0;
    this.mapImg = null;
  }

  resize(w, h, dpr) {
    this.dpr = dpr;
    this.cv.width = Math.floor(w * dpr); this.cv.height = Math.floor(h * dpr);
    this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
    this.W = w; this.H = h;
  }

  proj(p, cam) {
    _v.copy(p).applyMatrix4(cam.matrixWorldInverse);
    const front = _v.z < 0;
    _v.applyMatrix4(cam.projectionMatrix);
    const x = (_v.x * 0.5 + 0.5) * this.W, y = (-_v.y * 0.5 + 0.5) * this.H;
    return { x, y, front, on: front && x >= 0 && x <= this.W && y >= 0 && y <= this.H };
  }

  // ------------------------------------------------------------------ Haupt
  draw(game, cam, dt) {
    const g = this.g;
    this.time += dt;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);
    if (!game || !game.world) return;
    const me = game.me;
    this.cam = cam;
    if (me && me.alive && !me.dying) {
      this.markers(game, cam, me);
      if (me.era === 'jet') this.jetHud(game, cam, me);
      else this.ww2Hud(game, cam, me);
      if (game.mouseAim && game.aimDir) {
        const p = this.proj(_w.copy(cam.position).addScaledVector(game.aimDir, 1000), cam);
        if (p.front) {
          g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1.5;
          g.beginPath(); g.arc(p.x, p.y, 9, 0, Math.PI * 2); g.stroke();
          g.beginPath(); g.arc(p.x, p.y, 1.5, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
        }
      }
      this.warnings(game, me);
    } else if (me) {
      this.markers(game, cam, me, true);
    }
    this.topBar(game);
    this.killFeed(game, dt);
    this.messages(game);
    if (this.hitFlash > 0) {
      this.hitFlash -= dt;
      const cx = this.W / 2, cy = this.H / 2, s = 10, o = 6;
      g.strokeStyle = `rgba(255,255,255,${clamp(this.hitFlash * 4, 0, 1)})`; g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx - o - s, cy - o - s); g.lineTo(cx - o, cy - o); g.moveTo(cx + o + s, cy - o - s); g.lineTo(cx + o, cy - o);
      g.moveTo(cx - o - s, cy + o + s); g.lineTo(cx - o, cy + o); g.moveTo(cx + o + s, cy + o + s); g.lineTo(cx + o, cy + o);
      g.stroke();
    }
    if (this.hurtFlash > 0) {
      this.hurtFlash -= dt;
      const grd = g.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.3, this.W / 2, this.H / 2, this.H * 0.8);
      grd.addColorStop(0, 'rgba(160,0,0,0)'); grd.addColorStop(1, `rgba(160,0,0,${clamp(this.hurtFlash, 0, 0.5)})`);
      g.fillStyle = grd; g.fillRect(0, 0, this.W, this.H);
    }
    if (me && me.alive && ((me.bo ?? 0) > 0.05 || (me.ro ?? 0) > 0.05)) {
      const b = clamp(me.bo, 0, 1.2), r = clamp(me.ro, 0, 1.2);
      const R = Math.max(this.W, this.H);
      if (b > 0.05) {
        const grd = g.createRadialGradient(this.W / 2, this.H / 2, R * (0.62 - 0.5 * Math.min(b, 1)), this.W / 2, this.H / 2, R * 0.75);
        grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, `rgba(0,0,0,${clamp(b, 0, 1)})`);
        g.fillStyle = grd; g.fillRect(0, 0, this.W, this.H);
        if (b > 1) { g.fillStyle = `rgba(0,0,0,${clamp((b - 1) * 4, 0, 0.92)})`; g.fillRect(0, 0, this.W, this.H); }
      }
      if (r > 0.05) { g.fillStyle = `rgba(150,0,0,${clamp(r * 0.6, 0, 0.7)})`; g.fillRect(0, 0, this.W, this.H); }
    }
    if (game.showScores) this.scoreboard(game);
  }

  // ------------------------------------------------------------------ Marker über Flugzeugen
  markers(game, cam, me, spectate = false) {
    const g = this.g;
    g.font = '600 11px "Segoe UI", Roboto, sans-serif';
    g.textAlign = 'center';
    const jet = me.era === 'jet';
    const maxEnemy = jet ? 9000 : 4500;
    for (const e of game.aliveList) {
      if (e === me || e.dying) continue;
      const enemy = e.team !== me.team || game.ffa;
      const d = e.pos.distanceTo(cam.position);
      if (!enemy && d > 3000) continue;
      if (d > maxEnemy) continue;
      const p = this.proj(e.pos, cam);
      const col = enemy ? TEAM_COL[e.team] : TEAM_COL[e.team];
      if (p.on) {
        const sz = clamp(2400 / Math.max(d, 1), 7, 26);
        g.strokeStyle = col; g.lineWidth = 1.6; g.globalAlpha = enemy ? 0.95 : 0.7;
        if (enemy) {
          g.beginPath();
          const c = sz * 0.45;
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            g.moveTo(p.x + sx * sz, p.y + sy * (sz - c)); g.lineTo(p.x + sx * sz, p.y + sy * sz); g.lineTo(p.x + sx * (sz - c), p.y + sy * sz);
          }
          g.stroke();
        } else {
          g.beginPath(); g.moveTo(p.x, p.y - sz - 6); g.lineTo(p.x - 5, p.y - sz - 13); g.lineTo(p.x + 5, p.y - sz - 13); g.closePath(); g.stroke();
        }
        g.fillStyle = col;
        const dtxt = d > 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m';
        if (d < (enemy ? 3000 : 1500)) g.fillText(e.name, p.x, p.y - sz - (enemy ? 5 : 16));
        g.fillText(dtxt, p.x, p.y + sz + 13);
        // Lebensbalken bei Nähe
        if (enemy && d < 1200) {
          const w = 30, f = clamp(e.hp / e.maxHp, 0, 1);
          g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(p.x - w / 2, p.y + sz + 17, w, 3);
          g.fillStyle = col; g.fillRect(p.x - w / 2, p.y + sz + 17, w * f, 3);
        }
        g.globalAlpha = 1;
      } else if (enemy && d < (jet ? 6000 : 3000) && !spectate) {
        // Randpfeil
        _v.copy(e.pos).applyMatrix4(cam.matrixWorldInverse);
        let ax = _v.x, ay = -_v.y;
        const l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l;
        const cx = this.W / 2, cy = this.H / 2;
        const rx = this.W / 2 - 40, ry = this.H / 2 - 40;
        const k = Math.min(rx / Math.abs(ax || 1e-6), ry / Math.abs(ay || 1e-6));
        const x = cx + ax * k, y = cy + ay * k;
        const a = Math.atan2(ay, ax);
        g.save(); g.translate(x, y); g.rotate(a);
        g.fillStyle = col; g.globalAlpha = 0.85;
        g.beginPath(); g.moveTo(12, 0); g.lineTo(-6, -7); g.lineTo(-6, 7); g.closePath(); g.fill();
        g.restore(); g.globalAlpha = 1;
      }
    }
  }

  // ------------------------------------------------------------------ WW2
  ww2Hud(game, cam, me) {
    const g = this.g;
    const conv = 320;
    _f.set(0, 0, -conv).applyQuaternion(me.quat).add(me.pos);
    const p = this.proj(_f, cam);
    if (p.front) {
      // Reflexvisier
      g.save();
      g.shadowColor = 'rgba(255,120,30,0.8)'; g.shadowBlur = 6;
      g.strokeStyle = 'rgba(255,150,60,0.92)'; g.lineWidth = 1.6;
      const R = 34;
      g.beginPath(); g.arc(p.x, p.y, R, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(p.x, p.y, R * 0.42, 0, Math.PI * 2); g.globalAlpha = 0.5; g.stroke(); g.globalAlpha = 1;
      g.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(p.x + dx * (R + 3), p.y + dy * (R + 3)); g.lineTo(p.x + dx * (R + 14), p.y + dy * (R + 14)); }
      g.stroke();
      g.fillStyle = 'rgba(255,170,80,1)'; g.beginPath(); g.arc(p.x, p.y, 2, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    // Vorhalte-Hilfe
    if (game.settings.lead) this.leadMarker(game, cam, me, GUNS[me.gunKinds[0]], 'rgba(255,190,90,0.9)', 1200);
    this.instruments(game, me);
    this.minimap(game, me);
  }

  leadMarker(game, cam, me, gun, color, maxD) {
    const g = this.g;
    _f.set(0, 0, -1).applyQuaternion(me.quat);
    let best = null, ba = 0.5;
    for (const e of game.aliveList) {
      if (e === me || e.dying || (e.team === me.team && !game.ffa)) continue;
      _v.copy(e.pos).sub(me.pos);
      const d = _v.length();
      if (d > maxD) continue;
      const a = Math.acos(clamp(_f.dot(_v.divideScalar(d)), -1, 1));
      if (a < ba) { ba = a; best = e; }
    }
    if (!best) return null;
    const d = best.pos.distanceTo(me.pos);
    const tof = Math.min(ballisticTof(gun, d, me.speed * 0.9), 3);
    _w.copy(best.pos).addScaledVector(best.vel, tof).addScaledVector(me.vel, -tof * 0.05);
    _w.y += 0.5 * 9.81 * tof * tof;
    const p = this.proj(_w, cam);
    if (p.front) {
      g.strokeStyle = color; g.lineWidth = 1.5;
      g.beginPath(); g.arc(p.x, p.y, 6, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(p.x - 10, p.y); g.lineTo(p.x - 6, p.y); g.moveTo(p.x + 6, p.y); g.lineTo(p.x + 10, p.y); g.stroke();
      const q = this.proj(best.pos, cam);
      if (q.front) { g.setLineDash([3, 4]); g.globalAlpha = 0.5; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(p.x, p.y); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
    }
    return best;
  }

  gauge(x, y, r, label, val, max, unit, ticks, needles) {
    const g = this.g;
    g.save();
    g.translate(x, y);
    const grd = g.createRadialGradient(0, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
    grd.addColorStop(0, '#2a2723'); grd.addColorStop(1, '#0d0c0b');
    g.fillStyle = grd; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    g.lineWidth = 3; g.strokeStyle = '#8c7a55'; g.stroke();
    g.strokeStyle = '#e9e0c8'; g.fillStyle = '#e9e0c8';
    g.font = `600 ${Math.round(r * 0.2)}px "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const a0 = -Math.PI * 0.75, a1 = Math.PI * 0.75;
    for (let i = 0; i <= ticks; i++) {
      const a = a0 + (a1 - a0) * (i / ticks) - Math.PI / 2;
      const major = true;
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82); g.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95); g.stroke();
      if (major) g.fillText(String(Math.round((max / ticks) * i / (max >= 1000 ? 100 : 1))), Math.cos(a) * r * 0.64, Math.sin(a) * r * 0.64);
    }
    g.font = `600 ${Math.round(r * 0.16)}px "Segoe UI", sans-serif`;
    g.fillStyle = '#b8ad90';
    g.fillText(label, 0, r * 0.34);
    g.fillText(unit, 0, r * 0.52);
    for (const [v, len, w, col] of needles ?? [[val / max, 0.78, 2.5, '#f2ead6']]) {
      const a = a0 + (a1 - a0) * clamp(v, 0, 1) - Math.PI / 2;
      g.strokeStyle = col; g.lineWidth = w;
      g.beginPath(); g.moveTo(-Math.cos(a) * r * 0.12, -Math.sin(a) * r * 0.12); g.lineTo(Math.cos(a) * r * len, Math.sin(a) * r * len); g.stroke();
    }
    g.fillStyle = '#6b5c3e'; g.beginPath(); g.arc(0, 0, r * 0.08, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  instruments(game, me) {
    const g = this.g;
    const r = clamp(this.H * 0.075, 42, 64);
    const x0 = 22 + r, y0 = this.H - 22 - r;
    g.fillStyle = 'rgba(20,18,15,0.55)';
    const pw = r * 6.6 + 222, ph = r * 2 + 30;
    roundRect(g, 10, y0 - r - 14, pw, ph + 36, 12); g.fill();
    const kmh = me.speed * 3.6;
    this.gauge(x0, y0, r, 'FAHRT', kmh, 800, 'km/h', 8);
    const alt = me.pos.y;
    this.gauge(x0 + r * 2.3, y0, r, 'HÖHE', alt, 1000, '×100 m', 10, [[(alt % 1000) / 1000, 0.8, 2.2, '#f2ead6'], [(alt % 10000) / 10000, 0.5, 4, '#d8c9a0']]);
    // Drossel + Zustand
    const x2 = x0 + r * 4.6;
    this.gauge(x2, y0, r, 'LEISTUNG', me.ctl.throttle * 100, 100, '%', 10);
    // Text
    g.font = '600 12px "Segoe UI", sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    const tx = 22, ty = y0 + r + 18;
    let s = '';
    for (const k of me.gunKinds) s += `${GUNS[k].name}: ${me.ammo[k]}   `;
    g.fillStyle = '#e9e0c8'; g.fillText(s, tx, ty);
    // Zustand
    const hp = clamp(me.hp / me.maxHp, 0, 1);
    const bx = x2 + r + 18, by = y0 - r + 4;
    this.damageDiagram(me, bx + 158, by + 34);
    g.fillStyle = '#b8ad90'; g.fillText('ZUSTAND', bx, by);
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(bx, by + 6, 14, r * 1.7);
    g.fillStyle = hp > 0.5 ? '#9bc46b' : hp > 0.25 ? '#e2b13c' : '#e0553a';
    g.fillRect(bx, by + 6 + r * 1.7 * (1 - hp), 14, r * 1.7 * hp);
    // Kompass
    _f.set(0, 0, -1).applyQuaternion(me.quat);
    const hdg = (Math.atan2(_f.x, -_f.z) / DEG + 360) % 360;
    g.fillStyle = '#e9e0c8'; g.font = '700 14px "Segoe UI", sans-serif';
    g.fillText(`KURS ${String(Math.round(hdg)).padStart(3, '0')}°`, bx + 26, by + 14);
    g.font = '600 12px "Segoe UI", sans-serif'; g.fillStyle = '#b8ad90';
    g.fillText(`Steigen ${me.vel.y >= 0 ? '+' : ''}${me.vel.y.toFixed(0)} m/s`, bx + 26, by + 34);
    g.fillText(`G ${me.gload?.toFixed(1) ?? '1.0'}`, bx + 26, by + 52);
    if (me.reloading) { g.fillStyle = '#e2b13c'; g.fillText('NACHLADEN …', bx + 26, by + 70); }
  }

  // kleine Draufsicht: Baugruppen grün/gelb/rot
  damageDiagram(me, x, y) {
    const g = this.g, c = me.comp;
    if (!c) return;
    const col = (v) => (v > 0.66 ? '#8fcf6a' : v > 0.33 ? '#e2b13c' : v > 0 ? '#e0553a' : '#5a1f1a');
    g.save(); g.translate(x, y);
    g.fillStyle = col(c.wingL); g.fillRect(-34, -4, 28, 9);
    g.fillStyle = col(c.wingR); g.fillRect(6, -4, 28, 9);
    g.fillStyle = col(Math.min(c.engine, 1)); g.fillRect(-5, -26, 10, 16);
    g.fillStyle = col(me.hp / me.maxHp); g.fillRect(-5, -10, 10, 26);
    g.fillStyle = col(c.tail); g.fillRect(-14, 18, 28, 6);
    g.restore();
  }

  minimap(game, me) {
    const g = this.g;
    const R = clamp(this.H * 0.13, 70, 110);
    const cx = this.W - R - 20, cy = this.H - R - 20;
    const ext = game.boundary * 1.15;
    g.save();
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#1a2026'; g.fillRect(cx - R, cy - R, R * 2, R * 2);
    if (this.mapImg) {
      _f.set(0, 0, -1).applyQuaternion(me.quat);
      const hdg = Math.atan2(_f.x, -_f.z);
      const scale = (R / 4000) ; // 4 km Radius
      g.translate(cx, cy); g.rotate(-hdg);
      const imgExt = this.mapExtent;
      const s = (imgExt * 2) * scale;
      g.globalAlpha = 0.9;
      g.drawImage(this.mapImg, (-imgExt - me.pos.x) * scale, (-imgExt - me.pos.z) * scale, s, s);
      g.globalAlpha = 1;
      // Grenze
      g.strokeStyle = 'rgba(255,80,60,0.6)'; g.lineWidth = 1.5;
      g.strokeRect((-game.boundary - me.pos.x) * scale, (-game.boundary - me.pos.z) * scale, game.boundary * 2 * scale, game.boundary * 2 * scale);
      for (const e of game.aliveList) {
        if (e === me || e.dying) continue;
        const dx = (e.pos.x - me.pos.x) * scale, dz = (e.pos.z - me.pos.z) * scale;
        g.fillStyle = TEAM_COL[e.team];
        _v.set(0, 0, -1).applyQuaternion(e.quat);
        const a = Math.atan2(_v.x, -_v.z);
        g.save(); g.translate(dx, dz); g.rotate(a);
        g.beginPath(); g.moveTo(0, -5); g.lineTo(3.5, 4); g.lineTo(-3.5, 4); g.closePath(); g.fill();
        g.restore();
      }
    }
    g.restore();
    g.strokeStyle = '#8c7a55'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx, cy - 7); g.lineTo(cx + 5, cy + 5); g.lineTo(cx, cy + 2); g.lineTo(cx - 5, cy + 5); g.closePath(); g.fill();
    g.fillStyle = '#e9e0c8'; g.font = '700 11px sans-serif'; g.textAlign = 'center'; g.fillText('4 km', cx, cy + R - 8);
  }

  // ------------------------------------------------------------------ Modernes HUD
  jetHud(game, cam, me) {
    const g = this.g;
    const G = '#7dff9a';
    g.save();
    g.strokeStyle = G; g.fillStyle = G; g.lineWidth = 1.6;
    g.shadowColor = 'rgba(80,255,130,0.7)'; g.shadowBlur = 4;
    g.font = '600 13px "Consolas", "Courier New", monospace'; g.textBaseline = 'middle';
    const cx = this.W / 2;
    _f.set(0, 0, -1).applyQuaternion(me.quat);
    _u.set(0, 1, 0).applyQuaternion(me.quat);
    // Bezugspunkte
    const nose = this.proj(_w.copy(me.pos).addScaledVector(_f, 2000), cam);
    const fpm = me.speed > 5 ? this.proj(_w.copy(me.pos).addScaledVector(me.vel, 2000 / me.speed), cam) : nose;
    // Pitch-Leiter über projizierte Richtungen
    const hd = new THREE.Vector3(_f.x, 0, _f.z);
    if (hd.lengthSq() < 1e-6) hd.set(_u.x, 0, _u.z).multiplyScalar(-Math.sign(_f.y));
    hd.normalize();
    const side = new THREE.Vector3(-hd.z, 0, hd.x);
    const pitch = Math.asin(clamp(_f.y, -1, 1)) / DEG;
    g.save();
    g.beginPath(); g.rect(cx - this.W * 0.22, this.H * 0.16, this.W * 0.44, this.H * 0.62); g.clip();
    for (let a = Math.ceil((pitch - 30) / 5) * 5; a <= pitch + 30; a += 5) {
      if (a < -90 || a > 90) continue;
      const ar = a * DEG;
      const dir = hd.clone().multiplyScalar(Math.cos(ar)).add(new THREE.Vector3(0, Math.sin(ar), 0));
      const base = cam.position.clone().addScaledVector(dir, 1000);
      const w = a === 0 ? 110 : 60;
      const P = this.proj(base, cam);
      if (!P.front) continue;
      const L = this.proj(base.clone().addScaledVector(side, -w), cam);
      const R = this.proj(base.clone().addScaledVector(side, w), cam);
      if (!L.front || !R.front) continue;
      const gap = a === 0 ? 0.08 : 0.32;
      const lx = L.x + (P.x - L.x) * (1 - gap), ly = L.y + (P.y - L.y) * (1 - gap);
      const rx = R.x + (P.x - R.x) * (1 - gap), ry = R.y + (P.y - R.y) * (1 - gap);
      if (a < 0) g.setLineDash([7, 5]); else g.setLineDash([]);
      g.beginPath(); g.moveTo(L.x, L.y); g.lineTo(lx, ly); g.moveTo(R.x, R.y); g.lineTo(rx, ry); g.stroke();
      if (a !== 0) {
        // Endhaken
        const nx = (P.y - L.y), ny = -(P.x - L.x); const nl = Math.hypot(nx, ny) || 1;
        const hk = (a > 0 ? 8 : -8);
        g.beginPath(); g.moveTo(L.x, L.y); g.lineTo(L.x + (nx / nl) * hk, L.y + (ny / nl) * hk);
        g.moveTo(R.x, R.y); g.lineTo(R.x + (nx / nl) * hk, R.y + (ny / nl) * hk); g.stroke();
        g.setLineDash([]);
        g.textAlign = 'right'; g.fillText(String(Math.abs(a)), L.x - 6, L.y);
        g.textAlign = 'left'; g.fillText(String(Math.abs(a)), R.x + 6, R.y);
      }
    }
    g.setLineDash([]);
    g.restore();
    // Nasen-Symbol (W)
    if (nose.front) {
      g.beginPath();
      g.moveTo(nose.x - 22, nose.y); g.lineTo(nose.x - 11, nose.y); g.lineTo(nose.x - 6, nose.y + 7); g.lineTo(nose.x, nose.y);
      g.lineTo(nose.x + 6, nose.y + 7); g.lineTo(nose.x + 11, nose.y); g.lineTo(nose.x + 22, nose.y);
      g.stroke();
    }
    // Flugbahnmarker
    if (fpm.front) {
      g.beginPath(); g.arc(fpm.x, fpm.y, 7, 0, Math.PI * 2);
      g.moveTo(fpm.x - 7, fpm.y); g.lineTo(fpm.x - 18, fpm.y); g.moveTo(fpm.x + 7, fpm.y); g.lineTo(fpm.x + 18, fpm.y);
      g.moveTo(fpm.x, fpm.y - 7); g.lineTo(fpm.x, fpm.y - 14); g.stroke();
    }
    // Kurs-Band
    const hdg = (Math.atan2(_f.x, -_f.z) / DEG + 360) % 360;
    const hy = this.H * 0.1, hw = 260, pxPerDeg = 6;
    g.textAlign = 'center';
    g.beginPath();
    for (let d = Math.floor((hdg - 22) / 5) * 5; d <= hdg + 22; d += 5) {
      const x = cx + (d - hdg) * pxPerDeg;
      if (Math.abs(x - cx) > hw / 2) continue;
      const big = ((d % 10) + 10) % 10 === 0;
      g.moveTo(x, hy); g.lineTo(x, hy + (big ? 10 : 5));
      if (big) g.fillText(String(((d % 360) + 360) % 360 / 10).padStart(2, '0'), x, hy - 10);
    }
    g.stroke();
    g.beginPath(); g.moveTo(cx, hy + 14); g.lineTo(cx - 6, hy + 22); g.lineTo(cx + 6, hy + 22); g.closePath(); g.stroke();
    // Fahrt- und Höhenband
    this.tape(cx - this.W * 0.2, this.H / 2, me.speed * 3.6, 50, 'L', 'KM/H');
    this.tape(cx + this.W * 0.2, this.H / 2, me.pos.y, 200, 'R', 'M');
    // Daten unten links
    const lx = cx - this.W * 0.2 - 40, ly = this.H / 2 + 150;
    g.textAlign = 'left';
    const mach = me.speed / 340;
    g.fillText(`M ${mach.toFixed(2)}`, lx, ly);
    g.fillText(`G ${(me.gload ?? 1).toFixed(1)}`, lx, ly + 18);
    g.fillText(`THR ${Math.round(Math.min(me.ctl.throttle, 1) * 100)}%${me.ctl.throttle > 1.001 ? ' AB' : ''}`, lx, ly + 36);
    g.fillText(`VS ${me.vel.y >= 0 ? '+' : ''}${Math.round(me.vel.y)}`, lx, ly + 54);
    g.fillText(`α ${((me.aoa ?? 0) / DEG).toFixed(1)}°`, lx, ly + 72);
    if (me.airbrake) g.fillText('BRAKE', lx, ly + 90);
    // Waffen unten rechts
    const rx = cx + this.W * 0.2 - 40, ry = this.H / 2 + 150;
    const sel = game.selWeapon;
    const items = [['GUN', me.ammo[me.gunKinds[0]], 'gun'], ['IR', me.countMissiles('ir'), 'ir'], ['RDR', me.countMissiles('rdr'), 'rdr']];
    items.forEach(([n, c, k], i) => {
      const y = ry + i * 18;
      const txt = `${n} ${c}`;
      if (k === sel) { g.strokeRect(rx - 4, y - 9, g.measureText(txt).width + 8, 18); }
      g.fillText(txt, rx, y);
    });
    g.fillText(`FLR ${me.flares}`, rx, ry + 58);
    // Aufschaltung / Zielsymbolik
    const lk = game.lock;
    if (sel !== 'gun') {
      const spec = MISSILES[sel];
      // Suchkopf-Kreis
      if (nose.front) {
        const rad = Math.tan(spec.cone * DEG) / Math.tan((cam.fov / 2) * DEG) * (this.H / 2);
        g.globalAlpha = 0.6; g.setLineDash([4, 6]);
        g.beginPath(); g.arc(nose.x, nose.y, rad, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]); g.globalAlpha = 1;
      }
    }
    if (lk && lk.target) {
      const t = lk.target;
      const P = this.proj(t.pos, cam);
      const d = t.pos.distanceTo(me.pos);
      if (P.front) {
        g.strokeRect(P.x - 16, P.y - 16, 32, 32);
        if (lk.locked) {
          g.beginPath(); g.moveTo(P.x, P.y - 24); g.lineTo(P.x + 24, P.y); g.lineTo(P.x, P.y + 24); g.lineTo(P.x - 24, P.y); g.closePath(); g.stroke();
          g.textAlign = 'center';
          if (Math.floor(this.time * 4) % 2) g.fillText('LOCK', P.x, P.y - 34);
        } else if (lk.progress > 0) {
          g.beginPath(); g.arc(P.x, P.y, 24, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * lk.progress); g.stroke();
        }
        g.textAlign = 'center';
        g.fillText(`${(d / 1000).toFixed(1)}`, P.x, P.y + 30);
      }
      g.textAlign = 'left';
      const clos = -_v.copy(t.pos).sub(me.pos).normalize().dot(_w.copy(t.vel).sub(me.vel));
      g.fillText(`R ${(d / 1000).toFixed(2)} KM`, rx, ry - 40);
      g.fillText(`Vc ${Math.round(clos * 3.6)}`, rx, ry - 22);
    }
    // Kanonen-Vorhalt
    if (sel === 'gun' || (lk && lk.target && lk.target.pos.distanceTo(me.pos) < 1300)) {
      this.leadMarker(game, cam, me, GUNS[me.gunKinds[0]], G, 1800);
    }
    g.restore();
    this.radar(game, me);
  }

  tape(x, y, val, step, side, unit) {
    const g = this.g;
    const h = 220, pxPer = 26 / step;
    g.save();
    g.beginPath(); g.rect(x - 50, y - h / 2, 100, h); g.clip();
    g.textAlign = side === 'L' ? 'right' : 'left';
    g.beginPath();
    for (let v = Math.floor((val - (h / 2) / pxPer) / step) * step; v <= val + (h / 2) / pxPer; v += step) {
      const yy = y - (v - val) * pxPer;
      const dir = side === 'L' ? -1 : 1;
      const major = Math.round(v / step) % 2 === 0;
      g.moveTo(x, yy); g.lineTo(x + dir * (major ? 12 : 6), yy);
      if (major && v >= 0) g.fillText(String(Math.round(v)), x + dir * 16, yy);
    }
    g.stroke();
    g.restore();
    const bw = 64, bx = side === 'L' ? x - bw - 4 : x + 4;
    g.clearRect(bx, y - 11, bw, 22);
    g.fillStyle = 'rgba(0,20,0,0.35)'; g.fillRect(bx, y - 11, bw, 22);
    g.fillStyle = '#7dff9a';
    g.strokeRect(bx, y - 11, bw, 22);
    g.textAlign = 'center';
    g.fillText(String(Math.round(val)), bx + bw / 2, y);
    g.font = '600 11px "Consolas", monospace';
    g.fillText(unit, bx + bw / 2, y - 120);
    g.font = '600 13px "Consolas", "Courier New", monospace';
  }

  radar(game, me) {
    const g = this.g;
    const R = clamp(this.H * 0.12, 70, 105);
    const cx = this.W - R - 22, cy = this.H - R - 22;
    const range = 12000;
    g.save();
    g.fillStyle = 'rgba(5,18,10,0.72)'; g.beginPath(); g.arc(cx, cy, R + 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(125,255,154,0.35)'; g.lineWidth = 1;
    for (const k of [0.33, 0.66, 1]) { g.beginPath(); g.arc(cx, cy, R * k, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
    // Sweep
    const sw = (this.time * 1.6) % (Math.PI * 2);
    const grd = g.createConicGradient ? g.createConicGradient(sw - Math.PI / 2 - 0.6, cx, cy) : null;
    if (grd) {
      grd.addColorStop(0, 'rgba(125,255,154,0)'); grd.addColorStop(0.1, 'rgba(125,255,154,0.25)'); grd.addColorStop(0.101, 'rgba(125,255,154,0)');
      g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
    }
    _f.set(0, 0, -1).applyQuaternion(me.quat);
    const hdg = Math.atan2(_f.x, -_f.z);
    const ch = Math.cos(-hdg), sh = Math.sin(-hdg);
    const plot = (p) => {
      const dx = p.x - me.pos.x, dz = p.z - me.pos.z;
      const rx = dx * ch - dz * sh, rz = dx * sh + dz * ch;
      const k = R / range;
      return [cx + rx * k, cy + rz * k, Math.hypot(rx, rz) < range];
    };
    for (const e of game.aliveList) {
      if (e === me || e.dying) continue;
      const [x, y, inR] = plot(e.pos);
      if (!inR) continue;
      const enemy = e.team !== me.team || game.ffa;
      g.fillStyle = enemy ? '#ff6a5a' : '#6ac8ff';
      if (enemy) g.fillRect(x - 3.5, y - 3.5, 7, 7); else { g.beginPath(); g.arc(x, y, 3.5, 0, Math.PI * 2); g.fill(); }
      const dh = e.pos.y - me.pos.y;
      g.font = '600 9px monospace'; g.textAlign = 'left';
      g.fillText(dh > 300 ? '▲' : dh < -300 ? '▼' : '', x + 5, y);
      if (game.lock?.target === e) { g.strokeStyle = '#fff'; g.strokeRect(x - 6, y - 6, 12, 12); }
    }
    for (const m of game.weapons.missiles) {
      const [x, y, inR] = plot(m.pos);
      if (!inR) continue;
      g.fillStyle = m.target === me.id ? '#ffffff' : '#c8c8c8';
      g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#7dff9a';
    g.beginPath(); g.moveTo(cx, cy - 6); g.lineTo(cx + 4, cy + 4); g.lineTo(cx - 4, cy + 4); g.closePath(); g.fill();
    g.font = '600 10px monospace'; g.textAlign = 'center'; g.fillText('12 KM', cx, cy + R + 1 - 10);
    // Grenzen
    g.restore();
  }

  warnings(game, me) {
    const g = this.g;
    const blink = Math.floor(this.time * 3) % 2 === 0;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let y = this.H * 0.3;
    const warn = (txt, col) => {
      if (!blink) { y += 30; return; }
      g.font = '800 22px "Segoe UI", sans-serif';
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillText(txt, this.W / 2 + 1, y + 1);
      g.fillStyle = col; g.fillText(txt, this.W / 2, y); y += 30;
    };
    if (game.missileWarn) {
      warn(me.era === 'jet' ? 'MISSILE – RAKETE!' : 'RAKETE!', '#ff4a3a');
      // Richtung
      const m = game.missileWarn;
      _v.copy(m.pos).sub(me.pos);
      const P = this.proj(m.pos, this.cam);
      if (!P.on) {
        _v.applyMatrix4(new THREE.Matrix4().extractRotation(this.cam.matrixWorldInverse));
        const a = Math.atan2(-_v.y, _v.x);
        g.save(); g.translate(this.W / 2, this.H / 2); g.rotate(a);
        g.fillStyle = '#ff4a3a'; g.beginPath(); g.moveTo(120, 0); g.lineTo(100, -12); g.lineTo(100, 12); g.closePath(); g.fill();
        g.restore();
      }
    }
    if (game.terrainWarn) warn('HOCHZIEHEN!', '#ffb03a');
    if (me.stalled && !me.dying) warn('STRÖMUNGSABRISS', '#ffb03a');
    if (game.outOfBounds > 0) warn(`ZURÜCK INS EINSATZGEBIET  ${Math.ceil(game.outOfBounds)}`, '#ff6a4a');
  }

  // ------------------------------------------------------------------ Top-Leiste, Killfeed, Meldungen
  topBar(game) {
    const g = this.g;
    const cx = this.W / 2;
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(10,14,20,0.55)';
    roundRect(g, cx - 150, 8, 300, 34, 8); g.fill();
    g.font = '800 18px "Segoe UI", sans-serif';
    g.textAlign = 'right'; g.fillStyle = TEAM_COL.blue; g.fillText(`BLAU ${game.score.blue}`, cx - 30, 25);
    g.textAlign = 'left'; g.fillStyle = TEAM_COL.red; g.fillText(`${game.score.red} ROT`, cx + 30, 25);
    g.textAlign = 'center'; g.fillStyle = '#e8edf2'; g.font = '700 13px "Segoe UI", sans-serif';
    g.fillText(fmtTime(game.timeLeft), cx, 25);
    g.font = '600 11px "Segoe UI", sans-serif'; g.fillStyle = 'rgba(230,236,242,0.7)';
    g.fillText(`Ziel: ${game.settings.scoreLimit} Abschüsse`, cx, 52);
    if (game.roomCode) {
      g.textAlign = 'left'; g.fillStyle = 'rgba(230,236,242,0.75)';
      g.fillText(`Raum ${game.roomCode} · ${game.humanCount()} Spieler`, 14, 20);
    }
  }

  killFeed(game, dt) {
    const g = this.g;
    g.textAlign = 'right'; g.textBaseline = 'middle'; g.font = '600 13px "Segoe UI", sans-serif';
    let y = 22;
    for (let i = game.feed.length - 1; i >= 0; i--) {
      const f = game.feed[i];
      f.t -= dt;
      if (f.t <= 0) { game.feed.splice(i, 1); continue; }
    }
    for (const f of game.feed.slice(-6)) {
      g.globalAlpha = clamp(f.t, 0, 1);
      const x = this.W - 16;
      const parts = f.parts;
      let w = 0;
      for (const p of parts) w += g.measureText(p[0]).width + 6;
      g.fillStyle = 'rgba(10,14,20,0.55)'; roundRect(g, x - w - 8, y - 11, w + 14, 22, 5); g.fill();
      let xx = x;
      for (let i = parts.length - 1; i >= 0; i--) { g.fillStyle = parts[i][1]; g.fillText(parts[i][0], xx, y); xx -= g.measureText(parts[i][0]).width + 6; }
      y += 26;
    }
    g.globalAlpha = 1;
  }

  messages(game) {
    const g = this.g;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (game.bigMsg && game.bigMsg.t > 0) {
      g.globalAlpha = clamp(game.bigMsg.t, 0, 1);
      g.font = '800 30px "Segoe UI", sans-serif';
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillText(game.bigMsg.text, this.W / 2 + 2, this.H * 0.22 + 2);
      g.fillStyle = game.bigMsg.color ?? '#fff'; g.fillText(game.bigMsg.text, this.W / 2, this.H * 0.22);
      if (game.bigMsg.sub) { g.font = '600 16px "Segoe UI", sans-serif'; g.fillStyle = '#dde4ea'; g.fillText(game.bigMsg.sub, this.W / 2, this.H * 0.22 + 30); }
      g.globalAlpha = 1;
    }
  }

  scoreboard(game) {
    const g = this.g;
    const w = Math.min(720, this.W - 40), h = 360;
    const x = (this.W - w) / 2, y = (this.H - h) / 2;
    g.fillStyle = 'rgba(8,12,18,0.86)'; roundRect(g, x, y, w, h, 12); g.fill();
    g.textBaseline = 'middle';
    for (const [i, team] of ['blue', 'red'].entries()) {
      const tx = x + 20 + i * (w / 2);
      g.font = '800 18px "Segoe UI", sans-serif'; g.fillStyle = TEAM_COL[team]; g.textAlign = 'left';
      g.fillText(`${TEAM_NAME[team]}  ${game.score[team]}`, tx, y + 28);
      g.font = '600 12px "Segoe UI", sans-serif'; g.fillStyle = '#9aa7b4';
      g.fillText('Pilot', tx, y + 56); g.textAlign = 'right'; g.fillText('Abschüsse', tx + w / 2 - 100, y + 56); g.fillText('Tode', tx + w / 2 - 44, y + 56);
      const list = [...game.entities.values()].filter((e) => e.team === team).sort((a, b) => b.kills - a.kills);
      list.forEach((e, k) => {
        const yy = y + 80 + k * 22;
        g.textAlign = 'left'; g.fillStyle = e === game.me ? '#ffe28a' : '#e6ecf2';
        g.fillText(`${e.name}${e.isBot ? ' (KI)' : ''}`, tx, yy);
        g.textAlign = 'right'; g.fillText(String(e.kills), tx + w / 2 - 100, yy); g.fillText(String(e.deaths), tx + w / 2 - 44, yy);
      });
    }
  }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
