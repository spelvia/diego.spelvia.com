import test from 'node:test';
import assert from 'node:assert/strict';
import { blend, decode, sizesDiffer } from '../src/lib/blend.js';
import { LIMITS, readManifest, readPipeline, writeManifest } from '../src/engine/index.js';
import { pipelineOf, needsOf } from '../src/lib/opening.js';
import { BOX, arrange, canFollow, chainOf, changeJob, inputsOf, jobOn, readPipe } from '../src/lib/pipeline.js';
import { file } from './aureliano.js';

const shelf = {
  'light.yaml': file('process: 2\nvalues:\n  light: { default: 40, min: -100 }\nlook:\n  exposure: = values.light\n', 'light'),
  'mono.yaml': file('process: 2\nlook:\n  saturation: -100\n', 'mono'),
  'sky.yaml': file('linear: { from: [50%, 0%], to: [50%, 40%] }\ninvert: true\nlook:\n  exposure: -30\n', 'sky', 'Mask'),
};
const text = file('jobs:\n  both: { from: bright, when: = photo.width > 10, blend: { with: dark, amount: 60, mask: sky.yaml } }\n  bright: { use: [light.yaml] }\n  dark: { use: [{ file: light.yaml, values: { light: -40 } }] }\n  grey: { from: dark, use: [mono.yaml] }\n  end: { from: both, blend: { with: grey, amount: 20 } }\n', 'pipe', 'Pipeline');
const { pipeline, errors } = readPipe(text, 'pipe.yaml', shelf), jobs = pipeline?.jobs ?? [], job = (n) => jobs.find((j) => j.name === n);

const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const pic = (w, h, f) => ({ width: w, height: h, deep: Uint16Array.from({ length: w * h * 3 }, (_, i) => f(i)) });

test('light is mixed, to the last of 16 bits', async () => {
  const a = pic(200, 110, (i) => (i * 7919) % 65536), b = pic(200, 110, (i) => (i * 104729 + 11) % 65536);
  for (const amount of [0, 1, 50, 99, 100]) {
    const out = await blend(a, b, { amount, mask: null });
    for (let i = 0; i < out.length; i++) {
      const x = decode(a.deep[i] / 65535), y = decode(b.deep[i] / 65535), want = Math.floor(encode(x + (y - x) * amount / 100) * 65535 + 0.5);
      assert.ok(Math.abs(out[i] - want) <= (amount % 100 ? 1 : 0), `${amount}: ${a.deep[i]} and ${b.deep[i]} gave ${out[i]}, not ${want}`);
    }
  }
  const ends = await blend(pic(1, 1, () => 0), pic(1, 1, () => 65535), { amount: 100, mask: null });
  assert.deepEqual([...ends], [65535, 65535, 65535]);
  assert.deepEqual([...(await blend(a, a, { amount: 37, mask: null }))], [...a.deep]);
});

test('the result can go over either picture, and otherwise leaves both alone', async () => {
  const make = () => [pic(60, 300, (i) => (i * 7919) % 65536), pic(60, 300, (i) => (i * 104729 + 11) % 65536)], mix = { amount: 35, mask: null };
  const [a, b] = make(), want = await blend(a, b, mix), [a2, b2] = make();
  assert.deepEqual([a.deep, b.deep], [a2.deep, b2.deep]);
  assert.equal(await blend(a, b, mix, a.deep), a.deep); assert.deepEqual([a.deep, b.deep], [want, b2.deep]);
  assert.equal(await blend(a2, b2, mix, b2.deep), b2.deep); assert.deepEqual([b2.deep, a2.deep], [want, make()[0].deep]);
});

test('a mask says where, whatever the shape of the picture', async () => {
  const { mix } = jobOn(text, 'pipe.yaml', shelf, job('both'), {}, { w: 400, h: 200 }), white = pic(40, 20, () => 65535), black = pic(40, 20, () => 0);
  assert.equal(mix.amount, 60);
  const out = await blend(black, white, { ...mix, amount: 100 }), at = (y) => out[y * 40 * 3];
  assert.ok(at(0) < 9000, `${at(0)} at the top, where an inverted mask is weakest`);
  assert.deepEqual([at(8), at(19)], [65535, 65535]);
});

test('strips give the same as the whole, also under a mask', async () => {
  const { mix } = jobOn(text, 'pipe.yaml', shelf, job('both'), {}, { w: 400, h: 200 }), w = 70, h = 130;
  const a = pic(w, h, (i) => (i * 7919) % 65536), b = pic(w, h, (i) => (i * 104729 + 11) % 65536), want = await blend(a, b, mix), got = new Uint16Array(want.length);
  for (let y = 0; y < h; y += 50) {
    const n = Math.min(50, h - y), part = (deep) => deep.subarray(y * w * 3, (y + n) * w * 3);
    await blend({ width: w, height: n, deep: part(a.deep) }, { width: w, height: n, deep: part(b.deep) }, mix, part(got), { y, of: h });
  }
  assert.deepEqual(got, want);
});

test('pictures of two sizes are refused with both sizes', async () => {
  assert.equal(sizesDiffer({ w: 4, h: 3 }, { w: 4, h: 3 }), '');
  await assert.rejects(blend(pic(4, 3, () => 0), pic(3, 4, () => 0), { amount: 5, mask: null }), /same size, but these are 4 × 3 and 3 × 4/);
});

test('a blend has two jobs before it', () => {
  assert.deepEqual(errors, []);
  assert.deepEqual([inputsOf(job('bright')), inputsOf(job('end'))], [[null], ['both', 'grey']]);
  assert.deepEqual(chainOf(jobs, 'end').map((j) => j.name), ['bright', 'dark', 'both', 'grey', 'end']);
  assert.deepEqual([canFollow(jobs, 'grey', 'end'), canFollow(jobs, 'grey', 'both'), canFollow(jobs, 'dark', 'end')], [false, true, false]);
  assert.equal(jobOn(text, 'pipe.yaml', shelf, job('both'), {}, { w: 5, h: 5 }).runs, false);
  assert.deepEqual(jobOn(text, 'pipe.yaml', shelf, job('end'), {}, { w: 5, h: 5 }).mix, { amount: 20, mask: null });
  assert.match(changeJob(text, 'pipe.yaml', shelf, 'both', { from: 'dark', with: 'bright' }), /from: dark, when: .* with: bright/);
  assert.deepEqual(needsOf(text, 'pipe.yaml', {}).missing.sort(), ['light.yaml', 'mono.yaml', 'sky.yaml']);
});

test('few whole pictures wait at a time, whichever way the blends are written', () => {
  for (const swap of [false, true]) for (const back of [false, true]) {
    const n = LIMITS.blends, pics = Array.from({ length: n + 1 }, (_, i) => ({ name: `p${i}`, from: null })), at = (i) => `p${back ? n - i : i}`;
    const list = [...pics, ...Array.from({ length: n }, (_, i) => { const both = [i ? `b${i - 1}` : at(0), at(i + 1)]; if (swap) both.reverse(); return { name: `b${i}`, from: both[0], blend: { with: both[1] } }; })];
    const chain = chainOf(list, `b${n - 1}`), here = new Set(); let most = 0;
    assert.equal(chain.length, list.length);
    chain.forEach((j, i) => { for (const o of inputsOf(j)) assert.ok(o === null || here.has(o), `${j.name} before ${o}`); here.add(j.name); most = Math.max(most, here.size); for (const o of here) if (!chain.slice(i + 1).some((k) => inputsOf(k).includes(o))) here.delete(o); });
    assert.equal(most, 3);
  }
});

test('the box of a blend is right of both, and on none', () => {
  // Every blend on the two before it: the longest way decides.
  const many = { jobs: [{ name: 'j0', from: null }, ...Array.from({ length: LIMITS.blends }, (_, i) => ({ name: `j${i + 1}`, from: `j${i}`, blend: { with: i ? `j${i - 1}` : null } })), { name: 'x', from: null }, { name: 'late', from: null, blend: { with: 'j8' } }], outputs: [{ name: 'o', from: 'late' }] };
  for (const p of [pipeline, many]) {
    const boxes = arrange(p), of = (id) => boxes.find((b) => b.id === id);
    assert.equal(boxes.length, 1 + p.jobs.length + p.outputs.length);
    for (const b of boxes) for (const id of [b.from, b.top]) if (id) assert.ok(of(id).x + BOX.w < b.x, `${b.id} after ${id}`);
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} on ${b.id}`);
  }
});

test('a picture on itself is that picture', () => {
  const m = { name: 'x', heal: [], photo: { file: 'p.jpg' }, output: { format: 'png', colours: 'p3', bits: 8, keep: 'nothing' }, jobs: [{ name: 'a', from: null, blend: { with: null, amount: 40, mask: null } }, { name: 'b', blend: { with: 'a', amount: 40, mask: null } }, { name: 'c', blend: { with: null, amount: 7, mask: null } }] };
  const [main, ...rest] = pipelineOf(m, 'm.yaml'), files = Object.fromEntries(rest.map((f) => [f.name, f.text])), back = readPipeline(main.text, { file: main.name, load: (p) => files[p] ?? null });
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.pipeline.jobs.map((j) => [j.name, j.from, j.blend?.with]), [['a', null, undefined], ['b', 'a', undefined], ['c', 'b', null]]);
});

test('a manifest with a blend opens as the same pipeline', () => {
  const sha = 'a'.repeat(64), mask = { type: 'radial', at: [50, 20], size: [80, 40], turn: 5, feather: 60, invert: true };
  const edit = { name: 'both-ways', process: 2, photo: { file: 'p.jpg', sha256: sha, width: 40, height: 30, facts: {} }, files: [], heal: [], geometry: {}, look: {}, masks: [],
    jobs: [{ name: 'bright', geometry: {}, look: { exposure: 30 }, masks: [] }, { name: 'dark', from: null, geometry: {}, look: { exposure: -40 }, masks: [] }, { name: 'both', from: 'bright', blend: { with: 'dark', amount: 80, mask } }, { name: 'more', blend: { with: null, amount: 25, mask: null } }],
    output: { file: 'x.jpg', format: 'jpeg', quality: 90, colours: 'srgb', bits: 8, keep: 'nothing' } };
  const written = writeManifest(edit);
  assert.deepEqual(written.errors, []);
  const { manifest } = readManifest(written.text), [main, ...rest] = pipelineOf(manifest, 'm.yaml'), files = Object.fromEntries(rest.map((f) => [f.name, f.text]));
  const back = readPipeline(main.text, { file: main.name, load: (p) => files[p] ?? null });
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.pipeline.jobs.map((j) => [j.name, j.from, j.blend?.with, j.blend?.amount]), [['bright', null, undefined, undefined], ['dark', null, undefined, undefined], ['both', 'bright', 'dark', 80], ['more', 'both', null, 25]]);
  const { mix } = jobOn(main.text, main.name, files, back.pipeline.jobs[2], {}, { w: 40, h: 30 });
  assert.deepEqual([mix.mask.type, mix.mask.invert, mix.mask.feather, mix.mask.rx], ['radial', true, 60, 0.4]);
});
