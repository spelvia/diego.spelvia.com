import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LIMITS, compile } from '../src/engine/index.js';
import { blank, cleanPath, freeName, nameFor, runCode } from '../src/lib/code.js';
import { NEUTRAL_LOOK, sameLook } from '../src/lib/presets.js';
import { starterFiles, usedExamples } from '../src/lib/starter.js';
import { file as whole } from './aureliano.js';

const EXAMPLES = Object.fromEntries(['base/film.yaml', 'night-street.yaml', 'two-tone.yaml', 'masks/spotlight.yaml'].map((p) => [p, readFileSync(new URL(`../node_modules/aureliano/examples/${p}`, import.meta.url), 'utf8')]));
const on = (file, text) => ({ file, text, values: {}, known: [] });

test('starter files: the photo stays as it is, every value has a slider, and each slider works', () => {
  const { main, files } = starterFiles(), run = (values) => runCode([{ ...on(main, files[main]), values }], {}, files), r = run({});
  assert.deepEqual(r.errors, []);
  assert.ok(sameLook(r.look, NEUTRAL_LOOK));
  const { defs } = r.files[0];
  assert.ok(defs.length > 15 && defs.length <= LIMITS.values && defs.every((d) => d.label && d.default === 0));
  const all = Object.fromEntries(defs.map((d) => [d.key, 7])), { look } = run(all);
  for (const k of Object.keys(all)) assert.equal(look[k], 7, k);
  assert.equal(new Set(Object.values(files).map((t) => /name: (.*)/.exec(t)[1])).size, 3, 'three names');
  for (const [p, t] of Object.entries(files)) { assert.equal(cleanPath(p), p); assert.equal(/name: (.*)/.exec(t)[1], nameFor(p)); assert.match(t, /[^\n]\n$/); }
});

test('starter files: what is commented out works too', () => {
  const { main, files } = starterFiles(), open = Object.fromEntries(Object.entries(files).map(([p, t]) => [p, t.replace(/^(\s*)# (?=\s*(curves|rgb|mixer|blue|grading|shadows|highlights|values|contrast|vibrance):)/gm, '$1')]));
  const r = runCode([on(main, open[main])], {}, open);
  assert.deepEqual(r.errors, []);
  assert.deepEqual([r.look.contrast, r.look.vibrance, r.look.lumBlue, r.look.gradeShadowsHue], [10, 15, -10, 220]);
  assert.ok(r.look.curves);
});

test('starter files never take the place of another file', () => {
  const mine = new Set(['main.yaml', 'starter/main.yaml']), { main, files } = starterFiles((p) => mine.has(p));
  assert.equal(main, 'starter-2/main.yaml');
  assert.deepEqual(runCode([on(main, files[main])], {}, files).errors, []);
});

test('examples in use are found: extended, through folders, applied, in drafts and with mistakes', () => {
  const used = (files, more = []) => Object.keys(usedExamples(EXAMPLES, files, more)).sort();
  assert.deepEqual(used({}), []);
  assert.deepEqual(used({ 'a.yaml': whole('look:\n  contrast: 5\n') }), []);
  assert.deepEqual(used({ 'looks/a.yaml': whole('extends: ../base/film.yaml\n') }), ['base/film.yaml']);
  assert.deepEqual(used({ 'looks/a.yaml': whole('extends: base/film.yaml\n') }), [], 'that is looks/base/film.yaml');
  assert.deepEqual(used({ 'a.yaml': whole('extends: night-street.yaml\n') }), ['base/film.yaml', 'night-street.yaml'], 'and what it extends');
  assert.deepEqual(used({ 'a.yaml': `${whole('extends: "two-tone.yaml" # mine\n')}  look: [\n` }), ['two-tone.yaml'], 'also with a mistake');
  assert.deepEqual(used({}, [{ path: 'photo.yaml', text: whole('extends: base/film.yaml\n'), applied: true }]), ['base/film.yaml'], 'on a photo');
  assert.deepEqual(used({}, [{ path: 'masks/spotlight.yaml', text: 'changed', applied: true }]), ['masks/spotlight.yaml'], 'itself on a photo');
  assert.deepEqual(used({}, [{ path: 'two-tone.yaml', text: 'changed' }]), [], 'a draft is a file of its own already');
  const own = { 'base/film.yaml': whole(''), 'a.yaml': whole('extends: base/film.yaml\n') };
  assert.deepEqual(used(own), [], 'your own one stays');
});

test('names: from the whole path, so two files called base get along', () => {
  assert.deepEqual(['looks/base.yaml', 'values/base.yaml', 'base.yaml', '晴/2.yaml', '晴.yaml'].map(nameFor), ['looks-base', 'values-base', 'base', '2', 'my-look']);
  const long = nameFor(`${'folder/'.repeat(9)}evening.yaml`);
  assert.ok(long.length <= 40 && long.endsWith('folder-evening'));
  assert.ok(compile(blank(`${'folder/'.repeat(9)}evening.yaml`)).preset);
  const text = blank('looks/base.yaml');
  assert.equal(freeName('looks/base.yaml', text, [], {}), 'looks-base');
  assert.equal(freeName('looks/base.yaml', text, [on('x.yaml', text)], {}), 'looks-base-2');
  assert.equal(freeName('looks/base.yaml', blank('looks/base.yaml', 'Mask'), [on('x.yaml', text)], {}), 'looks-base', 'a mask is something else');
});

test('one name twice: fine between a file and what it extends, a clear message on one photo', () => {
  const shelf = { 'values/base.yaml': whole('values:\n  grain: 10\n', 'base'), 'looks/base.yaml': whole('extends: ../values/base.yaml\nlook:\n  grain: = values.grain\n', 'base') };
  const run = (...paths) => runCode(paths.map((p) => on(p, shelf[p])), {}, shelf);
  assert.deepEqual(run('looks/base.yaml').errors, []);
  const { errors, look } = run('values/base.yaml', 'looks/base.yaml');
  assert.equal(look, null);
  assert.deepEqual(errors, [{ message: '"base" is also the name of values/base.yaml, and a photo can have each name once. Type another name in looks/base.yaml, such as looks-base, or take one of the two files off.', file: 'looks/base.yaml', line: 4, column: 9 }]);
});
