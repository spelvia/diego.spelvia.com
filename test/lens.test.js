import assert from 'node:assert/strict';
import test from 'node:test';
import { FULL, coverage, fitCrop, flipH, flipV, freshGeo, limitCrop, mapPoint, partMap, readyGeo, rotateCW, sourceMap, unmapPoint } from '../src/lib/geometry.js';
import { photoSpace } from '../src/lib/masks.js';

const size = { w: 1200, h: 800 }, near = (a, b, e = 1e-6) => b.forEach((v, i) => assert.ok(Math.abs(v - a[i]) < e, `${a} != ${b}`));
const geo = (o) => ({ ...freshGeo(), ...o, lens: { ...freshGeo().lens, ...o.lens }, tilt: { v: 0, h: 0, ...o.tilt } });
const CASES = [geo({}), geo({ angle: 7 }), geo({ tilt: { v: 60 } }), geo({ tilt: { v: -100, h: 100 }, angle: -20 }), geo({ lens: { bend: 100 } }), geo({ lens: { bend: -100 } }),
  geo({ rot: 1, fh: true, angle: 5, tilt: { v: 40, h: -30 }, lens: { bend: -60 }, crop: { x: 0.2, y: 0.3, w: 0.5, h: 0.4 } })];

test('the map and its way back agree, also for a part of the output', () => {
  for (const g of CASES) {
    const m = sourceMap(g, g.crop, size);
    for (const [u, v] of [[0, 0], [1, 0], [0.5, 0.5], [0.13, 0.86], [1, 1]]) {
      const back = unmapPoint(m, ...mapPoint(m, u, v)); near(back, [u, v]); assert.ok(back[2] > 0.1);
      const p = { x: 0.25, y: 0.5, w: 0.5, h: 0.25 }; near(mapPoint(partMap(m, p), u, v), mapPoint(m, p.x + u * p.w, p.y + v * p.h), 1e-9);
    }
  }
});

test('the middle stays; + straightens lines that bow outward, and widens the top or the right', () => {
  for (const g of CASES.slice(0, 6)) near(mapPoint(sourceMap(g, FULL, size), 0.5, 0.5), [0.5, 0.5]);
  const top = (g) => mapPoint(sourceMap(g, FULL, size), 0, 0), wide = (g, v) => mapPoint(sourceMap(g, FULL, size), 1, v)[0] - mapPoint(sourceMap(g, FULL, size), 0, v)[0];
  assert.ok(top(geo({ lens: { bend: 50 } }))[0] > 0.02, 'corners are fetched from further in'); assert.ok(top(geo({ lens: { bend: -50 } }))[0] < -0.02);
  const t = geo({ tilt: { v: 50 } }); assert.ok(wide(t, 0) < 0.9 && wide(t, 1) > 1.1, 'less of the photo fills the top');
  const m = sourceMap(geo({ tilt: { h: 50 } }), FULL, size); assert.ok(mapPoint(m, 1, 1)[1] - mapPoint(m, 1, 0)[1] < 0.9);
});

test('turning and flipping keep the tilted picture', () => {
  const g = geo({ angle: 6, tilt: { v: 35, h: -70 }, lens: { bend: 40 }, crop: { x: 0.2, y: 0.25, w: 0.5, h: 0.4 } }), at = (k, u, v) => mapPoint(sourceMap(k, k.crop, size), u, v);
  for (const [u, v] of [[0, 0], [0.9, 0.2], [0.4, 1]]) { near(at(rotateCW(g), 1 - v, u), at(g, u, v)); near(at(flipH(g), 1 - u, v), at(g, u, v)); near(at(flipV(g), u, 1 - v), at(g, u, v)); }
  assert.deepEqual(rotateCW(rotateCW(rotateCW(rotateCW(g)))).tilt, g.tilt);
});

test('the crop is shrunk to what is covered, as little as possible, and comes back', () => {
  for (const g of CASES.slice(1)) {
    const r = readyGeo(g, size.w, size.h), ok = coverage(g, size.w, size.h), m = sourceMap(r, r.crop, size);
    for (let i = 0; i <= 40; i++) for (const [u, v] of [[i / 40, 0], [i / 40, 1], [0, i / 40], [1, i / 40]]) { const p = mapPoint(m, u, v); assert.ok(Math.min(...p) > -1e-3 && Math.max(...p) < 1.001, `${p}`); }
    assert.ok(r.crop.w > 0.15); near(Object.values(readyGeo(r, size.w, size.h).crop), Object.values(r.crop), 1e-6);
    const c = r.crop, more = { x: c.x - c.w * 0.01, y: c.y - c.h * 0.01, w: c.w * 1.02, h: c.h * 1.02 }; if (c.w < g.crop.w - 1e-6) assert.ok(!ok(more), 'as large as possible');
    assert.ok(ok(limitCrop(c, FULL, ok)));
  }
  const g = geo({ tilt: { v: 80 }, fill: false }); assert.equal(readyGeo(g, 1200, 800), g, 'empty edges are allowed'); assert.ok(coverage(g, 1200, 800)(FULL) && !coverage(g, 1200, 800)({ ...FULL, x: 0.1 })); assert.equal(sourceMap(g, FULL, size).edges, true);
  assert.deepEqual(readyGeo({ ...g, tilt: { v: 0, h: 0 }, fill: true }, 1200, 800).crop, { ...FULL }); assert.deepEqual(fitCrop(FULL, coverage(geo({ lens: { bend: 100 } }), 1200, 800)), { ...FULL }, 'nothing empty when corners move out');
});

test('points on the stage and on a warped photo', () => {
  for (const g of CASES) {
    const m = sourceMap(g, g.crop, size), box = { x: 30, y: 40, w: 600, h: 400, s: 0.5 }, s = photoSpace(m, box, 1200, 800);
    for (const p of [[330, 240], [100, 90], [600, 400]]) {
      const q = s.fromStage(...p); near(s.toStage(...q), p, 1e-3);
      const e = 1e-4, a = s.toStage(q[0] + e, q[1]), b = s.toStage(q[0], q[1] + e), area = Math.abs((a[0] - p[0]) * (b[1] - p[1]) - (a[1] - p[1]) * (b[0] - p[0])); assert.ok(Math.abs(Math.sqrt(area) * s.unitAt(...q) / e - 1) < 0.02 || s.straight);
    }
    const line = s.across(0.5, 0.3, 1, 0); assert.ok(line.length >= 2 && line.flat().every(Number.isFinite));
  }
});
