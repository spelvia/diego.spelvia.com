import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxMean, coarseMap, fineMap, guided } from '../src/lib/local.js';

const grey = (w, h, f) => { const out = new Float32Array(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.fill(f(x, y), (y * w + x) * 3, (y * w + x) * 3 + 3); return out; };

test('boxMean equals a plain average, also at the borders', () => {
  const w = 9, h = 7, src = Float32Array.from({ length: w * h }, (_, i) => (i * 37) % 11);
  for (const r of [1, 2, 5, 20]) {
    const got = boxMean(src, w, h, r);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let j = Math.max(0, y - r); j <= Math.min(h - 1, y + r); j++) for (let i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) { s += src[j * w + i]; n++; }
      assert.ok(Math.abs(got[y * w + x] - s / n) < 1e-4, `r=${r} ${x},${y}`);
    }
  }
});

test('surroundings: flat areas are unchanged, ripples are smoothed, a strong edge is kept', () => {
  const w = 120, h = 40, I = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) I[y * w + x] = x < 60 ? 0.2 + 0.04 * (x % 2) : 0.9;
  const { a, b } = guided(I, I, w, h, 5, 0.004), base = (x) => a[20 * w + x] * I[20 * w + x] + b[20 * w + x];
  assert.ok(Math.abs(base(100) - 0.9) < 1e-3);
  assert.ok(Math.abs(base(20) - base(21)) < 0.01, 'ripple gone');
  assert.ok(base(56) < 0.3 && base(63) > 0.8, `edge kept, so no halo: ${base(56)} ${base(63)}`);
});

test('haze: found where the darkest channel is lifted, with its colour', () => {
  // Left: clear, with black detail. Right: veiled by bluish white.
  const w = 200, h = 100, rgb = new Float32Array(w * h * 3), air = [0.8, 0.85, 0.9];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) {
    const scene = ((x >> 1) + (y >> 1)) % 2 ? 0.05 : 0.6, t = x < 100 ? 1 : x < 190 ? 0.4 : 0;
    rgb[(y * w + x) * 3 + k] = scene * t + air[k] * (1 - t);
  }
  const { data, air: found } = coarseMap(rgb, w, h), haze = (x) => { const i = 50 * w + x, I = 0.2126 * rgb[i * 3] + 0.7152 * rgb[i * 3 + 1] + 0.0722 * rgb[i * 3 + 2]; return data[i * 4 + 2] * I + data[i * 4 + 3]; };
  assert.ok(haze(40) < 0.15 && haze(145) > 0.45, `${haze(40)} ${haze(145)}`);
  found.forEach((v, k) => assert.ok(Math.abs(v - air[k]) < 0.05));
});

test('maps never contain broken numbers', () => {
  for (const f of [() => 0, () => 1, (x) => x % 2]) for (const [w, h] of [[1, 1], [3, 50], [64, 48]]) {
    const rgb = grey(w, h, f);
    assert.ok(fineMap(rgb, w, h).every(Number.isFinite)); assert.ok(coarseMap(rgb, w, h).data.every(Number.isFinite));
  }
});
