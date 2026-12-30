// The numbers of RAW photos, see src/raw/light.js. What the decoder gives is in test/browser/raw.spec.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIGHT_OF, keep, lightOf, startOf } from '../src/raw/light.js';
import { withParts } from '../src/lib/batch.js';
import { cleanEdits, newEdits } from '../src/lib/library.js';
import { cleanLook } from '../src/lib/presets.js';
import { neutralise2 } from '../src/lib/process2.js';

const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a}, not ${b}`);

test('RAW light is kept with a curve, and comes back', () => {
  for (let i = 0; i <= 65535; i += 7) near(lightOf(keep(i / 65535)), i / 65535, 1e-9);
  // Pandorabox has to get the same.
  for (const [light, kept] of [[0, 0], [0.001, 0.0857587], [0.018053968510807, 0.3194830], [0.02, 0.3342837], [0.18, 0.6659433], [0.5, 0.8533299], [1, 1]]) near(keep(light), kept, 1e-6);
  let last = -1;
  for (let i = 0; i <= 65535; i++) { const v = keep(i / 65535); assert.ok(v > last); last = v; }
});

test('10 bits are enough for RAW light: no step is larger than one a screen shows', () => {
  // From 10 stops below white: at most 1/17 of a stop, and finer the brighter it is.
  for (let i = 1; i < 1023; i++) if (lightOf(i / 1023) > 2 ** -10) assert.ok(Math.log2(lightOf((i + 1) / 1023) / lightOf(i / 1023)) < 0.06, `step ${i}`);
});

test('the shader has the same numbers', () => {
  const [toe, , plus, by, power] = LIGHT_OF.match(/\d+\.\d+/g).slice(1).map(Number), v = 0.7 ** 2.2;
  near(toe, 0.081242858, 1e-9);
  near(((v + plus) / by) ** power, lightOf(0.7), 1e-8);
});

test('a RAW photo that is exposed low starts brighter, up to a limit', () => {
  near(startOf(1), 1.25, 1e-12); near(startOf(0.25), 3.0779, 1e-4);
  assert.equal(startOf(0.0001), 12); assert.equal(startOf(0), 12);
});

test('edits from before: gamma 2.2 and nothing else', () => {
  for (const v of [0, 0.1, 0.3194830, 0.7, 1]) assert.equal(lightOf(v, 1), v ** 2.2);
  const px = [0.42, 0.4, 0.37], old = neutralise2(px, 'wide', 1), now = neutralise2(px, 'wide', 2);
  assert.deepEqual(old, { temperature: -32, tint: -11, limited: false }); assert.notDeepEqual(now, old);
});

test('which edits start in the new way, and which keep how they were', () => {
  const how = (e) => cleanEdits(e).develop;
  assert.equal(newEdits().develop, 2);
  assert.equal(how({ adj: { process: 2 } }), 1, 'saved before there was a choice, touched or not');
  assert.equal(how({ adj: { process: 2, exposure: 5 }, develop: 2 }), 2); assert.equal(how({ adj: { process: 2 }, develop: 1 }), 1);
  assert.equal(how({ adj: { exposure: 5 } }), 2, 'process 1: for when it gets process 2');
  for (const develop of [0, 3, '2', true, null, [2], {}, NaN]) assert.equal(how({ adj: { process: 2 }, develop }), 1, String(develop));
  // Cleaned again, stored and read, it is the same.
  for (const e of [newEdits(), cleanEdits({ adj: { process: 2 } }), cleanEdits({}), cleanEdits({ develop: 1 })]) assert.deepEqual(cleanEdits(JSON.parse(JSON.stringify(cleanEdits(e)))), e);
});

test('copied edits: each photo keeps how it starts', () => {
  const all = { look: true, crop: true, lens: true, masks: true, spots: true }, fresh = { ...newEdits(), adj: cleanLook({ process: 2, exposure: 30 }) }, before = cleanEdits({ adj: { process: 2, contrast: 9 } }), first = cleanEdits({ adj: { contrast: 9 } });
  let to = withParts(before, fresh, all); assert.deepEqual([to.adj.exposure, to.develop], [30, 1]);
  to = withParts(newEdits(), before, all); assert.deepEqual([to.adj.contrast, to.develop], [9, 2]);
  to = cleanEdits(withParts(first, fresh, all)); assert.deepEqual([to.adj.process, to.develop], [2, 2], 'it is new to process 2');
  assert.ok(!('develop' in cleanLook({ ...fresh.adj, develop: 2 })), 'a preset or copied settings say nothing about it');
});

test('the white balance picker sees light: half as much of it is the same colour', () => {
  const pick = (k) => neutralise2([0.4, 0.3, 0.2].map((v) => keep(v * k)), 'wide', 2), a = pick(1), b = pick(0.5);
  assert.ok(a.temperature < -5 && !a.limited, JSON.stringify(a));
  near(a.temperature, b.temperature, 1); near(a.tint, b.tint, 1);
});
