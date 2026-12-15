// Frei belegbare Steuerung: Aktionen, Standardbelegung, Speicherung, Anzeige und Belegungs-Dialog.
// Jede Aktion hat zwei Plätze (Haupt- und Zweittaste). Maustasten zählen als "Mouse0" … "Mouse4".

export const ACTIONS = [
  { group: 'Flug' },
  { id: 'pitchDown', label: 'Nase runter', def: ['KeyW', 'ArrowUp'] },
  { id: 'pitchUp', label: 'Nase hoch', def: ['KeyS', 'ArrowDown'] },
  { id: 'rollLeft', label: 'Rollen links', def: ['KeyA', 'ArrowLeft'] },
  { id: 'rollRight', label: 'Rollen rechts', def: ['KeyD', 'ArrowRight'] },
  { id: 'yawLeft', label: 'Seitenruder links', def: ['KeyQ'] },
  { id: 'yawRight', label: 'Seitenruder rechts', def: ['KeyE'] },
  { id: 'throttleUp', label: 'Gas geben', def: ['KeyR', 'ShiftLeft'] },
  { id: 'throttleDown', label: 'Gas wegnehmen', def: ['KeyF'] },
  { id: 'airbrake', label: 'Luftbremse', def: ['KeyB'] },
  { group: 'Waffen' },
  { id: 'fire', label: 'Bordwaffen feuern', def: ['Space', 'Mouse0'] },
  { id: 'missile', label: 'Rakete abfeuern (Jets)', def: ['KeyV', 'Mouse2'] },
  { id: 'weaponGun', label: 'Waffe: Bordkanone', def: ['Digit1'] },
  { id: 'weaponIR', label: 'Waffe: IR-Rakete', def: ['Digit2'] },
  { id: 'weaponRdr', label: 'Waffe: Radar-Rakete', def: ['Digit3'] },
  { id: 'flares', label: 'Täuschkörper', def: ['KeyX'] },
  { group: 'Ansicht & Sonstiges' },
  { id: 'camera', label: 'Kamera wechseln', def: ['KeyC'] },
  { id: 'scores', label: 'Punktetabelle (halten)', def: ['Tab'] },
  { id: 'mute', label: 'Ton an/aus', def: ['KeyM'] },
];
const LIST = ACTIONS.filter((a) => a.id);
const STORE = 'luftkampf.keys';
// Nicht belegbar: Esc (Pause / Abbrechen) und Rücktaste (Platz leeren im Dialog)
const RESERVED = new Set(['Escape', 'Backspace']);

const NAMES = {
  Space: 'Leertaste', Tab: 'Tab', Enter: 'Eingabe', NumpadEnter: 'Num Eingabe', Backspace: 'Rücktaste',
  ShiftLeft: 'Umschalt links', ShiftRight: 'Umschalt rechts', ControlLeft: 'Strg links', ControlRight: 'Strg rechts',
  AltLeft: 'Alt', AltRight: 'Alt Gr', MetaLeft: 'Win/Cmd', MetaRight: 'Win/Cmd rechts', CapsLock: 'Feststelltaste', ContextMenu: 'Menütaste',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Insert: 'Einfg', Delete: 'Entf', Home: 'Pos1', End: 'Ende', PageUp: 'Bild ↑', PageDown: 'Bild ↓',
  Backquote: '^', Minus: 'ß', Equal: '´', BracketLeft: 'Ü', BracketRight: '+', Semicolon: 'Ö', Quote: 'Ä', Backslash: '#',
  Comma: ',', Period: '.', Slash: '-', IntlBackslash: '<',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num −', NumpadMultiply: 'Num ×', NumpadDivide: 'Num ÷', NumpadDecimal: 'Num ,',
  Mouse0: 'Maus links', Mouse1: 'Maus Mitte', Mouse2: 'Maus rechts', Mouse3: 'Maus 4', Mouse4: 'Maus 5',
};

export class KeyBindings {
  constructor() {
    this.map = {};
    this.labels = {};    // beim Belegen gemerkte Tastenbeschriftung (Tastaturlayout)
    this.layout = null;  // Tastaturlayout des Browsers, falls verfügbar (Chrome/Edge)
    this.load();
    try { navigator.keyboard?.getLayoutMap?.().then((m) => { this.layout = m; this.onChange?.(); }).catch(() => {}); } catch { /* nicht verfügbar */ }
  }

  load() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { saved = {}; }
    this.labels = saved.__labels ?? {};
    for (const a of LIST) {
      const s = Array.isArray(saved[a.id]) ? saved[a.id] : a.def;
      this.map[a.id] = [s[0] ?? null, s[1] ?? null];
    }
    this.rebuild();
  }
  save() {
    try { localStorage.setItem(STORE, JSON.stringify({ ...this.map, __labels: this.labels })); } catch { /* privat */ }
  }
  rebuild() {
    this.byCode = new Map();
    for (const [id, codes] of Object.entries(this.map)) for (const c of codes) {
      if (!c) continue;
      if (!this.byCode.has(c)) this.byCode.set(c, []);
      this.byCode.get(c).push(id);
    }
  }

  get(id) { return this.map[id] ?? [null, null]; }
  actionsFor(code) { return this.byCode.get(code) ?? []; }
  isBound(code) { return this.byCode.has(code); }
  isDown(id, keys) { const [a, b] = this.get(id); return (a && keys.has(a)) || (b && keys.has(b)) ? 1 : 0; }

  // Belegt einen Platz; nimmt die Taste anderen Aktionen weg. Rückgabe: Liste der Aktionen, die sie verloren haben
  set(id, slot, code, label) {
    if (RESERVED.has(code)) return null;
    const lost = [];
    for (const a of LIST) {
      const m = this.map[a.id];
      for (let i = 0; i < 2; i++) if (m[i] === code && !(a.id === id && i === slot)) { m[i] = null; if (a.id !== id) lost.push(a.label); }
    }
    this.map[id][slot] = code;
    if (label && label.length === 1 && label.trim()) this.labels[code] = label.toUpperCase();
    this.rebuild(); this.save(); this.onChange?.();
    return lost;
  }
  clear(id, slot) { this.map[id][slot] = null; this.rebuild(); this.save(); this.onChange?.(); }
  reset() {
    for (const a of LIST) this.map[a.id] = [a.def[0] ?? null, a.def[1] ?? null];
    this.rebuild(); this.save(); this.onChange?.();
  }

  label(code) {
    if (!code) return '—';
    if (NAMES[code] && !/^(Backquote|Minus|Equal|Bracket|Semicolon|Quote|Backslash|Comma|Period|Slash|IntlBackslash)/.test(code)) return NAMES[code];
    const lay = this.layout?.get?.(code);
    if (lay && lay.trim()) return lay.toUpperCase();
    if (this.labels[code]) return this.labels[code];
    if (NAMES[code]) return NAMES[code];
    let m;
    if ((m = /^Key([A-Z])$/.exec(code))) return m[1];
    if ((m = /^Digit(\d)$/.exec(code))) return m[1];
    if ((m = /^Numpad(\d)$/.exec(code))) return 'Num ' + m[1];
    return code;
  }
  // "W / ↑" bzw. "—"
  describe(id) {
    const c = this.get(id).filter(Boolean);
    return c.length ? c.map((x) => this.label(x)).join(' / ') : '—';
  }
  kbd(id, sep = '', primaryOnly = false) {
    let c = this.get(id).filter(Boolean);
    if (primaryOnly) c = c.slice(0, 1);
    return c.length ? c.map((x) => `<kbd>${esc(this.label(x))}</kbd>`).join(sep) : '<kbd class="unbound">—</kbd>';
  }
}

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// ------------------------------------------------------------------ Dialog
export class KeyBindUI {
  constructor(kb, root) {
    this.kb = kb;
    this.root = root;
    this.capture = null; // { id, slot }
    this.list = root.querySelector('#kbList');
    this.status = root.querySelector('#kbStatus');
    root.querySelector('#kbReset').onclick = () => { this.kb.reset(); this.msg('Standardbelegung wiederhergestellt.'); this.render(); };
    root.querySelector('#kbDone').onclick = () => this.close();
    this.list.addEventListener('click', (e) => {
      if (performance.now() < (this.suppressUntil ?? 0)) return; // Klick hat gerade "Maus links" belegt
      const b = e.target.closest('button[data-id]');
      if (!b) return;
      if (b.dataset.clear) { this.kb.clear(b.dataset.id, +b.dataset.slot); this.msg(''); this.render(); return; }
      this.startCapture(b.dataset.id, +b.dataset.slot);
    });
    // Eingabe abfangen, solange auf eine Taste gewartet wird (vor allen anderen Tastenhandlern)
    this.onKey = (e) => {
      if (this.root.classList.contains('hidden')) return;
      if (!this.capture) {
        if (e.code === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); this.close(); }
        return;
      }
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') { this.stopCapture(); this.msg('Abgebrochen.'); return; }
      if (e.code === 'Backspace') { this.kb.clear(this.capture.id, this.capture.slot); this.stopCapture(); this.msg('Platz geleert.'); return; }
      this.assign(e.code, e.key);
    };
    this.onMouse = (e) => {
      if (!this.capture || this.root.classList.contains('hidden')) return;
      const slotBtn = e.target.closest?.('button[data-id]');
      const otherBtn = !slotBtn && e.target.closest?.('button');
      if (e.button === 0) {
        // "Fertig"/"Standard": Warten abbrechen, Knopf normal ausführen
        if (otherBtn) { this.stopCapture(); this.msg(''); return; }
        // anderer Platz: dorthin wechseln; derselbe Platz: erst nach kurzer Zeit als "Maus links" werten
        if (slotBtn) {
          const same = !slotBtn.dataset.clear && slotBtn.dataset.id === this.capture.id && +slotBtn.dataset.slot === this.capture.slot;
          if (!same || !this.capture.armed) return;
        }
        this.suppressUntil = performance.now() + 500;
      }
      e.preventDefault(); e.stopImmediatePropagation();
      this.assign('Mouse' + e.button, '');
    };
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('mousedown', this.onMouse, true);
    window.addEventListener('contextmenu', (e) => { if (!this.root.classList.contains('hidden')) e.preventDefault(); }, true);
    window.addEventListener('auxclick', (e) => { if (!this.root.classList.contains('hidden')) e.preventDefault(); }, true);
  }

  open(onClose) {
    this.onClose = onClose;
    this.root.classList.remove('hidden');
    this.msg('');
    this.render();
  }
  close() {
    this.stopCapture();
    this.root.classList.add('hidden');
    this.onClose?.();
  }
  isOpen() { return !this.root.classList.contains('hidden'); }

  startCapture(id, slot) {
    this.capture = { id, slot, armed: false };
    // der auslösende Klick zählt nicht; danach ist auch die linke Maustaste belegbar
    setTimeout(() => { if (this.capture) this.capture.armed = true; }, 250);
    const a = LIST.find((x) => x.id === id);
    this.msg(`Taste oder Maustaste für „${a.label}“ drücken … (Esc = abbrechen, Rücktaste = leeren)`);
    this.render();
  }
  stopCapture() { this.capture = null; this.render(); }

  assign(code, key) {
    const { id, slot } = this.capture;
    const lost = this.kb.set(id, slot, code, key);
    this.capture = null;
    if (lost === null) { this.msg('Diese Taste ist reserviert.'); this.render(); return; }
    let m = `„${this.kb.label(code)}“ belegt.`;
    if (lost.length) m += ` Vorher bei: ${lost.join(', ')} – dort entfernt.`;
    if (/^(Control|Alt|Meta)/.test(code)) m += ' Hinweis: Mit Strg/Alt/Win können Browser-Kürzel ausgelöst werden (z. B. Strg+W schließt den Tab).';
    this.msg(m);
    this.render();
  }

  msg(t) { this.status.textContent = t; }

  render() {
    const rows = [];
    for (const a of ACTIONS) {
      if (a.group) { rows.push(`<div class="kb-group">${esc(a.group)}</div>`); continue; }
      const m = this.kb.get(a.id);
      const slot = (i) => {
        const cap = this.capture && this.capture.id === a.id && this.capture.slot === i;
        const txt = cap ? 'Taste drücken …' : this.kb.label(m[i]);
        const clr = m[i] && !cap ? `<button class="kb-clear" data-id="${a.id}" data-slot="${i}" data-clear="1" title="Platz leeren">×</button>` : '';
        return `<span class="kb-slot"><button class="kb-key${cap ? ' cap' : ''}${m[i] ? '' : ' empty'}" data-id="${a.id}" data-slot="${i}">${esc(txt)}</button>${clr}</span>`;
      };
      rows.push(`<div class="kb-row"><span class="kb-label">${esc(a.label)}</span>${slot(0)}${slot(1)}</div>`);
    }
    rows.push('<div class="kb-group">Fest belegt</div>');
    rows.push('<div class="kb-row fixed"><span class="kb-label">Zielen / Lenken</span><span class="kb-fixed">Maus</span></div>');
    rows.push('<div class="kb-row fixed"><span class="kb-label">Waffe durchschalten</span><span class="kb-fixed">Mausrad</span></div>');
    rows.push('<div class="kb-row fixed"><span class="kb-label">Pause / Menü</span><span class="kb-fixed">Esc</span></div>');
    this.list.innerHTML = rows.join('');
  }
}

// Kurzübersicht für das Hauptmenü
export function helpHTML(kb) {
  // bei Paaren nur die Haupttaste, damit klar bleibt, welche Taste wozu gehört
  const pair = (a, b) => kb.kbd(a, '', true) + kb.kbd(b, '', true);
  return [
    '<div><kbd>Maus</kbd> zielen / lenken</div>',
    `<div>${pair('pitchDown', 'pitchUp')} Nase runter / hoch</div>`,
    `<div>${pair('rollLeft', 'rollRight')} rollen</div>`,
    `<div>${pair('yawLeft', 'yawRight')} Seitenruder</div>`,
    `<div>${pair('throttleUp', 'throttleDown')} Gas + / −</div>`,
    `<div>${kb.kbd('fire', ' ')} Bordwaffen</div>`,
    `<div>${kb.kbd('missile', ' ')} Rakete (Jets)</div>`,
    `<div>${kb.kbd('weaponGun')}${kb.kbd('weaponIR')}${kb.kbd('weaponRdr')} Waffe wählen</div>`,
    `<div>${kb.kbd('flares')} Täuschkörper · ${kb.kbd('airbrake')} Luftbremse</div>`,
    `<div>${kb.kbd('camera')} Kamera · ${kb.kbd('scores')} Punkte</div>`,
    `<div>${kb.kbd('mute')} Ton · <kbd>Esc</kbd> Pause</div>`,
  ].join('');
}
