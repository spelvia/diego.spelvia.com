import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, isPipeline, kindOf } from '../src/lib/code.js';
import { BOX, arrange, canFollow, chainOf, changeJob, jobOn, loadPlaces, readPipe, sizeAfter, storePlaces, freeName, pathFrom, whyNot } from '../src/lib/pipeline.js';
import { file } from './pandora.js';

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
