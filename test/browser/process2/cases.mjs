// Which files go on which photo. `node test/browser/process2/cases.mjs path/to/pandorabox`
// has the command draw them again, into the pictures beside this file.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const at = (name) => fileURLToPath(new URL(name, import.meta.url));
export const text = (name) => readFileSync(at(`${name}.yaml`), 'utf8');
export const CASES = [
  ['phone', 'nothing'], ['picture', 'light'], ['phone', 'light'], ['picture', 'dark'], ['phone', 'white'], ['picture', 'detail'], ['phone', 'soft'],
  ['picture', 'noise'], ['picture', 'sharp'], ['phone', 'colour'], ['picture', 'toning'], ['phone', 'grain'], ['phone', 'light', 'cold', 'spot'],
];
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [photo, ...files] of CASES) {
    execFileSync(process.argv[2], ['apply', at(`${photo}.png`), ...files.map((f) => at(`${f}.yaml`)), '-o', at(`${[photo, ...files].join('-')}.png`)], { stdio: 'inherit' });
  }
}
