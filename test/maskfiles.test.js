import test from 'node:test';
import assert from 'node:assert/strict';
import { blank, cleanCode, followMasks, followSliders, freshCode, isMask, joinMasks, mixCode, replaceLook, runCode, sameMasks } from '../src/lib/code.js';
import { complete } from '../src/lib/editor.js';
import { cleanEdits } from '../src/lib/library.js';
import { MASK_SLIDERS, MAX_MASKS, cleanMasks } from '../src/lib/masks.js';
import { NEUTRAL_LOOK } from '../src/lib/presets.js';
import { MASK_SETTINGS } from '../src/engine/index.js';
import { file as whole } from './aureliano.js';

const WIDE = { width: 6000, height: 4000 }, TALL = { width: 4000, height: 6000 };
const f = (file, spec, kind = 'Mask') => ({ file, text: whole(spec, file.replace(/\W/g, '-'), kind), values: {}, known: [] });
const SKY = f('sky.yaml', 'linear:\n  from: [50%, 0%]\n  to: [50%, 40%]   # horizon\nlook:\n  exposure: = -30\n');
const SPOT = f('spot.yaml', 'radial:\n  at: [25%, 50%]\n  size: 40%\n  turn: 90\ninvert: true\n');
const BASE = f('base.yaml', 'look:\n  contrast: 9\n', 'Preset');
const code = (files, photo = WIDE) => { const r = runCode(files, photo, {}); assert.deepEqual(r.errors, []); return { files, look: r.look, masks: r.masks }; };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('files and the Masks tab have the same sliders', () => {
  assert.deepEqual(MASK_SETTINGS.map((s) => s.key).sort(), MASK_SLIDERS.map(([k]) => k).sort());
});

test('places in % land on the same part of any photo', () => {
  const [w, , ] = runCode([SKY, SPOT], WIDE, {}).masks, [t, r] = runCode([SKY, SPOT], TALL, {}).masks;
  close(w.x1, 0.5); close(w.y1, 0.4 * 2 / 3); close(t.x1, 0.5 * 2 / 3); close(t.y1, 0.4);
  close(r.rx, 0.2); close(r.ry, 0.2); close(r.turn, Math.PI / 2);
  assert.deepEqual([w.adj.exposure, w.name, w.file, r.invert], [-30, 'sky-yaml', 'sky.yaml', true]);
  assert.deepEqual(cleanMasks([w, r]), [w, r], 'stored and read back the same');
});

test('a moved handle or slider changes its own part of its own file', () => {
  const c = code([BASE, SKY, SPOT]), moved = c.masks.map((m) => (m.file === 'sky.yaml' ? { ...m, y1: 0.33333, adj: { ...m.adj, dehaze: 5 } } : m));
  assert.ok(!sameMasks(moved, c.masks, WIDE));
  const next = followMasks(c, moved, WIDE, {});
  assert.equal(next.files[1].text, SKY.text.replace('[50%, 40%]', '[50%, 50%]') + '    dehaze: 5\n');
  assert.deepEqual([next.files[0], next.files[2], next.look], [c.files[0], c.files[2], c.look]);
  assert.ok(sameMasks(next.masks, moved, WIDE), 'rounding is no difference');
  assert.equal(followMasks(c, c.masks, WIDE, {}).files[1].text, SKY.text);
  assert.equal(followMasks({ ...c, files: [{ ...SKY, text: `${SKY.text}x` }] }, moved, WIDE, {}), null);
});

test('masks drawn by hand count too, and one turned off stays off', () => {
  const hand = Array.from({ length: MAX_MASKS - 1 }, () => ({ id: Math.random().toString(36), type: 'brush', on: true }));
  assert.match(runCode([SKY, SPOT], WIDE, {}, 1).errors[0].message, /8 masks, those drawn by hand/);
  const { masks } = runCode([SKY], WIDE, {}, 1), all = joinMasks([...hand, { ...masks[0], on: false }], masks);
  assert.deepEqual([all.length, all.at(-1).on], [MAX_MASKS, false]);
});

test('a slider of the photo never lands in a mask', () => {
  const c = code([SKY]), next = followSliders(c, { ...c.look, contrast: 7 }, WIDE, {});
  assert.deepEqual(next.files.map((x) => x.file), ['photo.yaml', 'sky.yaml']);
  assert.match(next.files[0].text, /contrast: 7/);
  assert.equal(followSliders(code([BASE, SKY]), { ...NEUTRAL_LOOK, contrast: 9, grain: 3 }, WIDE, {}).files.length, 2);
});

test('a preset or pasted settings leave mask files on the photo', () => {
  const look = { ...NEUTRAL_LOOK, contrast: 3 };
  assert.deepEqual(replaceLook(code([BASE, SKY]), look).files.map((x) => x.file), ['photo.yaml', 'sky.yaml']);
  assert.deepEqual(replaceLook(code([BASE, SKY]), NEUTRAL_LOOK).files.map((x) => x.file), ['sky.yaml']);
  assert.equal(replaceLook(code([BASE]), look), null);
  assert.equal(replaceLook(null, look), null);
});

test('written again from the photo', () => {
  const c = code([BASE, SKY, SPOT]), next = freshCode(c.look, c.masks, WIDE);
  assert.ok(sameMasks(runCode(next.files, WIDE, {}).masks, c.masks, WIDE));
  assert.equal(freshCode(c.look, [], WIDE), null);
});

test('copying: presets and masks each only when chosen', () => {
  const from = { adj: NEUTRAL_LOOK, code: code([f('sky.yaml', 'look:\n  contrast: 1\n', 'Preset')]) }, to = { adj: { ...NEUTRAL_LOOK, grain: 4 }, code: code([BASE, SKY]) };
  const names = (what, a = to, b = from) => mixCode(a, b, what)?.files.map((x) => `${x.file} ${isMask(x)}`) ?? null;
  assert.deepEqual(names({}), ['base.yaml false', 'sky.yaml true']);
  assert.deepEqual(names({ look: true }), ['sky-2.yaml false', 'sky.yaml true'], 'no two files with one path');
  assert.deepEqual(names({ masks: true }), ['base.yaml false']);
  assert.deepEqual(names({ look: true, masks: true }), ['sky.yaml false']);
  assert.deepEqual(names({ masks: true }, { adj: { ...NEUTRAL_LOOK, grain: 4 }, code: null }, to), ['photo.yaml false', 'sky.yaml true']);
  assert.equal(names({ look: true }, { adj: NEUTRAL_LOOK, code: null }, { adj: NEUTRAL_LOOK, code: null }), null);
});

test('storage: masks of files that are not there are dropped', () => {
  const c = code([SKY]), { file, name, ...hand } = { ...c.masks[0], id: 'hand' };
  const e = cleanEdits({ adj: c.look, masks: [...c.masks, { ...c.masks[0], id: 'other', file: 'gone.yaml' }, hand], code: c });
  assert.deepEqual(e.masks.map((m) => m.file ?? 'hand'), ['sky.yaml', 'hand']);
  assert.deepEqual(cleanCode({ ...c, masks: 'x' }).masks, []);
});

test('a new mask file works at once; suggestions know masks', () => {
  assert.equal(runCode([{ file: 'a.yaml', text: blank('a.yaml', 'Mask'), values: {} }], WIDE, {}).masks.length, 1);
  const at = (spec) => { const t = whole(spec, 'a', 'Mask').replace(/\n$/, ''); return (complete(t, t.length)?.items ?? complete(t, t.length)?.list ?? []).map((i) => i.label); };
  assert.ok(at('li').includes('linear'));
  assert.ok(at('linear:\n  fr').includes('from'));
  assert.ok(at('look:\n  exp').includes('exposure') && !at('look:\n  gra').includes('grain'));
});
