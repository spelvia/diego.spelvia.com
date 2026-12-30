// White balance in Kelvin, from the numbers to files, sliders and masks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, codeFor, followMasks, followSliders, runCode } from '../src/lib/code.js';
import { complete } from '../src/lib/editor.js';
import { KELVIN, balance, cleanKelvin, scaleKelvin, whiteOf, withKelvin } from '../src/lib/kelvin.js';
import { cleanEdits } from '../src/lib/library.js';
import { cleanMasks, isFlat, noAdj } from '../src/lib/masks.js';
import { NEUTRAL_LOOK, cleanLook, drawnWith, sameLook, scaleLook } from '../src/lib/presets.js';
import { pack } from '../src/lib/process2.js';
import { MORE_SETTINGS } from '../src/engine/index.js';

const WIDE = { width: 300, height: 200 }, f = (file, text) => ({ file, text, values: {}, known: [] });
const near = (a, b, by) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${a} is not ${b}`));

test('the numbers are those of the engine, and the colours those of the books', () => {
  const { min, max, rest } = MORE_SETTINGS.find((s) => s.key === 'kelvin');
  assert.deepEqual({ min, max, rest }, KELVIN);
  near(whiteOf(2856), [0.4476, 0.4074], 4e-4); // lamp A
  near(whiteOf(5003), [0.3457, 0.3585], 4e-4); near(whiteOf(6504), [0.3127, 0.329], 4e-4); near(whiteOf(7504), [0.299, 0.3149], 4e-4); // D50, D65, D75
});

test('6500 is exactly nothing, and more is always warmer', () => {
  assert.deepEqual([balance(6500), balance(undefined)], [[0, 0, 0], [0, 0, 0]]);
  let last = Infinity;
  for (let k = KELVIN.min; k <= KELVIN.max; k += 10) {
    const b = balance(k); assert.ok(b.every((v) => Number.isFinite(v) && Math.abs(v) < 3.1), `${k}`);
    assert.ok(b[2] < last, `${k}`); last = b[2];
  }
});

test('a number that is none does nothing', () => {
  for (const bad of [NaN, Infinity, -Infinity, 0, -5000, 1999, 12001, 1e300, '4000', null, [4000], {}, true, undefined, 6500]) {
    assert.equal(cleanKelvin(bad), undefined);
    assert.ok(!('kelvin' in cleanLook({ process: 2, kelvin: bad })) && !('kelvin' in withKelvin({ kelvin: 4000 }, bad)));
    assert.deepEqual(balance(bad), [0, 0, 0]);
  }
  assert.equal(cleanLook({ process: 2, kelvin: 4000.4 }).kelvin, 4000);
});

test('it is only there with process 2, and only when it does something', () => {
  assert.equal(cleanLook({ kelvin: 4000 }).kelvin, undefined);
  const look = cleanLook({ process: 2, kelvin: 4000 });
  assert.equal(drawnWith(1, look).kelvin, undefined); assert.equal(drawnWith(2, look).kelvin, 4000);
  assert.ok(!sameLook(look, drawnWith(2, NEUTRAL_LOOK)));
  assert.equal(cleanEdits({ adj: look }).adj.kelvin, 4000);
  assert.deepEqual([scaleLook(look, 0).kelvin, scaleLook(look, 1).kelvin, scaleKelvin(4000, 0.5), scaleKelvin(2000, 2), scaleKelvin(12000, 2)], [undefined, 4000, 4952, 2000, 12000]);
});

test('looks without it are packed as before', () => {
  const at = [59, 63, 67], { settings } = pack(cleanLook({ process: 2, temperature: 40, gradeShadowsSat: 30 }), []);
  assert.deepEqual(at.map((i) => settings[i]), [0, 0, 0]);
  near(at.map((i) => pack(cleanLook({ process: 2, kelvin: 4000 }), []).settings[i]), balance(4000), 1e-6);
});

test('files: written, read, and changed by the slider in their own line', () => {
  const look = cleanLook({ process: 2, kelvin: 3400 }), files = [f('photo.yaml', codeFor(look))];
  assert.match(files[0].text, /^ {4}kelvin: 3400$/m);
  assert.deepEqual(runCode(files, WIDE, {}).look, look);
  const next = followSliders({ files, look }, { ...look, kelvin: 8000 }, WIDE, {});
  assert.equal(next.files[0].text, files[0].text.replace('3400', '8000'));
  const none = followSliders({ files, look }, withKelvin(look, 6500), WIDE, {});
  assert.equal(runCode(none.files, WIDE, {}).look.kelvin ?? 6500, 6500);
  assert.match(runCode([f('a.yaml', codeFor(look).replace('process: 2', 'process: 1'))], WIDE, {}).errors[0].message, /needs "process: 2"/);
  assert.equal(cleanLook(runCode([f('a.yaml', codeFor(look).replace('3400', '1e9'))], WIDE, {}).look).kelvin, undefined);
});

test('the slider never writes it into a file made for process 1', () => {
  const old = f('old.yaml', codeFor(cleanLook({ contrast: 9 }), 'old')), now = f('new.yaml', codeFor(cleanLook({ process: 2, fade: 5 }), 'new'));
  for (const files of [[now, old], [old, now]]) {
    const { look, errors } = runCode(files, WIDE, {}); assert.deepEqual(errors, []);
    const next = followSliders({ files, look }, { ...look, kelvin: 5000 }, WIDE, {});
    const r = runCode(next.files, WIDE, {});
    assert.deepEqual(r.errors, []); assert.equal(r.look.kelvin, 5000);
    assert.equal(next.files.find((x) => x.file === 'old.yaml').text, old.text);
  }
});

test('masks can have it, and it is written back', () => {
  const file = f('lamp.yaml', blank('lamp.yaml', 'Mask', 2).replace('exposure: -20', 'kelvin: 3000')), { masks, look, errors } = runCode([file], WIDE, {});
  assert.deepEqual([errors, masks[0].adj.kelvin], [[], 3000]);
  assert.deepEqual(cleanMasks(masks), masks); assert.ok(!isFlat(masks[0]));
  assert.ok(isFlat(cleanMasks([{ ...masks[0], adj: { ...noAdj(), process: 2, kelvin: 6500 } }])[0]));
  for (const k of [4500, 6500]) {
    const next = followMasks({ files: [file], look, masks }, [{ ...masks[0], adj: withKelvin(masks[0].adj, k) }], WIDE, {});
    assert.equal(next.masks[0].adj.kelvin ?? 6500, k); assert.match(next.files[0].text, new RegExp(`kelvin: ${k}`));
  }
});

test('the editor offers it', () => {
  const text = codeFor(cleanLook({ process: 2, fade: 5 })).replace('fade: 5', 'kel');
  assert.ok(JSON.stringify(complete(text, text.indexOf('kel') + 3, {}) ?? '').includes('kelvin'));
});
