// The numbers of RAW photos, see src/raw/light.js. What the decoder gives is in test/browser/raw.spec.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIGHT_OF, keep, lightOf, startOf } from '../src/raw/light.js';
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

test('the white balance picker sees light: half as much of it is the same colour', () => {
  const pick = (k) => neutralise2([0.4, 0.3, 0.2].map((v) => keep(v * k)), 'wide', true), a = pick(1), b = pick(0.5);
  assert.ok(a.temperature < -5 && !a.limited, JSON.stringify(a));
  near(a.temperature, b.temperature, 1); near(a.tint, b.tint, 1);
});
