// PULAU BERAPI — entrypoint for the make.fun "Make the best racing game" bounty.
//
// Dara races her car LAVA-1 around an active volcano: 3 laps over a 627-segment
// pseudo-3D track through 8 sectors (black-sand beach, palm forest, lava river,
// crater, lava cave, ash slope, basalt bridge, village), against 7 AI rivals
// (MAGMA, BATU, ABU, LAHAR, ASAP, KRISTAL, API), with drift boost, 5 gadgets,
// slipstream, lava hazards and two alternate routes (the lava tunnel is 1.32x
// faster but closes on lap 3 when the mountain erupts).
//
// Play it locally with `node serve.ts`, then open http://localhost:8080.
// Build the judge's dossier locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

// What this entry is, printed on every run so a local build shows what is
// being handed to the judge.
function printEntrySummary(): void {
  const lines = [
    'PULAU BERAPI — Dara in LAVA-1 vs 7 rivals (MAGMA, BATU, ABU, LAHAR, ASAP, KRISTAL, API)',
    'Track: 627 segments, 8 sectors, 3 laps around an erupting volcano',
    'Drift boost, 5 gadgets, slipstream, lava hazards, 2 alternate routes',
  ];
  for (const line of lines) console.log(line);
}

const here = fileURLToPath(new URL('.', import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Stage the playable game and its screenshots beside the dossier.
mkdirSync(outDir, { recursive: true });
cpSync(join(here, 'game'), join(outDir, 'game'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });
const shotsDir = join(here, 'screenshots');
if (existsSync(shotsDir)) {
  cpSync(shotsDir, join(outDir, 'screenshots'), { recursive: true });
}

printEntrySummary();

// The scorer's caps: the dossier built here must fit the limits the judge
// applies (at most 4 screenshots of 256 KiB each, at most 993 game files /
// 48 MiB in total, game paths under 1000 bytes, dossier text under 160 KiB).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  const dossier = buildDossier(outDir, caps);
  writeFileSync(join(outDir, 'dossier.json'), dossier);
  console.log(`dossier.json written (${dossier.length} bytes)`);
} catch (err) {
  if (err instanceof DossierError) {
    // The dossier was refused: say why on stderr and fail the run. A local
    // run is where this is read before submitting, since the grader keeps a
    // run's output from you.
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
