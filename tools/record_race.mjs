// PULAU BERAPI — video + screenshot recorder.
// Autopilot bawaan game (state.autopilot) balapan 3 lap penuh.
// Frame via canvas.toDataURL (~15 ms), ffmpeg ke mp4 @15 fps.
// Screenshot: 2 momen live dari balapan video + 2 frame staged (?shot=).
// Output: repo/video-pulau-berapi.mp4, repo/screenshots/{1..4}-*.jpg
// Run: node tools/record_race.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '/home/hatch/workspace/makefun/threejs-fps-02/capture/node_modules/playwright-core/index.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const entryDir = join(here, '..', '..'); // tools/ ada di repo/tools/
const repoDir = join(entryDir, 'repo');
const previewUrl = 'file://' + join(entryDir, 'pulau-berapi-preview.html');
const exe = '/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FRAME_MS = 67; // ~15 fps
const N = 627;
const SEG = 200;

async function main() {
  const browser = await chromium.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  mkdirSync(join(repoDir, 'screenshots'), { recursive: true });
  mkdirSync(join(entryDir, 'work'), { recursive: true });

  // ---- VIDEO: balapan 3 lap penuh, autopilot ----
  await page.goto(previewUrl + '?autopilot=1');
  await page.waitForFunction(() => window.__pb !== undefined, null, { timeout: 15000 });
  await sleep(500);
  await page.keyboard.press('Enter'); // unlock audio (tidak masuk ke mp4)
  const ff = spawn('ffmpeg', ['-y', '-framerate', '15', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-i', '-', '-vf', 'format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', join(repoDir, 'video-pulau-berapi.mp4')], { stdio: ['pipe', 'ignore', 'ignore'] });
  let frames = 0;
  const grab = async () => {
    const data = await page.evaluate(() => document.getElementById('game').toDataURL('image/jpeg', 0.82));
    ff.stdin.write(Buffer.from(data.split(',')[1], 'base64'));
    frames++;
  };
  const shot = async (file, dir = join(repoDir, 'screenshots')) => {
    await page.screenshot({ path: join(dir, file), quality: 82, type: 'jpeg' });
    console.log('shot:', file);
  };
  const state = async () => page.evaluate(() => {
    const s = window.__pb.state;
    const p = s.player;
    return {
      mode: s.mode, lap: p.lap, place: p.place, speed: Math.round(p.speed),
      seg: Math.floor(p.z / 200) % 627, sector: s.sector, raceT: +s.raceT.toFixed(1),
      boostT: +p.boostT.toFixed(2), driftT: +p.driftT.toFixed(2), x: +p.x.toFixed(2),
      gadget: p.gadget, crystals: p.crystals,
    };
  });

  let st = await state();
  console.log('START:', JSON.stringify(st));
  let tookRace = false;
  let tookDrift = false;
  let tookFork = false;
  let lastLap = 1;
  const t0 = Date.now();
  while (Date.now() - t0 < 180000) {
    await grab();
    await sleep(FRAME_MS);
    if (frames % 15 === 0) {
      st = await state();
      if (st.lap !== lastLap) { console.log(`LAP ${st.lap}:`, JSON.stringify(st)); lastLap = st.lap; }
      // Shot 1: lap 1, rombongan masih rapat (raceT 7-12 dtk).
      if (!tookRace && st.mode === 'play' && st.lap === 1 && st.raceT > 7 && st.raceT < 12) {
        await shot('1-race.jpg'); tookRace = true;
      }
      // Shot 2: drift boost aktif di lap 1/2.
      if (!tookDrift && st.mode === 'play' && st.boostT > 0.4 && st.raceT > 15) {
        await shot('2-drift.jpg'); tookDrift = true;
      }
      // Shot 3: jalur alternatif pantai (seg 18-72).
      if (!tookFork && st.mode === 'play' && st.seg >= 18 && st.seg <= 72) {
        await shot('3-fork.jpg'); tookFork = true;
      }
      if (st.mode === 'results') break;
    }
  }
  st = await state();
  console.log('FINISH:', JSON.stringify(st));
  // Tahan layar hasil ~3 dtk.
  for (let i = 0; i < 45; i++) { await grab(); await sleep(FRAME_MS); }
  if (!tookRace || !tookDrift) console.log('WARN live shots missed:', { tookRace, tookDrift, tookFork });
  // Shot 4: layar hasil ASLI balapan video ini.
  await shot('4-finish.jpg');
  const results = await page.evaluate(() => window.__pb.state.results);
  console.log('RESULTS:', JSON.stringify(results));
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log('video frames:', frames, 'errors:', errors.length, errors.join(' | ') || 'none');
  await browser.close();

  // ---- STAGED SHOTS (?shot= — frame beku, deterministik) ----
  const browser2 = await chromium.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'],
  });
  const pg = await browser2.newPage({ viewport: { width: 1280, height: 720 } });
  const errs2 = [];
  pg.on('pageerror', (e) => errs2.push(String(e)));
  // Staged lap-2 lava action (dipakai kalau shot live kurang bagus).
  await pg.goto(previewUrl + '?shot=play');
  await pg.waitForFunction(() => window.__shotReady === true, null, { timeout: 15000 });
  await pg.screenshot({ path: join(entryDir, 'work', 'staged-play.jpg'), quality: 82, type: 'jpeg' });
  console.log('staged-play.jpg');
  // Staged results JUARA 1.
  await pg.goto(previewUrl + '?shot=end');
  await pg.waitForFunction(() => window.__shotReady === true, null, { timeout: 15000 });
  await pg.screenshot({ path: join(entryDir, 'work', 'staged-end.jpg'), quality: 82, type: 'jpeg' });
  console.log('staged-end.jpg');
  // Staged title.
  await pg.goto(previewUrl + '?shot=start');
  await pg.waitForFunction(() => window.__shotReady === true, null, { timeout: 15000 });
  await pg.screenshot({ path: join(entryDir, 'work', 'staged-title.jpg'), quality: 82, type: 'jpeg' });
  console.log('staged-title.jpg');
  await browser2.close();
  console.log('done. staged errors:', errs2.length, errs2.join(' | ') || 'none');
}
main().catch((e) => { console.error(e); process.exit(2); });
