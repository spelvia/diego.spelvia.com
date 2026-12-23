import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sniff, safeBaseName } from '../src/lib/image.js';
import { FULL, sourceMap, outputSize, rotateCW, rotateCCW, flipH, flipV } from '../src/lib/geometry.js';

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
const g0 = { rot: 0, fh: false, fv: false, crop: { ...FULL } };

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
