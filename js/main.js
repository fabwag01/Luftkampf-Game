// Einstieg: Menü, Hangar-Vorschau, Eingabe, Kamera, Spielschleife, Multiplayer-Ablauf
import * as THREE from 'three';
import { Game } from './game.js';
import { Hud } from './ui/hud.js';
import { GameAudio } from './audio.js';
import { Net } from './net/net.js';
import { AircraftModel } from './models/index.js';
import { AIRCRAFT, ERA_PLANES, MISSILES } from './config.js';
import { MAP_IDS, getMap, mapPreview } from './world/maps.js';
import { QUALITY } from './world/world.js';
import { steerToward } from './sim/flight.js';
import { clamp, roomCode, DEG } from './util.js';
import { KeyBindings, KeyBindUI, helpHTML } from './ui/keybinds.js';

const $ = (id) => document.getElementById(id);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _q = new THREE.Quaternion();
const BARS = { speed: 'Geschwindigkeit', agility: 'Wendigkeit', fire: 'Feuerkraft', armor: 'Robustheit' };

class App {
  constructor() {
    this.canvas = $('gl');
    this.loadSettings();
    // Kantenglättung kostet viel Füllrate: nur ab Grafikstufe Mittel (wirkt ab dem nächsten Laden der Seite)
    const q0 = QUALITY[this.s.quality] ?? QUALITY.medium;
    // Logarithmischer Tiefenpuffer nur auf Hoch: er verhindert das frühe Verwerfen verdeckter Pixel
    // (teuer bei Hügeln/Bäumen). Sonst normaler Tiefenpuffer mit angepasster Nahebene.
    this.logDepth = !!q0.rich;
    this.aa = !!q0.aa;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: q0.aa, logarithmicDepthBuffer: this.logDepth, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.dyn = { acc: 0, n: 0, good: 0, fpsAcc: 0, fpsN: 0 };
    this.camera = new THREE.PerspectiveCamera(70, 1, this.logDepth ? 0.3 : 1.5, this.logDepth ? 90000 : 60000);
    this.hud = new Hud($('hud'));
    this.audio = new GameAudio();
    this.state = 'menu';
    this.game = null;
    this.keys = new Set();
    this.mouse = { dx: 0, dy: 0 };
    this.aim = { yaw: 0, pitch: 0, dir: new THREE.Vector3(0, 0, -1) };
    this.stick = { x: 0, y: 0 };
    this.camPos = new THREE.Vector3();
    this.camQuat = new THREE.Quaternion();
    this.camOff = new THREE.Vector3();   // Kamera-Versatz relativ zum Flugzeug (geglättet)
    this.camDir = new THREE.Vector3(0, 0, -1);
    this.shake = 0;
    this.camMode = 0;
    this.orbit = 0;
    // frei belegbare Tasten (im Browser gespeichert)
    this.kb = new KeyBindings();
    this.kbUI = new KeyBindUI(this.kb, $('keysScreen'));
    this.kb.onChange = () => { $('helpKeys').innerHTML = helpHTML(this.kb); };
    this.kb.onChange();
    this.quality = QUALITY[this.s.quality] ?? QUALITY.medium;
    this.buildPreview();
    this.bindUI();
    this.bindInput();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.last = performance.now();
    requestAnimationFrame((t) => this.loop(t));
    // Läuft der Tab im Hintergrund, pausiert der Browser requestAnimationFrame.
    // Im Mehrspieler-Modus simulieren wir dann per Timer weiter (Host: Bots & Snapshots).
    document.addEventListener('visibilitychange', () => {
      clearInterval(this.bgTimer);
      if (document.hidden && this.game?.net) {
        this.bgLast = performance.now();
        this.bgTimer = setInterval(() => {
          const now = performance.now();
          const dt = Math.min(0.1, (now - this.bgLast) / 1000);
          this.bgLast = now;
          if (!this.game) return;
          this.keys.clear();
          this.applyInput(dt);
          this.game.update(dt);
        }, 50);
      } else this.last = performance.now();
    });
    const room = new URLSearchParams(location.search).get('room');
    if (room) this.showInvite(room.toUpperCase());
  }

  // ------------------------------------------------------------------ Einstellungen
  loadSettings() {
    const def = { name: '', era: 'ww2', map: 'kanal', plane: { ww2: 'spitfire', jet: 'falke' }, team: 'blue', diff: 'normal', bots: 4, score: 20, time: 10, quality: 'medium', ctrl: 'mouse', lead: true, vol: 70, sens: 100, invert: false, autoRes: true, fps: false };
    try { this.s = { ...def, ...JSON.parse(localStorage.getItem('luftkampf.settings') || '{}') }; } catch { this.s = def; }
    this.s.plane = { ...def.plane, ...this.s.plane };
  }
  saveSettings() { try { localStorage.setItem('luftkampf.settings', JSON.stringify(this.s)); } catch { /* privat */ } }

  // ------------------------------------------------------------------ Menü-Vorschau
  buildPreview() {
    const sc = (this.pScene = new THREE.Scene());
    const c = document.createElement('canvas'); c.width = 4; c.height = 256;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, '#0c1522'); gr.addColorStop(0.55, '#2a3a52'); gr.addColorStop(0.75, '#7a6a5a'); gr.addColorStop(1, '#1a1612');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
    const bg = new THREE.CanvasTexture(c); bg.colorSpace = THREE.SRGBColorSpace;
    sc.background = bg;
    const pm = new THREE.PMREMGenerator(this.renderer);
    const env = new THREE.Scene();
    const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.MeshBasicMaterial({ map: bg, side: THREE.BackSide }));
    env.add(sky);
    sc.environment = pm.fromScene(env, 0.03).texture;
    sc.add(new THREE.HemisphereLight(0xbcd0ff, 0x3a3020, 1.0));
    const key = new THREE.DirectionalLight(0xffe2b8, 3.2); key.position.set(-6, 8, -4); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 });
    sc.add(key);
    const rim = new THREE.DirectionalLight(0x8ab8ff, 1.6); rim.position.set(6, 3, 8); sc.add(rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.35, metalness: 0.6 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -2.6; floor.receiveShadow = true;
    sc.add(floor);
    this.pCam = new THREE.PerspectiveCamera(32, 1, 0.1, 500);
    this.pHolder = new THREE.Group();
    sc.add(this.pHolder);
    this.pT = 0;
  }

  setPreviewPlane(type) {
    if (this.pModel) this.pHolder.remove(this.pModel.root);
    const m = new AircraftModel(type, this.s.team === 'red' ? 'red' : 'blue');
    this.pModel = m;
    this.pHolder.add(m.root);
    this.pLen = m.info.length;
  }

  // ------------------------------------------------------------------ UI
  bindUI() {
    // Ära
    for (const b of $('eraSeg').querySelectorAll('button')) {
      b.onclick = () => { this.s.era = b.dataset.era; this.refreshMenu(); };
    }
    // Karten
    const mc = $('mapCards');
    mc.innerHTML = '';
    for (const id of MAP_IDS) {
      const m = getMap(id);
      const card = document.createElement('div');
      card.className = 'map-card'; card.dataset.map = id;
      card.innerHTML = `<div class="mc-t">${m.name}<small>${m.sub}</small></div>`;
      card.onclick = () => { this.s.map = id; this.refreshMenu(); };
      mc.appendChild(card);
      setTimeout(() => card.prepend(mapPreview(id, 160, 9000)), 30);
    }
    const desc = document.createElement('div'); desc.className = 'map-desc'; desc.id = 'mapDesc';
    mc.parentElement.appendChild(desc);
    $('planePrev').onclick = () => this.cyclePlane(-1);
    $('planeNext').onclick = () => this.cyclePlane(1);
    const bind = (id, key, conv = (v) => v, ev = 'change') => {
      const el = $(id);
      if (el.type === 'checkbox') el.checked = !!this.s[key]; else el.value = this.s[key];
      el.addEventListener(ev, () => { this.s[key] = el.type === 'checkbox' ? el.checked : conv(el.value); this.saveSettings(); this.refreshMenu(); });
    };
    bind('pilotName', 'name', (v) => v.trim().slice(0, 18), 'input');
    bind('teamSel', 'team');
    bind('diffSel', 'diff');
    bind('botsSel', 'bots', Number, 'input');
    bind('scoreSel', 'score', Number);
    bind('timeSel', 'time', Number);
    bind('qualSel', 'quality');
    // Kantenglättung und Tiefenpuffer werden beim Erzeugen des Renderers festgelegt: bei Bedarf neu laden
    $('qualSel').addEventListener('change', () => {
      const q = QUALITY[this.s.quality] ?? QUALITY.medium;
      if (this.state === 'menu' && (!!q.rich !== this.logDepth || !!q.aa !== this.aa)) { this.saveSettings(); location.reload(); }
    });
    bind('ctrlSel', 'ctrl');
    bind('leadChk', 'lead');
    bind('volSel', 'vol', Number, 'input');
    bind('sensSel', 'sens', Number, 'input');
    bind('invertChk', 'invert');
    bind('autoResChk', 'autoRes');
    bind('fpsChk', 'fps');
    $('autoResChk').addEventListener('change', () => this.resize());
    $('fpsChk').addEventListener('change', () => $('fpsBox').classList.toggle('hidden', !this.s.fps || !this.game));
    $('volSel').addEventListener('input', () => this.audio.setVolume(this.s.vol / 100));
    $('teamSel').addEventListener('change', () => this.setPreviewPlane(this.s.plane[this.s.era]));
    $('btnKeys').onclick = () => this.kbUI.open();
    $('btnKeysPause').onclick = () => {
      $('pause').classList.add('hidden');
      this.kbUI.open(() => { if (this.state === 'pause') $('pause').classList.remove('hidden'); });
    };
    $('btnSolo').onclick = () => this.startSolo();
    $('btnHost').onclick = () => this.startHost();
    $('btnJoin').onclick = () => this.startJoin($('joinCode').value.trim().toUpperCase());
    $('joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnJoin').click(); });
    $('btnResume').onclick = () => this.resume();
    $('btnQuit').onclick = () => this.quitToMenu();
    $('btnEndQuit').onclick = () => this.quitToMenu();
    $('btnRestart').onclick = () => { this.game?.restart(); };
    $('copyLink').onclick = () => {
      const l = $('roomLink'); l.select();
      navigator.clipboard?.writeText(l.value).then(() => this.toast('Link kopiert!')).catch(() => document.execCommand('copy'));
    };
    $('hangarGo').onclick = () => this.hangarGo();
    $('inviteJoin').onclick = () => { this.s.name = $('inviteName').value.trim() || this.s.name; this.saveSettings(); this.startJoin(this.inviteCode); };
    $('inviteCancel').onclick = () => { history.replaceState(null, '', location.pathname); $('inviteBox').classList.add('hidden'); $('setupBox').classList.remove('hidden'); $('settingsPanel').classList.remove('hidden'); };
    this.refreshMenu();
  }

  refreshMenu() {
    const s = this.s;
    for (const b of $('eraSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.era === s.era);
    for (const c of $('mapCards').querySelectorAll('.map-card')) c.classList.toggle('on', c.dataset.map === s.map);
    $('mapDesc').textContent = getMap(s.map).desc;
    $('botsVal').textContent = s.bots;
    const type = s.plane[s.era];
    const a = AIRCRAFT[type];
    $('planeName').textContent = a.name;
    $('planeSub').textContent = `${a.maker} · ${a.role}${a.nation !== '—' ? ' · ' + a.nation : ''}`;
    $('planeDesc').textContent = a.desc;
    $('planeBars').innerHTML = Object.entries(BARS).map(([k, n]) => `<div class="bar">${n}<i><b style="width:${Math.round(a.bars[k] * 100)}%"></b></i></div>`).join('');
    if (this.pModel?.type !== type || this.pTeam !== s.team) { this.pTeam = s.team; this.setPreviewPlane(type); }
    const q = QUALITY[s.quality];
    if (q !== this.quality) { this.quality = q; this.resize(); }
  }

  cyclePlane(d) {
    const list = ERA_PLANES[this.s.era];
    const i = list.indexOf(this.s.plane[this.s.era]);
    this.s.plane[this.s.era] = list[(i + d + list.length) % list.length];
    this.saveSettings();
    this.refreshMenu();
  }

  status(msg, err = false) { const el = $('menuStatus'); el.textContent = msg; el.classList.toggle('err', err); }
  toast(msg, t = 2500) {
    const el = $('toast'); el.textContent = msg; el.classList.remove('hidden');
    clearTimeout(this._toastT); this._toastT = setTimeout(() => el.classList.add('hidden'), t);
  }

  showInvite(code) {
    this.inviteCode = code;
    $('inviteCode').textContent = code;
    $('inviteName').value = this.s.name;
    $('inviteBox').classList.remove('hidden');
    $('setupBox').classList.add('hidden');
    $('settingsPanel').classList.add('hidden');
  }

  gameSettings() {
    return { botsPerTeam: this.s.bots, difficulty: this.s.diff, scoreLimit: this.s.score, timeLimit: this.s.time, lead: this.s.lead };
  }
  pilotName() { return this.s.name || 'Pilot ' + Math.floor(100 + Math.random() * 900); }

  // ------------------------------------------------------------------ Spielstart
  async withLoading(text, fn) {
    $('loadText').textContent = text;
    $('loading').classList.remove('hidden');
    await new Promise((r) => setTimeout(r, 40));
    try { return await fn(); } finally { $('loading').classList.add('hidden'); }
  }

  async startSolo() {
    this.audio.init(); this.audio.setVolume(this.s.vol / 100);
    await this.withLoading('Lade Einsatzgebiet …', () => {
      this.game = new Game(this, { era: this.s.era, mapId: this.s.map, mode: 'solo', settings: this.gameSettings() });
      this.enterGame();
      this.game.start(this.pilotName(), this.s.plane[this.s.era], this.s.team);
    });
  }

  async startHost() {
    if (!Net.available()) { this.status('PeerJS konnte nicht geladen werden.', true); return; }
    this.audio.init(); this.audio.setVolume(this.s.vol / 100);
    this.status('Erstelle Raum …');
    const net = new Net();
    let code;
    for (let i = 0; i < 4; i++) {
      code = roomCode();
      try { await net.host(code); break; } catch (e) {
        net.close();
        if (e?.type !== 'unavailable-id' || i === 3) { this.status('Raum konnte nicht erstellt werden: ' + (e?.message || e), true); return; }
      }
    }
    this.status('');
    await this.withLoading('Lade Einsatzgebiet …', () => {
      this.game = new Game(this, { era: this.s.era, mapId: this.s.map, mode: 'host', settings: this.gameSettings(), net, roomCode: code });
      this.enterGame();
      this.game.start(this.pilotName(), this.s.plane[this.s.era], this.s.team);
    });
    this.setRoomBox(code);
    this.toast(`Raum ${code} erstellt – Link im Pausenmenü (Esc)`, 5000);
  }

  setRoomBox(code) {
    const url = location.origin + location.pathname + '?room=' + code + (new URLSearchParams(location.search).get('peer') ? '&peer=' + new URLSearchParams(location.search).get('peer') : '');
    $('roomBox').classList.remove('hidden');
    $('roomCode').textContent = code;
    $('roomLink').value = url;
  }

  async startJoin(code) {
    if (!code || code.length < 4) { this.status('Bitte Raumcode eingeben.', true); return; }
    if (!Net.available()) { this.status('PeerJS konnte nicht geladen werden.', true); return; }
    this.audio.init(); this.audio.setVolume(this.s.vol / 100);
    this.status('Verbinde mit Raum ' + code + ' …');
    $('loadText').textContent = 'Verbinde mit Raum ' + code + ' …';
    $('loading').classList.remove('hidden');
    const net = new Net();
    try {
      const queue = [];
      let gotWelcome = false;
      const welcome = await new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Keine Antwort vom Host.')), 15000);
        net.onMessage = (m, from) => {
          if (m.t === 'welcome' && !gotWelcome) { gotWelcome = true; clearTimeout(t); resolve(m); }
          else if (gotWelcome) queue.push([m, from]);
        };
        net.onLeave = () => reject(new Error('Verbindung abgebrochen.'));
        net.join(code).then(() => net.send({ t: 'hello', name: this.pilotName() })).catch(reject);
      });
      $('loadText').textContent = 'Lade Einsatzgebiet …';
      await new Promise((r) => setTimeout(r, 30));
      this.game = new Game(this, { era: welcome.era, mapId: welcome.map, mode: 'client', settings: welcome.settings, net, roomCode: code });
      this.game.initFromWelcome(welcome);
      for (const [m, from] of queue) this.game.onNet(m, from);
      this.enterGame();
      this.setRoomBox(code);
      this.status('');
      this.openHangar(true);
    } catch (e) {
      net.close();
      this.status(e?.message || String(e), true);
    } finally { $('loading').classList.add('hidden'); }
  }

  enterGame() {
    this.state = 'play';
    $('menu').classList.add('hidden');
    $('pause').classList.add('hidden');
    $('end').classList.add('hidden');
    this.hud.mapImg = mapPreview(this.game.mapId, 256, 12000);
    this.hud.mapExtent = 12000;
    this.game.mouseAim = this.s.ctrl === 'mouse';
    this.camMode = 0;
    this.resize();
    $('fpsBox').classList.toggle('hidden', !this.s.fps);
    this.requestLock();
  }

  onLocalSpawn() {
    const me = this.game.me;
    _v.set(0, 0, -1).applyQuaternion(me.quat);
    this.aim.yaw = Math.atan2(-_v.x, -_v.z);
    this.aim.pitch = Math.asin(clamp(_v.y, -1, 1));
    this.updateAimDir();
    this.camPos.copy(me.pos).addScaledVector(_v, -30).add(new THREE.Vector3(0, 6, 0));
    this.camOff.copy(this.camPos).sub(me.pos);
    this.camDir.copy(_v);
    this.camQuat.copy(me.quat);
    me._pd = null; if (me._ffw) me._ffw.set(0, 0, 0);
    this.game.selWeapon = 'gun';
    me.model.setCockpit(this.camMode === 1);
  }

  requestRespawn(force) {
    if (this.state !== 'play' && !force) return;
    this.openHangar(false);
  }

  openHangar(first) {
    const g = this.game;
    this.hangarFirst = first;
    $('hangarTitle').textContent = first ? 'Flugzeug wählen' : 'Neues Flugzeug – zurück in den Kampf';
    $('hangarTeamField').classList.toggle('hidden', !first || !g.isHost);
    const list = ERA_PLANES[g.era];
    this.hangarSel = g.me?.type && list.includes(g.me.type) ? g.me.type : (list.includes(this.s.plane[g.era]) ? this.s.plane[g.era] : list[0]);
    const el = $('hangarList');
    el.innerHTML = '';
    for (const t of list) {
      const a = AIRCRAFT[t];
      const d = document.createElement('div');
      d.className = 'h-item' + (t === this.hangarSel ? ' on' : '');
      d.innerHTML = `<b>${a.name}</b><small>${a.role}</small>`;
      d.onclick = () => { this.hangarSel = t; for (const x of el.children) x.classList.remove('on'); d.classList.add('on'); };
      el.appendChild(d);
    }
    $('hangarStatus').textContent = '';
    $('hangar').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  hangarGo() {
    const g = this.game;
    if (!g || !g.me) return;
    $('hangar').classList.add('hidden');
    this.s.plane[g.era] = this.hangarSel; this.saveSettings();
    g.spawn(g.me, this.hangarSel);
    this.requestLock();
  }

  showEnd(winner) {
    const g = this.game;
    const me = g.me;
    const title = winner === 'draw' ? 'Unentschieden' : winner === me?.team ? 'Sieg!' : 'Niederlage';
    $('endTitle').textContent = title;
    $('endTitle').style.color = winner === 'draw' ? '#e8c070' : winner === me?.team ? '#9be07a' : '#ff7a6a';
    $('endScore').innerHTML = `<span style="color:#5aa9ff">Blau ${g.score.blue}</span> : <span style="color:#ff5a4f">${g.score.red} Rot</span>`;
    const col = (team) => [...g.entities.values()].filter((e) => e.team === team).sort((a, b) => b.kills - a.kills)
      .map((e) => `<div><span>${e.name}${e.isBot ? ' (KI)' : ''}</span><span>${e.kills} / ${e.deaths}</span></div>`).join('');
    $('endTable').innerHTML = `<div><h4 style="color:#5aa9ff">Team Blau</h4>${col('blue')}</div><div><h4 style="color:#ff5a4f">Team Rot</h4>${col('red')}</div>`;
    $('btnRestart').classList.toggle('hidden', !g.isHost);
    $('end').classList.remove('hidden');
    $('hangar').classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }
  hideEnd() { $('end').classList.add('hidden'); }

  connectionLost() {
    this.toast('Verbindung zum Host verloren.', 4000);
    this.quitToMenu();
  }

  quitToMenu() {
    if (this.game) { this.game.dispose(); this.game = null; }
    this.state = 'menu';
    for (const id of ['pause', 'end', 'hangar', 'loading', 'clickHint', 'fpsBox']) $(id).classList.add('hidden');
    $('roomBox').classList.add('hidden');
    $('menu').classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    this.hud.draw(null, this.camera, 0);
    this.audio.update(0, { alive: false });
    this.resize();
  }

  pause() {
    if (this.state !== 'play') return;
    this.state = 'pause';
    if (document.pointerLockElement) document.exitPointerLock?.();
    $('pause').classList.remove('hidden');
  }
  resume() {
    if (this.state !== 'pause') return;
    this.state = 'play';
    $('pause').classList.add('hidden');
    this.requestLock();
  }

  requestLock() {
    if (this.s.ctrl !== 'mouse' && this.s.ctrl !== 'keys') return;
    try { const r = this.canvas.requestPointerLock?.(); r?.catch?.(() => {}); } catch { /* ignoriert */ }
  }

  // ------------------------------------------------------------------ Eingabe
  bindInput() {
    // Tasten und Maustasten landen als Code im selben Set ("KeyW", "Space", "Mouse0" …);
    // welche Aktion daran hängt, entscheidet die Tastenbelegung
    const press = (code) => {
      const g = this.game;
      if (!g) return;
      for (const a of this.kb.actionsFor(code)) {
        switch (a) {
          case 'scores': g.showScores = true; break;
          case 'camera': this.camMode = (this.camMode + 1) % 3; g.me?.model.setCockpit(this.camMode === 1); break;
          case 'mute': this.audio.setMuted(!this.audio.muted); this.toast(this.audio.muted ? 'Ton aus' : 'Ton an', 1000); break;
          case 'weaponGun': g.selWeapon = 'gun'; break;
          case 'weaponIR': if (g.era === 'jet') g.selWeapon = 'ir'; break;
          case 'weaponRdr': if (g.era === 'jet') g.selWeapon = 'rdr'; break;
          case 'flares': if (g.me?.alive && !g.me.dying) g.me.dropFlares = true; break;
          case 'missile': this.fireMissile(); break;
          default: break;
        }
      }
    };
    const release = (code) => {
      this.keys.delete(code);
      if (this.game && this.kb.actionsFor(code).includes('scores') && !this.kb.isDown('scores', this.keys)) this.game.showScores = false;
    };
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (this.state === 'menu' || this.kbUI.isOpen()) return;
      // belegte Tasten sollen nichts im Browser auslösen (Scrollen, Fokuswechsel, Schnellsuche …)
      if (e.code !== 'Escape' && (this.kb.isBound(e.code) || e.code.startsWith('Arrow') || e.code === 'Space' || e.code === 'Tab')) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (!this.game) return;
      if (e.code === 'Escape') { if (this.state === 'play') { if (!document.pointerLockElement) this.pause(); } else if (this.state === 'pause') this.resume(); return; }
      if (e.code === 'Enter' && !$('hangar').classList.contains('hidden')) { this.hangarGo(); return; }
      if (this.state === 'play') press(e.code);
    });
    window.addEventListener('keyup', (e) => release(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); if (this.game) this.game.showScores = false; });
    this.canvas.addEventListener('mousedown', (e) => {
      if (this.state !== 'play') return;
      if (!document.pointerLockElement && $('hangar').classList.contains('hidden')) { this.requestLock(); return; }
      if (e.button === 1) e.preventDefault(); // Mittelklick: kein Auto-Scrollen
      const code = 'Mouse' + e.button;
      this.keys.add(code);
      press(code);
    });
    window.addEventListener('mouseup', (e) => {
      // Maustasten 4/5 lösen sonst im Browser "Zurück/Vor" aus
      if (this.state === 'play' && (e.button === 3 || e.button === 4)) e.preventDefault();
      release('Mouse' + e.button);
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== this.canvas) return;
      this.mouse.dx += e.movementX; this.mouse.dy += e.movementY;
    });
    window.addEventListener('wheel', (e) => {
      const g = this.game;
      if (!g || this.state !== 'play' || g.era !== 'jet') return;
      const order = ['gun', 'ir', 'rdr'];
      g.selWeapon = order[(order.indexOf(g.selWeapon) + (e.deltaY > 0 ? 1 : 2)) % 3];
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (!locked && this.state === 'play' && $('hangar').classList.contains('hidden') && $('end').classList.contains('hidden')) this.pause();
    });
  }

  fireMissile() {
    const g = this.game, me = g?.me;
    if (!me || !me.alive || me.dying || g.era !== 'jet' || this.state !== 'play') return;
    let kind = g.selWeapon;
    if (kind === 'gun') kind = me.hasMissile('ir') ? 'ir' : 'rdr';
    if (!me.hasMissile(kind)) { kind = kind === 'ir' ? 'rdr' : 'ir'; if (!me.hasMissile(kind)) { this.toast('Keine Raketen mehr', 1200); return; } }
    const tgt = g.lock?.locked && g.selWeapon === kind ? g.lock.target.id : (g.lock?.target && g.lock.progress > 0.99 ? g.lock.target.id : null);
    g.fireMissile(me, kind, tgt);
  }

  updateAimDir() {
    const { yaw, pitch } = this.aim;
    this.aim.dir.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).normalize();
  }

  applyInput(dt) {
    const g = this.game, me = g?.me;
    const sens = (this.s.sens / 100) * 0.0022;
    const inv = this.s.invert ? -1 : 1;
    const mdx = this.mouse.dx, mdy = this.mouse.dy;
    this.mouse.dx = 0; this.mouse.dy = 0;
    if (!me || !me.alive || me.dying || this.state !== 'play' || !$('hangar').classList.contains('hidden')) {
      if (me && me.alive && !me.dying) { me.firing = false; if (this.state !== 'play') { me.ctl.pitch = 0; me.ctl.roll = 0; me.ctl.yaw = 0; } }
      return;
    }
    const k = this.keys, down = (a) => this.kb.isDown(a, k);
    const kp = down('pitchUp') - down('pitchDown');
    const kr = down('rollRight') - down('rollLeft');
    const ky = down('yawRight') - down('yawLeft');
    // Gas
    const maxT = me.stats.maxThr;
    if (down('throttleUp')) me.ctl.throttle = Math.min(maxT, me.ctl.throttle + dt * 0.6);
    if (down('throttleDown')) me.ctl.throttle = Math.max(0, me.ctl.throttle - dt * 0.6);
    let pitch, roll, yaw, direct = false;
    _v.set(0, 0, -1).applyQuaternion(me.quat);
    if (g.mouseAim) {
      this.aim.yaw -= mdx * sens;
      this.aim.pitch = clamp(this.aim.pitch - mdy * sens * inv, -1.45, 1.45);
      if (kp || kr) {
        // manuelle Eingabe: Zielrichtung folgt dem Flugzeug
        const t = Math.min(1, dt * 3);
        _w.copy(this.aim.dir).lerp(_v, t).normalize();
        this.aim.yaw = Math.atan2(-_w.x, -_w.z); this.aim.pitch = Math.asin(clamp(_w.y, -1, 1));
      }
      this.updateAimDir();
      g.aimDir = this.aim.dir;
      const out = {};
      steerToward(me, this.aim.dir, out, { minPitch: -1, dt });
      pitch = kp || out.pitch; roll = kr || out.roll; yaw = ky || out.yaw;
      direct = !kp && !kr && !ky;
    } else {
      this.stick.x = clamp(this.stick.x + mdx * sens * 2.2, -1, 1);
      this.stick.y = clamp(this.stick.y + mdy * sens * 2.2 * inv, -1, 1);
      this.stick.x *= Math.pow(0.04, dt); this.stick.y *= Math.pow(0.04, dt);
      pitch = kp || -this.stick.y; roll = kr || this.stick.x; yaw = ky;
      g.aimDir = null;
    }
    // Ohnmacht durch G-Belastung: der Pilot lässt den Knüppel los
    if (me.bo > 1) { pitch = Math.min(pitch, 0.1) * 0.3; roll *= 0.3; }
    // Autopilot-Ausgaben sind bereits glatt (zusätzliche Glättung würde nur Verzögerung bringen),
    // Tasten werden weich eingeblendet
    const sm = direct ? 1 : 1 - Math.exp(-dt * 12);
    me.ctl.pitch += (clamp(pitch, -1, 1) - me.ctl.pitch) * sm;
    me.ctl.roll += (clamp(roll, -1, 1) - me.ctl.roll) * sm;
    me.ctl.yaw += (clamp(yaw, -1, 1) - me.ctl.yaw) * sm;
    me.firing = !!down('fire') && me.bo < 1;
    me.airbrake = !!down('airbrake') || (me.ctl.throttle < 0.02 && me.era === 'jet');
  }

  // ------------------------------------------------------------------ Kamera
  updateCamera(dt) {
    const g = this.game, me = g.me, cam = this.camera;
    // ohne logarithmischen Tiefenpuffer: Nahebene so weit wie möglich (Genauigkeit in der Ferne)
    const wantNear = this.logDepth ? 0.3 : this.camMode === 1 ? 0.5 : 1.5;
    if (cam.near !== wantNear) { cam.near = wantNear; cam.updateProjectionMatrix(); }
    const jet = g.era === 'jet';
    if (me && (me.alive && !me.dying)) {
      const L = me.model.info.length;
      _u.set(0, 1, 0).applyQuaternion(me.quat);
      _v.set(0, 0, -1).applyQuaternion(me.quat);
      if (this.camMode === 1) {
        const eye = _w.fromArray(me.model.info.eye).applyQuaternion(me.quat).add(me.pos);
        cam.position.copy(eye);
        if (g.mouseAim) {
          cam.up.copy(_u);
          cam.lookAt(_w.copy(eye).addScaledVector(this.aim.dir, 100));
        } else cam.quaternion.copy(me.quat);
      } else {
        const dist = (jet ? 1.45 : 1.55) * L * (this.camMode === 2 ? 2.4 : 1);
        if (g.mouseAim) {
          // Blickrichtung minimal geglättet (Maus kommt in Schritten), Versatz relativ zum Flugzeug geglättet:
          // so ruckelt nichts, auch wenn das Flugzeug schnell ist oder die Bildrate schwankt
          this.camDir.lerp(this.aim.dir, 1 - Math.exp(-dt * 30)).normalize();
          const dir = this.camDir;
          const want = _w.copy(dir).multiplyScalar(-dist).add(_u.set(0, dist * 0.24, 0));
          this.camOff.lerp(want, 1 - Math.exp(-dt * 10));
          cam.position.copy(me.pos).add(this.camOff);
          this.camPos.copy(cam.position);
          cam.up.set(0, 1, 0);
          cam.lookAt(_w.copy(me.pos).addScaledVector(dir, dist * 4).add(_u.set(0, dist * 0.12, 0)));
        } else {
          this.camQuat.slerp(me.quat, 1 - Math.exp(-dt * 6));
          const off = _w.set(0, dist * 0.26, dist).applyQuaternion(this.camQuat);
          cam.position.copy(me.pos).add(off);
          cam.up.set(0, 1, 0).applyQuaternion(this.camQuat);
          cam.lookAt(_v.multiplyScalar(dist * 3).add(me.pos));
        }
      }
      const gnd = g.world.ground(cam.position.x, cam.position.z) + 2;
      if (cam.position.y < gnd) cam.position.y = gnd;
      cam.fov += ((jet ? 66 : 70) + clamp((me.speed - 120) * 0.03, 0, 8) - cam.fov) * Math.min(1, dt * 2);
    } else {
      // Beobachtungskamera: kreist um Wrack, Killer oder Spawn
      const t = (me?.dying ? me : g.killCam?.alive ? g.killCam : null);
      const center = t ? t.pos : (me && me.pos.lengthSq() > 1 ? me.pos : _w.set(0, 1500 + g.world.map.altBonus, 0));
      this.orbit += dt * 0.25;
      const r = t ? 45 : 2000;
      cam.position.set(center.x + Math.cos(this.orbit) * r, center.y + (t ? 14 : 600), center.z + Math.sin(this.orbit) * r);
      const gnd = g.world.ground(cam.position.x, cam.position.z) + 5;
      if (cam.position.y < gnd) cam.position.y = gnd;
      cam.up.set(0, 1, 0);
      cam.lookAt(center);
      cam.fov = 60;
    }
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 1.8);
      const s = this.shake * 0.5;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s;
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  // ------------------------------------------------------------------ Schleife
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, this.quality.pixel);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.dyn.acc = 0; this.dyn.n = 0; this.dyn.good = 0;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.pCam.aspect = w / h; this.pCam.updateProjectionMatrix();
    this.hud.resize(w, h, Math.min(window.devicePixelRatio || 1, 1.5));
  }

  // Dynamische Auflösung: fällt die Bildrate unter ~42 FPS, wird die Renderauflösung schrittweise
  // gesenkt (bis zur Untergrenze der Grafikstufe); läuft es wieder flüssig, steigt sie langsam an
  adaptResolution(raw) {
    const d = this.dyn;
    if (!(raw > 0) || raw > 0.25) return;
    d.fpsAcc += raw; d.fpsN++;
    if (d.fpsAcc >= 0.5) {
      if (this.s.fps) $('fpsBox').textContent = `${Math.round(d.fpsN / d.fpsAcc)} FPS · Auflösung ${Math.round(this.renderer.getPixelRatio() / Math.min(window.devicePixelRatio || 1, this.quality.pixel) * 100)} %`;
      d.fpsAcc = 0; d.fpsN = 0;
    }
    if (!this.s.autoRes) return;
    d.acc += raw; d.n++;
    if (d.acc < 1) return;
    const avg = d.acc / d.n;
    d.acc = 0; d.n = 0;
    const base = Math.min(window.devicePixelRatio || 1, this.quality.pixel);
    const min = Math.min(base, this.quality.minPixel);
    const cur = this.renderer.getPixelRatio();
    let pr = cur;
    if (avg > 1 / 42) { pr = Math.max(min, cur - 0.1); d.good = 0; }
    else if (avg < 1 / 56) { if (++d.good >= 3) { pr = Math.min(base, cur + 0.05); d.good = 0; } }
    else d.good = 0;
    if (Math.abs(pr - cur) > 0.001) { this.renderer.setPixelRatio(pr); this.renderer.setSize(window.innerWidth, window.innerHeight, false); }
  }

  loop(t) {
    requestAnimationFrame((tt) => this.loop(tt));
    let dt = (t - this.last) / 1000;
    this.last = t;
    if (!(dt > 0)) dt = 0.016;
    const raw = dt;
    dt = Math.min(dt, 0.05);
    if (this.state === 'menu' || !this.game) {
      this.renderMenu(dt);
      return;
    }
    this.adaptResolution(raw);
    const g = this.game;
    const frozen = this.state === 'pause' && g.mode === 'solo';
    if (!frozen) {
      this.applyInput(dt);
      g.update(dt);
    }
    $('clickHint').classList.toggle('hidden', !(this.state === 'play' && !document.pointerLockElement && $('hangar').classList.contains('hidden') && $('end').classList.contains('hidden')));
    this.updateCamera(dt);
    const cam = this.camera;
    // entfernte Flugzeuge ohne Kleinteile zeichnen (spart viele Draw-Calls)
    for (const e of g.aliveList) if (e !== g.me && e.model) e.model.setFar(e.pos.distanceToSquared(cam.position) > 450 * 450);
    g.world.update(frozen ? 0 : dt, cam.position, g.fx, g.me?.alive ? g.me.pos : cam.position);
    if (!frozen) g.fx.update(dt, cam.position, (x, z) => g.world.ground(x, z));
    // Ton
    const me = g.me;
    _w.set(1, 0, 0).applyQuaternion(cam.quaternion);
    this.audio.listener = { pos: cam.position, right: _w };
    let fly = null;
    if (me?.alive) {
      let bd = 450;
      for (const e of g.aliveList) {
        if (e === me) continue;
        const d = e.pos.distanceTo(cam.position);
        if (d < bd) {
          bd = d;
          _v.copy(cam.position).sub(e.pos).normalize();
          const vs = e.vel.dot(_v), vl = me.vel.dot(_v);
          fly = { pos: e.pos, era: e.era, doppler: clamp((340 + vl * -1) / (340 - vs), 0.6, 1.6) };
        }
      }
    }
    this.audio.update(dt, {
      alive: !!(me && me.alive && !me.dying) && this.state !== 'menu', era: g.era, throttle: me?.ctl.throttle ?? 0, speed: me?.speed ?? 0,
      cockpit: this.camMode === 1, lock: g.lock?.locked ? 'lock' : g.lock?.target ? 'seek' : 'none', missileWarn: !!g.missileWarn, fly,
    });
    this.renderer.render(g.world.scene, cam);
    this.hud.draw(g, cam, dt);
  }

  renderMenu(dt) {
    this.pT += dt;
    if (this.pModel) {
      const L = this.pLen || 10;
      this.pHolder.rotation.y = this.pT * 0.25 + 0.8;
      this.pHolder.position.y = Math.sin(this.pT * 0.8) * 0.15;
      this.pHolder.rotation.z = Math.sin(this.pT * 0.5) * 0.06;
      this.pModel.animate({ pitch: Math.sin(this.pT * 0.7) * 0.4, roll: Math.sin(this.pT * 0.45) * 0.6, yaw: Math.sin(this.pT * 0.3) * 0.5 }, dt, 0.9);
      const w = window.innerWidth;
      // Flugzeug in der Bildmitte zwischen den Panels zeigen
      const shift = w > 1100 ? ((560 - 400) / 2 / w) * 2 : 0;
      this.pCam.position.set(L * 1.45, L * 0.42, L * 1.55);
      this.pCam.lookAt(0, -L * 0.02, 0);
      this.pCam.setViewOffset(w, window.innerHeight, -shift * w * 0.5, 0, w, window.innerHeight);
    }
    this.renderer.render(this.pScene, this.pCam);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try { window.app = new App(); } catch (e) {
    console.error(e);
    document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font:16px sans-serif;background:#111;z-index:99;padding:30px;text-align:center">WebGL konnte nicht gestartet werden.<br>${e.message}</div>`);
  }
});
