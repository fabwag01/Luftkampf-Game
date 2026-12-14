// Canvas-Texturen: Hoheitsabzeichen, Kennungen, Propellerscheibe, Wolken
import * as THREE from 'three';

const cache = new Map();
function canvasTex(key, w, h, draw) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

function circle(g, x, y, r, col) { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }

// RAF Typ C1 (Rumpf) und B (Flügel oben)
export function roundelRAF(type = 'C1') {
  return canvasTex('raf' + type, 256, 256, (g, w) => {
    const c = w / 2, R = w / 2 - 2;
    if (type === 'C1') {
      circle(g, c, c, R, '#d9b51c');
      circle(g, c, c, R * 0.89, '#25335d');
      circle(g, c, c, R * 0.5, '#e8e6de');
      circle(g, c, c, R * 0.34, '#a3242a');
    } else if (type === 'C') {
      circle(g, c, c, R, '#25335d');
      circle(g, c, c, R * 0.6, '#e8e6de');
      circle(g, c, c, R * 0.45, '#a3242a');
    } else {
      circle(g, c, c, R, '#25335d');
      circle(g, c, c, R * 0.4, '#a3242a');
    }
  });
}

export function finFlashRAF() {
  return canvasTex('rafFlash', 128, 128, (g, w, h) => {
    g.fillStyle = '#a3242a'; g.fillRect(0, 0, w * 0.44, h);
    g.fillStyle = '#e8e6de'; g.fillRect(w * 0.44, 0, w * 0.12, h);
    g.fillStyle = '#25335d'; g.fillRect(w * 0.56, 0, w * 0.44, h);
  });
}

// Balkenkreuz (ohne weitere Symbole)
export function balkenkreuz(outlineOnly = false) {
  return canvasTex('bk' + outlineOnly, 256, 256, (g, w) => {
    const c = w / 2;
    const arm = w * 0.48, th = w * 0.13, out = w * 0.065;
    const cross = (a, t, col) => {
      g.fillStyle = col;
      g.fillRect(c - t, c - a, t * 2, a * 2);
      g.fillRect(c - a, c - t, a * 2, t * 2);
    };
    if (!outlineOnly) {
      cross(arm, th + out + 3, '#111');
      cross(arm - 3, th + out, '#f0efe8');
      cross(arm - out - 3, th, '#111');
    } else {
      cross(arm, th + out, '#f0efe8');
      cross(arm - out, th, 'rgba(0,0,0,0)');
      g.clearRect(c - th, c - (arm - out), th * 2, (arm - out) * 2);
      g.clearRect(c - (arm - out), c - th, (arm - out) * 2, th * 2);
    }
  });
}

function star(g, cx, cy, R, r, n = 5, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i * Math.PI) / n;
    const rr = i % 2 === 0 ? R : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
}

// USAAF Stern mit Balken (ab 1943)
export function starAndBar() {
  return canvasTex('usaaf', 512, 256, (g, w, h) => {
    const cx = w / 2, cy = h / 2, R = h * 0.46;
    // Balken
    g.fillStyle = '#1f2b4d';
    g.fillRect(cx - R * 2.05, cy - R * 0.42, R * 4.1, R * 0.84);
    g.fillStyle = '#ecebe5';
    g.fillRect(cx - R * 1.95, cy - R * 0.33, R * 3.9, R * 0.66);
    g.fillStyle = '#a42630';
    g.fillRect(cx - R * 1.95, cy - R * 0.1, R * 3.9, R * 0.2);
    circle(g, cx, cy, R + 6, '#1f2b4d');
    g.fillStyle = '#ecebe5';
    star(g, cx, cy + 3, R * 0.98, R * 0.4);
  });
}

export function hinomaru(border = false) {
  return canvasTex('hino' + border, 256, 256, (g, w) => {
    const c = w / 2, R = w / 2 - 2;
    if (border) circle(g, c, c, R, '#f2f0ea');
    circle(g, c, c, border ? R * 0.86 : R, '#b8202a');
  });
}

// Moderne Team-Abzeichen (fiktiv, Low-Vis)
export function teamRoundel(team) {
  return canvasTex('team' + team, 256, 256, (g, w) => {
    const c = w / 2, R = w / 2 - 3;
    if (team === 'blue') {
      circle(g, c, c, R, '#2b3c55');
      circle(g, c, c, R * 0.86, '#8a9bb2');
      circle(g, c, c, R * 0.72, '#2b3c55');
      g.fillStyle = '#c9d6e6';
      star(g, c, c, R * 0.62, R * 0.16, 4, -Math.PI / 2);
    } else {
      circle(g, c, c, R, '#4a2a2a');
      circle(g, c, c, R * 0.86, '#b28a86');
      circle(g, c, c, R * 0.72, '#4a2a2a');
      g.fillStyle = '#d9a19a';
      star(g, c, c + 4, R * 0.62, R * 0.25, 5);
    }
  });
}

export function textTex(text, color = '#e8e6de', opts = {}) {
  const key = 'txt' + text + color + JSON.stringify(opts);
  const w = opts.w ?? 512, h = opts.h ?? 160;
  return canvasTex(key, w, h, (g) => {
    g.clearRect(0, 0, w, h);
    g.font = `${opts.weight ?? 700} ${opts.size ?? 120}px ${opts.font ?? '"Arial Narrow", "Roboto Condensed", Arial, sans-serif'}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (opts.outline) { g.lineWidth = opts.outlineW ?? 10; g.strokeStyle = opts.outline; g.strokeText(text, w / 2, h / 2 + 6); }
    g.fillStyle = color;
    g.fillText(text, w / 2, h / 2 + 6);
  });
}

// Propellerkreis (Bewegungsunschärfe)
export function propDiscTex() {
  return canvasTex('prop', 256, 256, (g, w) => {
    const c = w / 2;
    const grad = g.createRadialGradient(c, c, w * 0.05, c, c, w / 2);
    grad.addColorStop(0, 'rgba(40,40,40,0.0)');
    grad.addColorStop(0.25, 'rgba(30,30,30,0.25)');
    grad.addColorStop(0.8, 'rgba(25,25,25,0.32)');
    grad.addColorStop(0.93, 'rgba(210,180,40,0.35)');
    grad.addColorStop(1.0, 'rgba(210,180,40,0.0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(c, c, w / 2, 0, Math.PI * 2); g.fill();
    // feine Ringe
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 9; i++) {
      g.strokeStyle = `rgba(0,0,0,${0.15 + Math.random() * 0.15})`;
      g.lineWidth = 2 + Math.random() * 3;
      g.beginPath(); g.arc(c, c, w * (0.15 + i * 0.04), 0, Math.PI * 2); g.stroke();
    }
  });
}

export function cloudTex(variant = 0) {
  return canvasTex('cloud' + variant, 256, 256, (g, w, h) => {
    let seed = 1234 + variant * 77;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 26; i++) {
      const x = w * (0.22 + rnd() * 0.56), y = h * (0.35 + rnd() * 0.35);
      const r = w * (0.1 + rnd() * 0.17);
      const grad = g.createRadialGradient(x, y - r * 0.2, 0, x, y, r);
      const shade = 235 + Math.floor(rnd() * 20);
      grad.addColorStop(0, `rgba(${shade},${shade},${shade + 3},0.55)`);
      grad.addColorStop(0.6, `rgba(${shade - 10},${shade - 8},${shade},0.25)`);
      grad.addColorStop(1, 'rgba(220,225,235,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // untere Seite etwas dunkler
    g.globalCompositeOperation = 'source-atop';
    const lg = g.createLinearGradient(0, h * 0.3, 0, h * 0.8);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(1, 'rgba(120,130,150,0.35)');
    g.fillStyle = lg; g.fillRect(0, 0, w, h);
  });
}

export function glowTex() {
  return canvasTex('glow', 128, 128, (g, w) => {
    const c = w / 2;
    const grad = g.createRadialGradient(c, c, 0, c, c, c);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.2, 'rgba(255,230,180,0.8)');
    grad.addColorStop(0.5, 'rgba(255,160,60,0.25)');
    grad.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = grad; g.fillRect(0, 0, w, w);
  });
}

// Flugdeck-Textur für den Flugzeugträger
export function deckTex() {
  return canvasTex('deck', 256, 2048, (g, w, h) => {
    g.fillStyle = '#6b5a45'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(${60 + Math.random() * 40},${48 + Math.random() * 30},${35 + Math.random() * 20},0.5)`;
      g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 30, 1 + Math.random() * 3);
    }
    for (let x = 0; x < w; x += 6) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, 0, 1, h); }
    g.fillStyle = 'rgba(240,240,230,0.85)';
    for (let y = 40; y < h - 40; y += 90) g.fillRect(w / 2 - 3, y, 6, 50);
    g.fillRect(8, 0, 4, h); g.fillRect(w - 12, 0, 4, h);
    // Kennung
    g.save(); g.translate(w / 2, h * 0.12); g.rotate(Math.PI);
    g.font = 'bold 90px Arial'; g.textAlign = 'center'; g.fillText('7', 0, 0); g.restore();
  });
}
