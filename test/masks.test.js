import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MASK_SLIDERS, MORE_MASKS, cleanMasks, newMask, noAdj, paint, photoSpace, strength } from '../src/lib/masks.js';
import { flipH, freshGeo, rotateCW, sourceMap } from '../src/lib/geometry.js';
import { cleanEdits } from '../src/lib/library.js';

const stroke = (pts, more = {}) => ({ r: 0.05, soft: 0, erase: false, pts, ...more });
const at = (m, x, y) => m.data[Math.floor(y * 1024) * m.w + Math.floor(x * 1024)];

test('stage and photo points convert both ways, whatever the crop, turn and flip', () => {
  let g = { ...freshGeo(), angle: 7, crop: { x: 0.2, y: 0.25, w: 0.5, h: 0.4 } };
  for (const geo of [g, rotateCW(g), flipH(rotateCW(g))]) {
    const turned = geo.rot % 2, size = turned ? [800 * geo.crop.w, 1200 * geo.crop.h] : [1200 * geo.crop.w, 800 * geo.crop.h];
    const s = photoSpace(sourceMap(geo, geo.crop, { w: 1200, h: 800 }), { x: 30, y: 40, w: size[0] * 0.5, h: size[1] * 0.5, s: 0.5 }, 1200, 800);
    const [x, y] = s.fromStage(77, 99), [a, b] = s.toStage(x, y);
    assert.ok(Math.abs(a - 77) < 1e-6 && Math.abs(b - 99) < 1e-6);
    const [x2, y2] = s.fromStage(87, 99);
    assert.ok(Math.abs(Math.hypot(x2 - x, y2 - y) - 10 * s.unit) < 1e-6, 'lengths are kept: circles stay round');
  }
});

test('strength: linear fades from its first line to its second, radial from its middle', () => {
  const l = { type: 'linear', x0: 0, y0: 0.2, x1: 0, y1: 0.6 };
  assert.equal(strength(l, 0.7, 0.1), 1); assert.equal(strength(l, 0.7, 0.7), 0); assert.ok(Math.abs(strength(l, 0.3, 0.4) - 0.5) < 1e-6);
  assert.equal(strength({ ...l, invert: true }, 0.7, 0.1), 0);
  const r = { type: 'radial', cx: 0.5, cy: 0.5, rx: 0.4, ry: 0.1, turn: Math.PI / 2, feather: 20 };
  assert.equal(strength(r, 0.5, 0.8), 1, 'turned: long side is up and down'); assert.equal(strength(r, 0.8, 0.5), 0);
});

test('painting: a line covers its path, erasing removes it, a crossing does not double', () => {
  const line = paint([stroke([0.2, 0.3, 0.6, 0.3])], 1.5);
  assert.deepEqual([line.w, line.h], [1024, 683]);
  assert.equal(at(line, 0.4, 0.3), 255); assert.equal(at(line, 0.4, 0.34), 255); assert.equal(at(line, 0.4, 0.4), 0); assert.equal(at(line, 0.7, 0.3), 0);
  const cut = paint([stroke([0.2, 0.3, 0.6, 0.3]), stroke([0.4, 0.3], { erase: true })], 1.5);
  assert.equal(at(cut, 0.4, 0.3), 0); assert.equal(at(cut, 0.25, 0.3), 255);
  const soft = paint([stroke([0.2, 0.3, 0.6, 0.3, 0.2, 0.3], { soft: 100 })], 1.5), once = paint([stroke([0.2, 0.3, 0.6, 0.3], { soft: 100 })], 1.5);
  assert.equal(at(soft, 0.4, 0.32), at(once, 0.4, 0.32));
});

test('painting while the stroke grows gives the same mask as painting it at once', () => {
  let seed = 3; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const done = [];
  for (let k = 0; k < 5; k++) {
    const pts = Array.from({ length: 24 }, rnd), more = { soft: 70, erase: k === 3, r: 0.03 + k * 0.01 };
    let grown;
    for (let n = 2; n <= 24; n += 2 + 2 * (n % 3)) grown = paint([...done, stroke(pts.slice(0, n), more)], 1.3);
    grown = paint([...done, stroke(pts, more)], 1.3);
    done.push(stroke(pts, more));
    paint([], 1.3); paint([stroke([0.1, 0.1])], 0.7); // another mask in between
    const whole = paint(done.map((s) => ({ ...s })), 1.3);
    assert.ok(Buffer.from(grown.data).equals(Buffer.from(whole.data)), `stroke ${k}`);
  }
});

test('saved masks are checked', () => {
  const good = { id: 'a', type: 'linear', on: true, invert: false, adj: { ...noAdj(), exposure: 20 }, x0: 0, y0: 0, x1: 0, y1: 1 };
  assert.deepEqual(cleanMasks([good]), [good]);
  assert.deepEqual(cleanMasks('x'), []);
  assert.deepEqual(cleanMasks([null, 5, { type: '__proto__' }, { type: 'constructor' }, { ...good, x0: NaN }, { ...good, type: 'radial' }]), []);
  assert.equal(cleanMasks(Array(50).fill(good)).length, MORE_MASKS);
  assert.equal(new Set(cleanMasks([good, good]).map((m) => m.id)).size, 2, 'ids are unique');
  const [m] = cleanMasks([{ ...good, adj: { exposure: 1e9, evil: 1, contrast: '5' } }]);
  assert.deepEqual(Object.keys(m.adj), MASK_SLIDERS.map(([k]) => k)); assert.equal(m.adj.exposure, 100); assert.equal(m.adj.contrast, 0);
  const [b] = cleanMasks([{ type: 'brush', strokes: [stroke([0.1, 0.2]), stroke([0.1]), stroke([0, 'x']), { pts: [0, 0] }, null, stroke(Array(99999).fill(0.5))] }]);
  assert.equal(b.strokes.length, 2); assert.equal(b.strokes[1].pts.length, 4000);
  assert.deepEqual(cleanEdits({}).masks, []);
});

test('a new mask lies in the visible part', () => {
  const s = photoSpace(sourceMap(freshGeo()), { x: 0, y: 0, w: 600, h: 400, s: 0.5 }, 1200, 800), view = { x: 100, y: 100, w: 200, h: 100 };
  const r = newMask('radial', s, view), [x, y] = s.toStage(r.cx, r.cy);
  assert.deepEqual([Math.round(x), Math.round(y)], [200, 150]);
  for (const t of ['brush', 'linear', 'radial']) { const m = newMask(t, s, view); assert.deepEqual(cleanMasks([m]), [m]); }
});
