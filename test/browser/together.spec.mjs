// RAW photos, Kelvin, film looks and blends together, in the app: a pipeline always starts
// a RAW photo the new way, an older edit of it stays as it was, and a manifest is never
// another picture unsaid. The numbers next to the terminal's are in process2.spec.mjs.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeManifest } from '../../src/engine/index.js';
import { sha256 } from '../../src/lib/manifest.js';
import { sleep, test } from './kit.mjs';
import { PHOTOS, TOGETHER } from './process2/cases.mjs';

const LOOK = (id) => `(() => { const c = document.querySelector('[data-box="${id}"] canvas'), x = c.getContext('2d'); return [0.2, 0.5, 0.8].flatMap((v) => [...x.getImageData(Math.floor(c.width * v), c.height >> 1, 1, 1).data].slice(0, 3)); })()`;

test('a pipeline on a RAW photo', async ({ app }) => {
  const { page, soon, step, tmp, status, open, save, setText, slide, value, reopen, seed, noErrors } = app;
  const raw = join(tmp, 'p.dng'), bytes = PHOTOS['raw.dng'](), idle = "!document.querySelector('nav button').disabled && !/Opening the RAW/.test(document.body.textContent)";
  writeFileSync(raw, bytes);
  const settled = async () => { await page.settle(); await page.wait(idle, 'the photo'); };
  const ready = (n) => page.wait(`document.querySelectorAll('.board .card canvas').length === ${n}`, `${n} pictures`);
  const show = async (p, n) => { await page.click('IDE'); await page.settle(); await page.eval(`document.querySelector('[data-path="${p}"]').click()`); await ready(n); };
  const manual = async () => { await page.click('Manual'); await settled(); };
  let count = 0;
  const png = async () => { const name = `raw-${++count}`; await settled(); await page.click('Export'); await page.click('PNG'); await setText('.suffixed input', name); const out = Buffer.from(await save(`${name}.png`)); await page.click('Edit'); return out; };
  const stored = (change = '') => page.eval(`(async () => { const db = await new Promise((r) => { const q = indexedDB.open('pandora'); q.onsuccess = () => r(q.result); }), t = db.transaction('photos', 'readwrite'), s = t.objectStore('photos');
    const [p] = await new Promise((r) => { const q = s.getAll(); q.onsuccess = () => r(q.result); }); const e = p.edits; ${change}; s.put(p); await new Promise((r) => { t.oncomplete = r; }); db.close(); return { develop: e.develop, process: e.adj.process, exposure: e.adj.exposure, kelvin: e.adj.kelvin }; })()`);
  const pick = (name, text) => { const p = join(tmp, name); writeFileSync(p, text); return page.files('input[accept*=".dng"]', [p]); };
  let pictures, old;

  await step('with a new edit', async () => {
    await seed(TOGETHER); await open(raw, 60_000); await slide('exposure', 10); await slide('kelvin', 5000);
    await show('together.yaml', 6);
    pictures = [await page.eval(LOOK('photo')), await page.eval(LOOK('job-end'))];
    await manual(); await reopen(); await settled();
    assert.deepEqual(await stored(), { develop: 2, process: 2, exposure: 10, kelvin: 5000 });
  });

  await step('with one from before: the same pipeline, and the edit keeps its look', async () => {
    await reopen(); await settled(); await stored('delete e.develop'); await reopen(); await settled(); await manual(); await page.click('Edit');
    old = await png();
    await show('together.yaml', 6); await settled();
    assert.deepEqual([await page.eval(LOOK('photo')), await page.eval(LOOK('job-end'))], pictures);
    await page.eval("document.querySelector('[data-box=\"out-end\"]').click()"); await page.settle(); await page.click('Export this one'); await soon(async () => assert.match(await status(), /^Saved 1 picture/));
    await manual(); await page.click('Edit'); assert.deepEqual([await value('exposure'), await value('kelvin')], [10, 5000]); assert.deepEqual(await png(), old);
    await slide('kelvin', 9000); await page.click('Undo'); assert.deepEqual(await png(), old);
    await reopen(); await settled(); assert.deepEqual(await stored(), { develop: 1, process: 2, exposure: 10, kelvin: 5000 });
  });

  await step('with one for the old processing', async () => {
    await stored("delete e.adj.process; delete e.adj.kelvin"); await reopen(); await settled();
    await show('together.yaml', 6); await settled(); assert.deepEqual(await page.eval(LOOK('job-end')), pictures[1]);
    await manual(); assert.equal(await app.has('#kelvin'), false); assert.equal((await stored()).process, undefined);
  });

  const edit = async (more) => writeManifest({ name: 'p', process: 2, photo: { file: 'p.dng', sha256: await sha256(bytes), width: 240, height: 160, facts: {} }, files: [], heal: [], geometry: {}, look: {}, masks: [],
    jobs: [{ name: 'lamp', geometry: {}, look: { kelvin: 3200 }, masks: [] }, { name: 'cold', from: null, geometry: {}, look: { kelvin: 9000 }, masks: [] }, { name: 'both', blend: { with: 'lamp', amount: 40, mask: null } }],
    output: { file: 'p.png', format: 'png', quality: 100, colours: 'p3', bits: 8, keep: 'nothing' }, ...more });
  await step('from a manifest, when a pipeline can hold it', async () => {
    const { text, errors } = await edit({ develop: 2 }); assert.deepEqual(errors, []);
    await pick('new.yaml', text); await soon(async () => assert.match(await status(), /^p\.dng is open, with the pipeline from new\.yaml\. Added p\/p\.yaml and 2 more/)); await ready(4);
    const files = await page.eval("JSON.parse(localStorage.getItem('pandora.files'))"); assert.match(files['p/lamp.yaml'], /kelvin: 3200/);
    const [lamp, both, cold] = [await page.eval(LOOK('job-lamp')), await page.eval(LOOK('job-both')), await page.eval(LOOK('job-cold'))];
    assert.ok(cold[3] - cold[5] > lamp[3] - lamp[5] + 20, `${cold}, ${lamp}`); assert.notDeepEqual(both, cold); assert.notDeepEqual(both, lamp);
  });

  await step('and when it cannot, the app says so and adds nothing', async () => {
    const { text } = await edit({ name: 'before' }), before = await page.eval("localStorage.getItem('pandora.files')");
    await pick('old.yaml', text); await soon(async () => assert.match(await status(), /old\.yaml is from when RAW photos started with another brightness.*pandorabox reproduce old\.yaml p\.dng/));
    assert.equal(await page.eval("localStorage.getItem('pandora.files')"), before);
  });
  await sleep(100); noErrors();
});

test('a film look, Kelvin and a pipeline: undo and saved edits', async ({ app }) => {
  const { page, soon, step, open, photo, slide, value, reopen, seed, noErrors } = app;
  const kelvin = () => value('kelvin'), grain = () => value('grain');
  await seed(TOGETHER); await open(photo); await slide('kelvin', 4000);
  await step('each is one step back', async () => {
    await page.click('Presets'); await page.settle(); await page.click('Film', '.tabs'); await page.click('Neon'); await page.settle(); await page.click('Edit');
    const after = [await kelvin(), await grain()]; assert.equal(after[1], 30);
    await page.click('Undo'); assert.deepEqual([await kelvin(), await grain()], [4000, 0]);
    await page.click('Redo'); assert.deepEqual([await kelvin(), await grain()], after);
    await slide('kelvin', 7500);
  });
  await step('a pipeline beside it changes nothing, and all is there again later', async () => {
    await page.click('IDE'); await page.settle(); await page.eval("document.querySelector('[data-path=\"together.yaml\"]').click()");
    await page.wait("document.querySelectorAll('.board .card canvas').length === 6", 'the pictures');
    await page.click('Manual'); await page.settle(); assert.deepEqual([await kelvin(), await grain()], [7500, 30]);
    await reopen(); await soon(async () => assert.deepEqual([await kelvin(), await grain()], [7500, 30]));
  });
  noErrors();
});
