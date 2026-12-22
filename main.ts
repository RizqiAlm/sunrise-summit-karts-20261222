// Sunrise Summit Karts — hand-in program (Node 22, standard library only).
//
// The game is the static site in game/ beside this file: game/index.html
// plus plain ES modules under game/src/, no build step, no library and no
// network request, so any static server (or a plain file open in desktop
// Chrome) plays it offline. This program copies game/ and screenshots/ to
// /output and writes /output/dossier.json with the vendored make.fun
// library — the summary, screenshots and source outline the judge reads.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Serve the game locally with any static server rooted at game/, e.g.
//   npx serve game        (or: python3 -m http.server -d game)

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps: dossier text is shaped by text_max_bytes, and the
// rest refuse an entry the scorer would refuse anyway (more than four
// screenshots or one over 256 KiB; an oversized game/ tree), so a local run
// tells us before we submit rather than after.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(outputDir, { recursive: true });
cpSync(join(here, 'game'), join(outputDir, 'game'), { recursive: true });
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
}

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`Sunrise Summit Karts: dossier.json written (${dossier.length} bytes) to ${outputDir}`);
} catch (error) {
  if (!(error instanceof DossierError)) throw error;
  console.error(`Sunrise Summit Karts: no dossier.json written: ${error.message}`);
  console.error('Check screenshots/ (3-4 JPEG/PNG, each at most 256 KiB) and game/ (plain static files).');
  process.exitCode = 1;
}
