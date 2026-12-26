import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SPOTS, cleanSpots, findSource, heal, radiusOf, sizeOf, windowOf } from '../src/lib/heal.js';
import { cleanEdits } from '../src/lib/session.js';

import { shrinkRgb } from '../src/lib/pixels.js';

// What the renderer does with its texture.
function healAll(rgb, w, h, spots) {
  const cut = (win, dx, dy) => {
    const out = new Float32Array(win.w * win.h * 3);
    for (let y = 0; y < win.h; y++) for (let x = 0; x < win.w; x++) {
      const sx = Math.min(w - 1, Math.max(0, win.x + x + dx)), sy = Math.min(h - 1, Math.max(0, win.y + y + dy));
      for (let c = 0; c < 3; c++) out[(y * win.w + x) * 3 + c] = rgb[(sy * w + sx) * 3 + c];
    }
    return out;
  };
  for (const s of spots) {
    const win = windowOf(s, w, h);
    if (!win) continue;
    const dst = cut(win, 0, 0);
    heal(dst, cut(win, win.dx, win.dy), win, s.clone);
    for (let y = 0; y < win.h; y++) rgb.set(dst.subarray(y * win.w * 3, (y + 1) * win.w * 3), ((win.y + y) * w + win.x) * 3);
  }
}

const W = 200, H = 120;
const make = (f) => { const out = new Float32Array(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f(x, y).forEach((v, c) => (out[(y * W + x) * 3 + c] = v)); return out; };
const worst = (a, b) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const spot = (x, y, r, sx, sy, clone = false) => ({ id: 'a', x: x / W, y: y / W, r: r / W, sx: sx / W, sy: sy / W, clone });
const sky = (x, y) => [0.2 + x / 500, 0.3 + y / 400, 0.5 + (x + y) / 900];
const dusty = (x, y) => (Math.hypot(x + 0.5 - 100, y + 0.5 - 60) < 7 ? [0, 0, 0] : sky(x, y));

test('a spot on a gradient disappears, although its source is brighter', () => {
  const clean = make(sky), rgb = make(dusty);
  healAll(rgb, W, H, [spot(100, 60, 12, 160, 90)]);
  assert.ok(worst(rgb, clean) < 0.004, `off by ${worst(rgb, clean)}`);
  const cloned = make(dusty); healAll(cloned, W, H, [spot(100, 60, 12, 160, 90, true)]);
  assert.ok(Math.abs(cloned[(60 * W + 100) * 3] - clean[(90 * W + 160) * 3]) < 0.003, 'clone copies as it is');
});

test('nothing outside the circle changes, also at the corners and past the edge', () => {
  for (const [x, y, sx, sy] of [[100, 60, 150, 60], [1, 1, 30, 30], [199, 119, 150, 100], [100, 60, 199, 119]]) {
    const before = make(dusty), rgb = make(dusty); healAll(rgb, W, H, [spot(x, y, 10, sx, sy)]);
    assert.ok(rgb.every(Number.isFinite));
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (Math.hypot(i + 0.5 - x, j + 0.5 - y) >= 10) assert.equal(rgb[(j * W + i) * 3], before[(j * W + i) * 3]);
  }
});

test('the source is found beside the spot, on the same kind of ground, away from other spots', () => {
  // Left half light, right half dark, the spot near the border; another speck above it.
  const f = (x, y) => (Math.hypot(x - 80, y - 60) < 5 || Math.hypot(x - 80, y - 36) < 5 ? [0, 0, 0] : x < 100 ? [0.7, 0.7, 0.7] : [0.2, 0.2, 0.2]);
  const [dx, dy] = findSource(make(f), W, H, 80, 60, 8), x = 80 + dx, y = 60 + dy;
  assert.ok(x + 8 < 100, `light side: ${x},${y}`); assert.ok(Math.hypot(dx, dy) >= 16, 'no overlap'); assert.ok(Math.hypot(x - 80, y - 36) > 12, 'not the other speck');
  const second = findSource(make(f), W, H, 80, 60, 8, (a, b) => Math.hypot(a - x, b - y) > 8); assert.ok(Math.hypot(second[0] - dx, second[1] - dy) > 7);
  assert.equal(findSource(make(f), W, H, 80, 60, 70), null, 'no room');
});

test('sizes convert both ways; saved spots are checked', () => {
  for (const s of [1, 20, 57, 100]) assert.equal(sizeOf(radiusOf(s)), s);
  const good = { id: 'a', x: 0.1, y: 0.2, r: 0.01, sx: 0.3, sy: 0.4, clone: false };
  assert.deepEqual(cleanSpots([good]), [good]); assert.deepEqual(cleanEdits({ spots: 'x' }).spots, []);
  assert.deepEqual(cleanSpots([null, 1, {}, { ...good, r: NaN }, { ...good, x: '1' }]), []);
  assert.equal(cleanSpots(Array(500).fill(good)).length, MAX_SPOTS); assert.equal(new Set(cleanSpots([good, good]).map((s) => s.id)).size, 2);
  const [s] = cleanSpots([{ ...good, x: 1e9, r: 50, evil: 1 }]); assert.equal(s.x, 1); assert.equal(s.r, 0.15); assert.ok(!('evil' in s));
});

test('shrinking averages the area a pixel covers and keeps the total', () => {
  const src = Float32Array.from({ length: 7 * 5 * 3 }, (_, i) => (i * 31) % 17), out = shrinkRgb(src, 7, 5, 3, 2), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  assert.equal(out.length, 18); assert.ok(Math.abs(mean(out) - mean(src)) < 1e-4);
  assert.deepEqual([...shrinkRgb(new Float32Array([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]), 4, 1, 2, 1)], [0.5, 0.5, 0.5, 2.5, 2.5, 2.5]);
  assert.equal(shrinkRgb(src, 7, 5, 7, 5), src);
});
