// PULAU BERAPI — the 7 rivals: they follow the road, rubber-band to the
// player, dodge lava and rocks, take the fast fork when it suits them, and
// fire their own gadgets. Each has a personality from config.js.
import { PLAYER, ROAD, RIVALS, GADGETS } from './config.js';
import { clamp, createRandom } from './random.js';

const RSEG = ROAD.segmentLength;

export function createRivals(track) {
  const rng = createRandom(777);
  return RIVALS.map((def, i) => ({
    isPlayer: false,
    def,
    name: def.name,
    color: def.color,
    dark: def.dark,
    // Grid start: staggered AHEAD of the line (same lap), player starts last (8th).
    // (Starting just behind the line would count a lap the moment they cross it.)
    z: (i + 1) * 620 + rng() * 200,
    x: (i % 2 === 0 ? -0.45 : 0.45) + (rng() - 0.5) * 0.2,
    speed: 0,
    lap: 1,
    nextCp: 1,
    finished: false,
    finishT: 0,
    lapTimes: [],
    crystals: 0,
    gadget: null,
    gadgetCd: 2 + rng() * 6,
    shieldT: 0,
    boostT: 0,
    spinT: 0,
    wheelSpin: rng() * 6,
    lean: 0,
    steerVis: 0,
    airT: 0,
    wobble: rng() * Math.PI * 2,
    targetX: 0,
    place: i + 1,
    progress: 0,
    lavaT: 0,
    // Personality: base speed multiplier, cornering, gadget.
    baseSpeed: PLAYER.maxSpeed * 0.86 * def.base,
    corner: def.corner,
  }));
}

/** One fixed-step update for a rival. ctx: {track, player, rivals, time, sfx, announce}. */
export function updateRival(ctx, r, dt) {
  const { track, player } = ctx;
  const segIndex = ((Math.floor(r.z / RSEG) % track.N) + track.N) % track.N;
  const seg = track.segments[segIndex];
  const speedPct = r.speed / PLAYER.maxSpeed;

  // Rubber-band: rivals behind the player run a touch faster, leaders slower,
  // so the field stays close for the whole race.
  const gap = player.progress - r.progress;
  const band = clamp(gap / 20000, -1, 1);
  let target = r.baseSpeed * (1 + band * 0.07);
  // Corners: each rival has a cornering strength; hairpins cost the wild ones.
  const curveCost = Math.abs(seg.curve) * (1.06 - r.corner * 0.06);
  target *= 1 - Math.min(0.22, curveCost * 0.028);
  // Climbs cost the heavy-footed; descents help everyone.
  const ahead = track.segments[(segIndex + 2) % track.N];
  const slope = (ahead.p2.y - seg.p1.y) / (2 * RSEG);
  target *= 1 - clamp(slope * 0.35, -0.12, 0.18);

  if (r.spinT > 0) {
    r.spinT -= dt;
    target *= 0.25;
  }
  if (r.boostT > 0) {
    r.boostT -= dt;
    target = Math.max(target, PLAYER.boostSpeed * 0.92);
  }
  // Lava + rocks: rivals dodge, but the wild one sometimes does not.
  if (r.lap >= 2 && seg.lavaCross && Math.abs(r.x) < seg.lavaCross && r.lavaT <= 0) {
    if (r.def.style !== 'wild' || Math.random() < 0.4) {
      r.speed *= PLAYER.lavaSlow;
      r.spinT = Math.max(r.spinT, 0.7);
      r.lavaT = 1.2;
      ctx.spawnLavaBurst(r);
    }
  }
  if (r.lavaT > 0) r.lavaT -= dt;
  if (r.lap >= 2 && seg.rock !== null && seg.rock !== undefined) {
    if (Math.abs(r.z - (seg.p1.z + RSEG / 2)) < 260 && Math.abs(r.x - seg.rock) < 0.22) {
      r.speed *= 0.6;
      r.x += r.x < seg.rock ? -0.3 : 0.3;
      r.spinT = Math.max(r.spinT, 0.4);
    }
  }

  // Steering: wander toward a target lane, avoid the lava lane, take the
  // fast fork when it is open (the clever one always does).
  r.wobble += dt * 0.9;
  let wantX = Math.sin(r.wobble * 0.7 + r.z * 0.00008) * 0.45;
  if (seg.fork) {
    const open = seg.fork.openLaps.includes(r.lap);
    const fast = r.def.style === 'clever' || r.def.style === 'aggressive' || Math.random() < 0.3;
    if (open && fast) wantX = 0.55; // the fast strip (right)
    else if (!open) wantX = -0.5; // tunnel closed: stay left
    else wantX = -0.55;
  }
  if (seg.lavaCross && r.lap >= 2) {
    wantX = seg.lavaCross > 0 ? -0.7 : 0.7; // steer around the flow
  }
  if (Math.abs(seg.curve) > 3) wantX += (seg.curve > 0 ? -0.25 : 0.25) * (1 - r.corner * 0.4);
  r.targetX = wantX;
  const steer = clamp((wantX - r.x) * 1.6, -1, 1);
  r.x += steer * 1.5 * speedPct * dt * 2.0;
  r.x -= speedPct * seg.curve * PLAYER.centrifugal * 0.9 * dt * 1.6;
  r.x = clamp(r.x, -1.45, 1.45);
  r.lean += (clamp(steer * 0.12, -0.25, 0.25) - r.lean) * Math.min(1, dt * 6);
  r.steerVis = steer;

  // Speed approaches its target; off-road costs speed.
  // braking is stored NEGATIVE (-8200): take the magnitude, or the clamp
  // bounds invert and the rival accelerates forever (runaway speed).
  const rate = Math.abs(target > r.speed ? PLAYER.accel * 0.85 : PLAYER.braking * 0.6);
  r.speed += clamp(target - r.speed, -rate * dt, rate * dt);
  r.speed = clamp(r.speed, 0, PLAYER.boostSpeed);
  if (Math.abs(r.x) > 1) r.speed = Math.min(r.speed, PLAYER.offRoadLimit);

  // Fork speed scale (same rule as the player).
  let zScale = 1;
  if (seg.fork) {
    const strip = r.x < 0 ? 'left' : 'right';
    if (seg.fork.openLaps.includes(r.lap)) zScale = seg.fork[strip].zScale;
  }
  // Boost pads.
  if (seg.boostPad && r.boostT <= 0) r.boostT = 0.9;

  r.z += r.speed * dt * zScale;
  r.wheelSpin += (r.speed / 60) * dt;
  if (r.shieldT > 0) r.shieldT -= dt;

  // Rival gadgets: fire when the player is ahead and in range, on a cooldown.
  r.gadgetCd -= dt;
  if (r.gadgetCd <= 0 && !r.finished) {
    r.gadgetCd = 7 + Math.random() * 8;
    const dz = player.z - r.z;
    const aheadOfPlayer = player.progress > r.progress;
    if (r.def.gadget === 'lavaball' && aheadOfPlayer && dz > 0 && dz < 9000) {
      ctx.fireRivalMissile(r);
    } else if (r.def.gadget === 'boost') {
      r.boostT = 1.5;
    } else if (r.def.gadget === 'shield') {
      r.shieldT = 5;
    }
  }

  r.progress = (r.lap - 1) * track.length + r.z;
}

/** A lava ball fired by a rival at the player: telegraph, then a missile. */
export function rivalMissileHitsPlayer(ctx, missile) {
  const p = ctx.player;
  if (p.shieldT > 0) {
    p.shieldT = 0;
    ctx.announce('PERISAI MENANGKIS BOLA LAVA!', '#95a5a6');
    ctx.sfx('shield');
    return 'blocked';
  }
  p.speed *= 0.55;
  p.spinT = Math.max(p.spinT, PLAYER.spinTime);
  ctx.announce('KENA BOLA LAVA!', '#ff5a1a');
  ctx.sfx('hit');
  ctx.spawnLavaBurst(p);
  return 'hit';
}

export { GADGETS };
