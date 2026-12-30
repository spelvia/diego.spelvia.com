// Pipelines on the canvas: boxes show each job, what is done to them is written in the
// file, and the pictures come out as files. See kit.mjs.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { file as whole } from '../aureliano.js';
import { sleep, test } from './kit.mjs';

const FILES = {
  'film.yaml': whole('process: 2\nvalues:\n  strength:\n    default: 10\n    label: Strength\nlook:\n  contrast: = values.strength\n', 'film'),
  'mono.yaml': whole('process: 2\nlook:\n  saturation: -100\n', 'mono'),
  'half.yaml': whole('crop: { to: [50%, 100%] }\n', 'half', 'Geometry'),
  'pipe.yaml': whole('jobs:\n  base: # the start\n    use: [film.yaml]\n  half:\n    from: base\n    use: [half.yaml]\n  grey:\n    from: base\n    use: [mono.yaml]\noutputs:\n  web: { from: half, quality: 80, longSide: 300 }\n  print: { from: grey, format: png }\n', 'pipe', 'Pipeline'),
};

test('a pipeline on the canvas', async ({ app }) => {
  const { page, soon, step, shot, open, photo, noErrors } = app;
  await app.seed(FILES);
  await open(photo);
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const box = (id) => page.eval(`document.querySelector('[data-box="${id}"]').click()`);
  const ready = (n) => page.wait(`document.querySelectorAll('.board .card canvas').length === ${n}`, `${n} pictures`);
  /** The middle of a box's picture: [r, g, b], and its shape. */
  const look = (id) => page.eval(`(() => { const c = document.querySelector('[data-box="${id}"] canvas'), d = c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data; return { px: [...d].slice(0, 3), shape: c.width / c.height }; })()`);

  await step('the boxes of a pipeline, each with its picture', async () => {
    await page.click('IDE'); await page.settle();
    await page.eval("document.querySelector('[data-path=\"pipe.yaml\"]').click()");
    await ready(4);
    assert.deepEqual(await page.eval("[...document.querySelectorAll('.board .card')].map((e) => e.querySelector('b').textContent)"), ['Photo', 'base', 'half', 'web', 'grey', 'print']);
    const base = await look('job-base'), half = await look('job-half'), { px } = await look('job-grey');
    assert.ok(Math.abs(half.shape - base.shape / 2) < 0.02, `${half.shape}, ${base.shape}`);
    assert.ok(Math.max(...px) - Math.min(...px) <= 2, `not grey: ${px}`);
    await shot('canvas');
  });

  await step('a slider writes the value in the file, and undo takes it back', async () => {
    const before = await text();
    await box('job-base'); await page.settle();
    await app.slide('value-strength', 60);
    await soon(async () => assert.match(await text(), /base: # the start\n {6}use: \[\{ file: film\.yaml, values: \{ strength: 60 \} \}\]/));
    await page.click('Undo'); await soon(async () => assert.equal(await text(), before));
  });

  await step('a job switched off hands on what it gets', async () => {
    await box('job-half'); await page.settle(); await page.click('Switch off');
    await soon(async () => { assert.match(await text(), /off: true/); const a = await look('job-half'), b = await look('job-base'); assert.ok(Math.abs(a.shape - b.shape) < 0.01); });
    await page.click('Switch on'); await soon(async () => assert.match(await text(), /off: false/));
  });

  await step('a line pulled to another box changes where a job starts', async () => {
    const at = (sel) => page.eval(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const drag = async (a, b) => { await app.drag(...a, ...b); await page.settle(); };
    await drag(await at('.card:has([data-box="job-grey"]) .port'), await at('[data-box="job-half"]'));
    await soon(async () => assert.match(await text(), /grey:\n {6}from: half/));
    // Not in a circle: nothing changes.
    const now = await text();
    await drag(await at('.card:has([data-box="job-base"]) .port'), await at('[data-box="job-grey"]')); assert.equal(await text(), now);
    // A box can be put somewhere else, which is not in the file.
    const [x, y] = await at('[data-box="out-web"]');
    await drag([x, y], [x, y + 60]); assert.equal(await text(), now);
    assert.ok((await at('[data-box="out-web"]'))[1] - y > 40);
  });

  await step('a mistake keeps the last picture, and says so', async () => {
    const good = await text();
    const type = async (t) => { await page.eval("document.querySelector('.editor textarea').select()"); await page.send('Input.insertText', { text: t }); await page.settle(); };
    await type(good.replace('from: half,', 'from: hafl,'));
    assert.match(await page.eval("document.querySelector('.pipe .stale').textContent"), /mistake/);
    assert.match(await page.eval("document.getElementById('code-problems').textContent"), /There is no job "hafl"/);
    await type(good); assert.equal(await page.eval("document.querySelector('.pipe .stale')"), null);
  });

  await step('jobs and pictures come and go, and undo brings them back', async () => {
    const before = await text(), names = () => page.eval("[...document.querySelectorAll('.board .card b')].map((e) => e.textContent)");
    await box('job-base'); await page.settle();
    await page.eval("(() => { const s = document.querySelector('.inspect .add select'); s.value = 'mono.yaml'; s.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await soon(async () => assert.match(await text(), /mono: \{ from: base, use: \[mono\.yaml\] \}/));
    await soon(async () => assert.equal(await page.eval("document.querySelector('.inspect .top b').textContent"), 'mono'));
    await page.click('Export from here'); await soon(async () => assert.match(await text(), /mono: \{ from: mono \}/));
    assert.equal((await names()).filter((n) => n === 'mono').length, 2);
    await page.click('Undo'); await page.settle(); await page.click('Undo'); await soon(async () => assert.equal(await text(), before));
    // What followed a job follows the one before it.
    await box('job-half'); await page.settle(); await page.click('Remove');
    await soon(async () => { assert.doesNotMatch(await text(), /half\.yaml/); assert.match(await text(), /grey:\n {6}from: base/); assert.match(await text(), /web: \{ from: base/); });
    await page.click('Undo'); await soon(async () => assert.equal(await text(), before));
  });

  await step('all pictures come out as files', async () => {
    await box('photo'); await page.settle();
    await page.click('Export all 2');
    const paths = ['web.jpg', 'print.png'].map((n) => join(app.tmp, `my-photo-${n}`));
    for (const p of paths) await soon(async () => assert.ok(existsSync(p), p));
    const size = (p) => page.eval(`createImageBitmap(new Blob([Uint8Array.from(atob('${readFileSync(p).toString('base64')}'), (c) => c.charCodeAt(0))])).then((b) => [b.width, b.height])`);
    assert.deepEqual(await size(paths[0]), [225, 300]); // 600 x 800, not longer than 300
    assert.deepEqual(await size(paths[1]), [600, 800]);
    if (process.env.KEEP_FILES) { for (const p of [...paths, photo]) copyFileSync(p, join(process.env.KEEP_FILES, basename(p))); writeFileSync(join(process.env.KEEP_FILES, 'pipe.yaml'), await text()); for (const [n, t] of Object.entries(FILES)) if (n !== 'pipe.yaml') writeFileSync(join(process.env.KEEP_FILES, n), t); }
  });
  await sleep(100);
  noErrors();
});

test('a canvas under load', async ({ app }) => {
  const { page, soon, step, open, photo, tmp, noErrors } = app;
  const head = (n) => `jobs:\n${n}`, long = Array.from({ length: 20 }, (_, i) => `  j${i}:\n${i ? `    from: j${i - 1}\n` : ''}    use: [{ file: film.yaml, values: { strength: 5 } }]\n`).join('');
  await app.seed({ ...FILES,
    'long.yaml': whole(head(long), 'long', 'Pipeline'),
    'off.yaml': whole(head('  a: { off: true, use: [mono.yaml] }\n  b: { from: a, off: true, use: [half.yaml] }\n  c: { from: b, use: [film.yaml] }\noutputs:\n  b: { from: b, format: png }\n  c: { from: c }\n'), 'off', 'Pipeline') });
  await open(photo);
  const show = async (p) => { await page.eval(`document.querySelector('[data-path="${p}"]').click()`); await page.settle(); };
  const ready = (n) => page.wait(`document.querySelectorAll('.board .card canvas').length === ${n}`, `${n} pictures`);
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const shape = (id) => page.eval(`(() => { const c = document.querySelector('[data-box="${id}"] canvas'); return c.width / c.height; })()`);
  const box = async (id) => { await page.eval(`document.querySelector('[data-box="${id}"]').click()`); await page.settle(); };
  await page.click('IDE'); await page.settle();

  await step('jobs that are off at the start hand on the photo', async () => {
    await show('off.yaml'); await ready(4);
    for (const id of ['job-a', 'job-b', 'job-c']) assert.ok(Math.abs(await shape(id) - 1.5) < 0.01, id);
    await box('photo'); await page.click('Export all 2');
    for (const n of ['b.png', 'c.jpg']) await soon(async () => assert.ok(existsSync(join(tmp, `my-photo-${n}`)), n));
  });

  await step('twenty jobs, and a slider that moves on while they are drawn', async () => {
    await show('long.yaml'); await ready(21);
    await box('job-j0');
    for (const v of [10, 20, 30, 40, 50]) await page.eval(`(() => { const s = document.getElementById('value-strength'); s.value = ${v}; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await app.slide('value-strength', 60);
    await soon(async () => assert.match(await text(), /j0:\n {6}use: \[\{ file: film\.yaml, values: \{ strength: 60 \} \}\]/));
    await page.click('Undo'); await soon(async () => assert.doesNotMatch(await text(), /strength: [1-6]0/)); // one step
    // Another photo, while the first is still being drawn.
    const b64 = await page.eval("(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 800; const x = c.getContext('2d'); x.fillStyle = '#a05030'; x.fillRect(0, 0, 400, 800); return c.toDataURL('image/png').split(',')[1]; })()");
    writeFileSync(join(tmp, 'tall.png'), Buffer.from(b64, 'base64'));
    await app.slide('value-strength', 33); await open(join(tmp, 'tall.png'));
    // All twenty again, as long as they got the first time: without a graphics card that is no matter of a few seconds.
    await page.wait("(() => { const c = document.querySelector('[data-box=\"job-j19\"] canvas'); return c && c.width < c.height; })()", 'the last job of the new photo'); await ready(21);
    for (const id of ['photo', 'job-j0', 'job-j19']) assert.ok(Math.abs(await shape(id) - 0.5) < 0.01, id);
  });

  await step('the keyboard moves a box, and undo works from the canvas', async () => {
    await show('pipe.yaml'); await ready(4);
    const left = () => page.eval("parseFloat(document.querySelector('[data-box=\"job-grey\"]').parentElement.style.left)"), before = await left(), now = await text();
    await page.eval("(() => { const b = document.querySelector('[data-box=\"job-grey\"]'); b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); })()");
    await page.settle(); assert.equal(await left(), before + 10); assert.equal(await text(), now);
    await box('job-half'); await page.click('Switch off'); await soon(async () => assert.match(await text(), /off: true/));
    const mac = await page.eval("/Mac/.test(navigator.platform)");
    await page.eval(`document.querySelector('[data-box="job-half"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ${mac ? 'metaKey' : 'ctrlKey'}: true, bubbles: true, cancelable: true }))`);
    await soon(async () => assert.equal(await text(), now));
  });

  await step('leaving the canvas while it exports', async () => {
    await box('photo'); await page.click('Export all 2'); await page.eval("[...document.querySelectorAll('nav button, .modes button, button')].find((b) => b.textContent.trim() === 'Manual').click()");
    for (const n of ['web.jpg', 'print.png']) await soon(async () => assert.ok(existsSync(join(tmp, `tall-${n}`)), n));
    await page.wait("!document.querySelector('nav button').disabled", 'idle');
    await page.click('IDE'); await page.settle(); await ready(4);
  });
  noErrors();
});

test('a canvas that lost the graphics card', async ({ app }) => {
  const { page, soon, open, photo } = app;
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "(() => { const get = HTMLCanvasElement.prototype.getContext; window.__gl = []; HTMLCanvasElement.prototype.getContext = function (t, ...a) { const c = get.call(this, t, ...a); if (/webgl/.test(t) && c && !window.__gl.includes(c)) window.__gl.push(c); return c; }; })()" });
  await app.reopen(); await app.seed(FILES); await open(photo);
  await page.click('IDE'); await page.settle(); await page.eval("document.querySelector('[data-path=\"pipe.yaml\"]').click()");
  const ready = (n) => page.wait(`document.querySelectorAll('.board .card canvas').length === ${n}`, `${n} pictures`);
  await ready(4);
  await page.eval("window.__gl.at(-1).getExtension('WEBGL_lose_context').loseContext()"); await sleep(200);
  await page.eval("document.querySelector('[data-box=\"job-base\"]').click()"); await page.settle(); await app.slide('value-strength', 60);
  await soon(async () => assert.match(await page.eval("document.querySelector('.pipe [role=alert]')?.textContent ?? ''"), /could not be drawn/));
  await page.click('Try again');
  await soon(async () => assert.equal(await page.eval("document.querySelector('.pipe [role=alert]')"), null)); await ready(4);
});
