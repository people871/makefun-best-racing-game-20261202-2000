// PULAU BERAPI — the player's car: gas, steering, drift + boost, slipstream,
// hazards, forks, crystals and item boxes. All physics in world units:
// z is distance along the track, x is lateral (-1..1 is on the road).
import { PLAYER, ROAD, LAPS, FORKS, GADGETS } from './config.js';
import { clamp } from './random.js';

const PSEG = ROAD.segmentLength;

export function createPlayer() {
  return {
    isPlayer: true,
    name: 'DARA',
    color: '#e8491d',
    dark: '#8f2a0e',
    z: 0,
    x: 0,
    speed: 0,
    lap: 1,
    nextCp: 1, // checkpoint 0 (the start) is passed at the green light
    finished: false,
    finishT: 0,
    lapStartT: 0,
    lapTimes: [],
    crystals: 0,
    score: 0,
    gadget: null,
    gadgetCd: 0,
    shieldT: 0,
    magnetT: 0,
    boostT: 0,
    boostLevel: 0,
    drift: false,
    driftT: 0,
    driftLevel: 0,
    driftDir: 0,
    spinT: 0,
    slipT: 0,
    slipstream: false,
    wheelSpin: 0,
    lean: 0,
    steerVis: 0,
    airT: 0,
    offRoad: false,
    lavaT: 0,
    ventPush: 0,
    place: 8,
    progress: 0,
    lastSeg: 0,
    forkHint: null,
    forkHintT: 0,
  };
}

/** One fixed-step update of the player car. ctx: {track, input, rivals,
 *  missiles, traps, particles, floaters, announce, sfx, lap, time}. */
export function updatePlayer(ctx, p, dt) {
  const { track, input } = ctx;
  const segIndex = ((Math.floor(p.z / PSEG) % track.N) + track.N) % track.N;
  const seg = track.segments[segIndex];
  const speedPct = p.speed / PLAYER.maxSpeed;

  // --- Fork: which strip is the car on, and is it open? ---
  let zScale = 1;
  if (seg.fork) {
    const strip = p.x < 0 ? 'left' : 'right';
    const branch = seg.fork[strip];
    if (!seg.fork.openLaps.includes(p.lap)) {
      // Closed branch: a rockfall barrier bounces the car back to the main strip.
      if (strip === 'right' && p.x > 0.06) {
        p.x = 0.05;
        p.speed *= 0.72;
        p.spinT = Math.max(p.spinT, 0.4);
        if (p.forkHintT <= 0) {
          ctx.announce('TEROWONGAN TUTUP — BATU JATUH!', '#e5484d');
          ctx.sfx('thud');
          p.forkHintT = 2;
        }
      }
      zScale = 1;
    } else {
      zScale = branch.zScale;
    }
    // Hint as the fork approaches (first 6 segments of the fork).
    if (segIndex - seg.fork.start < 6 && p.forkHintT <= 0) {
      p.forkHint = seg.fork;
      p.forkHintT = 2.2;
    }
  }
  if (p.forkHintT > 0) p.forkHintT -= dt;

  // --- Gas / brake ---
  const gas = input.gas ? 1 : 0;
  const brake = input.brake ? 1 : 0;
  if (p.spinT > 0) {
    p.spinT -= dt;
    p.speed += PLAYER.decel * 1.4 * dt;
  } else if (gas) {
    p.speed += PLAYER.accel * dt;
  } else if (brake) {
    p.speed += PLAYER.braking * dt;
  } else {
    p.speed += PLAYER.decel * dt;
  }
  if (p.gadgetCd > 0) p.gadgetCd -= dt;
  if (p.shieldT > 0) p.shieldT -= dt;
  if (p.magnetT > 0) p.magnetT -= dt;

  // --- Boost (drift release, boost pad, SEMBURAN gadget) ---
  if (p.boostT > 0) {
    p.boostT -= dt;
    p.speed += (PLAYER.boostSpeed - p.speed) * 2.2 * dt;
  }

  // --- Steering + centrifugal push on curves ---
  // Steering keeps a minimum bite at low speed, so a stopped car can
  // always steer back onto the road instead of sitting stuck.
  const steer = input.steer; // -1..1, analog
  const steerRate = p.drift ? PLAYER.driftSteer : PLAYER.steerRate;
  const steerPct = Math.max(speedPct, 0.2);
  if (p.spinT <= 0) {
    p.x += steer * steerRate * steerPct * dt * 2.2;
    p.x -= speedPct * seg.curve * PLAYER.centrifugal * dt * 1.6;
    p.steerVis += (steer - p.steerVis) * Math.min(1, dt * 10);
  }
  // Body lean follows steering + curve + drift.
  const targetLean = clamp(steer * 0.14 + speedPct * seg.curve * 0.02 + (p.drift ? p.driftDir * 0.22 : 0), -0.3, 0.3);
  p.lean += (targetLean - p.lean) * Math.min(1, dt * 8);

  // --- Drift: hold drift while turning at speed; release = boost ---
  // Starting a drift needs speed; once sliding, it holds at lower speed
  // (so a drift never dies just because the gravel bled speed off).
  const wantDrift = input.drift && Math.abs(steer) > 0.15 && p.spinT <= 0;
  const driftFloor = p.drift ? 1200 : PLAYER.driftMinSpeed;
  if (wantDrift && p.speed > driftFloor) {
    if (!p.drift) {
      p.drift = true;
      p.driftT = 0;
      p.driftDir = Math.sign(steer) || 1;
      ctx.sfx('drift');
    }
    p.driftT += dt;
    p.driftLevel = p.driftT >= PLAYER.driftLevels[2] ? 3 : p.driftT >= PLAYER.driftLevels[1] ? 2 : p.driftT >= PLAYER.driftLevels[0] ? 1 : 0;
    p.speed *= 1 - 0.12 * dt; // drift scrubs a little speed
    if (Math.random() < 0.5) ctx.spawnSmoke(p);
  } else if (p.drift) {
    p.drift = false;
    if (p.driftLevel > 0) {
      p.boostT = PLAYER.boostTime[p.driftLevel - 1];
      p.boostLevel = p.driftLevel;
      ctx.announce(p.driftLevel === 3 ? 'DRIFT BOOST Lv3!' : p.driftLevel === 2 ? 'DRIFT BOOST Lv2!' : 'DRIFT BOOST!', '#f2c94c');
      ctx.sfx('boost');
    }
    p.driftT = 0;
    p.driftLevel = 0;
  }

  // --- Off-road: gravel runoff bleeds speed down toward the off-road
  // limit, but never traps the car at a standstill (gas still pulls away).
  p.offRoad = Math.abs(p.x) > 1;
  if (p.offRoad) {
    if (p.speed > PLAYER.offRoadLimit) p.speed += PLAYER.offRoadDecel * dt;
    if (Math.random() < 0.3) ctx.spawnDust(p);
  }
  // Soft walls at the edge of the world: a gentle scrape, not a full stop.
  if (p.x < -1.6) { p.x = -1.6; p.speed = Math.max(0, p.speed - 900 * dt); }
  if (p.x > 1.6) { p.x = 1.6; p.speed = Math.max(0, p.speed - 900 * dt); }

  // --- Lava crossings (lap 2+): slow + spin ---
  if (p.lap >= 2 && seg.lavaCross && Math.abs(p.x) < seg.lavaCross && p.lavaT <= 0) {
    p.speed *= PLAYER.lavaSlow;
    p.spinT = Math.max(p.spinT, PLAYER.spinTime);
    p.lavaT = 1.2;
    ctx.announce('KENA LAVA!', '#ff5a1a');
    ctx.sfx('lava');
    ctx.spawnLavaBurst(p);
  }
  if (p.lavaT > 0) p.lavaT -= dt;

  // --- Steam vents (lap 2+): a jet shoves the car sideways ---
  if (p.lap >= 2 && seg.vent) {
    const vent = seg.vent;
    const phase = (ctx.time + vent.phase) % vent.period;
    if (phase < 0.9 && Math.abs(p.z - seg.p1.z) < PSEG * 0.6) {
      p.x += (p.x >= 0 ? 1 : -1) * 0.9 * dt;
      p.speed *= 1 - 0.35 * dt;
      if (Math.random() < 0.4) ctx.spawnSteam(p);
    }
  }

  // --- Fallen rocks (lap 2+): bounce off ---
  if (p.lap >= 2 && seg.rock !== null && seg.rock !== undefined) {
    if (Math.abs(p.z - (seg.p1.z + PSEG / 2)) < 260 && Math.abs(p.x - seg.rock) < 0.22) {
      p.speed *= 0.55;
      p.x += p.x < seg.rock ? -0.35 : 0.35;
      p.spinT = Math.max(p.spinT, 0.5);
      ctx.sfx('thud');
      ctx.spawnRockHit(p);
    }
  }

  // --- Boost pads ---
  if (seg.boostPad && Math.abs(p.z - (seg.p1.z + PSEG / 2)) < PSEG * 0.5 && p.boostT <= 0) {
    p.boostT = 0.9;
    p.boostLevel = 1;
    ctx.sfx('boost');
    ctx.spawnBoostPad(p);
  }

  // --- Crystals: the ones on this segment, plus the magnet's reach ahead ---
  for (const c of seg.crystals) {
    if (c.taken) continue;
    const cz = seg.p1.z + PSEG / 2;
    if (Math.abs(p.z - cz) < 300 && Math.abs(p.x - c.x) < 0.3) {
      c.taken = true;
      p.crystals += 1;
      p.score += 10;
      p.speed = Math.min(p.speed + 120, PLAYER.maxSpeed);
      ctx.sfx('crystal');
      ctx.spawnCrystal(p, c.x);
    }
  }
  if (p.magnetT > 0) {
    for (let n = 0; n <= 16; n++) {
      const s2 = track.segments[(segIndex + n) % track.N];
      for (const c of s2.crystals) {
        if (c.taken) continue;
        const cz = s2.p1.z + PSEG / 2 + (n > 0 && segIndex + n >= track.N ? track.length : 0);
        const dz = cz - p.z;
        if (dz > -100 && dz < 3200) {
          c.taken = true;
          p.crystals += 1;
          p.score += 10;
          ctx.sfx('crystal');
        }
      }
    }
  }

  // --- Item boxes ---
  if (seg.itemBox && !seg.itemBox.taken) {
    const bz = seg.p1.z + PSEG / 2;
    if (Math.abs(p.z - bz) < 300 && Math.abs(p.x - seg.itemBox.x) < 0.35) {
      seg.itemBox.taken = true;
      if (!p.gadget) {
        p.gadget = ctx.rollGadget(p.place);
        const g = GADGETS[p.gadget];
        ctx.announce(`DAPAT: ${g.name}!`, g.color);
      }
      ctx.sfx('item');
    }
  }

  // --- Slipstream: tuck in behind a rival for 2s, get +9% speed ---
  let drafting = false;
  for (const r of ctx.rivals) {
    if (r.finished) continue;
    const dz = r.z - p.z;
    if (dz > 0 && dz < 1400 && Math.abs(r.x - p.x) < 0.4) { drafting = true; break; }
  }
  if (drafting && p.speed > 3000) {
    p.slipT += dt;
    if (p.slipT >= PLAYER.slipstreamTime && !p.slipstream) {
      p.slipstream = true;
      ctx.announce('SLIPSTREAM!', '#4fc3f7');
      ctx.sfx('slip');
    }
  } else {
    p.slipT = Math.max(0, p.slipT - dt * 2);
    p.slipstream = false;
  }
  if (p.slipstream) p.speed = Math.min(p.speed * (1 + 0.09 * dt * 4), PLAYER.maxSpeed * PLAYER.slipstreamBoost);

  // --- Air over crests: the road falls away ahead while the car is fast ---
  if (p.airT > 0) {
    p.airT -= dt;
  } else if (p.speed > 4200) {
    const ahead = track.segments[(segIndex + 3) % track.N];
    if (ahead.p2.y < seg.p2.y - 260) {
      p.airT = 0.4;
      ctx.sfx('jump');
    }
  }

  // --- Clamp + advance ---
  p.speed = clamp(p.speed, 0, PLAYER.boostSpeed);
  p.z += p.speed * dt * zScale;
  p.wheelSpin += (p.speed / 60) * dt;
  p.lastSeg = segIndex;
  p.progress = (p.lap - 1) * track.length + p.z;
}
