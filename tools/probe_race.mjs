// PULAU BERAPI — probe: self-test + play check + screenshots.
// Run: node repo/tools/probe_race.mjs
import { chromium } from '/home/hatch/workspace/makefun/threejs-fps-02/capture/node_modules/playwright-core/index.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const entryDir = join(here, '..', '..');
const previewUrl = 'file://' + join(entryDir, 'pulau-berapi-preview.html');
const exe = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const browser = await chromium.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const requests = [];
  page.on('request', (r) => { if (!r.url().startsWith('file://')) requests.push(r.url()); });
  mkdirSync(join(entryDir, 'work'), { recursive: true });

  await page.goto(previewUrl + '?selftest=1');
  await page.waitForFunction(() => window.__pb !== undefined, null, { timeout: 15000 });
  await sleep(1200);

  // Self-test.
  await page.waitForFunction(() => window.__selftest !== undefined, null, { timeout: 60000 });
  const res = await page.evaluate(() => window.__selftest);
  const passed = res.filter((r) => r.pass).length;
  console.log(`SELFTEST ${passed}/${res.length}`);
  for (const r of res) if (!r.pass) console.log('  FAIL:', r.name, r.detail);
  console.log('title:', await page.title());

  // Start the race: Enter -> countdown -> autopilot drives (keyboard gas
  // is verified separately below, sampled mid-hold).
  await page.keyboard.press('Enter');
  await sleep(3600);
  // Keyboard gas: hold W 2 s, sample speed WHILE held.
  await page.keyboard.down('KeyW');
  await sleep(2000);
  const gasCheck = await page.evaluate(() => {
    const p = window.__pb.state.player;
    return { speed: Math.round(p.speed), z: Math.round(p.z) };
  });
  console.log('KEYBOARD-GAS:', JSON.stringify(gasCheck));
  await page.keyboard.up('KeyW');
  await page.evaluate(() => { window.__pb.state.autopilot = true; });
  await sleep(5000);
  const mid = await page.evaluate(() => {
    const s = window.__pb.state;
    const p = s.player;
    return {
      mode: s.mode, lap: p.lap, place: p.place, speed: Math.round(p.speed),
      x: +p.x.toFixed(2), z: Math.round(p.z), sector: s.sector,
      crystals: p.crystals, gadget: p.gadget, raceT: +s.raceT.toFixed(1),
      rivals: s.rivals.map((r) => `${r.name}:${r.place}:L${r.lap}`).join(' '),
    };
  });
  console.log('MID-RACE:', JSON.stringify(mid));
  const audio = await page.evaluate(() => {
    const a = window.__pb.audio;
    return { musicSteps: a.stats.musicSteps, ctxState: a.ctxState, engine: a.stats.engine };
  });
  console.log('AUDIO:', JSON.stringify(audio));
  await page.screenshot({ path: join(entryDir, 'work', 'race-action.jpg') });

  // Lava ball: autopilot off (so the probe's own Space press fires it).
  // Clear the gadget cooldown the autopilot may have left behind, and stage
  // a rival directly ahead in the same lane so the hit is clean.
  await page.evaluate(() => {
    const s = window.__pb.state;
    s.autopilot = false;
    s.player.gadgetCd = 0;
    const p = s.player;
    const r = s.rivals[0];
    r.z = p.z + 1800;
    r.x = p.x;
    r.speed = 4200;
    r.spinT = 0;
    r.shieldT = 0;
    r.finished = false;
    window.__pb.giveGadget('lavaball');
  });
  await sleep(300);
  await page.keyboard.press('Space');
  await sleep(2500);
  const missile = await page.evaluate(() => {
    const s = window.__pb.state;
    return { missiles: s.missiles.length, hits: s.stats.hits, fired: s.stats.missilesFired, spins: s.rivals.map((r) => `${r.name}:${r.spinT.toFixed(1)}`).join(' ') };
  });
  console.log('MISSILE:', JSON.stringify(missile));

  // Drift: place the car on a curve at speed, hold drift, release.
  await page.evaluate(() => {
    const g = window.__pb;
    const s = g.state;
    const p = s.player;
    g.placePlayer(110, 0, 4200); // HUTAN PALEM curve
    p.boostT = 0; p.drift = false; p.driftT = 0;
  });
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyA');
  await sleep(2100);
  await page.keyboard.up('ShiftLeft');
  await page.keyboard.up('KeyA');
  await sleep(400);
  const drift = await page.evaluate(() => {
    const p = window.__pb.state.player;
    return { driftLevel: p.driftLevel, boostT: +p.boostT.toFixed(2), speed: Math.round(p.speed), wheelSpin: +p.wheelSpin.toFixed(1), lean: +p.lean.toFixed(2) };
  });
  console.log('DRIFT:', JSON.stringify(drift));
  await page.keyboard.up('KeyW');
  await page.screenshot({ path: join(entryDir, 'work', 'race-drift.jpg') });

  // Finish: force the player to lap 3 near the line.
  await page.evaluate(() => {
    const g = window.__pb;
    const s = g.state;
    const p = s.player;
    p.lap = 3;
    p.nextCp = s.track.checkpoints.length;
    p.lapStartT = s.raceT - 11;
    g.placePlayer(s.track.N - 3, 0, 3000);
    p.speed = 3000;
    s.autopilot = true;
  });
  await sleep(2500);
  const fin = await page.evaluate(() => {
    const s = window.__pb.state;
    const p = s.player;
    return { mode: s.mode, place: p.place, finishT: p.finishT, results: s.results ? s.results.map((r) => `${r.place}.${r.name}`).join(' ') : null };
  });
  console.log('FINISH:', JSON.stringify(fin));
  await page.screenshot({ path: join(entryDir, 'work', 'race-finish.jpg') });

  console.log('ERRORS:', errors.length ? errors : 'none');
  console.log('EXTERNAL REQUESTS:', requests.length ? requests : 'none');
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
