// Werkbank: setzt Rumpf, Flügel, Steuerflächen, Propeller, Cockpit usw. zu einem Modell zusammen
import * as THREE from 'three';
import {
  makeProfile, loft, buildWing, paint, mesh, hingePart, skinMaterial, sharedMats, lathe, cyl, box,
  fuselageDecal, wingDecal, decalMaterial, tube, sePoint, mergeGeos,
} from './builder.js';
import { propDiscTex } from './textures.js';
import { DEG, clamp } from '../util.js';

const IDENT = new THREE.Matrix4();

export class PlaneKit {
  constructor(opts = {}) {
    this.root = new THREE.Group();
    this.skin = skinMaterial(opts);
    this.mats = sharedMats();
    this.guns = [];      // {pos:[x,y,z], kind}
    this.hardpoints = []; // {pos, kind}
    this.nozzles = [];
    this.wings = {};
    this.info = { eye: [0, 0.8, 0], engine: [0, 0, -2], exhausts: [] };
    this.decalMats = new Map();
  }

  static partOf(key, side) {
    if (key === 'stab' || key === 'fin' || key === 'finL' || key === 'finR') return 't';
    if (key === 'wing') return side > 0 ? 'wR' : 'wL';
    return null;
  }

  add(geo, mat = this.skin, name) {
    const m = mesh(geo, mat, name);
    this.root.add(m);
    return m;
  }

  painted(geo, fn, mat = this.skin, name) {
    paint(geo, fn);
    return this.add(geo, mat, name);
  }

  fuselage(keys, fn, o = {}) {
    const prof = makeProfile(keys);
    const geo = loft(prof, { nLong: o.nLong ?? 70, nRad: o.nRad ?? 44, capStart: o.capStart, capEnd: o.capEnd ?? true, ...o });
    this.painted(geo, fn, o.mat ?? this.skin, o.name);
    return prof;
  }

  // Flügelpaar (oder einzelne Seite bei vertikal) mit Steuerflächen
  wingPair(def, fn, roles = {}, key = 'wing') {
    const res = {};
    for (const side of def.single ? [1] : [1, -1]) {
      const w = buildWing({ ...def, side });
      paint(w.geo, fn);
      const m = this.add(w.geo);
      m.name = key;
      const part = PlaneKit.partOf(key, def.single ? 0 : side);
      if (part) m.userData.part = part;
      for (const s of w.surfaces) {
        paint(s.geo, fn);
        const hp = hingePart(s, this.skin, s.name);
        hp.userData.ctrl = { role: roles[s.name] ?? s.name, side, axis: hp.userData.axis.toArray() };
        if (part) hp.userData.part = part;
        delete hp.userData.axis;
        this.root.add(hp);
      }
      res[side] = w;
    }
    this.wings[key] = { def, res };
    return res;
  }

  // vollständig bewegliches Leitwerk (Pendelruder / Canards)
  allMoving(def, fn, role, key, pivotU = 0.35) {
    for (const side of [1, -1]) {
      const w = buildWing({ ...def, side });
      paint(w.geo, fn);
      const a = w.point(0, pivotU, 'c');
      const b = a.clone().add(new THREE.Vector3(side, 0, 0));
      const hp = hingePart({ name: key, geo: w.geo, hingeA: a, hingeB: b }, this.skin, key);
      hp.userData.ctrl = { role, side, axis: hp.userData.axis.toArray() };
      if (key === 'stab') hp.userData.part = 't';
      delete hp.userData.axis;
      this.root.add(hp);
      this.wings[key] = this.wings[key] || { def, res: {} };
      this.wings[key].res[side] = w;
    }
  }

  // Seitenleitwerk: Flügel um 90° gedreht (+ optional geneigt und verschoben)
  fin(def, fn, cant = 0, xOff = 0, key = 'fin') {
    const m = new THREE.Matrix4().makeRotationZ(Math.PI / 2 - cant);
    m.premultiply(new THREE.Matrix4().makeTranslation(xOff, 0, 0));
    const res = this.wingPair({ ...def, single: true, matrix: m }, fn, { rudder: 'rudder' }, key);
    return res[1];
  }

  decalFus(prof, z, y, wz, hy, tex, sides = [1, -1]) {
    const mat = decalMaterial(tex);
    for (const s of sides) this.root.add(fuselageDecal(prof, s, z, y, wz, hy, mat));
  }

  decalWing(key, side, o, tex) {
    const w = this.wings[key];
    const wg = w.res[side];
    let mat = this.decalMats.get(tex);
    if (!mat) { mat = decalMaterial(tex); mat.side = THREE.DoubleSide; this.decalMats.set(tex, mat); }
    const d = wingDecal(wg, w.def, o, mat);
    d.material = mat;
    const part = PlaneKit.partOf(key, w.def.single ? 0 : side);
    if (part) d.userData.part = part;
    this.root.add(d);
  }

  canopy(keys, frames = [], o = {}) {
    const prof = makeProfile(keys);
    const geo = loft(prof, { nLong: 40, nRad: 30, thetaStart: -Math.PI / 2, thetaEnd: Math.PI / 2, capStart: false, capEnd: false });
    const glass = mesh(geo, this.mats.glass, 'canopy');
    glass.castShadow = false;
    glass.renderOrder = 2;
    this.root.add(glass);
    // Rahmen
    const fm = o.frameMat ?? this.skin;
    const fgeos = [];
    const fr = o.frameR ?? 0.022;
    for (const z of frames) {
      const pr = prof(z);
      const pts = [];
      for (let i = 0; i <= 16; i++) {
        const th = -Math.PI / 2 + (i / 16) * Math.PI;
        const [x, y] = sePoint({ ...pr, w: pr.w + 0.006, ht: pr.ht + 0.006 }, th);
        pts.push(new THREE.Vector3(x, y, z));
      }
      fgeos.push(tube(pts, fr, 5));
    }
    // Längsrahmen (Schienen)
    for (const th of o.rails ?? [-Math.PI / 2 + 0.02, Math.PI / 2 - 0.02]) {
      const pts = [];
      const zs = prof.keys;
      const z0 = zs[0].z, z1 = zs[zs.length - 1].z;
      for (let i = 0; i <= 14; i++) {
        const z = z0 + (z1 - z0) * (i / 14);
        const pr = prof(z);
        const [x, y] = sePoint({ ...pr, w: pr.w + 0.006, ht: pr.ht + 0.006 }, th);
        pts.push(new THREE.Vector3(x, y, z));
      }
      fgeos.push(tube(pts, fr * 0.9, 5));
    }
    if (fgeos.length) {
      const g = mergeGeos(fgeos);
      paint(g, o.framePaint ?? (() => o.frameColor ?? 0x444444));
      this.root.add(mesh(g, fm, 'canopyFrame'));
    }
    return prof;
  }

  pilot(pos, style = 'ww2') {
    const g = new THREE.Group();
    g.name = 'pilot';
    const jacket = style === 'jet' ? 0x4c5a45 : 0x5a4330;
    const mat = (c, r = 0.8, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.26, 4, 10), mat(jacket));
    torso.scale.set(1.15, 1, 0.8);
    g.add(torso);
    const hg = new THREE.Group();
    hg.name = 'head';
    hg.position.set(0, 0.27, 0);
    g.add(hg);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), mat(0xd9a77f, 0.6));
    head.position.set(0, 0.06, -0.01);
    hg.add(head);
    const helmetC = style === 'jet' ? 0xd8d8d2 : 0x5b3b22;
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.118, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), mat(helmetC, style === 'jet' ? 0.35 : 0.7));
    helmet.position.copy(head.position).add(new THREE.Vector3(0, 0.012, 0.01));
    hg.add(helmet);
    if (style === 'jet') {
      const visor = new THREE.Mesh(new THREE.SphereGeometry(0.122, 16, 10, Math.PI * 0.6, Math.PI * 0.8, Math.PI * 0.28, Math.PI * 0.3), mat(0x1a1d22, 0.1, 0.8));
      visor.position.copy(head.position);
      visor.rotation.y = Math.PI;
      hg.add(visor);
      const mask = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.09, 10), mat(0x3b4038));
      mask.rotation.x = Math.PI / 2; mask.position.set(0, 0.02, -0.1);
      hg.add(mask);
      const hose = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.014, 5, 10, Math.PI * 0.7), mat(0x2a2d28));
      hose.position.set(0.05, -0.09, -0.06); hose.rotation.set(0, 0, -1.2);
      g.add(hose);
    } else {
      for (const sx of [-1, 1]) {
        const gg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10), mat(0x9db3c0, 0.15, 0.7));
        gg.rotation.x = Math.PI / 2; gg.position.set(sx * 0.045, 0.12, -0.1);
        hg.add(gg);
      }
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 0.05), mat(0x3a3f2f));
      mask.position.set(0, 0.02, -0.1);
      hg.add(mask);
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.03, 6, 12), mat(0xe8e2d0, 0.9));
      scarf.rotation.x = Math.PI / 2; scarf.position.set(0, 0.2, 0);
      g.add(scarf);
    }
    g.position.set(...pos);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.root.add(g);
    this.info.eye = [pos[0], pos[1] + 0.36, pos[2] - 0.02];
    return g;
  }

  // Cockpit-Innenraum: Wanne, Instrumentenbrett, Reflexvisier
  cockpit(z0, z1, yTop, w) {
    const g = new THREE.Group();
    g.name = 'cockpitInt';
    const tub = new THREE.Mesh(new THREE.BoxGeometry(w * 1.6, 0.5, z1 - z0), this.mats.dark);
    tub.position.set(0, yTop - 0.24, (z0 + z1) / 2);
    g.add(tub);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(w * 1.5, 0.22, 0.06), this.mats.black);
    panel.position.set(0, yTop - 0.06, z0 + 0.05);
    g.add(panel);
    const sight = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.08), new THREE.MeshStandardMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.5 }));
    sight.position.set(0, yTop + 0.12, z0 + 0.03);
    sight.rotation.x = -0.4;
    g.add(sight);
    this.root.add(g);
  }

  // Propeller: Spinner + Blätter + Unschärfe-Scheibe
  propeller(o) {
    const g = new THREE.Group();
    g.name = 'prop';
    g.position.set(0, o.y ?? 0, o.z);
    // Spinner
    const sp = lathe(o.spinner.map(([r, z]) => [r, z - o.z]), 40);
    paint(sp, o.spinnerPaint ?? (() => o.spinnerColor ?? 0x222222));
    const spm = mesh(sp, this.mats.vcolShiny);
    g.add(spm);
    // Blätter
    const bladeGroup = new THREE.Group();
    bladeGroup.name = 'blades';
    const n = o.blades;
    const R = o.radius;
    const rootR = o.rootR ?? 0.16;
    const beta = (s) => (o.beta0 ?? 58) - (o.beta1 ?? 32) * s;
    const chord = (s) => {
      const base = (o.chordRoot ?? 0.17) + (o.chordMax ?? 0.1) * Math.sin(Math.PI * clamp(s * 1.25, 0, 1));
      return base * Math.sqrt(Math.max(0.04, 1 - Math.pow(s, 8)));
    };
    const def = {
      side: 1, x0: rootR, span: R - rootR, chord, le: (s) => -chord(s) * 0.4,
      twist: (s) => (90 - beta(s)) * DEG, thick: (s) => 0.12 - 0.07 * s, camber: 0.03,
      nSpan: 16, nChord: 8, matrix: new THREE.Matrix4().makeRotationZ(Math.PI / 2), tipCluster: 1.8,
    };
    const bw = buildWing(def);
    paint(bw.geo, (p) => (p.y > R - (o.tipBand ?? 0.12) ? (o.tipColor ?? 0xe0b520) : (o.bladeColor ?? 0x17181a)));
    for (let i = 0; i < n; i++) {
      const bm = mesh(bw.geo, this.mats.vcol, 'blade');
      bm.rotation.z = (i / n) * Math.PI * 2;
      bladeGroup.add(bm);
    }
    g.add(bladeGroup);
    // Scheibe
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 48), new THREE.MeshBasicMaterial({
      map: propDiscTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.0,
    }));
    disc.name = 'propdisc';
    disc.position.z = 0.02;
    disc.renderOrder = 3;
    g.add(disc);
    this.root.add(g);
    return g;
  }

  // Auspuffstutzen beidseitig
  exhausts(prof, zs, y, o = {}) {
    const geos = [];
    for (const z of zs) {
      const pr = prof(z);
      for (const s of [1, -1]) {
        const g = new THREE.CylinderGeometry(o.r ?? 0.045, (o.r ?? 0.045) * 1.25, o.len ?? 0.16, 8);
        g.rotateZ(s * Math.PI / 2);
        g.rotateY(s * -0.35);
        g.translate(s * (pr.w + 0.03), y, z);
        geos.push(g);
        this.info.exhausts.push([s * (pr.w + 0.11), y, z + 0.04]);
      }
    }
    const m = mesh(mergeGeos(geos), this.mats.exhaust);
    this.root.add(m);
  }

  // Verkleidung zwischen Rumpf und Flügelwurzel (glättet den Übergang)
  rootFillet(prof, zLE, zTE, yWing, fn, bulge = 0.1) {
    const keys = [];
    const n = 7;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const z = zLE - 0.25 + (zTE + 0.7 - (zLE - 0.25)) * t;
      const pr = prof(z);
      const b = bulge * Math.sin(Math.PI * Math.min(1, t * 1.3)) + 0.01;
      keys.push({ z, w: pr.w + b, ht: 0.05 + 0.1 * Math.sin(Math.PI * t), hb: 0.12 + 0.12 * Math.sin(Math.PI * t), yc: yWing + 0.06, n: 2.4 });
    }
    const g = loft(makeProfile(keys), { nLong: 24, nRad: 28, capStart: true, capEnd: true });
    return this.painted(g, fn);
  }

  rod(a, b, r, color = 0x2a2a2a, mat) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const len = A.distanceTo(B);
    const g = new THREE.CylinderGeometry(r, r, len, 8);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
    g.translate(A.x, A.y, A.z);
    paint(g, () => color);
    return this.add(g, mat ?? this.mats.vcolShiny);
  }

  blade(x, y, z, h, len, color, down = false) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(len, 0); shape.lineTo(len * 0.55, h); shape.lineTo(len * 0.2, h); shape.lineTo(0, 0);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: false });
    g.translate(0, 0, -0.01);
    g.rotateY(-Math.PI / 2);
    if (down) g.rotateZ(Math.PI);
    g.translate(x, y, z);
    paint(g, () => color);
    return this.add(g, this.mats.vcol);
  }

  formationLight(x, y, z, w, h, rotY = 0) {
    this.mats.form ??= new THREE.MeshBasicMaterial({ color: 0x9dffb0, transparent: true, opacity: 0.55 });
    const g = new THREE.PlaneGeometry(w, h);
    g.rotateY(rotY); g.translate(x, y, z);
    const m = new THREE.Mesh(g, this.mats.form);
    this.root.add(m);
    return m;
  }

  gunBarrel(pos, len, r = 0.022, fairing = 0) {
    const g = cyl(r, r, len, 10);
    g.translate(pos[0], pos[1], pos[2] - len / 2);
    this.add(g, this.mats.gun);
    if (fairing) {
      const f = cyl(fairing * 0.7, fairing, len * 0.45, 12);
      f.translate(pos[0], pos[1], pos[2] - len * 0.2);
      this.add(f, this.mats.dark);
    }
    return [pos[0], pos[1], pos[2] - len];
  }

  navLights(left, right, tail) {
    const sg = new THREE.SphereGeometry(0.05, 8, 6);
    const l = new THREE.Mesh(sg, this.mats.nav.red); l.position.set(...left); this.root.add(l);
    const r = new THREE.Mesh(sg, this.mats.nav.green); r.position.set(...right); this.root.add(r);
    if (tail) { const t = new THREE.Mesh(sg, this.mats.nav.white); t.position.set(...tail); this.root.add(t); }
  }

  // Düse mit beweglichen Klappen, glühendem Inneren und Nachbrennerflamme
  nozzle(x, y, z0, len, r0, r1, o = {}) {
    const grp = new THREE.Group();
    grp.name = 'nozzleG';
    grp.position.set(x, y, 0);
    // fester Übergang
    const ring = lathe([[r0 * 1.02, z0 - 0.05], [r0, z0 + len * 0.25]], 40);
    paint(ring, () => 0x5a5652);
    grp.add(mesh(ring, this.mats.nozzle));
    // Klappen (Petals): einzelne Segmente, die sich mit dem Schub öffnen
    const petals = new THREE.Group();
    petals.name = 'petals';
    petals.position.z = z0 + len * 0.25;
    const n = o.petals ?? 16;
    const pl = len * 0.75;
    const pg = new THREE.CylinderGeometry(r1, r0, pl, 3, 1, true, -Math.PI / n * 1.05, (Math.PI * 2 / n) * 1.05);
    pg.rotateX(Math.PI / 2); pg.translate(0, 0, pl / 2);
    paint(pg, (p) => new THREE.Color(0x77706a).lerp(new THREE.Color(0x3a3430), Math.min(1, p.z / pl)));
    for (let i = 0; i < n; i++) {
      const pm = mesh(pg, this.mats.nozzleDS);
      pm.rotation.z = (i / n) * Math.PI * 2;
      petals.add(pm);
    }
    grp.add(petals);
    // dunkles Inneres + Turbinen-Glühen
    const inner = new THREE.Mesh(new THREE.CircleGeometry(r1 * 0.95, 24), this.mats.intake);
    inner.position.z = z0 + len * 0.35;
    grp.add(inner);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(r1 * 0.8, 24), new THREE.MeshBasicMaterial({ color: 0xff7a30, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.name = 'nozzleGlow';
    glow.position.z = z0 + len * 0.36;
    grp.add(glow);
    // Turbinenstern
    const st = new THREE.Mesh(new THREE.CylinderGeometry(r1 * 0.25, r1 * 0.35, 0.25, 12), this.mats.dark);
    st.rotation.x = Math.PI / 2; st.position.z = z0 + len * 0.3;
    grp.add(st);
    this.root.add(grp);
    // Flamme
    const fl = new THREE.Group();
    fl.name = 'flame';
    fl.position.set(x, y, z0 + len * 0.8);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r1 * 0.85, 3.2, 20, 1, true), this.mats.flame);
    cone.rotation.x = Math.PI / 2; cone.position.z = 1.6;
    fl.add(cone);
    const core = new THREE.Mesh(new THREE.ConeGeometry(r1 * 0.5, 1.6, 16, 1, true), this.mats.flameCore);
    core.rotation.x = Math.PI / 2; core.position.z = 0.8;
    fl.add(core);
    for (let i = 0; i < 4; i++) {
      const d = new THREE.Mesh(new THREE.SphereGeometry(r1 * 0.32, 10, 8), this.mats.flameCore);
      d.scale.set(1, 1, 1.8);
      d.position.z = 0.6 + i * 0.62;
      d.name = 'diamond';
      fl.add(d);
    }
    fl.visible = false;
    this.root.add(fl);
    this.nozzles.push([x, y, z0 + len]);
  }

  // Luftbremse auf dem Rumpfrücken (klappt nach oben auf)
  airbrake(z0, len, w, y, fn) {
    const g = new THREE.Group();
    g.name = 'airbrake';
    g.position.set(0, y, z0);
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(w * 0.42, len); shape.lineTo(-w * 0.42, len); shape.lineTo(-w / 2, 0);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
    geo.rotateX(Math.PI / 2); geo.translate(0, 0.02, 0);
    paint(geo, (p) => fn(new THREE.Vector3(p.x, p.y + y, p.z + z0), new THREE.Vector3(0, 1, 0)));
    g.add(mesh(geo, this.skin));
    const ram = cyl(0.03, 0.03, len * 0.5, 6); ram.rotateX(-0.6); ram.translate(0, -0.12, len * 0.3);
    paint(ram, () => 0x555555);
    g.add(mesh(ram, this.mats.vcol));
    g.userData.ctrl = { role: 'airbrake', side: 1, axis: [1, 0, 0] };
    this.root.add(g);
  }

  // Lenkflugkörper-Modell
  static missileGeo(kind) {
    const L = kind === 'ir' ? 2.9 : 3.7;
    const R = kind === 'ir' ? 0.065 : 0.09;
    const geos = [];
    const body = cyl(R, R, L * 0.82, 14);
    body.translate(0, 0, L * 0.02);
    paint(body, (p) => (p.z < -L * 0.22 && p.z > -L * 0.27 ? 0xd8b020 : p.z > L * 0.05 && p.z < L * 0.1 ? 0x8a6a3a : 0xdedfda));
    geos.push(body);
    const nose = lathe(kind === 'ir'
      ? [[0.0, -L / 2 - 0.05], [R * 0.7, -L / 2 + 0.02], [R, -L / 2 + 0.12]]
      : [[0.0, -L / 2 - 0.25], [R * 0.45, -L / 2 - 0.1], [R * 0.85, -L / 2 + 0.05], [R, -L / 2 + 0.12]], 14);
    paint(nose, () => (kind === 'ir' ? 0x252a30 : 0xcfd0cb));
    geos.push(nose);
    const finSet = (z, span, chord, sweep) => {
      for (let i = 0; i < 4; i++) {
        const shape = new THREE.Shape();
        shape.moveTo(0, 0); shape.lineTo(span, sweep); shape.lineTo(span, sweep + chord * 0.4); shape.lineTo(0, chord); shape.lineTo(0, 0);
        const g = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false });
        g.translate(0, 0, -0.004);
        g.rotateX(Math.PI / 2);
        g.rotateZ(Math.PI / 4 + (i * Math.PI) / 2);
        g.translate(0, 0, z);
        paint(g, () => 0xcfd0cb);
        geos.push(g);
      }
    };
    finSet(-L / 2 + 0.25, R + 0.09, 0.16, 0.05);
    finSet(L / 2 - 0.42, R + (kind === 'ir' ? 0.14 : 0.16), 0.4, 0.18);
    if (kind === 'rdr') finSet(-L * 0.08, R + 0.12, 0.45, 0.2);
    const ex = cyl(R * 0.75, R * 0.85, 0.06, 12); ex.translate(0, 0, L / 2 - 0.02);
    paint(ex, () => 0x2a2725);
    geos.push(ex);
    return mergeGeos(geos);
  }

  hardpoint(pos, kind, pylonH = 0.18, rail = false) {
    const mg = PlaneKit._mg || (PlaneKit._mg = { ir: PlaneKit.missileGeo('ir'), rdr: PlaneKit.missileGeo('rdr') });
    const m = mesh(mg[kind], this.mats.vcolShiny, 'missile');
    m.position.set(pos[0], pos[1] - pylonH - (kind === 'ir' ? 0.07 : 0.1), pos[2]);
    m.userData.hp = this.hardpoints.length;
    this.root.add(m);
    // Pylon
    const pl = rail ? box(0.06, 0.08, 1.6, pos[0], pos[1] - 0.04, pos[2]) : box(0.07, pylonH + 0.04, 1.3, pos[0], pos[1] - pylonH / 2 + 0.02, pos[2] + 0.1);
    paint(pl, () => 0x8c9399);
    this.add(pl, this.mats.vcol);
    this.hardpoints.push({ pos: [m.position.x, m.position.y, m.position.z], kind });
  }

  finish(extra = {}) {
    const info = { guns: this.guns, hardpoints: this.hardpoints, nozzles: this.nozzles, ...this.info, ...extra };
    this.classifyParts(info);
    this.consolidate();
    this.root.userData.model = info;
    return this.root;
  }

  // Kleinteile außerhalb des Rumpfes der jeweiligen Tragfläche zuordnen (für Flügelabriss)
  classifyParts(info) {
    const fw = info.fusW ?? (info.jet ? 1.2 : 0.6);
    const tailZ = info.tail?.[2] ?? 99;
    const skip = new Set(['prop', 'pilot', 'canopy', 'canopyFrame', 'cockpitInt', 'flame', 'nozzleG', 'airbrake']);
    const box = new THREE.Box3(), c = new THREE.Vector3();
    for (const o of this.root.children) {
      if (o.userData.part || skip.has(o.name)) continue;
      box.setFromObject(o);
      if (box.isEmpty()) continue;
      box.getCenter(c);
      if (Math.abs(c.x) > fw * 1.1 && c.z < tailZ - 1.2) o.userData.part = c.x > 0 ? 'wR' : 'wL';
    }
  }

  // statische Meshes gleichen Materials (und gleichen Bauteils) zu einem Mesh verschmelzen
  consolidate() {
    const keep = new Set(['canopy', 'canopyFrame', 'missile']);
    const groups = new Map();
    const remove = [];
    for (const o of this.root.children) {
      if (!o.isMesh || keep.has(o.name) || o.userData.ctrl) continue;
      o.updateMatrix();
      let geo = o.geometry;
      if (!o.matrix.equals(IDENT)) { geo = geo.clone(); geo.applyMatrix4(o.matrix); }
      const key = o.material.uuid + '|' + (o.userData.part ?? '');
      if (!groups.has(key)) groups.set(key, { mat: o.material, part: o.userData.part, geos: [], shadow: o.castShadow, ro: o.renderOrder });
      groups.get(key).geos.push(geo);
      remove.push(o);
    }
    for (const o of remove) this.root.remove(o);
    for (const g of groups.values()) {
      const m = mesh(g.geos.length === 1 ? g.geos[0] : mergeGeos(g.geos), g.mat);
      m.castShadow = g.shadow; m.renderOrder = g.ro;
      if (g.part) m.userData.part = g.part;
      this.root.add(m);
    }
  }
}

export { makeProfile, paint, cyl, box, lathe, tube, loft, mergeGeos, sePoint, buildWing };
