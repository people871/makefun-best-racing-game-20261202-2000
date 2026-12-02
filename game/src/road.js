// PULAU BERAPI — the volcano loop, built as road segments.
// Method studied: Jake Gordon's "javascript-racer" (jakesgordon.com) and Lou
// Gorenfeld's Pseudo-3D page — a road chopped into fixed-length segments,
// each with a curve and an elevation, projected with similar triangles
// (screen = cameraDepth / distance). All code below is written fresh for
// this game; no reference code is copied.
import {
  ROAD, SECTORS, TRACK_RUNS, FORKS, LAVA_CROSSINGS, VENTS, ROCKS,
  BOOST_PADS, ITEM_BOXES, CRYSTAL_SEGS,
} from './config.js';
import { createRandom, easeIn, easeInOut, clamp } from './random.js';

const SEG = ROAD.segmentLength;

/** Build the whole track from the run plan. Returns the track object. */
export function buildTrack(seed = 20261203) {
  const rng = createRandom(seed);
  const segments = [];
  let y = 0;

  function addSegment(curve, segY, sector) {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      sector,
      p1: { y: segments.length === 0 ? 0 : segments[n - 1].p2.y, z: n * SEG },
      p2: { y: segY, z: (n + 1) * SEG },
      sprites: [],
      // Per-segment gameplay flags, filled in below.
      fork: null,
      lavaCross: false,
      vent: null,
      rock: null,
      boostPad: false,
      itemBox: null,
      crystals: [],
      clip: 0,
      fog: 0,
    });
  }

  // Lay down the runs: curve eases in, holds, eases out; elevation eases
  // across the whole run so hills roll instead of stepping.
  for (const run of TRACK_RUNS) {
    const total = run.enter + run.hold + run.leave;
    const startY = y;
    const endY = y + run.climb;
    for (let n = 0; n < total; n++) {
      let curve = 0;
      if (n < run.enter) curve = easeIn(n / Math.max(1, run.enter)) * run.curve;
      else if (n < run.enter + run.hold) curve = run.curve;
      else curve = easeInOut(1 - (n - run.enter - run.hold) / Math.max(1, run.leave)) * run.curve;
      addSegment(curve, startY + (endY - startY) * easeInOut(n / total), run.sector);
    }
    y = endY;
  }

  const N = segments.length;
  // The loop must close vertically: the last segment meets the first at y=0.
  // (The run plan is tuned to sum to 0; assert it here so a plan edit is caught.)
  const closeErr = Math.abs(segments[N - 1].p2.y);
  if (closeErr > 1) {
    // Re-level the tail so the road never steps at the finish line.
    const fix = segments[N - 1].p2.y;
    for (let i = N - 24; i < N; i++) {
      const t = (i - (N - 24)) / 24;
      segments[i].p2.y -= fix * easeInOut(t);
      if (i + 1 < N) segments[i + 1].p1.y = segments[i].p2.y;
    }
    segments[N - 1].p2.y = 0;
  }

  // Sector starts = checkpoints (one per sector, in order).
  const checkpoints = [];
  let lastSector = -1;
  for (const s of segments) {
    if (s.sector !== lastSector) {
      checkpoints.push(s.index);
      lastSector = s.sector;
    }
  }

  // Forks: mark every segment in each fork's range.
  for (const fork of FORKS) {
    for (let i = fork.start; i < fork.end && i < N; i++) segments[i].fork = fork;
  }
  for (const c of LAVA_CROSSINGS) if (segments[c.seg]) segments[c.seg].lavaCross = c.halfW;
  for (const v of VENTS) if (segments[v.seg]) segments[v.seg].vent = v;
  for (const r of ROCKS) if (segments[r.seg]) segments[r.seg].rock = r.x;
  for (const b of BOOST_PADS) if (segments[b]) segments[b].boostPad = true;
  for (const box of ITEM_BOXES) {
    if (segments[box.seg]) segments[box.seg].itemBox = { x: box.x, taken: false };
  }
  for (const cseg of CRYSTAL_SEGS) {
    const s = segments[cseg];
    if (!s) continue;
    const xs = [-0.62, 0, 0.62];
    const pick = cseg % 3;
    s.crystals.push({ x: xs[pick], taken: false });
    s.crystals.push({ x: xs[(pick + 1) % 3], taken: false, high: true });
  }

  // Roadside decoration, seeded so every run looks the same.
  decorate(segments, rng);

  // Minimap plan: a schematic closed ring (wobbly volcano circuit), mapped
  // by segment index. The road's screen curves are perspective offsets, not
  // plan geometry, so the minimap uses its own closed loop.
  const plan = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const r = 1 + 0.16 * Math.sin(3 * t + 0.7) + 0.09 * Math.sin(5 * t + 2.1) + 0.05 * Math.sin(2 * t);
    plan.push({ x: Math.cos(t) * r, y: Math.sin(t) * r * 0.78 });
  }

  return {
    segments,
    N,
    length: N * SEG,
    checkpoints,
    plan,
    closeErr,
    sectorAt(i) {
      return segments[((i % N) + N) % N].sector;
    },
    segmentAt(z) {
      const idx = Math.floor(z / SEG) % N;
      return segments[(idx + N) % N];
    },
    /** Segment index from a z position (unwrapped, may exceed N). */
    indexAt(z) {
      return Math.floor(z / SEG);
    },
  };
}

/** Roadside sprites: palms, rocks, torches, houses, billboards, crystals. */
function decorate(segments, rng) {
  const N = segments.length;
  const kinds = {
    palms: ['palm', 'palm', 'palm', 'bush', 'rock'],
    basalt: ['basalt', 'basalt', 'rock', 'crystal', 'torch'],
    rocks: ['rock', 'rock', 'basalt', 'bush'],
    crystals: ['crystal', 'crystal', 'rock', 'stalag'],
    ash: ['ashhill', 'rock', 'bush', 'ventrock'],
    village: ['house', 'torch', 'kiosk', 'palm', 'bush'],
  };
  for (let i = 0; i < N; i++) {
    const s = segments[i];
    const sector = SECTORS[s.sector];
    const pool = kinds[sector.decor] || kinds.palms;
    // Denser decoration near the road on straights, sparser in the tunnel.
    const density = s.sector === 4 ? 0.5 : 0.85;
    if (rng() < density) {
      const side = rng() < 0.5 ? -1 : 1;
      const off = 1.35 + rng() * 1.6;
      s.sprites.push({
        kind: pool[Math.floor(rng() * pool.length)],
        offset: side * off,
        scale: 0.7 + rng() * 0.9,
        variant: Math.floor(rng() * 3),
      });
    }
    if (rng() < 0.35) {
      const side = rng() < 0.5 ? -1 : 1;
      s.sprites.push({
        kind: pool[Math.floor(rng() * pool.length)],
        offset: side * (2.6 + rng() * 2.2),
        scale: 0.8 + rng() * 1.4,
        variant: Math.floor(rng() * 3),
      });
    }
    // Start/finish gantry + grandstand at segment 0, torches at the village.
    if (i === 0) {
      s.sprites.push({ kind: 'gantry', offset: 0, scale: 1, variant: 0 });
      s.sprites.push({ kind: 'stand', offset: -2.2, scale: 1.4, variant: 0 });
      s.sprites.push({ kind: 'stand', offset: 2.2, scale: 1.4, variant: 1 });
    }
    if (s.sector === 7 && i % 9 === 4) {
      s.sprites.push({ kind: 'torch', offset: (i % 18 === 4 ? -1.3 : 1.3), scale: 1, variant: 0 });
    }
    if (s.sector === 2 && i % 7 === 3) {
      // Lava glow beside the bridge.
      s.sprites.push({ kind: 'lavapool', offset: (i % 14 === 3 ? -2.4 : 2.4), scale: 1.6, variant: 0 });
    }
    if (s.sector === 6 && i % 6 === 2) {
      s.sprites.push({ kind: 'lavapool', offset: (i % 12 === 2 ? -2.6 : 2.6), scale: 2.0, variant: 0 });
    }
    if (s.sector === 3 && i % 11 === 5) {
      s.sprites.push({ kind: 'smoke', offset: (i % 22 === 5 ? -2.0 : 2.0), scale: 1.2, variant: 0 });
    }
  }
}

/** Project a world point into screen space.
 *  Returns {x, y, scale} or null when behind the camera. */
export function projectPoint(wx, wy, wz, camX, camY, camZ, width, height) {
  const dx = wx - camX;
  const dy = wy - camY;
  const dz = wz - camZ;
  if (dz <= 0.1) return null;
  const scale = ROAD.cameraDepth / dz;
  return {
    x: Math.round(width / 2 + scale * dx * (width / 2)),
    y: Math.round(height / 2 - scale * dy * (height / 2)),
    scale,
    w: scale * ROAD.roadWidth * (width / 2),
  };
}

/** Screen x for a lateral offset (in road-width units) on a projected point. */
export function lateralX(proj, offset) {
  return proj.x + proj.w * offset;
}

/** Which fork strip is a lateral position on (null outside a fork)? */
export function forkStrip(track, segIndex, x) {
  const seg = track.segments[((segIndex % track.N) + track.N) % track.N];
  if (!seg.fork) return null;
  return x < 0 ? 'left' : 'right';
}

/** Is a fork branch open on this lap? */
export function forkOpen(fork, lap) {
  return fork.openLaps.includes(lap);
}

export { clamp };
