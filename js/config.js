// Spielwerte: Flugzeuge, Bordwaffen, Lenkflugkörper
export const GUNS = {
  cannon20: { bc: 0.00055, name: '20-mm-Kanone', speed: 840, dmg: 9, rof: 10, spread: 0.004, tracer: 3, color: [1.0, 0.72, 0.32], width: 0.22, ammo: 150, snd: 'cannon' },
  cannon20j: { bc: 0.0007, name: '20-mm-Kanone', speed: 620, dmg: 9, rof: 8, spread: 0.006, tracer: 3, color: [1.0, 0.75, 0.35], width: 0.22, ammo: 110, snd: 'cannon' },
  mg303: { bc: 0.0008, name: '.303-MG', speed: 740, dmg: 2, rof: 17, spread: 0.006, tracer: 4, color: [1.0, 0.9, 0.55], width: 0.12, ammo: 400, snd: 'mg' },
  hmg13: { bc: 0.0006, name: '13-mm-MG', speed: 750, dmg: 3.3, rof: 15, spread: 0.005, tracer: 3, color: [1.0, 0.85, 0.45], width: 0.15, ammo: 320, snd: 'mg' },
  hmg50: { bc: 0.0005, name: '.50-MG', speed: 870, dmg: 3.2, rof: 13, spread: 0.005, tracer: 4, color: [1.0, 0.8, 0.4], width: 0.15, ammo: 380, snd: 'mg' },
  mg77: { bc: 0.0008, name: '7,7-mm-MG', speed: 750, dmg: 2, rof: 16, spread: 0.006, tracer: 4, color: [1.0, 0.9, 0.55], width: 0.12, ammo: 500, snd: 'mg' },
  gun20m: { bc: 0.0005, name: '20-mm-Gatling', speed: 1030, dmg: 5.5, rof: 40, spread: 0.003, tracer: 2, color: [1.0, 0.45, 0.25], width: 0.2, ammo: 510, snd: 'gatling' },
  gun27m: { bc: 0.00045, name: '27-mm-Revolverkanone', speed: 1025, dmg: 8, rof: 28, spread: 0.003, tracer: 2, color: [1.0, 0.5, 0.25], width: 0.24, ammo: 180, snd: 'cannon' },
  gun30m: { bc: 0.00045, name: '30-mm-Kanone', speed: 870, dmg: 10, rof: 25, spread: 0.004, tracer: 2, color: [1.0, 0.5, 0.2], width: 0.26, ammo: 160, snd: 'cannon' },
};

export const MISSILES = {
  // Vorbild LAG (Light Aircraft Game): Proportionalnavigation, Brennschluss, cD 0.4, Lastvielfaches-Begrenzung,
  // Fehlschuss bei zu wenig Fahrt oder wenn der Abstand nicht mehr schrumpft
  ir: { name: 'IR-Kurzstrecke', short: 'IR', mass: 86, diam: 0.127, cD: 0.4, thrust: 15500, burn: 2.8, N: 3.6, nMax: 28, gimbal: 40, life: 14, vMin: 200, range: 3400, cone: 14, lockTime: 1.0, dmg: 100, fuse: 10, decoy: 0.65 },
  rdr: { name: 'Radar-Mittelstrecke', short: 'RDR', mass: 152, diam: 0.178, cD: 0.36, thrust: 21000, burn: 5.0, N: 3.2, nMax: 22, gimbal: 50, life: 22, vMin: 220, range: 7500, cone: 22, lockTime: 1.8, dmg: 105, fuse: 14, decoy: 0.45 },
};

export const AIRCRAFT = {
  // aero: mass kg, S Flügelfläche m², span m, e Oswald, CD0, CL0, CLmax, claF (Faktor auf 2πAR/(AR+2)),
  // power kW (Kolbenmotor) bzw. thrustMil/thrustAB N, propEff, critAlt m (Volldruckhöhe),
  // gLimit, rollMax rad/s, vRoll m/s (beste Rollrate), rollFade (Verlust bei hoher Fahrt), pitchOmega 1/s,
  // alphaLimit Grad (Fly-by-Wire), mach: Kompressibilität (WW2) bzw. Wellenwiderstand (Jet)
  spitfire: {
    era: 'ww2', name: 'Spitfire Mk IX', maker: 'Supermarine', nation: 'Großbritannien', role: 'Abfangjäger',
    desc: 'Elliptische Tragflächen, sehr enger Kurvenradius und gute Steigleistung. Zwei 20-mm-Kanonen und vier MGs.',
    hp: 95, ceiling: 12000,
    aero: { mass: 3400, S: 22.5, span: 11.23, e: 0.92, CD0: 0.0215, CL0: 0.12, CLmax: 1.42, claF: 1, power: 1180, propEff: 0.8, critAlt: 5600, gLimit: 8.5, rollMax: 2.3, vRoll: 105, rollFade: 0.45, pitchOmega: 4.6, wingDrop: 1.0 },
    bars: { speed: 0.72, agility: 0.86, fire: 0.82, armor: 0.62 },
  },
  bf109: {
    era: 'ww2', name: 'Bf 109 G-6', maker: 'Messerschmitt', nation: 'Deutsches Reich', role: 'Jäger',
    desc: 'Kompakt, starker Motor, exzellente Steigrate und Vorflügel gegen Abriss. Motorkanone plus zwei 13-mm-MGs.',
    hp: 90, ceiling: 12000,
    aero: { mass: 3150, S: 16.05, span: 9.92, e: 0.82, CD0: 0.0235, CL0: 0.1, CLmax: 1.5, claF: 1, power: 1100, propEff: 0.8, critAlt: 5800, gLimit: 8.5, rollMax: 2.05, vRoll: 100, rollFade: 0.5, pitchOmega: 4.8, elevHeavy: 0.85, wingDrop: 0.5 },
    bars: { speed: 0.76, agility: 0.72, fire: 0.7, armor: 0.6 },
  },
  p51: {
    era: 'ww2', name: 'P-51D Mustang', maker: 'North American', nation: 'USA', role: 'Begleitjäger',
    desc: 'Laminarflügel: schnellster Propellerjäger im Spiel mit hervorragender Energiehaltung. Sechs 12,7-mm-MGs.',
    hp: 100, ceiling: 12500,
    aero: { mass: 4100, S: 21.65, span: 11.28, e: 0.82, CD0: 0.0178, CL0: 0.1, CLmax: 1.36, claF: 1, power: 1250, propEff: 0.8, critAlt: 7000, gLimit: 8.5, rollMax: 2.2, vRoll: 120, rollFade: 0.35, pitchOmega: 4.3, wingDrop: 1.2 },
    bars: { speed: 0.84, agility: 0.68, fire: 0.78, armor: 0.7 },
  },
  zero: {
    era: 'ww2', name: 'A6M2 Zero', maker: 'Mitsubishi', nation: 'Japan', role: 'Trägerjäger',
    desc: 'Federleicht mit riesiger Flügelfläche – unschlagbar im langsamen Kurvenkampf, aber kaum gepanzert und bei hoher Fahrt schwerfällig.',
    hp: 72, ceiling: 11000,
    aero: { mass: 2420, S: 22.44, span: 12.0, e: 0.86, CD0: 0.0225, CL0: 0.14, CLmax: 1.45, claF: 1, power: 720, propEff: 0.8, critAlt: 4300, gLimit: 8, rollMax: 2.0, vRoll: 85, rollFade: 0.65, pitchOmega: 4.6, elevHeavy: 0.75, wingDrop: 0.8 },
    bars: { speed: 0.6, agility: 0.97, fire: 0.66, armor: 0.4 },
  },
  falke: {
    era: 'jet', name: 'JF-3 Falke', maker: 'Eigener Entwurf', nation: '—', role: 'Leichter Mehrzweckjäger',
    desc: 'Ausgewogener Einstrahler mit Fly-by-Wire (9 G / 25°). 20-mm-Gatling, 4 IR- und 2 Radarlenkflugkörper.',
    hp: 120, ceiling: 17000,
    aero: { mass: 11500, S: 27.9, span: 10.1, e: 0.82, CD0: 0.021, CL0: 0.03, CLmax: 1.6, claF: 0.85, thrustMil: 76000, thrustAB: 120000, gLimit: 9, rollMax: 4.2, vRoll: 230, rollFade: 0.1, pitchOmega: 5.2, alphaLimit: 25, fbw: true },
    bars: { speed: 0.82, agility: 0.84, fire: 0.78, armor: 0.66 },
  },
  habicht: {
    era: 'jet', name: 'JD-7 Habicht', maker: 'Eigener Entwurf', nation: '—', role: 'Canard-Delta-Jäger',
    desc: 'Instabiles Canard-Delta: höchste Rollrate und Anstellwinkel, aber hoher induzierter Widerstand. 27-mm-Kanone, 4 IR, 2 Radar.',
    hp: 110, ceiling: 17000,
    aero: { mass: 11000, S: 45, span: 9.9, e: 0.75, CD0: 0.0205, CL0: 0.0, CLmax: 1.5, claF: 0.9, thrustMil: 72000, thrustAB: 112000, gLimit: 9, rollMax: 4.6, vRoll: 220, rollFade: 0.1, pitchOmega: 5.8, alphaLimit: 27, fbw: true },
    bars: { speed: 0.84, agility: 0.95, fire: 0.8, armor: 0.58 },
  },
  adler: {
    era: 'jet', name: 'JS-9 Adler', maker: 'Eigener Entwurf', nation: '—', role: 'Schwerer Luftüberlegenheitsjäger',
    desc: 'Zweistrahliger Brocken mit Schub über Gewicht: 30-mm-Kanone, 4 IR- und 4 Radarlenkflugkörper.',
    hp: 150, ceiling: 18000,
    aero: { mass: 21000, S: 62, span: 13.8, e: 0.8, CD0: 0.0225, CL0: 0.03, CLmax: 1.65, claF: 0.85, thrustMil: 150000, thrustAB: 245000, gLimit: 9, rollMax: 3.4, vRoll: 240, rollFade: 0.12, pitchOmega: 4.4, alphaLimit: 26, fbw: true },
    bars: { speed: 0.92, agility: 0.7, fire: 0.95, armor: 0.88 },
  },
};

export const ERA_PLANES = {
  ww2: ['spitfire', 'bf109', 'p51', 'zero'],
  jet: ['falke', 'habicht', 'adler'],
};

export const ERA_INFO = {
  ww2: { name: 'Zweiter Weltkrieg', boundary: 7200, spawnAlt: 1100, spawnSpeed: 140, gunRange: 480 },
  jet: { name: 'Moderne Jets', boundary: 11500, spawnAlt: 3200, spawnSpeed: 260, gunRange: 850 },
};

export const BOT_NAMES = [
  'Falcone', 'Wolfgang', 'Ace Miller', 'Kestrel', 'Rotkehlchen', 'Viper', 'Ghost', 'Hartmann', 'Sakai', 'Bader',
  'Maverick', 'Nighthawk', 'Panther', 'Lynx', 'Comet', 'Typhoon', 'Bolt', 'Raven', 'Eisvogel', 'Sturmvogel',
  'Jester', 'Sabre', 'Hornet', 'Talon', 'Mustang Sally', 'Lucky', 'Baron', 'Skipper', 'Fuchs', 'Blitz',
];

export const DIFFICULTY = {
  easy: { name: 'Rekrut', aimErr: 0.016, react: 0.8, fireCone: 5, evade: 0.35, flareP: 0.35, skill: 0.55 },
  normal: { name: 'Veteran', aimErr: 0.0065, react: 0.45, fireCone: 4.5, evade: 0.65, flareP: 0.6, skill: 0.78 },
  hard: { name: 'Fliegerass', aimErr: 0.003, react: 0.22, fireCone: 4, evade: 0.9, flareP: 0.85, skill: 0.95 },
};
