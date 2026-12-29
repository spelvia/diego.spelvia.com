// Process 2 around the shader: what is kept with a photo, in files and in masks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { blank, codeFor, followMasks, followSliders, runCode } from '../src/lib/code.js';
import { colourProfile } from '../src/lib/icc.js';
import { cleanEdits, isEdited, newEdits } from '../src/lib/library.js';
import { cleanMasks, isFlat, noAdj } from '../src/lib/masks.js';
import { NEUTRAL_LOOK, cleanLook, drawnWith, sameLook } from '../src/lib/presets.js';
import { neutralise2, pack } from '../src/lib/process2.js';
import { coloursOf } from '../src/lib/profile.js';

const WIDE = { width: 300, height: 200 };
const f = (file, text) => ({ file, text, values: {}, known: [] });

test('a photo keeps the process it was edited with', () => {
  assert.equal(cleanEdits({ adj: { contrast: 5 } }).adj.process, undefined, 'one from before');
  assert.equal(newEdits().adj.process, 2);
  assert.equal(isEdited(newEdits()), false);
  for (const bad of [3, '2', true, null]) assert.equal(cleanLook({ process: bad }).process, undefined);
  assert.ok(sameLook(drawnWith(2, NEUTRAL_LOOK), NEUTRAL_LOOK), 'it is not a setting');
  assert.deepEqual([drawnWith(2, { fade: 1 }), drawnWith(undefined, { fade: 1, process: 2 })], [{ fade: 1, process: 2 }, { fade: 1 }]);
});

test('files say which process they are for', () => {
  const look = cleanLook({ exposure: 10, process: 2 });
  for (const text of [codeFor(look), codeFor(drawnWith(2, NEUTRAL_LOOK)), blank('a.yaml', 'Preset', 2)]) {
    assert.match(text, /^ {2}process: 2$/m);
    assert.equal(runCode([f('a.yaml', text)], WIDE, {}).look.process, 2);
  }
  assert.doesNotMatch(codeFor(cleanLook({ exposure: 10 })) + blank('a.yaml'), /process/);
  const code = { files: [f('photo.yaml', codeFor(look))], look }, next = followSliders(code, { ...look, fade: 9 }, WIDE, {});
  assert.deepEqual([next.look.fade, runCode(next.files, WIDE, {}).look.process], [9, 2]);
});

test('a mask of a file can have a whole look, and changing it by hand writes it back', () => {
  const file = f('sky.yaml', blank('sky.yaml', 'Mask', 2).replace('exposure: -20', 'grain: 20\n    curves:\n      rgb: [[0, 0.1], [1, 1]]'));
  const r = runCode([file], WIDE, {});
  assert.deepEqual(r.errors, []);
  assert.deepEqual([r.masks[0].adj.grain, r.masks[0].adj.curves.rgb[0], r.masks[0].adj.process], [20, [0, 0.1], 2]);
  assert.deepEqual(cleanMasks(r.masks), r.masks);
  const { grain, curves, ...rest } = r.masks[0].adj, moved = [{ ...r.masks[0], adj: { ...rest, exposure: 30, hueRed: 15 } }];
  const next = followMasks({ files: [file], look: r.look, masks: r.masks }, moved, WIDE, {});
  assert.deepEqual(next.masks[0].adj, { ...noAdj(), exposure: 30, hueRed: 15, process: 2 });
});

test('more masks fit with process 2', () => {
  const files = (n, process) => Array.from({ length: n }, (_, i) => f(`m${i}.yaml`, blank(`m${i}.yaml`, 'Mask', process)));
  assert.equal(runCode(files(20, 2), WIDE, {}).masks.length, 20);
  assert.match(runCode(files(20, 2), WIDE, {}, -10).errors[0].message, /can have 32 masks/);
  assert.equal(runCode(files(9, 1), WIDE, {}).look, null);
});

test('masks: only what does something is kept', () => {
  const m = { id: 'a', type: 'linear', x0: 0, y0: 0, x1: 0, y1: 1 }, one = (adj) => cleanMasks([{ ...m, adj }])[0];
  assert.deepEqual(one({ grain: -5, vignette: 40, gradeShadowsHue: 200, lumBlue: 500, evil: 3 }).adj, { ...noAdj(), lumBlue: 100 });
  assert.ok(isFlat(one({ process: 2 }))); assert.ok(!isFlat(one({ fade: 1 }))); assert.ok(!isFlat(one({ curves: { r: [[0, 0.2], [1, 1]] } })));
});

test('looks as textures: a row each, and only curves that bend', () => {
  const { settings, rows, curves } = pack(cleanLook({ exposure: 50 }), [{ a: [1, 2, 3, 4], b: [5, 6, 7, 8], look: { curves: { rgb: [[0, 1], [1, 0]] } } }]);
  assert.deepEqual([rows, curves.length, settings.length, settings[0], settings[21], settings[80 + 21]], [2, 1, 160, 0.5, -1, 0]);
  assert.deepEqual([...settings.slice(80 + 72, 160)], [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([curves[0][3], curves[0].at(-1), curves[0][0]], [1, 0, 0]);
});

test('white balance from something grey', () => {
  assert.deepEqual(neutralise2([0.5, 0.5, 0.5]), { temperature: 0, tint: 0, limited: false });
  const { temperature, limited } = neutralise2([0.45, 0.5, 0.6]);
  assert.ok(temperature > 10 && !limited, `${temperature}`);
  assert.equal(neutralise2([0.9, 0.4, 0.05]).limited, true);
  assert.equal(neutralise2([1, 1, 1]), null); assert.equal(neutralise2([0, 0.5, 0.5]), null);
});

test('which colours a file has', async () => {
  const be = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], ascii = (s) => [...s].map((c) => c.charCodeAt(0));
  const jpeg = (icc) => { // in two parts, the second first
    const half = icc.length >> 1, part = (n, b) => [0xff, 0xe2, (b.length + 16) >> 8, (b.length + 16) & 255, ...ascii('ICC_PROFILE\0'), n, 2, ...b];
    return new Uint8Array([0xff, 0xd8, ...part(2, icc.subarray(half)), ...part(1, icc.subarray(0, half)), 0xff, 0xda]);
  };
  const png = (kind, data) => new Uint8Array([...Array(8).fill(0), ...be(data.length), ...ascii(kind), ...data, 0, 0, 0, 0]);
  const webp = (icc) => new Uint8Array([...Array(12).fill(0), ...ascii('ICCP'), ...be(icc.length).reverse(), ...icc]);
  const heif = (data) => new Uint8Array([...Array(40).fill(0), ...be(data.length + 8), ...ascii('colr'), ...data, ...Array(30).fill(0)]);
  for (const space of ['srgb', 'p3']) {
    const icc = colourProfile(space);
    assert.equal(await coloursOf(jpeg(icc), 'jpeg'), space);
    assert.equal(await coloursOf(png('iCCP', [...ascii('x\0\0'), ...deflateSync(icc)]), 'png'), space);
    assert.equal(await coloursOf(webp(icc), 'webp'), space);
    assert.equal(await coloursOf(heif([...ascii('prof'), ...icc]), 'heic'), space);
  }
  assert.equal(await coloursOf(heif([...ascii('nclx'), 0, 12, 0, 13]), 'avif'), 'p3');
  assert.equal(await coloursOf(png('cICP', [12, 13, 0, 1]), 'png'), 'p3');
  // Damaged ones count as sRGB, and nothing throws.
  const whole = jpeg(colourProfile('p3'));
  for (let i = 0; i < whole.length; i += 97) assert.ok(await coloursOf(whole.subarray(0, i), 'jpeg'));
  assert.equal(await coloursOf(png('iCCP', [...ascii('x\0\0'), 1, 2, 3]), 'png'), 'srgb');
  assert.equal(await coloursOf(new Uint8Array(9), 'gif'), 'srgb');
});
