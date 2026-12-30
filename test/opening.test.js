// Pipelines from outside: the files they need, where opened files go, and the manifest of
// a pipeline's picture as files again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyJob, readManifest } from '../src/engine/index.js';
import { cleanPath } from '../src/lib/code.js';
import { openManifest } from '../src/lib/manifest.js';
import { fillFiles, needsOf, pipelineOf, placeFiles, reproduce } from '../src/lib/opening.js';
import { chainOf, readPipe } from '../src/lib/pipeline.js';
import { file } from './pandora.js';

const film = file('process: 2\nlook:\n  contrast: 10\n', 'film'), other = film.replace('10', '20');
const night = file('extends: base/film.yaml\nlook:\n  fade: 5\n', 'night'), pipe = (use, name = 'pipe') => file(`jobs:\n  base:\n    use: [${use}]\n`, name, 'Pipeline');
const given = (o) => Object.entries(o).map(([name, text]) => ({ name, text }));
/** Whether nothing that was there changed, every path can be kept, and what the pipeline then lacks. */
const placed = (list, shelf = {}, ...more) => {
  const r = placeFiles(list, shelf, ...more);
  for (const p of Object.keys(r.add)) { assert.equal(cleanPath(p), p); assert.ok(!Object.hasOwn(shelf, p), `${p} was there`); }
  const all = { ...shelf, ...r.add };
  assert.equal(all[r.main], list[0].text, 'the text is as it was, to the last letter');
  return { main: r.main, paths: Object.keys(r.add).sort(), missing: needsOf(list[0].text, r.main, all).missing };
};

test('what a pipeline needs, also through extends', () => {
  const text = pipe('looks/night.yaml, sky.yaml');
  assert.deepEqual(needsOf(text, 'pipe.yaml', {}).missing, ['looks/night.yaml', 'sky.yaml']);
  assert.deepEqual(needsOf(text, 'pipe.yaml', { 'looks/night.yaml': night }), { missing: ['sky.yaml', 'looks/base/film.yaml'], found: ['looks/night.yaml'] });
  assert.deepEqual(needsOf('nonsense: [', 'a.yaml', {}), { missing: [], found: [] });
});

test('opened files go where the pipeline looks for them', () => {
  const text = pipe('looks/night.yaml, sky.yaml');
  assert.deepEqual(placed(given({ 'pipe.yaml': text })), { main: 'pipe.yaml', paths: ['pipe.yaml'], missing: ['looks/night.yaml', 'sky.yaml'] });
  // The file it extends has its place only once the one that extends it is there.
  assert.deepEqual(placed(given({ 'pipe.yaml': text, 'film.yaml': film, 'Night.yaml': night, 'sky.yaml': film, 'notes.yaml': other })),
    { main: 'pipe.yaml', paths: ['looks/base/film.yaml', 'looks/night.yaml', 'notes.yaml', 'pipe.yaml', 'sky.yaml'], missing: [] });
  // "../film.yaml": it was in a folder.
  assert.deepEqual(placed(given({ 'pipe.yaml': pipe('../film.yaml'), 'film.yaml': film })), { main: 'pipe/pipe.yaml', paths: ['film.yaml', 'pipe/pipe.yaml'], missing: [] });
  // Two places for one name: not guessed.
  assert.deepEqual(placed(given({ 'pipe.yaml': pipe('a/film.yaml, b/film.yaml'), 'film.yaml': film })).missing, ['a/film.yaml', 'b/film.yaml']);
  assert.equal(placed(given({ 'photo.yaml': text })).main, 'pipeline.yaml');
});

test('nothing takes the place of a file that is there', () => {
  const text = pipe('film.yaml'), set = given({ 'pipe.yaml': text, 'film.yaml': film });
  assert.deepEqual(placed(set, { 'pipe.yaml': text, 'film.yaml': film }), { main: 'pipe.yaml', paths: [], missing: [] }, 'opened again');
  // Alone: beside your own files, under another name.
  assert.deepEqual(placed(set.slice(0, 1), { 'pipe.yaml': 'mine', 'film.yaml': film }), { main: 'pipe-2.yaml', paths: ['pipe-2.yaml'], missing: [] });
  // Its film is not yours: both go in a folder, or yours would be used.
  assert.deepEqual(placed(set, { 'film.yaml': other }), { main: 'pipe/pipe.yaml', paths: ['pipe/film.yaml', 'pipe/pipe.yaml'], missing: [] });
  assert.deepEqual(placed(set, { 'film.yaml': other, 'pipe/film.yaml': other }).main, 'pipe-2/pipe.yaml');
  assert.deepEqual(placed(given({ 'pipe.yaml': pipe('base/film.yaml'), 'film.yaml': film }), { 'base/film.yaml': other }).paths, ['pipe/base/film.yaml', 'pipe/pipe.yaml']);
  // Text that is not saved yet, or a file of the photo.
  assert.equal(placed(set.slice(0, 1), {}, (p) => p === 'pipe.yaml').main, 'pipe-2.yaml');
  assert.equal(placed(set.slice(0, 1), { 'pipe.yaml': text }, (p) => p === 'pipe.yaml').main, 'pipe-2.yaml', 'the same file, but with changes on top');
});

test('names made to do harm', () => {
  const text = pipe('film.yaml');
  for (const name of ['../../x.yaml', '__proto__.yaml', 'constructor', `${'a'.repeat(500)}.yaml`, '\u202e.yaml', '.yaml', 'C:\\x\\pipe.yaml', ' pipe .yaml'])
    placed([{ name, text }, { name: 'film.yaml', text: film }, { name: '__proto__', text: other }, { name: 'film.yaml', text: other }], { 'film.yaml': film });
  for (const use of ['../'.repeat(20), '__proto__', `${'a/'.repeat(90)}x.yaml`, '"a\\u202eb.yaml"']) assert.ok(placeFiles(given({ 'pipe.yaml': pipe(use), 'x.yaml': film }), {}));
});

test('files for the places that are empty', () => {
  const missing = ['looks/film.yaml', 'sky.yaml', 'a/x.yaml', 'b/x.yaml'];
  assert.deepEqual(fillFiles(given({ 'film.yaml': film, 'x.yaml': film, 'other.yaml': film }), missing), { 'looks/film.yaml': film });
  assert.deepEqual(fillFiles(given({ 'my film (1).yaml': film }), missing, 'a/x.yaml'), { 'a/x.yaml': film });
});

const manifest = readFileSync(new URL('fixtures/jobs.yaml', import.meta.url), 'utf8');
test('a manifest becomes files that do the same, number for number', () => {
  const { manifest: m, errors } = readManifest(manifest), files = pipelineOf(m, 'p.yaml');
  assert.deepEqual(errors, []);
  const shelf = Object.fromEntries(files.map((f) => [f.name, f.text])), { name, text } = files[0], { pipeline, errors: wrong } = readPipe(text, name, shelf);
  assert.deepEqual(wrong, []);
  assert.deepEqual(pipeline.jobs.map((j) => [j.name, j.from, j.use.length]), [['base', null, 2], ['cut-turned', 'base', 2], ['clean', 'cut-turned', 1], ['base-2', 'clean', 1]]);
  assert.deepEqual(pipeline.outputs, [{ name: 'picture', from: 'base-2', format: 'png', quality: 90, colours: 'p3', bits: 16, keep: 'nothing', longSide: 150 }]);
  const set = (l) => Object.fromEntries(Object.entries(l).filter(([k, v]) => v && !['process', 'geometry'].includes(k)));
  chainOf(pipeline.jobs, 'base-2').forEach((j, i) => {
    const r = applyJob(text, j.name, { file: name, photo: { width: 160, height: 240 }, load: (p) => shelf[p] }), want = m.jobs[i];
    assert.deepEqual(r.errors, []);
    assert.deepEqual(set(r.look), set(want.look), j.name);
    assert.deepEqual(r.look.geometry ?? {}, want.geometry, j.name);
    assert.deepEqual(r.masks.map((o) => [o.shape, set(o.look)]), want.masks.map((o) => [o.shape, set(o.look)]), j.name);
  });
  const at = placed(files, { 'base.yaml': other }, undefined, true);
  assert.equal(at.main, 'two-versions-phone/two-versions-phone.yaml'); assert.deepEqual(at.missing, []);
});

test('Kelvin of a manifest is in the files, also that of a mask', () => {
  const { manifest: m } = readManifest(manifest), mask = { name: 'Sky', shape: { type: 'linear', from: [50, 0], to: [50, 40], invert: false }, look: { kelvin: 9000 } };
  const files = pipelineOf({ ...m, jobs: [{ name: 'a', look: { process: 2, kelvin: 3200 }, geometry: {}, masks: [mask] }, { name: 'b', look: { process: 2, kelvin: 6500 }, geometry: {}, masks: [] }] }, 'p.yaml');
  const shelf = Object.fromEntries(files.map((f) => [f.name, f.text])), on = (job) => applyJob(files[0].text, job, { file: files[0].name, load: (p) => shelf[p] });
  assert.deepEqual([on('a').errors, on('a').look.kelvin, on('a').masks[0].look.kelvin], [[], 3200, 9000]);
  assert.equal(on('b').look.kelvin ?? 6500, 6500);
});

test('how a RAW photo starts comes with the pipeline, for the app to look at', () => {
  assert.equal(openManifest(manifest, 'p.yaml').develop, 1);
  assert.equal(openManifest(manifest.replace('  process: 2\n', '  process: 2\n  develop: 2\n'), 'p.yaml').develop, 2);
});

test('what the files of a pipeline cannot hold is refused, and names do no harm', () => {
  const { manifest: m } = readManifest(manifest), brush = { name: 'Face', look: {}, shape: { type: 'brush', invert: false, strokes: [] } };
  assert.throws(() => pipelineOf({ ...m, heal: [{}] }, 'p.yaml'), /p\.yaml has healed spots.*pandorabox reproduce p\.yaml photo\.jpg/);
  assert.throws(() => pipelineOf({ ...m, jobs: [{ ...m.jobs[0], masks: [brush] }] }, 'p.yaml'), /painted masks/);
  const names = ['true', '12', '__proto__', '', '\n  x: [', 'a'.repeat(200), 'a'.repeat(200), 'photo'], files = pipelineOf({ ...m, name: '../"', jobs: names.map((name) => ({ name, look: {}, geometry: {}, masks: [] })) }, 'p.yaml');
  const shelf = Object.fromEntries(files.map((f) => [f.name, f.text])), { pipeline, errors } = readPipe(files[0].text, files[0].name, shelf);
  assert.deepEqual(errors, []); assert.equal(pipeline.jobs.length, names.length);
});

test('nothing in a name runs in the command that people copy', () => {
  assert.equal(reproduce('a.yaml', 'IMG_1.jpg'), 'pandorabox reproduce a.yaml IMG_1.jpg');
  assert.equal(reproduce('-o', 'my photo.jpg'), "pandorabox reproduce ./-o 'my photo.jpg'");
  assert.equal(reproduce('$(id).yaml', "a';id;'\n.jpg"), "pandorabox reproduce '$(id).yaml' 'a'\\'';id;'\\''?.jpg'");
});
