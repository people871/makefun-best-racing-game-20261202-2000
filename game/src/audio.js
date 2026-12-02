// PULAU BERAPI — all sound is synthesized with Web Audio: no audio files.
// Engine drone, gamelan-electronic race music (tempo rises per lap), and SFX.
import { LAP_THEMES } from './config.js';

export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let musicGain = null;
  let noiseBuf = null;
  let started = false;
  let musicOn = false;
  let musicSteps = 0;
  let engineSteps = 0;
  let stepTimer = null;
  let step = 0;
  let bpm = LAP_THEMES[0].bpm;

  // Slendro-ish pentatonic ladder over A2: gamelan flavour, electronic voice.
  const SCALE = [110, 130.81, 146.83, 164.81, 196, 220, 261.63, 293.66, 329.63, 392];
  // 16-step melody (0 = rest). One bar loops; the lead line shifts per lap.
  const MELODY = [0, 4, 0, 7, 5, 0, 4, 2, 0, 4, 7, 9, 7, 5, 4, 0,
                  0, 4, 0, 7, 8, 7, 5, 4, 2, 4, 5, 0, 7, 0, 5, 0];
  const BASS = [0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 5, 0, 0, 0, 3, 0];

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      // Engine: two detuned saws through a lowpass, pitch follows speed.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 60;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'square';
      engineOsc2.frequency.value = 90;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(lp);
      engineOsc2.connect(lp);
      lp.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();
      musicGain = ctx.createGain();
      musicGain.gain.value = 0.34;
      musicGain.connect(master);
      return true;
    } catch {
      return false;
    }
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
  }

  function blip(freq, dur, type, vol, when = 0, slideTo = 0) {
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, vol, filterFreq, when = 0, type = 'bandpass') {
    if (!ctx) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = filterFreq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  function musicStep() {
    if (!ctx || !musicOn) return;
    const stepDur = 60 / bpm / 4; // 16th notes
    const s = step % 32;
    const bar = Math.floor(step / 32);
    // Kick on the beat, hats off-beat, gong every 2 bars.
    if (s % 4 === 0) blip(120, 0.14, 'sine', 0.5, 0, 45);
    if (s % 4 === 2) noise(0.05, 0.12, 6000, 0, 'highpass');
    if (s === 0 && bar % 2 === 0) blip(55, 1.4, 'sine', 0.4, 0, 40);
    const note = MELODY[s];
    if (note) {
      const f = SCALE[note % SCALE.length] * (note >= SCALE.length ? 2 : 1);
      blip(f, 0.22, 'triangle', 0.22);
      blip(f * 2, 0.1, 'sine', 0.1);
    }
    const bass = BASS[s % 16];
    if (bass) blip(SCALE[bass] / 2, 0.3, 'sine', 0.3);
    musicSteps += 1;
    step += 1;
    stepTimer = setTimeout(musicStep, stepDur * 1000);
  }

  return {
    get started() { return started; },
    get musicOn() { return musicOn; },
    get ctxState() { return ctx ? ctx.state : 'none'; },
    get stats() {
      return { shots: 0, musicSteps, engine: engineSteps, ctxState: ctx ? ctx.state : 'none' };
    },
    /** Call from the first user gesture: unlocks audio, starts the music. */
    unlock() {
      if (!ensure()) return false;
      resume();
      started = true;
      if (!musicOn) {
        musicOn = true;
        step = 0;
        if (stepTimer) clearTimeout(stepTimer);
        musicStep();
      }
      return true;
    },
    setLap(lap) {
      bpm = LAP_THEMES[Math.min(lap, 3) - 1].bpm;
    },
    /** Engine pitch follows speed 0..1; boost adds a whine. */
    engine(speedPct, boost) {
      if (!ctx || !engineOsc) return;
      engineSteps += 1;
      const f = 55 + speedPct * 165 + (boost ? 45 : 0);
      engineOsc.frequency.setTargetAtTime(f, ctx.currentTime, 0.06);
      engineOsc2.frequency.setTargetAtTime(f * 1.5 + 3, ctx.currentTime, 0.06);
      engineGain.gain.setTargetAtTime(0.045 + speedPct * 0.05, ctx.currentTime, 0.1);
    },
    engineOff() {
      if (engineGain) engineGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    },
    sfx(name) {
      if (!ctx) return;
      switch (name) {
        case 'count': blip(660, 0.12, 'square', 0.25); break;
        case 'go': blip(880, 0.35, 'square', 0.3); blip(1320, 0.3, 'square', 0.2, 0.05); break;
        case 'drift': noise(0.5, 0.16, 2600, 0, 'highpass'); break;
        case 'boost': noise(0.7, 0.3, 900, 0); blip(220, 0.5, 'sawtooth', 0.14, 0, 880); break;
        case 'crystal': blip(1240, 0.12, 'sine', 0.25); blip(1860, 0.16, 'sine', 0.18, 0.06); break;
        case 'item': blip(520, 0.1, 'triangle', 0.25); blip(780, 0.14, 'triangle', 0.25, 0.08); break;
        case 'lava': noise(0.5, 0.35, 500, 0); blip(180, 0.4, 'sawtooth', 0.2, 0, 60); break;
        case 'hit': blip(140, 0.3, 'square', 0.3, 0, 50); noise(0.3, 0.3, 700, 0); break;
        case 'thud': blip(90, 0.25, 'sine', 0.4, 0, 40); break;
        case 'shield': blip(980, 0.2, 'triangle', 0.25); blip(1470, 0.25, 'triangle', 0.2, 0.07); break;
        case 'slip': noise(0.6, 0.18, 1400, 0); break;
        case 'jump': blip(300, 0.3, 'sine', 0.2, 0, 700); break;
        case 'finish': [523, 659, 784, 1047].forEach((f, i) => blip(f, 0.3, 'triangle', 0.28, i * 0.13)); break;
        case 'lap': blip(784, 0.18, 'triangle', 0.28); blip(1047, 0.25, 'triangle', 0.25, 0.1); break;
        case 'vent': noise(0.7, 0.25, 3200, 0, 'highpass'); break;
        default: break;
      }
    },
    toggleMusic() {
      if (!ctx) return musicOn;
      musicOn = !musicOn;
      if (musicOn) musicStep();
      else if (stepTimer) clearTimeout(stepTimer);
      return musicOn;
    },
  };
}
