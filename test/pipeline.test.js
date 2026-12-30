import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, isPipeline, kindOf } from '../src/lib/code.js';
import { BOX, arrange, canFollow, chainOf, changeJob, inPlace, jobOn, loadPlaces, planOf, readPipe, sizeAfter, storePlaces, freeName, pathFrom, whyNot } from '../src/lib/pipeline.js';
import { file } from './aureliano.js';

const shelf = {
  'film.yaml': file('process: 2\nvalues:\n  strength: 10\nlook:\n  contrast: = values.strength\n', 'film'),
  'sky.yaml': file('linear: { from: [50%, 0%], to: [50%, 40%] }\nlook:\n  exposure: -30\n', 'sky', 'Mask'),
  'half.yaml': file('crop: { to: [100%, 50%] }\nlongSide: 300\n', 'half', 'Geometry'),
};
const text = file('jobs:\n  base:\n    use: [{ file: film.yaml, values: { strength: 40 } }, sky.yaml]\n  half: { from: base, when: = photo.width >= 600, use: [half.yaml] }\n  off: { from: half, off: true, use: [film.yaml] }\noutputs:\n  web: { from: off }\n  big: { from: base }\n', 'pipe', 'Pipeline');
const { pipeline, errors } = readPipe(text, 'pipe.yaml', shelf), { jobs } = pipeline, job = (n) => jobs.find((j) => j.name === n), on = (n, size) => jobOn(text, 'pipe.yaml', shelf, job(n), { iso: 100 }, size);

test('what a job does to a photo', () => {
  assert.deepEqual(errors, []);
  const base = on('base', { w: 600, h: 400 });
  assert.equal(base.edits.adj.contrast, 40);
  assert.equal(base.edits.adj.process, 2);
  assert.equal(base.edits.masks[0].adj.exposure, -30);
  assert.equal(base.edits.masks[0].adj.process, 2, 'also a mask that asks for no process');
  assert.deepEqual(sizeAfter(base.edits, { w: 600, h: 400 }), { w: 600, h: 400 });
  const half = on('half', { w: 600, h: 400 });
  assert.deepEqual(sizeAfter(half.edits, { w: 600, h: 400 }), { w: 300, h: 100 });
  assert.equal(on('half', { w: 599, h: 400 }).edits, null, 'when says no');
  assert.deepEqual([on('off', { w: 600, h: 400 }).runs, on('off', { w: 600, h: 400 }).errors], [false, []]);
});

test('which job can follow which', () => {
  assert.deepEqual(chainOf(jobs, 'off').map((j) => j.name), ['base', 'half', 'off']);
  assert.equal(canFollow(jobs, 'base', 'off'), false);
  assert.equal(canFollow(jobs, 'half', 'half'), false);
  assert.equal(canFollow(jobs, 'off', 'base'), true);
  assert.equal(canFollow(jobs, 'off', null), true);
  assert.match(changeJob(text, 'pipe.yaml', shelf, 'off', { off: false }), /off: false, use/);
  assert.equal(changeJob(text, 'pipe.yaml', shelf, 'base', { from: 'off' }), null);
});

test('boxes go from left to right and never lie on each other', () => {
  const many = { jobs: Array.from({ length: 20 }, (_, i) => ({ name: `j${i}`, from: i ? `j${Math.floor((i - 1) / 3)}` : null })), outputs: Array.from({ length: 20 }, (_, i) => ({ name: `o${i}`, from: `j${19 - i}` })) };
  for (const p of [pipeline, many]) {
    const boxes = arrange(p);
    assert.equal(boxes.length, 1 + p.jobs.length + p.outputs.length);
    for (const b of boxes) if (b.from) assert.equal(b.x, boxes.find((o) => o.id === b.from).x + BOX.w + BOX.gapX);
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} on ${b.id}`);
  }
  assert.deepEqual(arrange(pipeline, { 'job-base': [5, 6], 'job-half': ['x', NaN] }).filter((b) => b.kind === 'job').map((b) => [b.x, b.y])[0], [5, 6]);
});

test('names and paths for a new job', () => {
  assert.deepEqual([['pipe.yaml', 'looks/a.yaml'], ['sets/pipe.yaml', 'a.yaml'], ['sets/pipe.yaml', 'sets/a.yaml'], ['sets/x/pipe.yaml', 'sets/y/a.yaml']].map((p) => pathFrom(...p)), ['looks/a.yaml', '../a.yaml', 'a.yaml', '../y/a.yaml']);
  assert.deepEqual([freeName([], 'x/My Look.yml'), freeName([{ name: 'mono' }, { name: 'mono-2' }], 'mono.yaml')], ['my-look', 'mono-3']);
});

/** The plan of jobs { name: [from, with] }, null for the photo; round: those that look around a pixel. most: how many whole pictures there are at a time. */
function planned(jobs, files, round = []) {
  const photo = { name: 'photo', needs: [], strips: true }, all = [photo], of = (n) => all.find((p) => p.name === n);
  for (const [name, [from, top]] of Object.entries(jobs)) all.push({ name, strips: !round.includes(name), needs: top === undefined ? (from ? [of(from)] : []) : [of(from) ?? photo, of(top) ?? photo] });
  const steps = planOf([...all, ...files.map((n) => ({ name: `${n}.jpg`, file: {}, strips: true, needs: [of(n)] }))]), here = new Set(); let most = 0;
  const names = (list) => list.map((p) => p.name);
  for (const { make, parts, reads, free } of steps) {
    // Everything is there when it is needed, whole or from the same strip.
    const strip = new Set();
    for (const p of [...parts, make]) { for (const o of p.needs) assert.ok(here.has(o) || (p.strips && strip.has(o)), `${p.name} before ${o.name}`); strip.add(p); }
    for (const p of reads) assert.ok(here.has(p));
    most = Math.max(most, here.size + (make.file || free.length ? 0 : 1)); // it goes over one that is free
    if (!make.file) here.add(make);
    for (const p of free) here.delete(p);
  }
  assert.equal(here.size, 0); assert.equal(steps.filter((s) => s.make.file).length, files.length);
  return { most, steps: steps.map((s) => ({ make: s.make.name, parts: names(s.parts), free: names(s.free) })) };
}
const stack = (n) => ({ j0: [null], ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`j${i + 1}`, [`j${i}`]])), ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`b${i + 1}`, [i ? `b${i}` : `j${n}`, `j${n - 1 - i}`]])) });

test('no picture is there as a whole when strips are enough', () => {
  const { most, steps } = planned(stack(8), ['b8']);
  assert.equal(most, 0); assert.equal(steps.length, 1);
  assert.equal(steps[0].parts.length, 17, 'each once, and not the photo, which no blend uses');
  assert.deepEqual(planned({ a: [null], b: ['a', null] }, ['b']).steps, [{ make: 'b.jpg', parts: ['photo', 'a', 'b'], free: [] }]);
});

test('what looks around a pixel gets a whole picture, and one at a time in a row', () => {
  const { most, steps } = planned({ a: [null], b: ['a'], c: ['b'], d: ['c'] }, ['d'], ['b', 'd']);
  assert.deepEqual(steps.map((s) => s.make), ['a', 'b', 'c', 'd', 'd.jpg']); assert.equal(most, 1);
  const all = stack(8); assert.ok(planned(all, ['b8'], Object.keys(all).filter((n) => n[0] === 'j')).most <= 9);
});

test('a picture that two blends share stays until the second one had it', () => {
  // x and y are two files, so a and b are needed twice.
  const { steps } = planned({ a: [null], b: [null], x: ['a', 'b'], y: ['b', 'a'] }, ['x', 'y']);
  assert.deepEqual(steps, [{ make: 'a', parts: [], free: [] }, { make: 'b', parts: [], free: [] }, { make: 'x.jpg', parts: ['x'], free: [] }, { make: 'y.jpg', parts: ['y'], free: ['b', 'a'] }]);
  const again = planned({ a: [null], b: [null], x: ['a', 'b'], y: ['a', 'x'], z: ['y'] }, ['x', 'z'], ['z']).steps, at = (n) => again.findIndex((s) => s.make === n);
  assert.deepEqual(again[at('x')], { make: 'x', parts: ['b'], free: [] }); // a waits, b was never there as a whole
  assert.ok(at('x') < at('y') && again[at('y')].free.includes('a'));
});

test('pictures of a long row go as soon as their files are made', () => {
  const jobs = {}; for (let i = 0; i < 10; i++) { jobs[`m${i}`] = [i ? `m${i - 1}` : null]; jobs[`x${i}`] = [`m${i}`]; }
  const names = Object.keys(jobs);
  for (const files of [names, names.toReversed()]) assert.ok(planned(jobs, files).most <= 2);
});

test('which edits can be drawn in strips', () => {
  const mask = (look) => file(`linear: { from: [50%, 0%], to: [50%, 40%] }\nlook:\n  ${look}\n`, 'm', 'Mask'), geometry = (g) => file(`${g}\n`, 'g', 'Geometry');
  const can = (text) => inPlace(jobOn(file('jobs:\n  a: { use: [x.yaml] }\noutputs:\n  o: { from: a }\n', 'p', 'Pipeline'), 'p.yaml', { 'x.yaml': text }, { name: 'a', from: null, use: [{ file: 'x.yaml' }] }, {}, { w: 60, h: 40 }).edits);
  for (const look of ['exposure: 5', 'contrast: 9', 'grain: 30', 'vignette: 20', 'saturation: 9', 'fade: 4']) assert.equal(can(file(`process: 2\nlook:\n  ${look}\n`)), true, look);
  for (const look of ['clarity: 5', 'dehaze: 5', 'texture: -5', 'shadows: 5', 'highlights: -5', 'sharpen: 5', 'noise: 5', 'noiseColour: 5']) { assert.equal(can(file(`process: 2\nlook:\n  ${look}\n`)), false, look); if (!/noise/.test(look)) assert.equal(can(mask(look)), false, `${look} in a mask`); }
  assert.equal(can(mask('exposure: 5')), true); assert.equal(can(geometry('lens: { darkCorners: 20 }')), true);
  for (const g of ['turn: 90', 'turn: 180', 'flip: { horizontal: true }', 'flip: { vertical: true }', 'straighten: 2', 'crop: { to: [50%, 100%] }', 'crop: { from: [0%, 10%] }', 'perspective: { vertical: 5 }', 'lens: { distortion: 5 }', 'lens: { purpleFringes: 5 }', 'lens: { greenFringes: 5 }']) assert.equal(can(geometry(g)), false, g);
});

test('a RAW photo with the old processing is refused, not drawn wrong', () => {
  assert.match(whyNot({ data: 1, space: 'srgb' }), /old processing/);
  for (const develop of [undefined, 1]) assert.match(whyNot({ data: 1, space: 'wide', develop }), /old processing/);
  assert.deepEqual([whyNot({ data: 1, space: 'wide', develop: 2 }), whyNot({ space: 'srgb' }), whyNot({})], ['', '', '']);
});

test('places are kept by file, and nonsense in storage does no harm', () => {
  const data = {}, storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  storePlaces(storage, 'a.yaml', { photo: [1, 2] }); storePlaces(storage, 'b.yaml', { photo: [3, 4] });
  assert.deepEqual(loadPlaces(storage, 'a.yaml'), { photo: [1, 2] });
  storePlaces(storage, 'a.yaml', {});
  assert.deepEqual([loadPlaces(storage, 'a.yaml'), loadPlaces(storage, '__proto__'), loadPlaces({ getItem: () => '{' }, 'a')], [{}, {}, {}]);
});

test('a new pipeline', () => {
  const t = blank('sets/Evening.yaml', 'Pipeline', 2, '../film.yaml');
  assert.ok(isPipeline({ text: t }) && kindOf(t) === 'Pipeline');
  assert.deepEqual(readPipe(t, 'sets/evening.yaml', shelf).errors, []);
});
