// The manual in docs/ says what the app does.
import { isPipeline } from '../src/lib/code.js';
import { readPipe } from '../src/lib/pipeline.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { starterFiles } from '../src/lib/starter.js';
import { compile } from '../src/engine/index.js';
import { ADJUSTMENTS } from '../src/lib/renderer.js';
import { BUILT_IN, MAX_PRESETS } from '../src/lib/presets.js';
import { MASK_SLIDERS, MORE_MASKS } from '../src/lib/masks.js';
import { MAX_SPOTS } from '../src/lib/heal.js';
import { FORMATS } from '../src/lib/exporter.js';
import { LENS } from '../src/lib/geometry.js';
import { RAW_EXTENSIONS } from '../src/lib/image.js';
import { THEMES } from '../src/lib/settings.js';

const root = new URL('../', import.meta.url).pathname, read = (p) => readFileSync(join(root, p), 'utf8'), page = (p) => read(`docs/content/${p}.${existsSync(join(root, `docs/content/${p}.mdx`)) ? 'mdx' : 'md'}`);
const pages = readdirSync(join(root, 'docs/content'), { recursive: true }).filter((f) => /\.mdx?$/.test(f)).map((f) => f.replace(/\.mdx?$/, ''));
const rows = (text) => [...text.matchAll(/^\| ([^|]+?) \|/gm)].map((m) => m[1]);

test('every slider, lens fix and format is in the manual', () => {
  const light = rows(page('edit/light-and-colour'));
  for (const g of ADJUSTMENTS.filter((g) => !['Mixer', 'Grading'].includes(g.group))) for (const [, label] of g.items) assert.ok(light.includes(label), label);
  for (const [, label] of LENS) assert.ok(rows(page('edit/crop-and-lens')).includes(label), label);
  for (const f of Object.values(FORMATS)) assert.ok(rows(page('export')).includes(f.label), f.label);
  for (const [, label] of MASK_SLIDERS) assert.ok(page('edit/masks').includes(label), label);
});

test('presets, RAW formats and limits', () => {
  for (const [group, list] of BUILT_IN) assert.ok(page('edit/presets').includes(`| ${group} | ${list.map((p) => p.name).join(', ')} |`), group);
  assert.ok(page('start').includes(RAW_EXTENSIONS.join(', ')));
  assert.ok(page('edit/masks').includes(`have ${MORE_MASKS} masks`) && page('edit/heal').includes(`have ${MAX_SPOTS} spots`) && page('edit/presets').includes(`room for ${MAX_PRESETS}`));
});

test('every theme', () => { for (const [, label] of THEMES) assert.ok(rows(page('settings')).includes(label), label); });

test('every shortcut the app lists', () => {
  const src = read('src/lib/Shortcuts.svelte'), list = [...src.slice(src.indexOf('KEYS = ['), src.indexOf('];\n</script>')).matchAll(/\['((?:[^'\\]|\\.)*)', '((?:[^'\\]|\\.)*)'\]/g)];
  assert.ok(list.length > 40);
  for (const [, key, what] of list) assert.ok(page('shortcuts').includes(`| ${key.replace('\\\\', '\\')} | ${what} |`), `${key}: ${what}`);
});

test('the file reference is the one of the engine in use; every complete example works', () => {
  assert.equal(page('ide/reference'), read('node_modules/pandorabox/docs/reference.md'), 'run "npm run reference" in docs/');
  let n = 0;
  const starter = starterFiles().files, load = (p) => { const f = join(root, 'node_modules/pandorabox/examples', p); return starter[p] ?? (existsSync(f) ? readFileSync(f, 'utf8') : null); };
  for (const p of pages.filter((p) => !p.startsWith('files/'))) for (const [, code] of page(p).matchAll(/```yaml\n(apiVersion: [\s\S]*?)```/g)) {
    if (isPipeline({ text: code })) { assert.deepEqual(readPipe(code, 'pipe.yaml', { 'film.yaml': load('film.yaml') ?? load('base/film.yaml'), 'square.yaml': load('square.yaml') }).errors, [], p); n++; continue; }
    const { preset, errors } = compile(code, { load });
    assert.deepEqual(errors, [], p);
    for (const photo of [{}, { iso: 12800, width: 6000, height: 4000, raw: true }]) assert.deepEqual(preset.render({ photo }).errors, [], p);
    n++;
  }
  assert.ok(n >= 10);
});

test('code to play with: every idea changes its file, and only one is a mistake on purpose', () => {
  let n = 0;
  for (const p of pages) for (const [, props, code] of page(p).matchAll(/<Play ([^\n]*)>\n\n```yaml\n([\s\S]*?)```\n\n<\/Play>/g)) {
    n++;
    for (const [, name, from, to] of props.matchAll(/\['([^']+)', \['([^']+)', '([^']+)'\]\]/g)) {
      assert.equal(code.split(from).length, 2, `${p}, ${name}: "${from}" is there once`);
      const { preset, errors } = compile(code.replace(from, to), {});
      assert.equal(errors.length > 0 || !preset, /mistake/.test(name), `${p}, ${name}: ${JSON.stringify(errors)}`);
    }
  }
  assert.equal(n, pages.map((p) => page(p).split('<Play').length - 1).reduce((a, b) => a + b));
  assert.ok(n >= 11);
});

test('the manual may run WebAssembly, but not text as a program', () => {
  const csp = /Content-Security-Policy: (.*)/.exec(read('docs/static/_headers'))[1].split('; ');
  assert.ok(csp.includes("script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'") && csp.includes("connect-src 'self'") && csp[0] === "default-src 'none'");
});

test('every picture exists and is described, and every page is in the menu', () => {
  const menu = read('docs/sidebars.js');
  for (const p of pages) {
    assert.ok(menu.includes(`'${p}'`), p);
    for (const [, alt, src] of page(p).matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g)) { assert.ok(alt.length > 10, `${p}: ${src}`); assert.ok(existsSync(join(root, 'docs/static', src)), src); }
  }
});
