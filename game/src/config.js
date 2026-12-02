// PULAU BERAPI — every tuning number and colour in one place.
// A pseudo-3D chase-view racer around an active volcano: Dara in the
// red-orange LAVA-1 races 3 laps against 7 rivals through 8 volcanic sectors.
export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Road geometry: one segment is 200 world units long; the loop is ~600 segments. */
export const ROAD = {
  segmentLength: 200,
  segmentCount: 600,
  roadWidth: 2000,
  rumbleLength: 3,
  lanes: 3,
  drawDistance: 170,
  cameraHeight: 1050,
  fieldOfView: 100,
  cameraDepth: 1 / Math.tan(((100 / 2) * Math.PI) / 180),
  fogDensity: 5,
};

/** Player car tuning. Speeds are world units per second. */
export const PLAYER = {
  maxSpeed: 5400,
  accel: 5400 / 5.2,
  braking: -8200,
  decel: -2600,
  offRoadDecel: -5200,
  offRoadLimit: 5400 / 3.4,
  centrifugal: 0.315,
  steerRate: 2.6,
  driftSteer: 1.55,
  driftMinSpeed: 1800,
  /** Drift charge time to reach each boost level (seconds). */
  driftLevels: [0.9, 1.9, 3.1],
  boostSpeed: 7400,
  boostTime: [0.8, 1.3, 1.9],
  slipstreamTime: 2.0,
  slipstreamBoost: 1.09,
  lavaSlow: 0.5,
  spinTime: 0.9,
};

export const LAPS = 3;
export const TOTAL_RACERS = 8;

/** The eight sectors of the volcano loop. Each is 75 segments long. */
export const SECTORS = [
  { name: 'PANTAI HITAM', short: 'PANTAI', ground: '#2b2b33', groundAlt: '#26262e', road: '#33333c', roadAlt: '#2f2f37', rumbleA: '#e8e8e8', rumbleB: '#c0392b', skyTop: '#7ec8e3', skyMid: '#cfeef7', skyBot: '#f6d9a0', fog: 'rgba(246,217,160,0.55)', decor: 'palms' },
  { name: 'HUTAN PALEM', short: 'PALEM', ground: '#2f4a26', groundAlt: '#2a4222', road: '#34343d', roadAlt: '#303038', rumbleA: '#e8e8e8', rumbleB: '#c0392b', skyTop: '#6fb7d8', skyMid: '#bfe6c8', skyBot: '#e8d9a0', fog: 'rgba(190,230,200,0.45)', decor: 'palms' },
  { name: 'SUNGAI LAVA', short: 'LAVA', ground: '#3a2a22', groundAlt: '#33261f', road: '#3a3a42', roadAlt: '#35353c', rumbleA: '#e8e8e8', rumbleB: '#e67e22', skyTop: '#5f9cc4', skyMid: '#f0a35e', skyBot: '#f7c873', fog: 'rgba(240,163,94,0.5)', decor: 'basalt' },
  { name: 'KAWAH', short: 'KAWAH', ground: '#40302a', groundAlt: '#382a24', road: '#3c3c44', roadAlt: '#36363d', rumbleA: '#e8e8e8', rumbleB: '#c0392b', skyTop: '#7a6a72', skyMid: '#d98a5a', skyBot: '#f2b25c', fog: 'rgba(217,138,90,0.55)', decor: 'rocks' },
  { name: 'GUA LAVA', short: 'GUA', ground: '#1c1410', groundAlt: '#181210', road: '#2e2e36', roadAlt: '#2a2a31', rumbleA: '#d8d8d8', rumbleB: '#e67e22', skyTop: '#241812', skyMid: '#3a2018', skyBot: '#572a18', fog: 'rgba(60,32,24,0.7)', decor: 'crystals' },
  { name: 'LERENG ABU', short: 'ABU', ground: '#4a423c', groundAlt: '#423b35', road: '#3a3a42', roadAlt: '#35353c', rumbleA: '#e8e8e8', rumbleB: '#95a5a6', skyTop: '#8a7a6a', skyMid: '#d9a05a', skyBot: '#f2c25c', fog: 'rgba(217,160,90,0.5)', decor: 'ash' },
  { name: 'JEMBATAN BASALT', short: 'BASALT', ground: '#241a14', groundAlt: '#1f1712', road: '#33333b', roadAlt: '#2f2f36', rumbleA: '#e8e8e8', rumbleB: '#e67e22', skyTop: '#6a7a8a', skyMid: '#e08a4a', skyBot: '#f7b25c', fog: 'rgba(224,138,74,0.55)', decor: 'basalt' },
  { name: 'DESA', short: 'DESA', ground: '#3d3a28', groundAlt: '#36331f', road: '#38383f', roadAlt: '#33333a', rumbleA: '#e8e8e8', rumbleB: '#27ae60', skyTop: '#7ec8e3', skyMid: '#f2d492', skyBot: '#f6d9a0', fog: 'rgba(246,217,160,0.45)', decor: 'village' },
];

/** Per-lap theme: sky darkens and the eruption grows as laps pass. */
export const LAP_THEMES = [
  { name: 'SIANG TERIK', skyTop: '#6fb7d8', skyMid: '#cfeef7', skyBot: '#f6d9a0', ash: 0.5, bpm: 120, glow: 1.0 },
  { name: 'SENJA JINGGA', skyTop: '#e08a4a', skyMid: '#f2b25c', skyBot: '#f7c873', ash: 1.0, bpm: 135, glow: 1.25 },
  { name: 'GUNUNG MELETUS', skyTop: '#8a3a2a', skyMid: '#d95a3a', skyBot: '#f2a05c', ash: 1.8, bpm: 150, glow: 1.6 },
];

/** The 7 rivals: name, colour, style. Dara (the player) is LAVA-1, red-orange. */
export const RIVALS = [
  { name: 'MAGMA', color: '#ff7a1a', dark: '#c2520a', style: 'aggressive', base: 1.0, corner: 0.96, gadget: 'lavaball' },
  { name: 'BATU', color: '#8a8f98', dark: '#565b63', style: 'steady', base: 0.985, corner: 1.0, gadget: 'shield' },
  { name: 'ABU', color: '#e8e4da', dark: '#a8a49a', style: 'straight', base: 1.01, corner: 0.9, gadget: 'boost' },
  { name: 'LAHAR', color: '#c22a1e', dark: '#7e1a12', style: 'climber', base: 0.99, corner: 0.97, gadget: 'boost' },
  { name: 'ASAP', color: '#2b2b30', dark: '#141416', style: 'drifty', base: 0.995, corner: 1.04, gadget: 'trap' },
  { name: 'KRISTAL', color: '#9b59d0', dark: '#5e2f86', style: 'clever', base: 0.99, corner: 0.99, gadget: 'magnet' },
  { name: 'API', color: '#f2c94c', dark: '#b8932a', style: 'wild', base: 1.005, corner: 0.88, gadget: 'lavaball' },
];

export const PLAYER_COLOR = '#e8491d';
export const PLAYER_DARK = '#8f2a0e';

/** Gadgets in the "?" boxes. Weight depends on race position (behind = stronger). */
export const GADGETS = {
  lavaball: { name: 'BOLA LAVA', color: '#ff5a1a', desc: 'Misil lava mengejar rival di depan' },
  shield: { name: 'PERISAI BATU', color: '#95a5a6', desc: 'Perisai batu — tangkis 1 serangan' },
  boost: { name: 'SEMBURAN', color: '#2ecc71', desc: 'Ngebut 1,5 detik' },
  trap: { name: 'JEBAKAN ABU', color: '#7a6a8a', desc: 'Jebakan abu di belakangmu' },
  magnet: { name: 'MAGNET KRISTAL', color: '#9b59d0', desc: 'Tarik kristal di dekatmu 6 detik' },
};

/** Track build plan: runs of (enter, hold, leave, curve, climb) per sector.
 *  curve: + = right, - = left, in road units (2 easy, 4 medium, 6 hard).
 *  climb: total elevation change over the run, in world units. */
export const TRACK_RUNS = [
  // Sektor 0 — PANTAI HITAM: start straight, gentle S into the palms.
  { sector: 0, enter: 8, hold: 14, leave: 8, curve: 0, climb: 0 },
  { sector: 0, enter: 10, hold: 10, leave: 10, curve: 2, climb: 120 },
  { sector: 0, enter: 8, hold: 7, leave: 0, curve: 0, climb: 0 },
  // Sektor 1 — HUTAN PALEM: long S-curves through the palms.
  { sector: 1, enter: 12, hold: 12, leave: 12, curve: -4, climb: 260 },
  { sector: 1, enter: 12, hold: 14, leave: 13, curve: 4, climb: 260 },
  // Sektor 2 — SUNGAI LAVA: bridge over the glowing river, sweeping bends.
  { sector: 2, enter: 12, hold: 16, leave: 12, curve: 2, climb: 500 },
  { sector: 2, enter: 10, hold: 12, leave: 13, curve: -3, climb: 500 },
  // Sektor 3 — KAWAH: the climb to the crater rim, sharp hairpins.
  { sector: 3, enter: 12, hold: 10, leave: 12, curve: 6, climb: 1400 },
  { sector: 3, enter: 12, hold: 12, leave: 12, curve: -6, climb: 1400 },
  { sector: 3, enter: 3, hold: 2, leave: 3, curve: 0, climb: 200 },
  // Sektor 4 — GUA LAVA: tunnel through the mountain, dark and tight.
  { sector: 4, enter: 12, hold: 18, leave: 12, curve: -2, climb: -300 },
  { sector: 4, enter: 10, hold: 12, leave: 11, curve: 3, climb: -300 },
  // Sektor 5 — LERENG ABU: steep descent, fast sweepers.
  { sector: 5, enter: 12, hold: 16, leave: 12, curve: 4, climb: -1600 },
  { sector: 5, enter: 12, hold: 14, leave: 11, curve: -4, climb: -1600 },
  // Sektor 6 — JEMBATAN BASALT: narrow bridge over the lava lake.
  { sector: 6, enter: 10, hold: 20, leave: 10, curve: 2, climb: -300 },
  { sector: 6, enter: 10, hold: 14, leave: 11, curve: -2, climb: -200 },
  // Sektor 7 — DESA: village road home, gentle curves to the finish.
  { sector: 7, enter: 12, hold: 14, leave: 12, curve: -3, climb: -260 },
  { sector: 7, enter: 12, hold: 13, leave: 12, curve: 3, climb: -260 },
  { sector: 7, enter: 8, hold: 8, leave: 6, curve: 0, climb: 180 },
];

/** The two alternate routes (forks). A fork is a stretch where the road splits
 *  into two strips: left (x < 0) and right (x > 0). zScale is how much faster
 *  the strip carries the car along the track (a shortcut in time). */
export const FORKS = [
  {
    id: 'pantai', name: 'JALUR PANTAI', start: 18, end: 72,
    left: { name: 'JALUR PANTAI', zScale: 1.0, wide: true },
    right: { name: 'JALUR DALAM', zScale: 1.18, wide: false },
    openLaps: [1, 2, 3],
  },
  {
    id: 'gua', name: 'TEROWONGAN LAVA', start: 302, end: 372,
    left: { name: 'JALUR PUNCAK', zScale: 1.0, wide: true },
    right: { name: 'TEROWONGAN LAVA', zScale: 1.32, wide: false },
    openLaps: [1, 2], // CLOSED on lap 3: rockfall blocks the tunnel mouth.
  },
];

/** Lava flows that cross the road from lap 2 (segment index + half-width in x). */
export const LAVA_CROSSINGS = [
  { seg: 168, halfW: 0.55 },
  { seg: 262, halfW: 0.5 },
  { seg: 418, halfW: 0.55 },
  { seg: 512, halfW: 0.5 },
];

/** Steam vents on the ash slope (sector 5): segment + period in seconds. */
export const VENTS = [
  { seg: 392, period: 2.6, phase: 0.0 },
  { seg: 411, period: 3.1, phase: 1.2 },
  { seg: 433, period: 2.3, phase: 0.6 },
];

/** Fallen rocks that narrow the road from lap 2 (sector 3, crater). */
export const ROCKS = [
  { seg: 252, x: -0.45 },
  { seg: 281, x: 0.55 },
];

/** Boost pads: chevron panels on the road (segment index). */
export const BOOST_PADS = [52, 132, 218, 348, 402, 468, 556];

/** Item boxes ("?") on the road (segment index, lateral x). */
export const ITEM_BOXES = [
  { seg: 30, x: -0.5 }, { seg: 88, x: 0.4 }, { seg: 145, x: -0.3 },
  { seg: 205, x: 0.5 }, { seg: 268, x: -0.45 }, { seg: 330, x: 0.0 },
  { seg: 396, x: -0.5 }, { seg: 458, x: 0.45 }, { seg: 520, x: -0.4 },
  { seg: 575, x: 0.35 },
];

/** Lava crystals on the road: +10 score each, small speed kick. */
export const CRYSTAL_SEGS = [
  45, 66, 103, 118, 155, 178, 196, 232, 246, 275, 296, 318, 336, 358, 381,
  398, 422, 441, 462, 478, 496, 528, 544, 562, 588,
];

export const PALETTE = {
  panel: 'rgba(12,10,14,0.72)',
  panelEdge: 'rgba(255,255,255,0.16)',
  text: '#f5efe6',
  muted: '#c9bfae',
  gold: '#f2c94c',
  lava: '#ff5a1a',
  danger: '#e5484d',
  ok: '#2ecc71',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best result is kept between visits (this browser only). */
export const BEST_KEY = 'pulau-berapi.best';
