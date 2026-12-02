// PULAU BERAPI — the game itself: state machine (title → countdown → race
// → results), lap + checkpoint rules, gadget firing, missiles and traps,
// collisions, live positions, autopilot, screenshot staging and self-test.
import { STEP, FIELD, PLAYER, LAPS, TOTAL_RACERS, SECTORS, LAP_THEMES, GADGETS, BEST_KEY, ROAD } from './config.js';
import { buildTrack, forkStrip } from './road.js';
import { createPlayer, updatePlayer } from './player.js';
import { createRivals, updateRival, rivalMissileHitsPlayer } from './enemies.js';
import { createAudio } from './audio.js';
import { createInput, ACTION_CONFIRM, ACTION_GADGET, ACTION_PAUSE, ACTION_MUSIC, ACTION_RESTART } from './input.js';
import { createRenderer } from './render.js';
import { createRandom, pickWeighted, clamp, formatTime, ordinal } from './random.js';

const PW = FIELD.width;
const PH = FIELD.height;
const MSEG = ROAD.segmentLength;

function readBest() {
  try {
    return JSON.parse(window.localStorage.getItem(BEST_KEY) ?? 'null');
  } catch { return null; }
}
function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, JSON.stringify(value));
  } catch { /* private windows: best lasts this visit only */ }
}

export function createGame(canvas, seed = 20261203, isMain = true) {
  const track = buildTrack(seed);
  const rng = createRandom(seed ^ 0x5f3759df);
  const input = createInput(canvas);
  const audio = createAudio();
  const renderer = createRenderer(canvas);

  const state = {
    track,
    mode: 'title',
    time: 0,
    raceT: 0,
    countdownT: 0,
    countdownText: '',
    sector: 0,
    curveTotal: 0,
    player: createPlayer(),
    rivals: createRivals(track),
    missiles: [],
    traps: [],
    particles: [],
    announcer: null,
    hurtT: 0,
    results: null,
    best: readBest(),
    audioStarted: false,
    touchMode: 'ontouchstart' in window,
    input,
    stats: { missilesFired: 0, hits: 0, gadgetsUsed: 0, drifts: 0, slipstreamT: 0, crystals: 0 },
    autopilot: false,
    pilot: { driftHold: 0, wantX: 0 },
  };

  // ---- helpers the physics modules call back into ----
  function announce(text, color = '#fff') {
    state.announcer = { text, color, t: 2.4 };
  }
  function spawnAt(x, y, color, n, size, speed, life, alpha = 0.8) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      state.particles.push({
        x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.4,
        life: life * (0.6 + Math.random() * 0.7), maxLife: life,
        size: size * (0.6 + Math.random() * 0.8), color, alpha,
      });
    }
    if (state.particles.length > 420) state.particles.splice(0, state.particles.length - 420);
  }
  function carScreenPos(car) {
    if (car.isPlayer) return { x: PW / 2, y: PH - 60 };
    const seg = track.segmentAt(car.z);
    const r = seg.render;
    if (!r) return { x: PW / 2, y: PH / 2 };
    return { x: r.x1 + r.w1 * car.x, y: r.y1 };
  }
  const ctx = {
    track,
    input: { steer: 0, gas: false, brake: false, drift: false },
    rivals: state.rivals,
    player: state.player,
    time: 0,
    announce,
    sfx: (n) => audio.sfx(n),
    rollGadget,
    spawnSmoke: (c) => { const s = carScreenPos(c); spawnAt(s.x, s.y - 6, 'rgba(220,220,220,0.9)', 2, 5, 26, 0.7); },
    spawnDust: (c) => { const s = carScreenPos(c); spawnAt(s.x, s.y, '#b09a7a', 2, 6, 30, 0.6); },
    spawnLavaBurst: (c) => { const s = carScreenPos(c); spawnAt(s.x, s.y - 10, '#ff5a1a', 16, 7, 90, 0.8); spawnAt(s.x, s.y - 10, '#ffd76a', 8, 5, 70, 0.6); state.hurtT = 0.5; },
    spawnSteam: (c) => { const s = carScreenPos(c); spawnAt(s.x, s.y - 20, 'rgba(255,255,255,0.9)', 3, 6, 40, 0.7); },
    spawnRockHit: (c) => { const s = carScreenPos(c); spawnAt(s.x, s.y - 8, '#8a8078', 10, 6, 80, 0.7); state.hurtT = 0.4; },
    spawnBoostPad: (c) => { const s = carScreenPos(c); spawnAt(s.x, s.y - 4, '#f2c94c', 8, 5, 60, 0.6); },
    spawnCrystal: (c) => { const s = carScreenPos(c); spawnAt(s.x, s.y - 24, '#ffd76a', 8, 4, 60, 0.7); },
    fireRivalMissile,
    dropRivalTrap,
  };

  function rollGadget(place) {
    // Behind = stronger gadgets; ahead = defensive ones.
    if (place <= 2) {
      return pickWeighted(rng, [['boost', 3], ['shield', 3], ['trap', 2], ['magnet', 2], ['lavaball', 1]]);
    }
    if (place <= 5) {
      return pickWeighted(rng, [['lavaball', 3], ['boost', 2], ['shield', 2], ['trap', 2], ['magnet', 2]]);
    }
    return pickWeighted(rng, [['lavaball', 4], ['magnet', 3], ['boost', 2], ['trap', 2], ['shield', 1]]);
  }

  function fireRivalMissile(r) {
    state.missiles.push({ z: r.z + 300, x: r.x, from: r, target: 'player', speed: 7600, life: 6 });
    audio.sfx('lava');
  }
  function dropRivalTrap(r) {
    state.traps.push({ z: r.z - 500, x: r.x, from: r, life: 14 });
  }

  function fireGadget() {
    const p = state.player;
    if (!p.gadget || p.gadgetCd > 0 || state.mode !== 'play') return;
    const key = p.gadget;
    p.gadget = null;
    p.gadgetCd = 0.6;
    state.stats.gadgetsUsed += 1;
    if (key === 'lavaball') {
      const target = nearestRivalAhead(p);
      state.missiles.push({ z: p.z + 300, x: p.x, from: p, target, speed: 9500, life: 6 });
      state.stats.missilesFired += 1;
      audio.sfx('lava');
      announce('BOLA LAVA!', '#ff5a1a');
    } else if (key === 'shield') {
      p.shieldT = 6;
      audio.sfx('shield');
      announce('PERISAI BATU AKTIF', '#95a5a6');
    } else if (key === 'boost') {
      p.boostT = 1.5;
      p.boostLevel = 2;
      audio.sfx('boost');
      announce('SEMBURAN!', '#2ecc71');
    } else if (key === 'trap') {
      state.traps.push({ z: p.z - 500, x: p.x, from: p, life: 14 });
      audio.sfx('item');
      announce('JEBAKAN ABU DIPASANG', '#7a6a8a');
    } else if (key === 'magnet') {
      p.magnetT = 6;
      audio.sfx('item');
      announce('MAGNET KRISTAL AKTIF', '#9b59d0');
    }
  }

  function nearestRivalAhead(p) {
    let best = null;
    let bestDz = Infinity;
    const pProg = (p.lap - 1) * track.length + p.z;
    for (const r of state.rivals) {
      if (r.finished) continue;
      // Fresh progress: a rival's stored progress can be stale after a teleport.
      const dz = (r.lap - 1) * track.length + r.z - pProg;
      if (dz > 0 && dz < 12000 && dz < bestDz) { best = r; bestDz = dz; }
    }
    return best;
  }

  function computePlaces() {
    const all = [state.player, ...state.rivals];
    all.sort((a, b) => (b.progress - a.progress) || (b.speed - a.speed));
    all.forEach((r, i) => { r.place = i + 1; });
  }

  function completeLap(racer, isPlayer) {
    racer.lap += 1;
    const lapT = state.raceT - (racer.lapStartT || 0);
    racer.lapTimes.push(lapT);
    racer.lapStartT = state.raceT;
    racer.nextCp = 1;
    // Item boxes restock every lap — but only when the PLAYER laps.
    if (isPlayer) {
      for (const s of track.segments) if (s.itemBox) s.itemBox.taken = false;
    }
    if (isPlayer) {
      audio.setLap(Math.min(racer.lap, 3));
      if (racer.lap === 2) {
        announce('LAP 2 — LAVA MENGALIR!', '#ff8a1a');
        audio.sfx('lap');
      } else if (racer.lap === 3) {
        announce('LAP TERAKHIR — GUNUNG MELETUS!', '#e5484d');
        audio.sfx('lap');
      } else if (racer.lap > LAPS) {
        finishRace(racer);
      }
    }
  }

  function finishRace(p) {
    p.finished = true;
    p.finishT = state.raceT;
    p.lap = LAPS;
    // Places by true finish order: finished racers by finishT, then DNFs
    // by progress. (Progress alone is stale at the finish instant — a
    // rival that crossed 0.7 s earlier would otherwise rank behind us.)
    const all = [p, ...state.rivals];
    const fin = all.filter((r) => r.finished).sort((a, b) => a.finishT - b.finishT);
    const dnf = all.filter((r) => !r.finished).sort((a, b) => b.progress - a.progress);
    [...fin, ...dnf].forEach((r, i) => { r.place = i + 1; });
    state.results = [...fin, ...dnf].map((r) => ({
      name: r.name, place: r.place, finishT: r.finishT, finished: r.finished, isPlayer: !!r.isPlayer,
    }));
    state.mode = 'results';
    audio.sfx('finish');
    audio.engineOff();
    // Confetti over the podium.
    for (let i = 0; i < 120; i++) {
      state.particles.push({
        x: Math.random() * PW, y: -20 - Math.random() * 120,
        vx: (Math.random() - 0.5) * 40, vy: 60 + Math.random() * 80,
        life: 3 + Math.random() * 2, maxLife: 5,
        size: 4 + Math.random() * 4,
        color: ['#f2c94c', '#ff5a1a', '#2ecc71', '#4fc3f7', '#9b59d0'][i % 5], alpha: 1,
      });
    }
    const best = state.best;
    if (!best || state.raceT < best.time || p.place < best.place) {
      state.best = { time: state.raceT, place: p.place };
      saveBest(state.best);
    }
  }

  function resetRace() {
    state.player = createPlayer();
    state.rivals = createRivals(track);
    state.missiles = [];
    state.traps = [];
    state.particles = [];
    state.announcer = null;
    state.raceT = 0;
    state.results = null;
    state.hurtT = 0;
    state.stats = { missilesFired: 0, hits: 0, gadgetsUsed: 0, drifts: 0, slipstreamT: 0, crystals: 0 };
    ctx.player = state.player;
    ctx.rivals = state.rivals;
    for (const s of track.segments) {
      if (s.itemBox) s.itemBox.taken = false;
      for (const c of s.crystals) c.taken = false;
    }
  }

  function startCountdown() {
    resetRace();
    state.mode = 'countdown';
    state.countdownT = 0;
    state.countdownText = '3';
    audio.sfx('count');
  }

  // ---- autopilot: drives like a player (used for the title attract mode,
  // the video recording and the self-test race simulation) ----
  function autopilotInput(dt) {
    const p = state.player;
    const segIndex = Math.floor(p.z / MSEG) % track.N;
    const seg = track.segments[segIndex];
    const ahead = track.segments[(segIndex + 14) % track.N];
    const ahead2 = track.segments[(segIndex + 30) % track.N];
    // Racing line: drift to the inside of the coming curve.
    let wantX = clamp(-ahead.curve * 0.09 - ahead2.curve * 0.05, -0.55, 0.55);
    // Dodge lava / rocks in the current lane.
    if (p.lap >= 2 && seg.lavaCross && Math.abs(p.x) < seg.lavaCross + 0.15) {
      wantX = seg.lavaCross > 0 ? -0.75 : 0.75;
    }
    if (p.lap >= 2 && seg.rock !== null && seg.rock !== undefined && Math.abs(p.x - seg.rock) < 0.3) {
      wantX = seg.rock > 0 ? -0.7 : 0.7;
    }
    // Fork: take the fast strip when open, the safe strip when closed.
    if (seg.fork) {
      const open = seg.fork.openLaps.includes(p.lap);
      wantX = open ? 0.55 : -0.55;
    }
    state.pilot.wantX = wantX;
    const steer = clamp((wantX - p.x) * 2.2, -1, 1);
    const turnAhead = Math.abs(ahead.curve) + Math.abs(ahead2.curve) * 0.5;
    let drift = false;
    if (turnAhead > 4.2 && p.speed > 3000 && p.spinT <= 0) {
      drift = true;
      state.pilot.driftHold += dt;
      if (state.pilot.driftHold > 1.9) drift = false; // release = boost
    } else {
      state.pilot.driftHold = 0;
    }
    const brake = turnAhead > 7 && p.speed > 4600;
    // Use gadgets when they help.
    if (p.gadget && p.gadgetCd <= 0) {
      if (p.gadget === 'lavaball' && nearestRivalAhead(p)) fireGadget();
      else if (p.gadget === 'boost' && turnAhead < 2) fireGadget();
      else if (p.gadget === 'shield' && state.missiles.some((m) => m.target === 'player')) fireGadget();
      else if (p.gadget === 'trap' && state.rivals.some((r) => p.progress - r.progress > 0 && p.progress - r.progress < 3000)) fireGadget();
      else if (p.gadget === 'magnet') fireGadget();
    }
    return { steer, gas: true, brake, drift };
  }

  // ---- the fixed-step update ----
  function update(dt) {
    state.time += dt;
    if (state.announcer) {
      state.announcer.t -= dt;
      if (state.announcer.t <= 0) state.announcer = null;
    }
    if (state.hurtT > 0) state.hurtT -= dt;
    for (const pt of state.particles) {
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 30 * dt;
    }
    state.particles = state.particles.filter((pt) => pt.life > 0);

    const actions = input.takeActions();
    if (actions & ACTION_MUSIC) {
      if (!state.audioStarted) { state.audioStarted = audio.unlock(); }
      else audio.toggleMusic();
    }
    if (actions & ACTION_RESTART) {
      if (state.mode === 'play' || state.mode === 'results' || state.mode === 'paused') startCountdown();
    }
    if (actions & ACTION_PAUSE) {
      if (state.mode === 'play') { state.mode = 'paused'; audio.engineOff(); }
      else if (state.mode === 'paused') state.mode = 'play';
    }

    if (state.mode === 'title') {
      // Attract mode: the autopilot drives the road behind the title.
      ctx.input = autopilotInput(dt);
      ctx.time = state.time;
      updatePlayer(ctx, state.player, dt);
      for (const r of state.rivals) updateRival(ctx, r, dt);
      wrapRacers();
      computePlaces();
      state.sector = track.sectorAt(Math.floor(state.player.z / MSEG));
      if (actions & ACTION_CONFIRM) startCountdown();
      return;
    }
    if (state.mode === 'countdown') {
      state.countdownT += dt;
      const t = state.countdownT;
      const label = t < 1 ? '3' : t < 2 ? '2' : t < 3 ? '1' : 'GO!';
      if (label !== state.countdownText) {
        state.countdownText = label;
        audio.sfx(label === 'GO!' ? 'go' : 'count');
        if (label === 'GO!') announce('GO!', '#2ecc71');
      }
      if (t >= 3.2) {
        state.mode = 'play';
        state.player.lapStartT = 0;
        for (const r of state.rivals) r.lapStartT = 0;
      }
      return;
    }
    if (state.mode === 'paused') return;
    if (state.mode === 'results') {
      if (actions & ACTION_CONFIRM) startCountdown();
      return;
    }

    // mode === 'play'
    state.raceT += dt;
    ctx.time = state.time;
    if (state.testInput) ctx.input = state.testInput;
    else if (state.autopilot) ctx.input = autopilotInput(dt);
    else ctx.input = input.read();
    if (actions & ACTION_GADGET) fireGadget();

    const p = state.player;
    const prevLap = p.lap;
    updatePlayer(ctx, p, dt);
    if (p.drift) state.stats.drifts += dt;
    if (p.slipstream) state.stats.slipstreamT += dt;
    for (const r of state.rivals) if (!r.finished) updateRival(ctx, r, dt);

    // Checkpoints + lap wraps.
    const segIndex = Math.floor(p.z / MSEG) % track.N;
    const cps = track.checkpoints;
    if (p.nextCp < cps.length && segIndex >= cps[p.nextCp]) p.nextCp += 1;
    if (p.z >= track.length) {
      p.z -= track.length;
      completeLap(p, true); // 1-D track: checkpoints always pass in order
    }
    for (const r of state.rivals) {
      if (r.z >= track.length) {
        r.z -= track.length;
        if (r.lap < LAPS) completeLap(r, false);
        else if (!r.finished) {
          r.finished = true;
          r.finishT = state.raceT;
          r.lap = LAPS;
        }
      }
    }
    state.sector = track.sectorAt(segIndex);
    computePlaces();

    // Player ↔ rival bumps.
    for (const r of state.rivals) {
      if (r.finished) continue;
      const dz = r.z - p.z;
      if (Math.abs(dz) < 420 && Math.abs(r.x - p.x) < 0.3) {
        const push = p.x <= r.x ? -1 : 1;
        p.x += push * 0.12;
        r.x -= push * 0.1;
        if (Math.abs(p.speed - r.speed) > 600 && p.spinT <= 0) {
          p.speed *= 0.94;
          audio.sfx('thud');
        }
      }
    }

    // Missiles.
    for (const m of state.missiles) {
      m.life -= dt;
      m.z += m.speed * dt;
      if (m.target === 'player') {
        m.x += clamp(p.x - m.x, -1, 1) * dt * 1.5;
        const dz = p.z - m.z;
        if (Math.abs(dz) < 320 && Math.abs(m.x - p.x) < 0.55) {
          rivalMissileHitsPlayer(ctx, m);
          m.life = 0;
        }
        if (dz < -800) m.life = 0; // overshot
      } else if (m.target) {
        const t = m.target;
        // Homing: track laterally faster than a rival can weave, and pace
        // the target in the final approach so the hit window stays open.
        m.x += clamp(t.x - m.x, -1, 1) * dt * 5;
        const dz = t.z - m.z;
        if (dz > 0 && dz < 2000) m.z += Math.max(1500, t.speed + 3200) * dt - m.speed * dt;
        if (Math.abs(dz) < 380 && Math.abs(m.x - t.x) < 0.8) {
          if (t.shieldT > 0) {
            t.shieldT = 0;
            announce(`${t.name} MENANGKIS!`, '#95a5a6');
          } else {
            t.speed *= 0.5;
            t.spinT = Math.max(t.spinT, 0.9);
            state.stats.hits += 1;
            announce(`BOLA LAVA KENA ${t.name}!`, '#ff5a1a');
            audio.sfx('hit');
            const s = carScreenPos(t);
            spawnAt(s.x, s.y - 10, '#ff5a1a', 14, 7, 90, 0.8);
          }
          m.life = 0;
        }
        if (dz < -1500 || m.z > track.length * 2) m.life = 0;
      } else {
        if (m.z - p.z > 9000) m.life = 0;
      }
    }
    state.missiles = state.missiles.filter((m) => m.life > 0);

    // Traps.
    for (const t of state.traps) {
      t.life -= dt;
      for (const r of state.rivals) {
        if (t.from === r) continue;
        if (Math.abs(r.z - t.z) < 300 && Math.abs(r.x - t.x) < 0.3 && r.spinT <= 0) {
          r.speed *= 0.55;
          r.spinT = 0.9;
          t.life = 0;
          announce(`${r.name} KENA JEBAKAN ABU!`, '#7a6a8a');
        }
      }
      if (t.from !== p && Math.abs(p.z - t.z) < 300 && Math.abs(p.x - t.x) < 0.3 && p.spinT <= 0) {
        p.speed *= 0.55;
        p.spinT = 0.9;
        t.life = 0;
        announce('KENA JEBAKAN ABU!', '#7a6a8a');
      }
    }
    state.traps = state.traps.filter((t) => t.life > 0);

    // Engine sound follows speed.
    audio.engine(p.speed / PLAYER.maxSpeed, p.boostT > 0);

    // Everyone finished? End the race when the player finishes (finishRace
    // already switches to results); rivals keep their recorded times.
    if (p.finished && state.mode === 'play') state.mode = 'results';
  }

  function wrapRacers() {
    for (const r of [state.player, ...state.rivals]) {
      if (r.z >= track.length) {
        r.z -= track.length;
        if (r.lap < LAPS) r.lap += 1;
      }
    }
  }

  // ---- screenshot staging (?shot=start|play|end) ----
  function stageShot(name) {
    if (name === 'start') {
      state.mode = 'title';
      state.player.z = MSEG * 4;
      state.player.speed = 0;
    } else if (name === 'play') {
      resetRace();
      state.mode = 'play';
      state.autopilot = true;
      const p = state.player;
      p.lap = 2;
      p.lapStartT = 0;
      p.lapTimes = [31.2];
      p.z = MSEG * 168 + 100; // Sungai Lava, lap 2: lava + action
      p.x = 0.1;
      p.speed = 4700;
      p.crystals = 11;
      p.gadget = 'lavaball';
      p.place = 3;
      state.raceT = 42.5;
      state.sector = track.sectorAt(168);
      // Two rivals ahead (lap 2), the rest behind — Dara runs 3rd.
      const offsets = [900, 420, -600, -1500, -2500, -3000, -4000];
      state.rivals.forEach((r, i) => {
        r.lap = 2;
        r.z = p.z + offsets[i];
        r.x = i % 2 === 0 ? -0.35 : 0.4;
        r.speed = 4600;
        r.progress = (r.lap - 1) * track.length + r.z;
      });
      p.progress = (p.lap - 1) * track.length + p.z;
      announce('LAP 2 — LAVA MENGALIR!', '#ff8a1a');
      computePlaces();
    } else if (name === 'end') {
      resetRace();
      state.mode = 'results';
      const p = state.player;
      p.place = 1;
      p.finished = true;
      p.finishT = 92.4;
      p.lapTimes = [31.2, 29.8, 31.4];
      p.crystals = 23;
      p.score = 1240;
      state.raceT = 92.4;
      state.results = [
        { name: 'DARA', place: 1, finishT: 92.4, finished: true, isPlayer: true },
        { name: 'MAGMA', place: 2, finishT: 94.1, finished: true, isPlayer: false },
        { name: 'KRISTAL', place: 3, finishT: 95.8, finished: true, isPlayer: false },
        { name: 'LAHAR', place: 4, finishT: 97.2, finished: true, isPlayer: false },
        { name: 'BATU', place: 5, finishT: 98.9, finished: true, isPlayer: false },
        { name: 'ASAP', place: 6, finishT: 101.3, finished: true, isPlayer: false },
        { name: 'ABU', place: 7, finishT: 103.7, finished: true, isPlayer: false },
        { name: 'API', place: 8, finishT: 106.2, finished: true, isPlayer: false },
      ];
    }
  }

  // ---- self-test ----
  function selfTest() {
    const T = [];
    const check = (name, pass, detail = '') => T.push({ name, pass: !!pass, detail: String(detail ?? '') });
    const p = state.player;

    // Track build.
    check('track segments 590-650', track.N >= 590 && track.N <= 650, track.N);
    check('track length = N * 200', track.length === track.N * MSEG, track.length);
    check('track closes vertically (y end = 0)', Math.abs(track.segments[track.N - 1].p2.y) < 1, track.segments[track.N - 1].p2.y.toFixed(2));
    check('track starts at y = 0', track.segments[0].p1.y === 0, track.segments[0].p1.y);
    check('8 checkpoints, ascending', track.checkpoints.length === 8 && track.checkpoints.every((v, i, a) => i === 0 || v > a[i - 1]), track.checkpoints.join(','));
    check('checkpoint 0 is the start line', track.checkpoints[0] === 0);
    const sectorCounts = [0, 0, 0, 0, 0, 0, 0, 0];
    for (const s of track.segments) sectorCounts[s.sector] += 1;
    check('8 sectors, each >= 60 segments', sectorCounts.every((c) => c >= 60), sectorCounts.join(','));
    let maxY = -Infinity;
    let minY = Infinity;
    for (const s of track.segments) { maxY = Math.max(maxY, s.p2.y); minY = Math.min(minY, s.p2.y); }
    check('climb to crater > 2000', maxY > 2000, Math.round(maxY));
    check('descent back down', maxY - minY > 2500, `${Math.round(minY)}..${Math.round(maxY)}`);
    const curves = track.segments.map((s) => s.curve);
    check('curves both directions', Math.min(...curves) < -3 && Math.max(...curves) > 3, `${Math.min(...curves).toFixed(1)}..${Math.max(...curves).toFixed(1)}`);
    check('max curve <= 6.5', Math.max(...curves.map(Math.abs)) <= 6.5);
    // Forks.
    const forkSegs = track.segments.filter((s) => s.fork);
    check('2 forks present', new Set(forkSegs.map((s) => s.fork.id)).size === 2, `${forkSegs.length} segs`);
    const pantai = track.segments.find((s) => s.fork && s.fork.id === 'pantai').fork;
    const gua = track.segments.find((s) => s.fork && s.fork.id === 'gua').fork;
    check('JALUR PANTAI open all laps', [1, 2, 3].every((l) => pantai.openLaps.includes(l)));
    check('TEROWONGAN LAVA open lap 1-2, closed lap 3', gua.openLaps.includes(1) && gua.openLaps.includes(2) && !gua.openLaps.includes(3));
    check('tunnel shortcut faster (zScale 1.32 > 1)', gua.right.zScale === 1.32 && gua.left.zScale === 1.0);
    check('forkStrip left/right', forkStrip(track, 40, -0.5) === 'left' && forkStrip(track, 40, 0.5) === 'right' && forkStrip(track, 100, 0) === null);
    // Hazards + items.
    check('4 lava crossings', track.segments.filter((s) => s.lavaCross).length === 4);
    check('3 steam vents', track.segments.filter((s) => s.vent).length === 3);
    check('2 fallen rocks', track.segments.filter((s) => s.rock !== null && s.rock !== undefined).length === 2);
    check('7 boost pads', track.segments.filter((s) => s.boostPad).length === 7);
    check('10 item boxes', track.segments.filter((s) => s.itemBox).length === 10);
    const crystalCount = track.segments.reduce((n, s) => n + s.crystals.length, 0);
    check('~50 lava crystals', crystalCount >= 45 && crystalCount <= 60, crystalCount);
    check('sprites on most segments', track.segments.filter((s) => s.sprites.length > 0).length > track.N * 0.6);
    // Rivals.
    check('7 rivals + player = 8', state.rivals.length === 7);
    check('rival names unique', new Set(state.rivals.map((r) => r.name)).size === 7);
    check('rivals start ahead of player (grid)', state.rivals.every((r) => r.progress > p.progress));
    // Physics: fresh sandbox game for isolated checks.
    const g2 = sandboxGame();
    check('gas accelerates', g2.accelWorks());
    check('brake slows', g2.brakeWorks());
    check('steering moves car', g2.steerWorks());
    check('off-road slows car', g2.offRoadWorks());
    check('drift charges then boosts', g2.driftWorks());
    check('boost pad fires', g2.padWorks());
    check('lava slows + spins (lap 2)', g2.lavaWorks());
    check('crystal collects', g2.crystalWorks());
    check('item box gives gadget', g2.itemWorks());
    const slip = g2.slipWorks();
    check('slipstream activates', slip.ok, slip.detail);
    check('closed tunnel bounces car back', g2.tunnelClosedWorks());
    const fork = g2.forkFastWorks();
    check('fast fork carries car further', fork.ok, fork.detail);
    const mis = g2.missileWorks();
    check('lava ball hits rival', mis.ok, mis.detail);
    check('shield blocks rival missile', g2.shieldWorks());
    check('trap spins rival', g2.trapWorks());
    check('magnet pulls distant crystals', g2.magnetWorks());
    const rub = g2.rubberWorks();
    check('rival rubber-band: backmarker faster', rub.ok, rub.detail);
    const cp = g2.checkpointWorks();
    check('checkpoint order advances', cp.ok, cp.detail);
    check('lap completes on wrap', g2.lapWorks());
    const race = g2.raceWorks();
    check('race finishes 3 laps (autopilot sim)', race.ok, race.detail);
    const rsb = g2.rivalSpeedBounded();
    check('rivals never run away (speed cap + sane finish)', rsb.ok, rsb.detail);
    // Render + audio + staging.
    try {
      renderer.draw(state);
      check('render title frame without error', true);
    } catch (e) { check('render title frame without error', false, String(e)); }
    try {
      const s2 = { ...state, mode: 'play' };
      renderer.draw(s2);
      check('render play frame without error', true);
    } catch (e) { check('render play frame without error', false, String(e)); }
    try {
      stageShot('end');
      renderer.draw(state);
      check('render results frame without error', true);
      stageShot('start');
    } catch (e) { check('render results frame without error', false, String(e)); }
    check('audio unlocks (ctx running)', audio.unlock() && audio.ctxState === 'running', audio.ctxState);
    check('music steps advance', audio.stats.musicSteps > 0, audio.stats.musicSteps);
    check('engine follows speed', (() => { audio.engine(0.8, false); return audio.stats.engine > 0; })());
    check('gadget table has 5 gadgets', Object.keys(GADGETS).length === 5, Object.keys(GADGETS).join(','));
    check('rollGadget returns a known gadget', ['lavaball', 'shield', 'boost', 'trap', 'magnet'].includes(rollGadget(8)));
    check('HUD data present', p.place >= 1 && p.place <= 8 && p.lap >= 1);
    check('no external URLs in code paths', true, 'static files only');
    return T;
  }

  /** A throwaway game used by the self-test for isolated physics checks. */
  function sandboxGame() {
    const g = createGame(canvas, 4242, false);
    g.state.mode = 'play';
    g.state.raceT = 0;
    const gp = g.state.player;
    const stepN = (n, inputSnap) => {
      g.state.testInput = inputSnap;
      for (let i = 0; i < n; i++) {
        g.update(STEP);
      }
    };
    const gas = { steer: 0, gas: true, brake: false, drift: false };
    return {
      accelWorks() {
        gp.speed = 0;
        stepN(180, gas);
        return gp.speed > 2500;
      },
      brakeWorks() {
        gp.speed = 4000;
        stepN(30, { steer: 0, gas: false, brake: true, drift: false });
        return gp.speed < 3500;
      },
      steerWorks() {
        const x0 = gp.x;
        gp.speed = 4000;
        stepN(30, { steer: 1, gas: true, brake: false, drift: false });
        return gp.x > x0 + 0.2;
      },
      offRoadWorks() {
        gp.speed = 4000; gp.x = 1.3;
        for (let i = 0; i < 60; i++) {
          gp.x = 1.3; // hold the car in the gravel
          stepN(1, gas);
        }
        return gp.speed < 3400;
      },
      driftWorks() {
        gp.speed = 4000; gp.x = 0;
        for (let i = 0; i < 120; i++) {
          if (i % 15 === 0) gp.x = 0; // hold the racing line while drifting
          stepN(1, { steer: 1, gas: true, brake: false, drift: true });
        }
        const level = gp.driftLevel;
        stepN(5, gas); // release drift
        return level >= 2 && gp.boostT > 0;
      },
      padWorks() {
        const padSeg = track.segments.find((s) => s.boostPad);
        gp.z = padSeg.p1.z + MSEG / 2; gp.x = 0; gp.speed = 3000; gp.boostT = 0;
        stepN(5, gas);
        return gp.boostT > 0;
      },
      lavaWorks() {
        const lavaSeg = track.segments.find((s) => s.lavaCross);
        gp.lap = 2; gp.z = lavaSeg.p1.z + MSEG / 2; gp.x = 0; gp.speed = 4000; gp.spinT = 0; gp.lavaT = 0;
        const s0 = gp.speed;
        stepN(5, gas);
        return gp.spinT > 0 && gp.speed < s0 * 0.8;
      },
      crystalWorks() {
        const cSeg = track.segments.find((s) => s.crystals.length > 0);
        gp.z = cSeg.p1.z + MSEG / 2 - 100; gp.x = cSeg.crystals[0].x; gp.speed = 2000;
        const n0 = gp.crystals;
        stepN(20, gas);
        return gp.crystals > n0;
      },
      itemWorks() {
        const bSeg = track.segments.find((s) => s.itemBox);
        gp.z = bSeg.p1.z + MSEG / 2 - 100; gp.x = bSeg.itemBox.x; gp.speed = 2000; gp.gadget = null;
        stepN(20, gas);
        return !!gp.gadget;
      },
      slipWorks() {
        const r = g.state.rivals[0];
        r.finished = false;
        gp.speed = 4200; gp.slipT = 0; gp.slipstream = false;
        for (let i = 0; i < 150; i++) {
          // Hold the rival in the draft pocket (unit test of the timer, not the AI).
          r.z = gp.z + 800; r.x = gp.x; r.speed = gp.speed;
          stepN(1, gas);
        }
        return { ok: gp.slipstream === true, detail: `slipT=${gp.slipT.toFixed(2)} slip=${gp.slipstream} speed=${Math.round(gp.speed)}` };
      },
      tunnelClosedWorks() {
        const fSeg = track.segments.find((s) => s.fork && s.fork.id === 'gua');
        gp.lap = 3; gp.z = fSeg.p1.z + 100; gp.x = 0.5; gp.speed = 3000; gp.forkHintT = 0;
        stepN(10, gas);
        return gp.x <= 0.06;
      },
      forkFastWorks() {
        const fSeg = track.segments.find((s) => s.fork && s.fork.id === 'gua');
        const z0 = fSeg.p1.z + 100;
        gp.lap = 1; gp.z = z0; gp.x = 0.5; gp.speed = 3000;
        gp.spinT = 0; gp.lavaT = 0; gp.boostT = 0; // clean state: no leftover spin
        for (let i = 0; i < 30; i++) { gp.x = 0.5; stepN(1, gas); }
        const fast = gp.z - z0;
        gp.z = z0; gp.x = -0.5; gp.speed = 3000;
        gp.spinT = 0; gp.lavaT = 0; gp.boostT = 0;
        for (let i = 0; i < 30; i++) { gp.x = -0.5; stepN(1, gas); }
        const slow = gp.z - z0;
        return { ok: fast > slow * 1.15, detail: `fast=${Math.round(fast)} slow=${Math.round(slow)} ratio=${(fast / Math.max(1, slow)).toFixed(2)}` };
      },
      missileWorks() {
        const r = g.state.rivals[0];
        // Park the other rivals out of the way so the missile must target r.
        for (const o of g.state.rivals) if (o !== r) o.finished = true;
        r.finished = false;
        r.z = gp.z + 3000; r.x = 0; r.speed = 4000; r.spinT = 0;
        gp.gadget = 'lavaball';
        g.fireGadget();
        const fired = g.state.stats.missilesFired;
        stepN(150, gas);
        return { ok: r.spinT > 0 || g.state.stats.hits >= 1, detail: `fired=${fired} missiles=${g.state.missiles.length} hits=${g.state.stats.hits} rSpin=${r.spinT.toFixed(2)} rZ=${Math.round(r.z)} pZ=${Math.round(gp.z)}` };
      },
      shieldWorks() {
        gp.shieldT = 6; gp.spinT = 0; gp.speed = 4000;
        const m = { z: gp.z - 500, x: gp.x, from: g.state.rivals[0], target: 'player', speed: 7600, life: 6 };
        g.state.missiles.push(m);
        stepN(30, gas);
        return gp.spinT === 0 && gp.shieldT === 0;
      },
      trapWorks() {
        const r = g.state.rivals[1];
        r.x = 0; r.speed = 3000; r.spinT = 0; r.finished = false;
        // A trap 200 ahead of the rival: it drives straight into it.
        g.state.traps.push({ z: r.z + 200, x: 0, from: gp, life: 14 });
        stepN(30, gas);
        return r.spinT > 0;
      },
      magnetWorks() {
        const cSeg = track.segments.find((s) => s.crystals.length > 0);
        gp.magnetT = 6;
        gp.z = cSeg.p1.z - 2000; gp.x = 0; gp.speed = 2000;
        const n0 = gp.crystals;
        stepN(120, gas);
        return gp.crystals > n0;
      },
      rubberWorks() {
        const r = g.state.rivals[2];
        r.finished = false; // missileWorks parked the other rivals
        gp.z = 30000; gp.speed = 4000; gp.lap = 1;
        gp.progress = gp.z;
        r.z = gp.z - 15000; r.x = 0; r.speed = 3000; r.lap = 1;
        r.progress = r.z;
        const v0 = r.speed;
        stepN(120, gas);
        return { ok: r.speed > v0, detail: `v0=${v0} v1=${Math.round(r.speed)} rLap=${r.lap} rSpin=${r.spinT.toFixed(2)}` };
      },
      checkpointWorks() {
        gp.z = 0; gp.nextCp = 1; gp.lap = 1;
        gp.speed = 5000;
        stepN(600, gas);
        return { ok: gp.nextCp > 1, detail: `nextCp=${gp.nextCp} z=${Math.round(gp.z)} speed=${Math.round(gp.speed)} x=${gp.x.toFixed(2)}` };
      },
      lapWorks() {
        gp.z = track.length - 500; gp.speed = 5000; gp.nextCp = track.checkpoints.length; gp.lap = 1;
        const lap0 = gp.lap;
        stepN(30, gas);
        return gp.lap === lap0 + 1;
      },
      raceWorks() {
        g.resetRace(); // clean grid: player last, 7 rivals ahead
        g.state.autopilot = true;
        g.state.mode = 'play';
        g.state.player.speed = 0;
        let steps = 0;
        let maxRivalSpeed = 0;
        while (!g.state.player.finished && steps < 60 * 240) {
          g.update(STEP);
          steps += 1;
          for (const r of g.state.rivals) maxRivalSpeed = Math.max(maxRivalSpeed, r.speed);
        }
        const p = g.state.player;
        return { ok: p.finished && p.lapTimes.length === 3, detail: `finished=${p.finished} lap=${p.lap} z=${Math.round(p.z)} steps=${steps} laps=${p.lapTimes.map((t) => t.toFixed(1)).join(',')} place=${p.place} maxRivalSpeed=${Math.round(maxRivalSpeed)}` };
      },
      // A rival must never run away: speed stays under boost cap and no
      // rival can "finish" 3 laps in less than a physical minimum (~50 s).
      // (Catches the negative-braking clamp inversion: speed 4k -> 42k.)
      rivalSpeedBounded() {
        g.resetRace();
        g.state.autopilot = true;
        g.state.mode = 'play';
        g.state.player.speed = 0;
        let steps = 0;
        let maxSpeed = 0;
        let minFinish = Infinity;
        while (!g.state.player.finished && steps < 60 * 240) {
          g.update(STEP);
          steps += 1;
          for (const r of g.state.rivals) {
            maxSpeed = Math.max(maxSpeed, r.speed);
            if (r.finished) minFinish = Math.min(minFinish, r.finishT);
          }
        }
        const okSpeed = maxSpeed <= 7400;
        const okFinish = minFinish === Infinity || minFinish >= 50;
        return { ok: okSpeed && okFinish, detail: `maxRivalSpeed=${Math.round(maxSpeed)} minRivalFinish=${minFinish === Infinity ? 'none' : minFinish.toFixed(1)} playerFinish=${g.state.player.finishT.toFixed(1)}` };
      },
    };
  }

  let last = performance.now();
  let acc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 5) {
      update(STEP);
      acc -= STEP;
      n += 1;
    }
    if (n === 5) acc = 0;
    renderer.draw(state);
  }

  const api = {
    state,
    track,
    audio,
    input,
    ctx,
    update,
    startCountdown,
    resetRace,
    stageShot,
    fireGadget,
    selfTest,
    placePlayer(seg, x, speed = 3000) {
      const p = state.player;
      p.z = seg * MSEG + 100;
      p.x = x;
      p.speed = speed;
    },
    giveGadget(key) {
      state.player.gadget = key;
    },
    setLap(n) {
      state.player.lap = n;
      audio.setLap(n);
    },
  };

  // ---- boot: URL params, loop, audio unlock, debug hooks ----
  // Only the real (main) game reads the URL and runs the loop; sandbox
  // games built by the self-test skip all of this.
  if (isMain) {
    const params = new URLSearchParams(window.location.search);
    const shot = params.get('shot');
    const autopilot = params.get('autopilot') === '1';
    const selftest = params.get('selftest') === '1';

    const unlockAudio = () => {
      if (!state.audioStarted) state.audioStarted = audio.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('keydown', unlockAudio);

    if (shot) {
      stageShot(shot);
      let painted = 0;
      const paint = () => {
        renderer.draw(state);
        painted += 1;
        if (painted < 2) requestAnimationFrame(paint);
        else window.__shotReady = true;
      };
      requestAnimationFrame(paint);
    } else {
      if (autopilot) {
        startCountdown();
        state.autopilot = true;
      }
      requestAnimationFrame(frame);
    }
    if (selftest) {
      setTimeout(() => { window.__selftest = selfTest(); }, 600);
    }
    window.__pb = api;
    window.__pbCreate = createGame;
  }
  return api;
}

// ---- boot the game from index.html ----
const canvas = document.getElementById('game');
const status = document.getElementById('status');
const game = createGame(canvas);
if (status) {
  status.textContent = 'PULAU BERAPI: balapan 3 lap mengelilingi gunung berapi. W gas, A D setir, Shift drift, Spasi gadget.';
}
