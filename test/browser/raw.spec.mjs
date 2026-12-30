// RAW as each process gets it: a DNG made in code, whose light is known. The numbers
// here are what Pandorabox has to find too. And edits from before 0.11, which keep their look.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@playwright/test';
import { driver, test as inApp } from './kit.mjs';
import { manifestIn } from '../../src/lib/embed.js';
import { makeDng } from '../fixtures.mjs';
import { lightOf, startOf } from '../../src/raw/light.js';

const LIGHTS = [0.02, 0.05, 0.125, 0.25, 0.5, 0.75]; // greys, 40 pixels wide each
/** What version 0.10 drew of them. */
const OLD = { start: [44, 81, 130, 174, 219, 245], highlights: [40, 54, 70, 102, 156, 192], exposure: [79, 133, 184, 215, 240, 251] };
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), decode = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** How process 2 shows a grey with this much light, in levels of 255. The whole of it. */
function shown(light, base, stops) {
  const white = base * 2 ** Math.max(stops, 0), room = (white - 0.18) / 0.82;
  let v = light * base * 2 ** stops;
  if (v > 0.18) { const t = Math.min(1, (v - 0.18) / (white - 0.18)); v = 0.18 + 0.82 * room * t / (1 + (room - 1) * t); }
  const g = encode(Math.min(1, v)) ** 1.33;
  return 255 * encode(decode(g + 0.7 * g * (1 - g)));
}

test('RAW light', async ({ page: pw }) => {
  const server = await createServer({ server: { port: 8826, strictPort: true }, logLevel: 'error' });
  await server.listen();
  try {
    const page = await driver(pw), dng = Buffer.from(makeDng(240, 80, (x) => Array(3).fill(LIGHTS[Math.min(5, Math.floor(x / 40))]))).toString('base64');
    await page.goto('http://localhost:8826/test/browser/process2.html');
    await page.wait("document.getElementById('result').textContent === 'ready'", 'the page');
    /** Opens it, and gives what is kept and what is drawn in the middle of each grey. */
    const open = (process, deep, { maxTexture = 4096, exposure = 0, highlights = 0, develop = 2 } = {}) => page.eval(`(async () => {
      const { loadImage } = await import('/src/lib/image.js'), { createRenderer } = await import('/src/lib/renderer.js');
      const file = new File([Uint8Array.from(atob('${dng}'), (c) => c.charCodeAt(0))], 'greys.dng');
      const { bitmap: b } = await loadImage(file, ${maxTexture}, { process: ${process}, develop: ${develop}, deep: ${deep} }), { width: w, height: h } = b;
      const at = [0, 1, 2, 3, 4, 5].map((i) => Math.floor(h / 2) * w + Math.floor((i + 0.5) * w / 6));
      const kept = at.map((p) => (b.deep ? [0, 1, 2].map((k) => b.deep[p * 3 + k]) : [0, 10, 20].map((s) => (b.data[p] >>> s) & 1023)));
      const r = createRenderer(document.createElement('canvas'), { preserve: true }), px = new Uint8Array(w * h * 4);
      r.upload(b, w / h, ${process});
      r.draw(w, h, { origin: [0, 0], ax: [1, 0], ay: [0, 1], w: [1, 0, 0], bend: 0, side: [1, 1], edges: false }, { process: ${process}, exposure: ${exposure}, highlights: ${highlights} }, { colours: 'srgb' });
      r.gl.readPixels(0, 0, w, h, r.gl.RGBA, r.gl.UNSIGNED_BYTE, px); r.destroy();
      return { w, base: b.base, space: b.space, kept, drawn: at.map((p) => [...px.subarray(p * 4, p * 4 + 3)]) };
    })()`);
    const all = (got, want, by, what) => got.forEach((c, i) => c.forEach((v) => assert.ok(Math.abs(v - want[i]) <= by(want[i]), `${what}, grey ${LIGHTS[i]}: ${c}, not ${want[i]}`)));

    for (const deep of [false, true]) {
      const most = deep ? 65535 : 1023, two = await open(2, deep);
      assert.equal(two.space, 'wide');
      all(two.kept.map((c) => c.map((v) => lightOf(v / most))), LIGHTS, (v) => v * (deep ? 0.004 : 0.02), 'light');
      assert.ok(Math.abs(two.base - startOf(0.75)) < 0.01, `starts at ${two.base}`);
      all(two.drawn, LIGHTS.map((v) => shown(v, two.base, 0)), () => 1.5, 'as it starts');
      // Exposure is light: 50 is one stop, twice as much.
      for (const stops of [1, -1]) all((await open(2, deep, { exposure: stops * 50 })).drawn, LIGHTS.map((v) => shown(v, two.base, stops)), () => 1.5, `${stops} stop`);
    }
    // Made smaller, it is still the same light.
    const small = await open(2, false, { maxTexture: 120 }); assert.equal(small.w, 120);
    all(small.kept.map((c) => c.map((v) => lightOf(v / 1023))), LIGHTS, (v) => v * 0.02, 'smaller');

    // Nor does process 2 for edits from before: these are its numbers from version 0.10.
    for (const deep of [false, true]) {
      const before = await open(2, deep, { develop: 1 });
      assert.equal(before.space, 'wide'); assert.equal(before.base.toFixed(6), '1.158031');
      assert.deepEqual(before.kept.map((c) => c[0]), deep ? [21909, 30524, 39699, 47378, 55923, 61403] : [342, 476, 620, 740, 873, 958]);
      all(before.drawn, OLD.start, () => 1, 'before');
      all((await open(2, deep, { develop: 1, highlights: -80 })).drawn, OLD.highlights, () => 1, 'before, less highlights');
      all((await open(2, deep, { develop: 1, exposure: 50 })).drawn, OLD.exposure, () => 1, 'before, more exposure');
    }

    // Process 1 never changes: these are its numbers from before there was a process 2.
    const one = await open(1, false);
    assert.equal(one.space, 'srgb'); assert.equal(one.base.toFixed(6), '1.158031');
    assert.deepEqual(one.kept.map((c) => c[0]), [342, 477, 620, 740, 873, 958]);
    all(one.drawn, [44, 81, 130, 176, 227, 255], () => 1, 'process 1');
    assert.deepEqual((await open(1, true)).kept.map((c) => c[0]), [21909, 30527, 39699, 47378, 55923, 61403]);
  } finally { await server.close(); }
});

inApp('RAW edits from before', async ({ app }) => {
  const { page, soon, tmp, step, status, open, save, setText, slide, value, reopen, noErrors } = app;
  const raw = join(tmp, 'before.dng'), ready = "!document.querySelector('nav button').disabled && !!document.querySelector('.frame canvas') && !/RAW file again/.test(document.body.textContent)";
  writeFileSync(raw, makeDng(240, 160, (x, y) => [0.9 * x / 240, 0.8 * y / 160, 0.3]));
  let count = 0;
  const settled = async () => { await page.settle(); await page.wait(ready, 'the photo'); };
  const png = async () => { const name = `raw-${++count}`; await settled(); await page.click('Export'); await page.click('PNG'); await setText('.suffixed input', name); const out = Buffer.from(await save(`${name}.png`)); await page.click('Edit'); return out; };
  /** What is stored of the photo, after `change` (a text of code) is done to it. */
  const stored = (change = '') => page.eval(`(async () => { const db = await new Promise((r) => { const q = indexedDB.open('pandora'); q.onsuccess = () => r(q.result); }), t = db.transaction('photos', 'readwrite'), s = t.objectStore('photos');
    const [p] = await new Promise((r) => { const q = s.getAll(); q.onsuccess = () => r(q.result); }); const e = p.edits; ${change}; s.put(p); await new Promise((r) => { t.oncomplete = r; }); db.close(); return { develop: e.develop, process: e.adj.process, highlights: e.adj.highlights }; })()`);
  const manifest = async (name) => { const f = join(tmp, `${name}.yaml`); await setText('.suffixed input', name); await page.click('Save manifest'); return soon(() => readFileSync(f, 'utf8')); };
  const use = async (name) => { await page.files('input[accept*=".dng"]', [join(tmp, `${name}.yaml`)]); await soon(async () => assert.match(await status(), /is on the photo now/)); await settled(); };
  const store = () => page.eval("[...document.querySelectorAll('label.check')].find((l) => /Store the manifest/.test(l.textContent)).querySelector('input').click()");
  let now, old;

  await step('a new edit says how it starts', async () => {
    await open(raw, 60_000); await page.click('Edit'); await slide('highlights', -80);
    now = await png();
    await reopen(); await settled();
    assert.deepEqual(await stored(), { develop: 2, process: 2, highlights: -80 }); assert.deepEqual(await png(), now);
  });

  await step('one from before keeps its look, also after more work on it', async () => {
    await reopen(); await settled();
    await stored('delete e.develop'); // as version 0.10 stored it
    await reopen(); await settled(); await page.click('Edit'); assert.equal(await value('highlights'), -80);
    old = await png(); assert.notDeepEqual(old, now);
    await slide('contrast', 20); await png(); await page.click('Undo'); assert.deepEqual(await png(), old);
    await reopen(); await settled(); assert.equal((await stored()).develop, 1); assert.deepEqual(await png(), old);
    await stored("e.develop = 'new'"); await reopen(); await settled(); assert.deepEqual(await png(), old, 'nonsense is as good as nothing');
  });

  await step('manifests bring both back', async () => {
    await page.click('Export'); assert.doesNotMatch(await manifest('old'), /develop/);
    await page.click('Edit'); await page.click('Reset all'); await settled(); await slide('highlights', -80); assert.deepEqual(await png(), now, 'reset, it is a new edit');
    await page.click('Export'); assert.match(await manifest('now'), /\n {2}process: 2\n {2}develop: 2\n/);
    await use('old'); assert.deepEqual(await png(), old);
    await use('now'); assert.deepEqual(await png(), now);
    await page.click('Undo'); assert.deepEqual(await png(), old); await page.click('Redo'); assert.deepEqual(await png(), now);
  });

  await step('also in the exported photo', async () => {
    const held = {};
    await page.click('Export'); await store();
    for (const name of ['now', 'old']) { await use(name); held[name] = await png(); }
    assert.match(manifestIn(held.now), /\n {2}develop: 2\n/); assert.doesNotMatch(manifestIn(held.old), /develop/);
    // For the command: pandorabox reproduce held-now.png before.dng -o new.png
    if (process.env.KEEP_FILES) { copyFileSync(raw, join(process.env.KEEP_FILES, 'before.dng')); for (const k of ['now', 'old']) writeFileSync(join(process.env.KEEP_FILES, `held-${k}.png`), held[k]); }
  });
  noErrors();
});
