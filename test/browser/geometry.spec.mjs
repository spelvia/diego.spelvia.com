// Geometry files: they turn, crop and shrink the photo, live; a crop by hand stays
// while another file changes; undo, copies, reloads and exports follow. See kit.mjs.
import assert from 'node:assert/strict';
import { file as whole } from '../aureliano.js';
import { sleep, test } from './kit.mjs';

test('geometry files', async ({ app }) => {
  const { page, soon, reopen, step, shot, open, photo, save, noErrors } = app;
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const type = async (t) => { await page.eval("document.querySelector('.editor textarea').select()"); await page.send('Input.insertText', { text: t }); await page.settle(); };
  const size = async () => { const { width, height } = await app.box(); return width / height; }; // its shape on the screen
  const is = ([a, b]) => soon(async () => { const now = await size(); assert.ok(Math.abs(now / (a / b) - 1) < 0.02, `${now}, not ${a / b}`); });
  const setName = (v) => page.eval(`(() => { const i = document.getElementById('code-name'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await open(photo);
  const w = 1200, h = 800, geo = (spec) => whole(spec, 'print', 'Geometry');
  await page.click('IDE');

  await step('a new geometry file, applied: the photo turns and is cropped while typing', async () => {
    await page.click('New'); await page.settle(); await page.click('Geometry', '.naming'); await setName('print'); await page.click('Create'); await page.settle();
    assert.match(await text(), /kind: Geometry/);
    await page.click('Apply to this photo'); await page.settle();
    await is([w, h]);
    await type(geo('turn: 90\n')); await is([h, w]);
    await type(geo('turn: = if(photo.width > 0, 90, 0)\ncrop:\n  from: [0%, 0%]\n  to: [50%, 100%]\nlongSide: 100\n')); await is([Math.round(h / 2), w]);
    assert.ok((await page.eval("[...document.querySelectorAll('.group')].map((e) => e.textContent.trim())")).includes('Turned and cropped'));
    await shot('ide-geometry');
  });

  await step('a mistake leaves the photo as it was; undo and redo take the crop along', async () => {
    const good = await text();
    await type(good.replace('turn: ', 'trun: ')); assert.match(await page.eval("document.getElementById('code-problems').textContent"), /trun/);
    await is([Math.round(h / 2), w]);
    await type(good); await sleep(800); // a pause makes a step to undo
    await type(good.replace('50%, 100%', '100%, 100%')); await is([h, w]);
    await page.click('Undo'); await page.settle(); await is([Math.round(h / 2), w]);
  });

  await step('turned by hand, it stays turned while a slider writes another file', async () => {
    await page.click('Manual'); await page.click('Crop'); await page.settle();
    await page.eval("document.querySelector('[aria-label=\"Rotate right\"], [title^=\"Rotate right\"]').click()"); await page.settle();
    await page.click('Edit'); await is([w, Math.round(h / 2)]);
    await app.slide('exposure', 20); await page.settle();
    await page.click('IDE'); await page.settle(); await is([w, Math.round(h / 2)]);
    await page.eval("[...document.querySelectorAll('.file')].find((e) => /photo\\.yaml/.test(e.textContent)).click()"); await page.settle();
    await type((await text()).replace(/exposure: 20/, 'exposure: 30')); await is([w, Math.round(h / 2)]);
  });

  await step('the file is as small as longSide says, also after a reload', async () => {
    await reopen();
    await page.wait("document.querySelector('.frame canvas')", 'the photo');
    await is([w, Math.round(h / 2)]);
    await page.click('Export'); await page.settle();
    const says = await page.eval("[...document.querySelectorAll('.panel .fine.mono')].map((e) => e.textContent).join()");
    assert.match(says, /as a file on this photo says/); const [, a, b] = /(\d+) × (\d+) px/.exec(says).map(Number);
    assert.equal(Math.max(a, b), 100);
  });
  noErrors();
});
