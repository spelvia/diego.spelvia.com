import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sniff, safeBaseName } from '../src/lib/image.js';
import { fitScale, pan, photoBox, visible, zoomTo } from '../src/lib/view.js';
import { FULL, covered, fitCrop, limitCrop, sourceMap, outputSize, rotateCW, rotateCCW, flipH, flipV } from '../src/lib/geometry.js';

const b = (...x) => Uint8Array.from([...x, ...Array(32).fill(0)]).subarray(0, 32);
const s = (str, at = 0) => { const a = new Uint8Array(32); [...str].forEach((c, i) => (a[at + i] = c.charCodeAt(0))); return a; };

test('sniff identifies formats by magic bytes', () => {
  assert.equal(sniff(b(0xff, 0xd8, 0xff, 0xe0)), 'jpeg');
  assert.equal(sniff(b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'png');
  assert.equal(sniff(s('GIF89a')), 'gif');
  const w = s('RIFF'); w.set(s('WEBP').subarray(0, 4), 8); assert.equal(sniff(w), 'webp');
  const a = s('ftypavif', 4); assert.equal(sniff(a), 'avif');
  assert.equal(sniff(s('<svg xmlns')), null);
  assert.equal(sniff(s('<html>')), null);
  assert.equal(sniff(s('fake\n')), null);
});

test('safeBaseName strips paths, extensions and odd characters', () => {
  assert.equal(safeBaseName('../../etc/passwd.jpg'), 'etcpasswd');
  assert.equal(safeBaseName('My Photo (1).HEIC'), 'My-Photo-1');
  assert.equal(safeBaseName('<script>.png'), 'script');
  assert.equal(safeBaseName(''), 'image');
  assert.equal(safeBaseName('x'.repeat(300) + '.png').length, 80);
});

const near = (a, e) => a.forEach((v, i) => assert.ok(Math.abs(v - e[i]) < 1e-9, `${a} vs ${e}`));
const at = (m, x, y) => [m.origin[0] + m.ax[0] * x + m.ay[0] * y, m.origin[1] + m.ax[1] * x + m.ay[1] * y];
const g0 = { rot: 0, fh: false, fv: false, angle: 0, crop: { ...FULL } };

test('identity maps output to source', () => {
  const m = sourceMap(g0);
  near(at(m, 0, 0), [0, 0]); near(at(m, 1, 1), [1, 1]);
});

test('rotate CW: output top-left shows source bottom-left', () => {
  const m = sourceMap(rotateCW(g0));
  near(at(m, 0, 0), [0, 1]); near(at(m, 1, 0), [0, 0]); near(at(m, 0, 1), [1, 1]);
  assert.deepEqual(outputSize(rotateCW(g0), 400, 300), { w: 300, h: 400 });
});

test('four rotations and double flips are identity', () => {
  let g = g0; for (let i = 0; i < 4; i++) g = rotateCW(g);
  assert.deepEqual(g, g0);
  assert.deepEqual(rotateCCW(rotateCW(g0)), g0);
  assert.deepEqual(flipH(flipH(g0)), g0);
  assert.deepEqual(flipV(flipV(g0)), g0);
});

test('flip then rotate matches visual expectation', () => {
  // Flip H, then rotate CW: output top-left = flipped image's bottom-left = source bottom-right.
  const m = sourceMap(rotateCW(flipH(g0)));
  near(at(m, 0, 0), [1, 1]);
});

test('crop follows the image through rotation', () => {
  const g = { ...g0, crop: { x: 0, y: 0, w: 0.5, h: 0.25 } }; // top-left strip
  const r = rotateCW(g);
  near(Object.values(r.crop), [0.75, 0, 0.25, 0.5]); // now along the top-right
  near(at(sourceMap(g), 0, 0), at(sourceMap(r), 1, 0));  // same source corner
  assert.deepEqual(outputSize(g, 400, 400), { w: 200, h: 100 });
  assert.deepEqual(outputSize(r, 400, 400), { w: 100, h: 200 });
});

test('zoom keeps the point under the cursor, and panning stops at the edges', () => {
  const size = { w: 4000, h: 3000 }, stage = { w: 800, h: 600 }, pad = { x: 30, top: 30, bottom: 50 }, dpr = 2;
  const fit = fitScale(size, stage, pad), b0 = photoBox(size, stage, pad, null, dpr);
  assert.ok(b0.x >= 30 && b0.y >= 30 && b0.y + b0.h <= 550.5);
  assert.equal(visible(b0, stage, dpr).part.w.toFixed(2), '1.00');
  const under = (b, x, y) => [(x - b.x) / b.w, (y - b.y) / b.h];
  const z = zoomTo(b0, stage, 0.5, 300, 250, fit, dpr), b1 = photoBox(size, stage, pad, z, dpr);
  under(b0, 300, 250).forEach((v, i) => assert.ok(Math.abs(v - under(b1, 300, 250)[i]) < 1e-3));
  // 100% (0.5 CSS px at dpr 2): one canvas pixel per photo pixel, on whole pixels.
  const v = visible(b1, stage, dpr);
  assert.equal(v.px, 1600); assert.ok(Math.abs(v.part.w * 4000 - 1600) < 1e-6);
  assert.ok(Math.abs(v.part.x * 4000 - Math.round(v.part.x * 4000)) < 1e-6);
  const far = photoBox(size, stage, pad, pan(z, b1, stage, 1e5, -1e5), dpr);
  assert.equal(far.x, 0); assert.equal(far.y + far.h, 600);
  assert.equal(zoomTo(b1, stage, 0.01, 0, 0, fit, dpr), null);
});

test('straighten turns the photo about its centre, by the right amount and way', () => {
  const size = { w: 400, h: 300 }, m = sourceMap({ ...g0, angle: 10 }, FULL, size);
  near(at(m, 0.5, 0.5), [0.5, 0.5]);
  // A level line in the source must fall to the right on screen when turned clockwise.
  const px = (x, y) => { const [u, v] = at(m, x, y); return [u * 400, v * 300]; };
  const [a, b] = [px(0.25, 0.5), px(0.75, 0.5)];
  assert.ok(Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI + 10) < 1e-9);
  assert.ok(Math.abs(Math.hypot(b[0] - a[0], b[1] - a[1]) - 200) < 1e-9, 'no stretching');
});

test('straighten is the same picture before or after turning and flipping', () => {
  const g = { ...g0, angle: 7, crop: { x: 0.2, y: 0.3, w: 0.4, h: 0.3 } }, size = { w: 400, h: 300 };
  const p = (g, x, y) => at(sourceMap(g, g.crop, size), x, y);
  near(p(g, 0, 0), p(rotateCW(g), 1, 0)); near(p(g, 1, 0), p(rotateCW(g), 1, 1));
  near(p(g, 0, 0), p(flipH(g), 1, 0)); near(p(g, 0.3, 0.8), p(flipV(g), 0.3, 0.2));
});

test('crops never reach past a straightened photo', () => {
  for (const angle of [-45, -8, 0.1, 3, 30]) for (const ratio of [1.5, 0.66]) {
    const c = fitCrop(FULL, angle, ratio);
    assert.ok(covered(c, angle, ratio) && c.w > 0.3, `${angle} ${JSON.stringify(c)}`);
    assert.ok(Math.abs(c.w / c.h - 1) < 1e-6, 'keeps its shape');
    assert.ok(!covered({ x: c.x - 0.01, y: c.y - 0.01, w: c.w + 0.02, h: c.h + 0.02 }, angle, ratio), 'as large as possible');
    assert.ok(covered(limitCrop(c, { ...c, x: 0, y: 0 }, angle, ratio), angle, ratio));
    assert.ok(covered(fitCrop({ x: 0, y: 0, w: 0.1, h: 0.1 }, angle, ratio), angle, ratio), 'corner box');
  }
  assert.deepEqual(fitCrop(FULL, 0, 1.5), { ...FULL });
});
