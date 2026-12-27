// Lens and perspective, measured on the picture: photos are made with a known
// fault, and the export has to come out straight. Run `npm run build` first, or
// `npm run test:app -- lens`.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeBmp } from '../fixtures.mjs';
import { sleep } from './harness.mjs';
import { run } from './kit.mjs';

const W = 900, H = 600, D = Math.hypot(W, H) / 2;
const shade = (x, y) => [128 + x / W * 160, 128 + y / H * 160, 90].map((v) => Math.min(255, Math.max(0, Math.round(v)))); // x, y from the middle

await run(async ({ page, tmp, URL_, step, shot, open, save, slide, box, read, click, drag, press, has, value, setText, noErrors }) => {
  const make = (name, colour) => { const p = join(tmp, name); writeFileSync(p, makeBmp(W, H, (x, y) => colour(x + 0.5 - W / 2, y + 0.5 - H / 2))); return p; };
  /** Exports, and tells how far the picture is from an even gradient: [w, h, worst error, steepness]. */
  const evenness = async (name) => {
    await page.click('Export'); await page.click('PNG'); await setText('.suffixed input', name); const b64 = Buffer.from(await save(`${name}.png`)).toString('base64'); await page.click('Edit');
    return page.eval(`(async () => { const b = await createImageBitmap(new Blob([Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0))])), w = b.width, h = b.height, c = new OffscreenCanvas(w, h).getContext('2d'); c.drawImage(b, 0, 0); const d = c.getImageData(0, 0, w, h).data, at = (x, y, k) => d[(y * w + x) * 4 + k];
      const m = [w >> 1, h >> 1], q = Math.floor(w * .4), kx = (at(m[0] + q, m[1], 0) - at(m[0] - q, m[1], 0)) / q / 2, r = Math.floor(h * .4), ky = (at(m[0], m[1] + r, 1) - at(m[0], m[1] - r, 1)) / r / 2; let worst = 0;
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) worst = Math.max(worst, Math.abs(at(x, y, 0) - at(m[0], m[1], 0) - (x - m[0]) * kx), Math.abs(at(x, y, 1) - at(m[0], m[1], 1) - (y - m[1]) * ky), 255 - at(x, y, 3)); return [w, h, worst, kx * w]; })()`);
  };

  await step('distortion: lines bent by the lens come out straight', async () => {
    for (const bend of [60, -60]) {
      const k = -0.2 * bend / 100;
      await open(make(`bent${bend}.bmp`, (x, y) => { // where this pixel would be without the fault
        const r = Math.hypot(x, y) / D; let lo = 0, hi = 2; for (let i = 0; i < 40; i++) { const t = (lo + hi) / 2; if (t * (1 + k * Math.min(1, t * t)) < r) lo = t; else hi = t; }
        return shade(x * lo / r, y * lo / r);
      }));
      const bad = await evenness(`bad${bend}`); assert.ok(bad[2] > 5, `bent before: ${bad}`);
      await slide('lens-bend', bend); const good = await evenness(`good${bend}`); assert.ok(good[2] <= 2.5, `straight after: ${good}`);
      if (bend > 0) assert.deepEqual(good.slice(0, 2), [W, H]); else assert.ok(good[0] < W && good[0] > W * 0.8, `cropped: ${good}`);
      await slide('lens-bend', 0); assert.deepEqual((await evenness(`back${bend}`)).slice(0, 2), [W, H], 'the crop comes back');
    }
  });

  await step('perspective: a leaning picture comes out upright, with and without empty edges', async () => {
    const a = 0.4 * 0.5; // vertical 50
    await open(make('lean.bmp', (x, y) => { const Y = y / (W / 2), v = Y / (1 + a * Y), w = 1 - a * v; return shade(x * w, y * w); }));
    await page.click('Crop'); await slide('tilt-v', 50); await sleep(100); await shot('perspective'); await page.click('Apply'); const good = await evenness('upright'); assert.ok(good[2] <= 2.5 && good[0] > W * 0.6 && good[0] < W, `${good}`);
    await page.click('Crop'); assert.equal(await value('tilt-v'), 50); await page.eval("[...document.querySelectorAll('.check')].find((l) => /empty edges/.test(l.textContent)).querySelector('input').click()"); await page.click('Apply');
    const loose = await evenness('loose'); assert.deepEqual([loose[0], loose[2]], [W, 255], 'the edges are empty'); await page.click('Undo'); assert.ok((await evenness('again'))[0] < W);
    await page.click('Crop'); await slide('tilt-h', 100); await page.click('Cancel'); await page.click('Crop'); assert.equal(await value('tilt-h'), 0, 'cancelled'); await page.click('Reset'); assert.equal(await value('tilt-v'), 0); await page.click('Apply'); assert.deepEqual((await evenness('reset')).slice(0, 2), [W, H]);
  });

  await step('masks and spots stay on their subject, and land where they are put', async () => {
    const dots = [[-250, -150], [260, 140]]; // black dots, one to be healed, one to be masked
    await open(make('dots.bmp', (x, y) => (dots.some(([a, b]) => Math.hypot(x - a, y - b) < 9) ? [70, 70, 70] : [150, 160, 170])));
    // Finds a dark dot in the picture on screen near one half of it.
    const find = async (left) => { const pts = []; for (let j = 0; j < 60; j++) for (let i = 0; i < 45; i++) pts.push([(left ? 0 : 0.5) + (i + 0.5) / 90, (j + 0.5) / 60]); const c = await read(pts), dark = pts.filter((_, i) => c[i][0] < 110); return dark.length ? [0, 1].map((k) => dark.reduce((s, p) => s + p[k], 0) / dark.length) : null; };
    await page.click('Crop'); await slide('angle', 8); await slide('tilt-v', 60); await slide('tilt-h', -30); await page.click('Apply'); await slide('lens-bend', -50);
    const a = await find(true), b = await find(false), f = await box(); assert.ok(a && b);
    await page.click('Heal'); await slide('spot-size', 45); await click(f.x + a[0] * f.width, f.y + a[1] * f.height); await page.settle();
    const ring = await page.eval("(() => { const r = document.querySelector('.spots .spot').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()"); assert.ok(Math.hypot(ring[0] - f.x - a[0] * f.width, ring[1] - f.y - a[1] * f.height) < 1.5, 'the ring is where it was put');
    await page.click('Masks'); await page.click('Add brush mask'); await page.eval("(() => { const s = document.querySelector('#brush-soft'); if (s) { s.value = 0; s.dispatchEvent(new Event('input', { bubbles: true })); } })()"); const at = [f.x + b[0] * f.width, f.y + b[1] * f.height]; await drag(at[0] - 3, at[1], at[0] + 3, at[1]); await slide('mask-exposure', 100); await shot('warped-tools');
    await page.click('Edit'); assert.equal(await find(true), null, 'healed'); assert.equal(await find(false), null, 'brightened');
    // Everything back to straight: still on the same dots.
    await slide('lens-bend', 0); await page.click('Crop'); await page.click('Reset'); await page.click('Apply'); assert.equal(await find(true), null); assert.equal(await find(false), null);
    const flat = await read([[0.5, 0.1], [0.1, 0.9]]); assert.ok(flat.every((c) => Math.abs(c[0] - 150) < 4), `elsewhere untouched: ${flat}`);
  });

  await step('dark corners and colour fringes', async () => {
    await open(make('grey.bmp', () => [90, 90, 90])); await slide('lens-corners', 60); let [mid, corner] = await read([[0.5, 0.5], [0.01, 0.01]]); assert.ok(Math.abs(mid[0] - 90) < 3 && corner[0] > 110, `${mid} ${corner}`);
    await slide('lens-corners', -60); [mid, corner] = await read([[0.5, 0.5], [0.99, 0.99]]); assert.ok(Math.abs(mid[0] - 90) < 3 && corner[0] < 72, `${mid} ${corner}`); await page.click('Reset Lens', '.panel').catch(() => page.eval("document.querySelector('[aria-label=\"Reset Lens\"]').click()")); assert.equal(await value('lens-corners'), 0);
    // White beside black, with a purple and a green fringe, and a purple and a green area far from any edge.
    await open(make('fringe.bmp', (x, y) => (Math.abs(x) < 3 ? (y < 0 ? [170, 60, 190] : [60, 180, 70]) : x < -300 ? [150, 90, 160] : x < 0 ? [20, 20, 20] : x > 300 ? [90, 160, 90] : [240, 240, 240])));
    const pts = [[0.5, 0.25], [0.5, 0.75], [0.05, 0.5], [0.95, 0.5]], was = await read(pts); await slide('lens-purple', 100); const p = await read(pts); await slide('lens-green', 100); const g = await read(pts), colour = (c) => Math.max(...c) - Math.min(...c);
    assert.ok(colour(p[0]) < colour(was[0]) * 0.45, `purple: ${was[0]} -> ${p[0]}`); assert.ok(colour(p[1]) > colour(was[1]) - 6); assert.ok(colour(g[1]) < colour(was[1]) * 0.45, `green: ${was[1]} -> ${g[1]}`); assert.ok(Math.abs(colour(g[2]) - colour(was[2])) < 4 && Math.abs(colour(g[3]) - colour(was[3])) < 4, 'real colours stay');
  });

  await step('saved, brought back, and undone', async () => {
    await slide('lens-bend', 33); await page.click('Crop'); await slide('tilt-h', 21); await page.click('Apply'); await sleep(1500); await page.goto(URL_); await page.wait("!!document.querySelector('.frame canvas') && !document.querySelector('nav button').disabled", 'the saved photo');
    assert.equal(await value('lens-bend'), 33); assert.equal(await value('lens-green'), 100); await page.click('Crop'); assert.equal(await value('tilt-h'), 21); await page.click('Cancel'); await page.click('Reset all'); assert.equal(await value('lens-bend'), 0); await page.click('Undo'); assert.equal(await value('lens-bend'), 33);
  });
  noErrors();
});
