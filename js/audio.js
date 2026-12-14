// Synthetischer Sound (WebAudio): Motoren, Waffen, Explosionen, Warn- und Aufschalttöne
import { clamp } from './util.js';

function makeBuf(ctx, dur, fn) {
  const n = Math.floor(ctx.sampleRate * dur);
  const b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0);
  fn(d, ctx.sampleRate);
  return b;
}

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.7;
    this.listener = null; // {pos, right}
    this.lastShot = new Map();
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    this.master.connect(comp).connect(ctx.destination);
    const sr = ctx.sampleRate;
    this.noise = makeBuf(ctx, 2, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    const shot = (dur, tau, lp, thumpF, thumpA) => makeBuf(ctx, dur, (d) => {
      let y = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / sr;
        const env = Math.exp(-t / tau);
        y += (Math.random() * 2 - 1 - y) * lp;
        d[i] = (y * 0.9 + Math.sin(t * thumpF * Math.PI * 2) * thumpA * Math.exp(-t / (tau * 1.6))) * env;
      }
    });
    this.buf = {
      mg: shot(0.09, 0.016, 0.5, 140, 0.5),
      cannon: shot(0.22, 0.04, 0.22, 70, 0.9),
      gatling: shot(0.06, 0.012, 0.35, 110, 0.4),
      boom: makeBuf(ctx, 2.6, (d) => {
        let y = 0, y2 = 0;
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          y += (Math.random() * 2 - 1 - y) * 0.06; y2 += (y - y2) * 0.2;
          d[i] = (y2 * 3.2 + Math.sin(t * 45 * 6.283) * 0.4 * Math.exp(-t * 3)) * (t < 0.01 ? t / 0.01 : Math.exp(-t * 1.6));
        }
      }),
      whoosh: makeBuf(ctx, 1.6, (d) => {
        let y = 0;
        for (let i = 0; i < d.length; i++) {
          const t = i / sr;
          const k = 0.05 + 0.3 * Math.min(1, t * 3);
          y += (Math.random() * 2 - 1 - y) * k;
          d[i] = y * Math.min(1, t * 30) * Math.exp(-t * 1.4);
        }
      }),
      tick: makeBuf(ctx, 0.05, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.sin(i / sr * 2400 * 6.283) * Math.exp(-i / sr * 90) * 0.6; }),
      thud: makeBuf(ctx, 0.25, (d) => { let y = 0; for (let i = 0; i < d.length; i++) { y += (Math.random() * 2 - 1 - y) * 0.15; d[i] = y * Math.exp(-i / sr * 18) * 1.5; } }),
    };
    this.buildEngine();
    this.buildTones();
  }

  buildEngine() {
    const ctx = this.ctx;
    const out = ctx.createGain(); out.gain.value = 0; out.connect(this.master);
    this.engOut = out;
    // Kolbenmotor
    this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator(); this.o2.type = 'square';
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 500; this.lp.Q.value = 2;
    this.pistonG = ctx.createGain(); this.pistonG.gain.value = 0.0;
    const o2g = ctx.createGain(); o2g.gain.value = 0.35;
    this.o1.connect(this.lp); this.o2.connect(o2g).connect(this.lp); this.lp.connect(this.pistonG).connect(out);
    // Rauschen (Propeller/Turbine)
    this.ns = ctx.createBufferSource(); this.ns.buffer = this.noise; this.ns.loop = true;
    this.bp = ctx.createBiquadFilter(); this.bp.type = 'bandpass'; this.bp.frequency.value = 400; this.bp.Q.value = 0.7;
    this.noiseG = ctx.createGain(); this.noiseG.gain.value = 0;
    this.ns.connect(this.bp).connect(this.noiseG).connect(out);
    // Turbinen-Pfeifen
    this.whine = ctx.createOscillator(); this.whine.type = 'sine';
    this.whineG = ctx.createGain(); this.whineG.gain.value = 0;
    this.whine.connect(this.whineG).connect(out);
    // Nachbrenner-Grollen
    this.ab = ctx.createBufferSource(); this.ab.buffer = this.noise; this.ab.loop = true; this.ab.playbackRate.value = 0.6;
    this.abLp = ctx.createBiquadFilter(); this.abLp.type = 'lowpass'; this.abLp.frequency.value = 220;
    this.abG = ctx.createGain(); this.abG.gain.value = 0;
    this.ab.connect(this.abLp).connect(this.abG).connect(out);
    // Fahrtwind
    this.wind = ctx.createBufferSource(); this.wind.buffer = this.noise; this.wind.loop = true; this.wind.playbackRate.value = 0.8;
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 900; this.windF.Q.value = 0.5;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    this.wind.connect(this.windF).connect(this.windG).connect(this.master);
    // Vorbeiflug anderer Maschinen
    this.fly = ctx.createOscillator(); this.fly.type = 'sawtooth';
    this.flyLp = ctx.createBiquadFilter(); this.flyLp.type = 'lowpass'; this.flyLp.frequency.value = 700;
    this.flyN = ctx.createBufferSource(); this.flyN.buffer = this.noise; this.flyN.loop = true;
    this.flyNF = ctx.createBiquadFilter(); this.flyNF.type = 'bandpass'; this.flyNF.frequency.value = 600;
    this.flyG = ctx.createGain(); this.flyG.gain.value = 0;
    this.fly.connect(this.flyLp).connect(this.flyG); this.flyN.connect(this.flyNF).connect(this.flyG); this.flyG.connect(this.master);
    for (const n of [this.o1, this.o2, this.ns, this.whine, this.ab, this.wind, this.fly, this.flyN]) n.start();
  }

  buildTones() {
    const ctx = this.ctx;
    this.tone = ctx.createOscillator(); this.tone.type = 'sine'; this.tone.frequency.value = 900;
    this.toneG = ctx.createGain(); this.toneG.gain.value = 0;
    this.tone.connect(this.toneG).connect(this.master); this.tone.start();
    this.warn = ctx.createOscillator(); this.warn.type = 'square'; this.warn.frequency.value = 1050;
    this.warnG = ctx.createGain(); this.warnG.gain.value = 0;
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 2500;
    this.warn.connect(wf).connect(this.warnG).connect(this.master); this.warn.start();
    this.toneT = 0;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }
  setVolume(v) { this.volume = v; if (this.master && !this.muted) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  // Lautstärke & Panorama relativ zum Hörer
  spatial(pos, ref = 400) {
    const L = this.listener;
    if (!L || !pos) return { g: 1, pan: 0 };
    const dx = pos.x - L.pos.x, dy = pos.y - L.pos.y, dz = pos.z - L.pos.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const g = ref / (ref + d * 1.6);
    const pan = d > 1 ? clamp((dx * L.right.x + dy * L.right.y + dz * L.right.z) / d, -1, 1) * 0.8 : 0;
    return { g, pan, d };
  }

  play(buf, gain, pan = 0, rate = 1) {
    if (!this.ctx || this.muted || gain < 0.004) return;
    const s = this.ctx.createBufferSource();
    s.buffer = buf; s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = gain;
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner(); p.pan.value = pan;
      s.connect(g).connect(p).connect(this.master);
    } else s.connect(g).connect(this.master);
    s.start();
  }

  gunshot(e, kind) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const key = e.id + kind;
    const minGap = kind === 'gatling' ? 0.045 : 0.055;
    if (now - (this.lastShot.get(key) ?? 0) < minGap) return;
    this.lastShot.set(key, now);
    const local = e.isLocal;
    const { g, pan } = local ? { g: 1, pan: 0 } : this.spatial(e.pos, 250);
    const buf = this.buf[kind === 'cannon' ? 'cannon' : kind === 'gatling' ? 'gatling' : 'mg'];
    this.play(buf, (local ? 0.32 : 0.5) * g, pan, 0.92 + Math.random() * 0.16);
  }
  explosion(pos, size = 1) { const { g, pan } = this.spatial(pos, 900); this.play(this.buf.boom, 1.3 * g * size, pan, 0.85 + Math.random() * 0.3 / size); }
  missileLaunch(pos) { const { g, pan } = this.spatial(pos, 300); this.play(this.buf.whoosh, 0.9 * g, pan); }
  hitConfirm() { this.play(this.buf.tick, 0.35); }
  hurt() { this.play(this.buf.thud, 0.7, 0, 0.8 + Math.random() * 0.3); }

  // pro Frame
  update(dt, st) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const tc = 0.06;
    if (!st.alive) {
      this.engOut.gain.setTargetAtTime(0, t, 0.3); this.windG.gain.setTargetAtTime(0, t, 0.3);
      this.toneG.gain.setTargetAtTime(0, t, 0.02); this.warnG.gain.setTargetAtTime(0, t, 0.02); this.flyG.gain.setTargetAtTime(0, t, 0.2);
      return;
    }
    const thr = clamp(st.throttle, 0, 1.12);
    this.engOut.gain.setTargetAtTime(st.cockpit ? 0.9 : 0.6, t, 0.2);
    if (st.era === 'ww2') {
      const f = 26 + thr * 38 + st.speed * 0.04;
      this.o1.frequency.setTargetAtTime(f, t, tc); this.o2.frequency.setTargetAtTime(f * 2.01, t, tc);
      this.lp.frequency.setTargetAtTime(300 + thr * 700, t, tc);
      this.pistonG.gain.setTargetAtTime(0.16 + thr * 0.22, t, tc);
      this.bp.frequency.setTargetAtTime(200 + thr * 300, t, tc);
      this.noiseG.gain.setTargetAtTime(0.05 + thr * 0.12, t, tc);
      this.whineG.gain.setTargetAtTime(0, t, tc); this.abG.gain.setTargetAtTime(0, t, tc);
    } else {
      this.pistonG.gain.setTargetAtTime(0, t, tc);
      this.bp.frequency.setTargetAtTime(350 + thr * 900, t, tc);
      this.noiseG.gain.setTargetAtTime(0.12 + thr * 0.25, t, tc);
      this.whine.frequency.setTargetAtTime(1300 + thr * 1900, t, tc);
      this.whineG.gain.setTargetAtTime(0.012 + thr * 0.02, t, tc);
      this.abG.gain.setTargetAtTime(thr > 1 ? 0.9 : 0, t, 0.15);
    }
    this.windF.frequency.setTargetAtTime(500 + st.speed * 3, t, tc);
    this.windG.gain.setTargetAtTime(clamp(st.speed / 400, 0, 0.5) * (st.cockpit ? 0.6 : 0.35), t, tc);
    // Vorbeiflug
    if (st.fly) {
      const { g, pan } = this.spatial(st.fly.pos, 120);
      const f = (st.fly.era === 'ww2' ? 50 : 140) * st.fly.doppler;
      this.fly.frequency.setTargetAtTime(f, t, 0.05);
      this.flyNF.frequency.setTargetAtTime(f * 8, t, 0.05);
      this.flyG.gain.setTargetAtTime(clamp(g * 0.9, 0, 0.6), t, 0.08);
    } else this.flyG.gain.setTargetAtTime(0, t, 0.2);
    // Aufschaltton
    this.toneT += dt;
    if (st.lock === 'lock') { this.tone.frequency.setTargetAtTime(1650, t, 0.01); this.toneG.gain.setTargetAtTime(0.09, t, 0.01); }
    else if (st.lock === 'seek') {
      this.tone.frequency.setTargetAtTime(880 + 40 * Math.sin(this.toneT * 30), t, 0.01);
      this.toneG.gain.setTargetAtTime(this.toneT % 0.5 < 0.25 ? 0.05 : 0.0, t, 0.01);
    } else this.toneG.gain.setTargetAtTime(0, t, 0.02);
    // Raketenwarnung
    if (st.missileWarn) this.warnG.gain.setTargetAtTime(this.toneT % 0.16 < 0.08 ? 0.05 : 0, t, 0.005);
    else this.warnG.gain.setTargetAtTime(0, t, 0.02);
  }
}
