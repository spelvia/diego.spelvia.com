import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanCode, applyFile, freshCode, mixCode, replaceLook, runCode, blank, followSliders } from '../src/lib/code.js';
import { complete } from '../src/lib/editor.js';
import { cleanGeo, followFlat, freshGeo, outputSize, readyGeo, scaleWith, smallerSize, sourceMap, wholePixels, mapPoint } from '../src/lib/geometry.js';
import { shrinker, shares } from '../src/lib/shrink.js';
import { NEUTRAL_LOOK } from '../src/lib/presets.js';

const g = (name, spec) => ({ file: `${name}.yaml`, text: `apiVersion: aureliano/v1\nkind: Geometry\nmetadata:\n  name: ${name}\nspec:\n${spec}`, values: {}, known: [] });
const photo = { width: 600, height: 400 };

test('a geometry file goes on the photo, and only what it sets', () => {
  const r = runCode([g('a', '  turn: -90\n  crop:\n    from: [10%, 0%]\n    to: [= 50 + 40, 100%]\n  lens:\n    distortion: 20\n  longSide: 100\n')], photo, {});
  assert.deepEqual(r.errors, []);
  assert.equal(r.files[0].kind, 'Geometry');
  const geo = followFlat({ ...freshGeo(), angle: 3 }, {}, r.geometry);
  assert.equal(geo.rot, 3); assert.equal(geo.angle, 3); assert.equal(geo.lens.bend, 20);
  assert.ok(Math.abs(geo.crop.x - 0.1) < 1e-9 && Math.abs(geo.crop.w - 0.8) < 1e-9);
  assert.equal(r.geometry.longSide, 100);
  assert.equal(r.look.process, 2);
});

test('a crop by hand stays while other files change, and goes only with its own file', () => {
  const crop = { x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, hand = { ...freshGeo(), rot: 1, crop }, said = { turn: 90, straighten: 2 };
  assert.equal(followFlat(hand, said, said), hand); // nothing new
  assert.deepEqual(followFlat({ ...hand, angle: 2 }, said, {}), { ...freshGeo(), crop }); // the file is gone: its parts go back
  assert.deepEqual(followFlat({ ...hand, angle: 5 }, said, {}), { ...freshGeo(), angle: 5, crop }); // but not one changed by hand since
  assert.deepEqual(followFlat({ ...hand, angle: 5 }, said, { ...said, straighten: 3 }).angle, 3);
});

test('presets, sliders and copies leave geometry files in place', () => {
  const one = g('a', '  turn: 90\n'), look = { ...NEUTRAL_LOOK, process: 2, exposure: 10 }, code = { files: [one], look: { ...NEUTRAL_LOOK, process: 2 }, masks: [], geometry: { turn: 90 } };
  const kept = replaceLook(code, look);
  assert.deepEqual(kept.files.map((f) => f.file), ['photo.yaml', 'a.yaml']); assert.deepEqual(kept.geometry, { turn: 90 });
  const moved = followSliders(code, look, photo, {});
  assert.match(moved.files.find((f) => f.file === 'photo.yaml').text, /exposure: 10/); assert.equal(moved.files.at(-1).text, one.text);
  const from = { code, adj: code.look }, to = { code: null, adj: look };
  assert.deepEqual(mixCode(to, from, { crop: true }).files.map((f) => f.file), ['photo.yaml', 'a.yaml']);
  assert.equal(mixCode(to, from, { masks: true }), null);
  assert.deepEqual(mixCode({ code, adj: look }, { code: null, adj: look }, { crop: true }), null);
  assert.equal(applyFile([one], g('a', '  turn: 180\n'), {}).length, 1);
  assert.equal(freshCode(look, [], photo), null);
});

test('stored geometry is checked', () => {
  const file = { file: 'a.yaml', text: 'x' }, clean = (geometry) => cleanCode({ files: [file], geometry }).geometry;
  assert.deepEqual(clean(undefined), {});
  assert.deepEqual(clean({ turn: 90, straighten: 'x', crop: 'no', evil: 1, longSide: -4, __proto__: { flipHorizontal: true } }), { turn: 90, straighten: 0, crop: [0, 0, 100, 100] });
  for (const v of [null, 5, 'a', [], { crop: [NaN, 1, 2, 3] }, { crop: [90, 90, 10, 10] }, { turn: 1e99 }]) assert.doesNotThrow(() => followFlat(freshGeo(), {}, clean(v)));
});

test('new geometry files work, and the editor knows their words', () => {
  assert.deepEqual(runCode([{ file: 'x.yaml', text: blank('x.yaml', 'Geometry') }], photo, {}).errors, []);
  const at = (t) => complete(t, t.length, { asked: true })?.items.map((i) => i.label) ?? [], head = blank('x.yaml', 'Geometry').split('  straighten')[0];
  assert.ok(at(`${head}  `).includes('longSide') && !at(`${head}  `).includes('look'));
  assert.deepEqual(at(`${head}  lens:\n    `), ['distortion', 'darkCorners', 'purpleFringes', 'greenFringes']);
  assert.deepEqual(at(`${head}  crop:\n    `), ['from', 'to']);
});

test('a straight crop is on whole pixels', () => {
  for (const rot of [0, 1, 2, 3]) {
    const w = 601, h = 397, geo = wholePixels(cleanGeo({ rot, fh: rot === 2, crop: { x: 0.1037, y: 0.077, w: 0.7281, h: 0.8421 } }), w, h), size = outputSize(geo, w, h), m = sourceMap(geo, geo.crop, { w, h });
    for (const [x, y] of [[0, 0], [size.w - 1, size.h - 1], [17, 80]]) {
      const [u, v] = mapPoint(m, (x + 0.5) / size.w, (y + 0.5) / size.h);
      for (const p of [u * w, v * h]) assert.ok(Math.abs(p % 1 - 0.5) < 1e-6 && p > 0, `${rot}: ${p}`);
    }
  }
  const turned = { ...freshGeo(), angle: 2 };
  assert.equal(wholePixels(turned, 600, 400), turned);
});

test('longSide limits the size of a file, and never makes it larger', () => {
  const e = (longSide) => ({ geo: freshGeo(), code: { geometry: { longSide } } });
  assert.equal(scaleWith(e(300), 1, 600, 400), 0.5); assert.equal(scaleWith(e(300), 0.25, 600, 400), 0.25);
  assert.equal(scaleWith(e(3000), 1, 600, 400), 1); assert.equal(scaleWith({ geo: freshGeo(), code: null }, 1, 600, 400), 1);
  assert.deepEqual(smallerSize({ w: 600, h: 400 }, scaleWith(e(97), 1, 600, 400)), { w: 97, h: 65 });
  assert.deepEqual(readyGeo(freshGeo(), 600, 400).crop, freshGeo().crop);
});

test('shrinking keeps flat colours and light, whatever the strips', () => {
  for (const [n, m] of [[600, 97], [5, 1], [1, 1], [100, 99]]) for (const { list } of shares(n, m)) assert.ok(Math.abs(list.reduce((a, b) => a + b, 0) - 1) < 1e-5);
  const w = 60, h = 45, px = Uint16Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 65535 : (i * 7919) % 65536));
  const all = shrinker(w, h, 20, 15)(px), push = shrinker(w, h, 20, 15), parts = [];
  for (let y = 0; y < h; y += 7) parts.push(...push(px.subarray(y * w * 4, (y + 7) * w * 4)));
  assert.equal(all.length, 20 * 15 * 4); assert.deepEqual(parts, [...all]);
  assert.ok(shrinker(w, h, 20, 15)(new Uint16Array(w * h * 4).fill(30000)).every((v, i) => (i % 4 === 3 ? Math.abs(v - 30000) < 3 : Math.abs(v - 30000) < 3)));
  const stripes = Uint16Array.from({ length: 64 * 4 * 4 }, (_, i) => (i % 4 === 3 || (i >> 2) % 2 ? 65535 : 0)); // half the light is not half the number
  assert.ok(Math.abs(shrinker(64, 4, 8, 1)(stripes)[4 * 4] / 65535 - 0.735) < 0.02);
});
