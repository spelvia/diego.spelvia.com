// Runs every browser suite on the built site, several at once, each with its
// own server and browser. JOBS=n sets how many (default: all).
//   npm run test:app            build, then run all
//   npm run test:app -- files   build, then run one: flows-1, flows-2, files, controls, masks, maskfiles, heal, library, sorting, batch, lens, tiff, ide, workbench, starter, vim, grain
import { spawn } from 'node:child_process';

const SUITES = {
  'flows-1': ['app.mjs', { PART: 1, PORT: 8831 }],
  'flows-2': ['app.mjs', { PART: 2, PORT: 8841 }],
  files: ['files.mjs', { PORT: 8851 }],
  controls: ['controls.mjs', { PORT: 8861 }],
  masks: ['masks.mjs', { PORT: 8871 }],
  maskfiles: ['maskfiles.mjs', { PORT: 8921 }],
  heal: ['heal.mjs', { PORT: 8881 }],
  library: ['library.mjs', { PORT: 8891 }],
  sorting: ['sorting.mjs', { PORT: 8901 }],
  batch: ['batch.mjs', { PORT: 8911 }],
  lens: ['lens.mjs', { PORT: 8941 }],
  tiff: ['tiff.mjs', { PORT: 8951 }],
  ide: ['ide.mjs', { PORT: 8961 }],
  workbench: ['workbench.mjs', { PORT: 8971 }],
  starter: ['starter.mjs', { PORT: 8981 }],
  vim: ['vim.mjs', { PORT: 8991 }],
  grain: ['grain.mjs', {}],
};
const names = process.argv.slice(2);
const unknown = names.filter((n) => !Object.hasOwn(SUITES, n));
if (unknown.length) { console.error(`No suite called ${unknown}. Have: ${Object.keys(SUITES).join(', ')}`); process.exit(2); }
const queue = names.length ? names : Object.keys(SUITES), failed = [];

const run = (name) => new Promise((resolve) => {
  const [script, env] = SUITES[name], t = Date.now();
  const p = spawn(process.execPath, [new URL(script, import.meta.url).pathname], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => {
    if (code) failed.push(name);
    console.log(`\n== ${name}: ${code ? 'FAILED' : 'passed'} in ${Math.round((Date.now() - t) / 1000)}s\n${out.trim()}`);
    resolve();
  });
});
const worker = async () => { while (queue.length) await run(queue.shift()); };
await Promise.all(Array.from({ length: +(process.env.JOBS ?? 0) || queue.length }, worker));
console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : '\nAll browser suites passed');
process.exitCode = failed.length ? 1 : 0;
