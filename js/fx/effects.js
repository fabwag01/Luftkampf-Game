// Effekte: Explosionen, Treffer, Rauchfahnen, Mündungsfeuer, Wrackteile, Spritzer
import * as THREE from 'three';
import { ParticleSystem, smokeAtlas, fireTex } from './billboards.js';
import { rand } from '../util.js';

export class Effects {
  constructor(scene, fog) {
    this.scene = scene;
    this.smoke = new ParticleSystem(scene, { max: 5000, texture: smokeAtlas(), atlas: 4, fog });
    this.fire = new ParticleSystem(scene, { max: 3000, texture: fireTex(), atlas: 1, additive: true, fog });
    this.debris = [];
    this.debrisGeo = [new THREE.BoxGeometry(0.8, 0.12, 0.5), new THREE.BoxGeometry(0.3, 0.3, 1.2), new THREE.TetrahedronGeometry(0.5)];
    this.debrisMat = new THREE.MeshStandardMaterial({ color: 0x3a3a38, roughness: 0.8, metalness: 0.4 });
    this.flashes = [];
    this.camPos = new THREE.Vector3();
  }

  near(p, d = 3000) { return this.camPos.distanceToSquared(p) < d * d; }

  explosion(p, scale = 1, vel = null) {
    const vx = vel ? vel.x * 0.3 : 0, vy = vel ? vel.y * 0.3 : 0, vz = vel ? vel.z * 0.3 : 0;
    const s = scale;
    // Blitz
    this.fire.spawn({ x: p.x, y: p.y, z: p.z, life: 0.22, s0: 12 * s, s1: 26 * s, c0: [1, 0.85, 0.6, 0.55], c1: [1, 0.5, 0.2, 0] });
    for (let i = 0; i < 20; i++) {
      const d = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(8, 30) * s);
      this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: d.x + vx, vy: d.y + vy, vz: d.z + vz, life: rand(0.5, 1.2), s0: rand(3, 6) * s, s1: rand(8, 14) * s, c0: [1, 0.62, 0.25, 0.42], c1: [0.7, 0.18, 0.04, 0], drag: 2.5 });
    }
    for (let i = 0; i < 22; i++) {
      const d = new THREE.Vector3(rand(-1, 1), rand(-0.6, 1), rand(-1, 1)).normalize().multiplyScalar(rand(5, 20) * s);
      this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: d.x + vx, vy: d.y + vy, vz: d.z + vz, life: rand(3, 6), s0: rand(6, 10) * s, s1: rand(22, 38) * s, c0: [0.12, 0.11, 0.1, 0.85], c1: [0.35, 0.34, 0.33, 0], drag: 1.2, grav: 1.5 });
    }
    for (let i = 0; i < 24; i++) {
      const d = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(rand(40, 120) * s);
      this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: d.x + vx, vy: d.y + vy, vz: d.z + vz, life: rand(0.4, 1.0), s0: 0.8 * s, s1: 0.2, c0: [1, 0.8, 0.4, 1], c1: [1, 0.4, 0.1, 0], drag: 1.5, grav: -9 });
    }
    // Wrackteile
    if (this.near(p, 2500)) {
      for (let i = 0; i < Math.round(6 * s); i++) {
        const m = new THREE.Mesh(this.debrisGeo[i % 3], this.debrisMat);
        m.position.copy(p);
        m.castShadow = false;
        this.scene.add(m);
        this.debris.push({
          m, v: new THREE.Vector3(rand(-1, 1), rand(-0.3, 1), rand(-1, 1)).multiplyScalar(rand(15, 45)).add(new THREE.Vector3(vx, vy, vz)),
          w: new THREE.Vector3(rand(-8, 8), rand(-8, 8), rand(-8, 8)), life: rand(3, 6), smoke: i < 3,
        });
      }
    }
  }

  groundBoom(p, water) {
    if (water) {
      for (let i = 0; i < 40; i++) {
        this.smoke.spawn({ x: p.x + rand(-4, 4), y: p.y, z: p.z + rand(-4, 4), vx: rand(-12, 12), vy: rand(25, 70), vz: rand(-12, 12), life: rand(1.5, 3), s0: 5, s1: 22, c0: [0.95, 0.97, 1, 0.8], c1: [0.9, 0.93, 0.97, 0], drag: 0.6, grav: -18 });
      }
    }
    this.explosion(p, water ? 1.2 : 1.6);
    for (let i = 0; i < 14; i++) {
      this.smoke.spawn({ x: p.x + rand(-6, 6), y: p.y + 4, z: p.z + rand(-6, 6), vx: rand(-3, 3), vy: rand(6, 14), vz: rand(-3, 3), life: rand(8, 14), s0: 14, s1: 70, c0: [0.08, 0.08, 0.08, 0.7], c1: [0.4, 0.4, 0.42, 0], drag: 0.3 });
    }
  }

  hit(p, vel) {
    if (!this.near(p, 2500)) return;
    for (let i = 0; i < 5; i++) {
      this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: (vel?.x ?? 0) * 0.8 + rand(-25, 25), vy: (vel?.y ?? 0) * 0.8 + rand(-25, 25), vz: (vel?.z ?? 0) * 0.8 + rand(-25, 25), life: rand(0.15, 0.4), s0: 0.9, s1: 0.2, c0: [1, 0.85, 0.5, 1], c1: [1, 0.5, 0.1, 0], drag: 2 });
    }
    this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: vel?.x ?? 0, vy: vel?.y ?? 0, vz: vel?.z ?? 0, life: 0.12, s0: 3, s1: 5, c0: [1, 0.9, 0.6, 1], c1: [1, 0.5, 0.2, 0] });
    this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: (vel?.x ?? 0) * 0.5, vy: (vel?.y ?? 0) * 0.5, vz: (vel?.z ?? 0) * 0.5, life: 1.2, s0: 1.5, s1: 6, c0: [0.2, 0.2, 0.2, 0.6], c1: [0.4, 0.4, 0.4, 0], drag: 2 });
  }

  impact(p, water) {
    if (!this.near(p, 1800)) return;
    if (water) this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vy: rand(8, 16), life: 0.9, s0: 1.5, s1: 5, c0: [0.95, 0.97, 1, 0.8], c1: [0.9, 0.95, 1, 0], grav: -14 });
    else this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vy: rand(3, 6), life: 1.4, s0: 1.5, s1: 6, c0: [0.42, 0.36, 0.28, 0.7], c1: [0.5, 0.45, 0.4, 0], grav: -2 });
  }

  muzzle(p, vel, size = 1) {
    this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: vel.x, vy: vel.y, vz: vel.z, life: 0.05, s0: 1.6 * size, s1: 0.8 * size, c0: [1, 0.85, 0.5, 1], c1: [1, 0.6, 0.2, 0.2] });
  }

  // Rauchfahne beschädigter Flugzeuge
  damageSmoke(p, vel, level) {
    if (level > 0.65) {
      this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: vel.x * 0.9, vy: vel.y * 0.9, vz: vel.z * 0.9, life: 0.35, s0: 2.5, s1: 1.2, c0: [1, 0.6, 0.2, 0.9], c1: [1, 0.3, 0.05, 0] });
    }
    const dark = 0.45 - level * 0.38;
    this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: vel.x * 0.15 + rand(-1, 1), vy: vel.y * 0.15 + rand(-1, 1), vz: vel.z * 0.15 + rand(-1, 1), life: 2.5 + level * 3, s0: 2, s1: 8 + level * 10, c0: [dark, dark, dark, 0.55 + level * 0.3], c1: [dark + 0.2, dark + 0.2, dark + 0.2, 0], drag: 0.8 });
  }

  missileTrail(p, vel, burning) {
    if (burning) {
      this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: vel.x * 0.9, vy: vel.y * 0.9, vz: vel.z * 0.9, life: 0.06, s0: 2.6, s1: 1.4, c0: [1, 0.85, 0.6, 1], c1: [1, 0.5, 0.2, 0] });
      this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: rand(-1, 1), vy: rand(-1, 1), vz: rand(-1, 1), life: rand(3, 5), s0: 1.6, s1: 9, c0: [0.85, 0.85, 0.86, 0.6], c1: [0.9, 0.9, 0.92, 0], drag: 0.5 });
    }
  }

  flare(p, vel) {
    this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: vel.x, vy: vel.y, vz: vel.z, life: 0.08, s0: 7, s1: 4, c0: [1, 0.95, 0.85, 1], c1: [1, 0.7, 0.4, 0.6] });
    this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: rand(-1, 1), vy: rand(0, 2), vz: rand(-1, 1), life: rand(2, 3.5), s0: 1.5, s1: 7, c0: [0.9, 0.9, 0.9, 0.5], c1: [0.95, 0.95, 0.95, 0], drag: 0.6 });
  }

  wingVapor(p, vel, k = 1) {
    this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: vel.x * 0.85, vy: vel.y * 0.85, vz: vel.z * 0.85, life: 0.6, s0: 0.6 * k, s1: 2.5 * k, c0: [1, 1, 1, 0.35], c1: [1, 1, 1, 0], drag: 3 });
  }

  // austretender Treibstoff / Kühlmittel aus beschädigter Tragfläche
  leak(p, vel, lvl) {
    this.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: vel.x * 0.92, vy: vel.y * 0.92, vz: vel.z * 0.92, life: 1.6 + lvl, s0: 0.5, s1: 3 + 3 * lvl, c0: [0.92, 0.93, 0.95, 0.35 + 0.3 * lvl], c1: [0.95, 0.95, 0.97, 0], drag: 1.6 });
  }

  // Auspuffflammen der Kolbenmotoren
  exhaust(p, vel, k) {
    const hot = Math.random() < 0.5;
    this.fire.spawn({ x: p.x, y: p.y, z: p.z, vx: vel.x, vy: vel.y, vz: vel.z, life: 0.07, s0: 0.35 + 0.35 * k, s1: 0.15,
      c0: hot ? [1, 0.55, 0.2, 0.5 * k] : [0.45, 0.6, 1, 0.45 * k], c1: [1, 0.4, 0.1, 0] });
  }

  // abgerissenes Bauteil (Tragfläche, Leitwerk) fliegt mit eigener Bahn weiter
  addPart(obj, vel, impulse) {
    this.parts ??= [];
    this.parts.push({ obj, v: vel.clone().add(impulse), w: new THREE.Vector3(rand(-4, 4), rand(-2, 2), rand(-6, 6)), life: 9 });
  }

  update(dt, camPos, groundFn) {
    this.camPos.copy(camPos);
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.v.y -= 9.81 * dt;
      d.v.multiplyScalar(1 - 0.3 * dt);
      d.m.position.addScaledVector(d.v, dt);
      d.m.rotation.x += d.w.x * dt; d.m.rotation.y += d.w.y * dt; d.m.rotation.z += d.w.z * dt;
      if (d.smoke && Math.random() < 0.5) this.smoke.spawn({ x: d.m.position.x, y: d.m.position.y, z: d.m.position.z, life: 1.5, s0: 1, s1: 4, c0: [0.15, 0.15, 0.15, 0.6], c1: [0.3, 0.3, 0.3, 0] });
      if (d.life <= 0 || d.m.position.y < groundFn(d.m.position.x, d.m.position.z)) {
        this.scene.remove(d.m);
        this.debris.splice(i, 1);
      }
    }
    for (let i = (this.parts?.length ?? 0) - 1; i >= 0; i--) {
      const d = this.parts[i];
      d.life -= dt;
      d.v.y -= 9.81 * dt;
      d.v.multiplyScalar(1 - 0.5 * dt);
      d.obj.position.addScaledVector(d.v, dt);
      d.obj.rotation.x += d.w.x * dt; d.obj.rotation.y += d.w.y * dt; d.obj.rotation.z += d.w.z * dt;
      if (Math.random() < 0.6) this.smoke.spawn({ x: d.obj.position.x, y: d.obj.position.y, z: d.obj.position.z, life: 2.2, s0: 1.5, s1: 6, c0: [0.12, 0.12, 0.12, 0.6], c1: [0.35, 0.35, 0.35, 0], drag: 0.6 });
      if (d.life <= 0 || d.obj.position.y < groundFn(d.obj.position.x, d.obj.position.z)) {
        if (d.life > 0) this.explosion(d.obj.position, 0.5);
        d.obj.parent?.remove(d.obj);
        this.parts.splice(i, 1);
      }
    }
    this.smoke.update(dt);
    this.fire.update(dt);
  }

  clear() {
    this.smoke.clear(); this.fire.clear();
    for (const d of this.parts ?? []) d.obj.parent?.remove(d.obj);
    this.parts = [];
    for (const d of this.debris) this.scene.remove(d.m);
    this.debris = [];
  }
}
