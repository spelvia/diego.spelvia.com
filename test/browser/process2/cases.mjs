// Which files go on which photo. `node test/browser/process2/cases.mjs path/to/pandorabox`
// has the command draw them again, into the pictures beside this file.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeDng } from '../../fixtures.mjs';

export const at = (name) => fileURLToPath(new URL(name, import.meta.url));
/** A file beside this one, or a film look of Pandorabox. */
const fileOf = (name) => [`${name}.yaml`, `../../../node_modules/pandorabox/examples/film/${name}.yaml`].map(at).find(existsSync);
export const text = (name) => readFileSync(fileOf(name), 'utf8');
export const CASES = [
  ['phone', 'nothing'], ['picture', 'light'], ['phone', 'light'], ['picture', 'dark'], ['phone', 'white'], ['picture', 'detail'], ['phone', 'soft'],
  ['picture', 'noise'], ['picture', 'sharp'], ['phone', 'colour'], ['picture', 'toning'], ['phone', 'grain'], ['phone', 'light', 'cold', 'spot'],
  ['picture', 'lamp'], ['phone', 'lamp'], ['picture', 'shade'], ['phone', 'shade', 'lamplight'],
  ['phone', 'gentle'], ['picture', 'sunny'], ['phone', 'rich'], ['picture', 'overcast'], ['phone', 'neon'], ['picture', 'old-print'], ['phone', 'grey'], ['picture', 'grit'],
];
/** The same with a geometry: whole files, as they are exported. */
export const FILES = [
  ['picture', 'level'], ['picture', 'level', 'sharp', 'noise'], ['phone', 'bent', 'spot'], ['picture', 'cut', 'sharp'], ['phone', 'little'], ['picture', 'all', 'sharp', 'light'],
];
/** together.yaml, a pipeline with a bit of everything, and the files it uses. */
export const TOGETHER = Object.fromEntries(['together', 'lamp', 'lamplight', 'spot', 'neon', 'grit'].map((n) => [`${n}.yaml`, text(n)]));
/** The photos it goes on: one from a phone, and a made-up RAW one. */
export const PHOTOS = { 'phone.png': () => readFileSync(at('phone.png')), 'raw.dng': () => makeDng(240, 160, (x, y) => [0.05 + 0.6 * x / 240, 0.04 + 0.5 * y / 160, 0.3 - 0.2 * x / 240]) };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [photo, ...files] of [...CASES, ...FILES]) {
    execFileSync(process.argv[2], ['apply', at(`${photo}.png`), ...files.map(fileOf), '-o', at(`${[photo, ...files].join('-')}.png`)], { stdio: 'inherit' });
  }
  const dir = mkdtempSync(join(tmpdir(), 'pandora-'));
  for (const [f, t] of Object.entries(TOGETHER)) writeFileSync(join(dir, f), t);
  for (const [f, make] of Object.entries(PHOTOS)) {
    writeFileSync(join(dir, f), make());
    execFileSync(process.argv[2], ['run', join(dir, 'together.yaml'), join(dir, f), '-o', dir], { stdio: 'inherit' });
    for (const o of ['end', 'lamp']) copyFileSync(join(dir, `${f.split('.')[0]}-${o}.png`), at(`${f.split('.')[0]}-together-${o}.png`));
  }
  rmSync(dir, { recursive: true });
}
