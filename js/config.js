// Spielwerte: Flugzeuge, Bordwaffen, Lenkflugkörper
export const GUNS = {
  cannon20: { name: '20-mm-Kanone', speed: 840, dmg: 9, rof: 10, spread: 0.004, tracer: 3, color: [1.0, 0.72, 0.32], width: 0.22, ammo: 150, snd: 'cannon' },
  cannon20j: { name: '20-mm-Kanone', speed: 620, dmg: 9, rof: 8, spread: 0.006, tracer: 3, color: [1.0, 0.75, 0.35], width: 0.22, ammo: 110, snd: 'cannon' },
  mg303: { name: '.303-MG', speed: 740, dmg: 2, rof: 17, spread: 0.006, tracer: 4, color: [1.0, 0.9, 0.55], width: 0.12, ammo: 400, snd: 'mg' },
  hmg13: { name: '13-mm-MG', speed: 750, dmg: 3.3, rof: 15, spread: 0.005, tracer: 3, color: [1.0, 0.85, 0.45], width: 0.15, ammo: 320, snd: 'mg' },
  hmg50: { name: '.50-MG', speed: 870, dmg: 3.2, rof: 13, spread: 0.005, tracer: 4, color: [1.0, 0.8, 0.4], width: 0.15, ammo: 380, snd: 'mg' },
  mg77: { name: '7,7-mm-MG', speed: 750, dmg: 2, rof: 16, spread: 0.006, tracer: 4, color: [1.0, 0.9, 0.55], width: 0.12, ammo: 500, snd: 'mg' },
  gun20m: { name: '20-mm-Gatling', speed: 1030, dmg: 5.5, rof: 40, spread: 0.003, tracer: 2, color: [1.0, 0.45, 0.25], width: 0.2, ammo: 510, snd: 'gatling' },
  gun27m: { name: '27-mm-Revolverkanone', speed: 1025, dmg: 8, rof: 28, spread: 0.003, tracer: 2, color: [1.0, 0.5, 0.25], width: 0.24, ammo: 180, snd: 'cannon' },
  gun30m: { name: '30-mm-Kanone', speed: 870, dmg: 10, rof: 25, spread: 0.004, tracer: 2, color: [1.0, 0.5, 0.2], width: 0.26, ammo: 160, snd: 'cannon' },
};

export const MISSILES = {
  ir: { name: 'IR-Kurzstrecke', short: 'IR', speed: 760, accel: 250, burn: 2.6, turn: 0.52, life: 8, range: 3400, cone: 14, lockTime: 0.9, dmg: 105, fuse: 13, decoy: 0.55 },
  rdr: { name: 'Radar-Mittelstrecke', short: 'RDR', speed: 880, accel: 210, burn: 4.0, turn: 0.35, life: 13, range: 7500, cone: 22, lockTime: 1.8, dmg: 110, fuse: 16, decoy: 0.35 },
};

export const AIRCRAFT = {
  spitfire: {
    era: 'ww2', name: 'Spitfire Mk IX', maker: 'Supermarine', nation: 'Großbritannien', role: 'Abfangjäger',
    desc: 'Elliptische Tragflächen, enger Kurvenradius und gute Steigleistung. Zwei 20-mm-Kanonen und vier MGs.',
    vmax: 185, stall: 46, thrust: 11.5, pitchRate: 1.25, rollRate: 2.5, yawRate: 0.45, maxG: 11, hp: 95, align: 4.2, ceiling: 7000,
    bars: { speed: 0.72, agility: 0.86, fire: 0.82, armor: 0.62 },
  },
  bf109: {
    era: 'ww2', name: 'Bf 109 G-6', maker: 'Messerschmitt', nation: 'Deutsches Reich', role: 'Jäger',
    desc: 'Kompakt, starker Motor, exzellente Steigrate. Motorkanone durch die Propellernabe plus zwei 13-mm-MGs.',
    vmax: 190, stall: 50, thrust: 13, pitchRate: 1.12, rollRate: 2.2, yawRate: 0.45, maxG: 11, hp: 90, align: 4.0, ceiling: 7500,
    bars: { speed: 0.76, agility: 0.72, fire: 0.7, armor: 0.6 },
  },
  p51: {
    era: 'ww2', name: 'P-51D Mustang', maker: 'North American', nation: 'USA', role: 'Begleitjäger',
    desc: 'Schnellster Propellerjäger im Spiel, sehr gute Energiehaltung. Sechs 12,7-mm-MGs.',
    vmax: 200, stall: 54, thrust: 11.5, pitchRate: 1.05, rollRate: 2.3, yawRate: 0.42, maxG: 11, hp: 100, align: 3.8, ceiling: 8000,
    bars: { speed: 0.84, agility: 0.68, fire: 0.78, armor: 0.7 },
  },
  zero: {
    era: 'ww2', name: 'A6M2 Zero', maker: 'Mitsubishi', nation: 'Japan', role: 'Trägerjäger',
    desc: 'Federleicht und extrem wendig bei niedriger Geschwindigkeit, aber kaum gepanzert. Wird bei hohem Tempo schwerfällig.',
    vmax: 165, stall: 38, thrust: 10.5, pitchRate: 1.5, rollRate: 2.1, yawRate: 0.5, maxG: 11, hp: 72, align: 4.6, ceiling: 7000, compress: [130, 175],
    bars: { speed: 0.6, agility: 0.97, fire: 0.66, armor: 0.4 },
  },
  falke: {
    era: 'jet', name: 'JF-3 Falke', maker: 'Eigener Entwurf', nation: '—', role: 'Leichter Mehrzweckjäger',
    desc: 'Ausgewogener Einstrahler mit Seiteneinläufen. 20-mm-Gatling, 4 IR- und 2 Radarlenkflugkörper.',
    vmax: 330, vab: 420, stall: 70, thrust: 22, pitchRate: 0.95, rollRate: 3.6, yawRate: 0.35, maxG: 13, hp: 120, align: 3.4, ceiling: 15000,
    bars: { speed: 0.82, agility: 0.84, fire: 0.78, armor: 0.66 },
  },
  habicht: {
    era: 'jet', name: 'JD-7 Habicht', maker: 'Eigener Entwurf', nation: '—', role: 'Canard-Delta-Jäger',
    desc: 'Instabiles Canard-Delta – höchste Rollrate und Nase-zeigen. 27-mm-Revolverkanone, 4 IR, 2 Radar.',
    vmax: 330, vab: 430, stall: 66, thrust: 23, pitchRate: 1.08, rollRate: 3.9, yawRate: 0.36, maxG: 13.5, hp: 110, align: 3.6, ceiling: 15000,
    bars: { speed: 0.84, agility: 0.95, fire: 0.8, armor: 0.58 },
  },
  adler: {
    era: 'jet', name: 'JS-9 Adler', maker: 'Eigener Entwurf', nation: '—', role: 'Schwerer Luftüberlegenheitsjäger',
    desc: 'Zweistrahliger Brocken mit großer Reichweite: 30-mm-Kanone, 4 IR- und 4 Radarlenkflugkörper.',
    vmax: 340, vab: 455, stall: 72, thrust: 24, pitchRate: 0.86, rollRate: 3.0, yawRate: 0.32, maxG: 12, hp: 150, align: 3.2, ceiling: 16000,
    bars: { speed: 0.92, agility: 0.7, fire: 0.95, armor: 0.88 },
  },
};

export const ERA_PLANES = {
  ww2: ['spitfire', 'bf109', 'p51', 'zero'],
  jet: ['falke', 'habicht', 'adler'],
};

export const ERA_INFO = {
  ww2: { name: 'Zweiter Weltkrieg', boundary: 7200, spawnAlt: 1100, spawnSpeed: 140, gunRange: 650 },
  jet: { name: 'Moderne Jets', boundary: 11500, spawnAlt: 3200, spawnSpeed: 260, gunRange: 1000 },
};

export const BOT_NAMES = [
  'Falcone', 'Wolfgang', 'Ace Miller', 'Kestrel', 'Rotkehlchen', 'Viper', 'Ghost', 'Hartmann', 'Sakai', 'Bader',
  'Maverick', 'Nighthawk', 'Panther', 'Lynx', 'Comet', 'Typhoon', 'Bolt', 'Raven', 'Eisvogel', 'Sturmvogel',
  'Jester', 'Sabre', 'Hornet', 'Talon', 'Mustang Sally', 'Lucky', 'Baron', 'Skipper', 'Fuchs', 'Blitz',
];

export const DIFFICULTY = {
  easy: { name: 'Rekrut', aimErr: 0.03, react: 0.8, fireCone: 5, evade: 0.35, flareP: 0.35, skill: 0.55 },
  normal: { name: 'Veteran', aimErr: 0.013, react: 0.45, fireCone: 4.5, evade: 0.65, flareP: 0.6, skill: 0.78 },
  hard: { name: 'Fliegerass', aimErr: 0.006, react: 0.22, fireCone: 4, evade: 0.9, flareP: 0.85, skill: 0.95 },
};
