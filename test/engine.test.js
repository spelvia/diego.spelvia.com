// The way to the engine, src/engine/index.js: files from when the app was called Pandora are
// not read, and whoever has one learns which word to change, wherever such a file is used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, applyJob, compile, readManifest, readPipeline } from '../src/engine/index.js';
import { runCode } from '../src/lib/code.js';
import { openManifest } from '../src/lib/manifest.js';
import { file } from './aureliano.js';

const before = (text) => text.replace('aureliano/v1', 'pandora/v1');
const SAYS = /^This file is from Pandora, which is now Diego Studio\. Change "pandora\/v1" to "aureliano\/v1" at the top of the file\. The rest can stay as it is\.$/;
const look = file('look:\n  contrast: 5\n', 'look'), on = file('extends: base.yaml\n', 'on'), pipe = file('jobs:\n  a: { use: [base.yaml] }\noutputs:\n  w: { from: a }\n', 'pipe', 'Pipeline');
const load = (p) => (p === 'base.yaml' ? before(look) : null);
const said = (errors, name) => { assert.equal(errors.length, 1); assert.match(errors[0].message, SAYS); assert.equal(errors[0].file, name); assert.ok(errors[0].line >= 1); };

test('a file from Pandora says which word to change', () => {
  said(compile(before(look), { file: 'a.yaml' }).errors, 'a.yaml');
  said(compile(`# mine\n\n${before(look)}`).errors, 'preset.yaml');
  for (const kind of ['Mask', 'Geometry']) said(compile(before(file('', 'x', kind))).errors, 'preset.yaml');
  said(readPipeline(before(pipe), { file: 'p.yaml' }).errors, 'p.yaml');
  said(readManifest(before(file('process: 2\n', 'x', 'Edit')), { file: 'm.yaml' }).errors, 'm.yaml');
  assert.throws(() => openManifest(before(file('process: 2\n', 'x', 'Edit')), 'm.yaml'), /^Error: m\.yaml, line 1: This file is from Pandora/);
  // On a photo, in Problems.
  const r = apply([{ file: 'a.yaml', text: before(look) }], { photo: {} });
  assert.equal(r.look, null); said(r.errors, 'a.yaml'); said(r.files[0].errors, 'a.yaml');
  said(runCode([{ file: 'a.yaml', text: before(look) }], {}, {}).errors, 'a.yaml');
});

test('also when another file is built on it', () => {
  said(compile(on, { load }).errors, 'base.yaml');
  said(runCode([{ file: 'on.yaml', text: on }], {}, { 'base.yaml': before(look) }).errors, 'base.yaml');
  said(readPipeline(pipe, { file: 'p.yaml', load }).errors, 'base.yaml');
  said(applyJob(pipe, 'a', { load, photo: { width: 10, height: 10 } }).errors, 'base.yaml');
});

test('and after that change it works; other mistakes keep their own words', () => {
  const { preset, errors } = compile(before(look).replace('pandora/v1', 'aureliano/v1'));
  assert.deepEqual(errors, []); assert.equal(preset.render({}).look.contrast, 5);
  assert.match(compile(look.replace('aureliano/v1', 'other/v1')).errors[0].message, /^Start the file with "apiVersion: aureliano\/v1"\.$/);
  assert.match(compile('# pandora/v1\nkind: Preset\n').errors[0].message, /^Start the file/);
  assert.match(compile(look.replace('contrast', 'contrst')).errors[0].message, /contrst/);
});
