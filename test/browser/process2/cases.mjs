// Which files go on which photo. `node test/browser/process2/cases.mjs path/to/pandorabox`
// has the command draw them again, into the pictures beside this file.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [photo, ...files] of [...CASES, ...FILES]) {
    execFileSync(process.argv[2], ['apply', at(`${photo}.png`), ...files.map(fileOf), '-o', at(`${[photo, ...files].join('-')}.png`)], { stdio: 'inherit' });
  }
}
