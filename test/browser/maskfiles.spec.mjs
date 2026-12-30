// Mask files: measured on the picture, moved by hand and by text, beside masks
// drawn by hand, copied, undone and stored. See kit.mjs.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { file as whole } from '../aureliano.js';
import { test } from './kit.mjs';

test('maskfiles', async ({ app }) => {
  const { page, soon, reopen, tmp, step, shot, status, open, slide, value, box, read, drag, press, has, photo, save, colours, noErrors } = app;
  const make = async (name, w, h) => {
    const path = join(tmp, name);
    writeFileSync(path, Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const x = c.getContext('2d'); x.fillStyle = '#808080'; x.fillRect(0, 0, ${w}, ${h}); return c.toDataURL('image/png').split(',')[1]; })()`), 'base64'));
    return path;
  };
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const type = async (t) => { await page.eval("document.querySelector('.editor textarea').select()"); await page.send('Input.insertText', { text: t }); await page.settle(); };
  const problems = () => page.eval("document.getElementById('code-problems').textContent.trim()");
  const files = () => page.eval("[...document.querySelectorAll('.file')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
  const setName = (v) => page.eval(`(() => { const i = document.getElementById('code-name'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const grip = async (name) => { const r = await box(`[aria-label="${name}"]`); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const masks = () => page.eval("[...document.querySelectorAll('[aria-label=Masks] button')].map((b) => b.textContent)");
  const SPOTS = [[0.53, 0.04], [0.53, 0.96], [0.04, 0.53]]; // top, bottom, left
  const lum = async () => (await read(SPOTS)).map((p) => p[0]);
  const newMask = async (name) => { await page.click('New'); await page.settle(); await page.click('Mask', '.side, .naming, body'); await setName(name); await page.click('Create'); await page.settle(); };

  await open(photo);
  await open(await make('wide.png', 900, 600));
  const [plain] = await lum();
  await page.click('IDE');

  await step('a new mask file, applied: only its part of the photo changes, live while typing', async () => {
    await newMask('sky');
    assert.match(await text(), /kind: Mask\nmetadata:\n {2}name: sky\nspec:\n {2}process: 2\n {2}linear:/);
    await page.click('Apply to this photo'); await page.settle();
    await type(whole('values:\n  amount: 30\nlinear:\n  from: [50%, 0%]\n  to: [50%, 40%]   # horizon\nlook:\n  exposure: = -values.amount\n', 'sky', 'Mask'));
    assert.match(await problems(), /No problems/);
    await soon(async () => { const [a, b] = await lum(); assert.ok(a < plain - 15 && Math.abs(b - plain) < 2, `${a} ${b}`); });
    assert.ok(await has('#value-1-amount') || await has('#value-amount'), 'its value has a slider');
    const list = await page.eval("[...document.querySelectorAll('.group')].map((e) => e.textContent.trim())");
    assert.ok(list.some((t) => /^Masks on top/.test(t)), `${list}`);
    await shot('ide-mask');
  });

  await step('dragging a handle in IDE mode changes the numbers in the text; undo brings them back', async () => {
    const before = await text(), whole_ = await box();
    const to = await grip('No effect');
    await drag(...to, to[0], whole_.y + whole_.height * 0.75); await page.settle();
    const line = (await text()).match(/to: \[([\d.]+)%, ([\d.]+)%\] {3}# horizon/);
    assert.ok(line && Math.abs(line[2] - 75) < 1.5, await text());
    assert.match(await text(), /exposure: = -values\.amount/);
    assert.ok(!await has('.stale'), 'no word about mistakes');
    await page.click('Undo'); await page.settle();
    assert.equal(await text(), before);
  });

  await step('Manual: the same mask with its name; sliders and invert are written to the file', async () => {
    await page.click('Manual'); await page.click('Masks'); await page.settle();
    assert.deepEqual(await masks(), ['sky']);
    await page.click('sky', '.panel'); await page.settle();
    assert.ok(await has('.shape'));
    await slide('mask-dehaze', 12); await page.click('Invert', '.panel'); await page.settle();
    const [a, b] = await lum(); assert.ok(b < plain - 15 && a > plain - 15, `inverted ${a} ${b}`);
    await shot('mask-file-manual');
    await page.click('IDE'); await page.settle();
    assert.match(await text(), /dehaze: 12/); assert.match(await text(), /invert: true/);
    await page.click('Undo'); await page.click('Undo'); await page.settle();
    assert.ok(!/invert|dehaze/.test(await text()));
  });

  await step('a slider of the photo goes to the preset, never to the mask', async () => {
    await page.click('Manual'); await page.click('Edit'); await slide('contrast', 7); await page.click('IDE'); await page.settle();
    assert.ok(!/contrast/.test(await text()));
    await page.click('Settings');
    const sets = await page.eval("[...document.querySelectorAll('.sets button')].map((b) => [...b.children].map((e) => e.textContent).join(' '))");
    assert.ok(sets.includes('contrast 7 photo.yaml') && sets.includes('sky: exposure -30 sky.yaml'), `${sets}`);
    await page.click('Problems');
  });

  await step('mistakes keep the photo as it is; two shapes are one too many', async () => {
    const good = await text(), was = await lum();
    await type(good.replace('  look:', '  radial:\n    size: 30%\n  look:'));
    assert.match(await problems(), /one shape/);
    assert.deepEqual(await lum(), was);
    await type(good); assert.match(await problems(), /No problems/);
  });

  await step('beside a mask drawn by hand; deleting the file mask leaves the other', async () => {
    await page.click('Manual'); await page.click('Masks'); await page.click('Add radial mask'); await slide('mask-exposure', 40); await page.settle();
    assert.equal((await masks()).length, 2);
    await page.click('sky', '.panel'); await page.click('Delete', '.panel'); await page.settle();
    assert.equal((await masks()).length, 1);
    const [a] = await lum(); assert.ok(Math.abs(a - plain) < 6, `${a}`);
    await page.click('Undo'); await page.settle(); assert.equal((await masks()).length, 2);
    await page.click('Undo'); await page.click('Undo'); await page.settle();
    assert.deepEqual(await masks(), ['sky']);
  });

  await step('a preset replaces the look and leaves the mask', async () => {
    await page.click('Edit'); assert.equal(await value('contrast'), 7);
    const was = await lum();
    await page.click('Presets'); await page.eval("document.querySelectorAll('.preset')[2].click()"); await page.settle(); // the first is None
    await page.click('Edit'); assert.notEqual(await value('contrast'), 7);
    await page.click('Masks'); assert.deepEqual(await masks(), ['sky']);
    await page.click('Undo'); await page.settle(); await page.click('Edit'); assert.equal(await value('contrast'), 7);
    assert.deepEqual(await lum(), was);
  });

  await step('the export has the mask', async () => {
    const bytes = await save('wide-pandora.jpg'), got = await colours(Buffer.from(bytes).toString('base64'), SPOTS); const seen = await read(SPOTS);
    got.forEach((p, i) => assert.ok(Math.abs(p[0] - seen[i][0]) < 5, `${got} ${seen}`));
  });

  await step('after a reload everything is still there', async () => {
    const was = await lum();
    await reopen();
    await page.wait("document.querySelector('.frame canvas')", 'the photo');
    await soon(async () => (await lum()).forEach((v, i) => assert.ok(Math.abs(v - was[i]) < 2)));
    await page.click('Masks'); await page.settle();
    assert.deepEqual(await masks(), ['sky']);
  });

  /** For a failure: what is stored for each photo. */
  const stored = () => page.eval(`(async () => { const out = []; for (const { name } of await indexedDB.databases()) { const db = await new Promise((ok, no) => { const q = indexedDB.open(name); q.onsuccess = () => ok(q.result); q.onerror = no; });
    for (const s of db.objectStoreNames) { const all = await new Promise((ok, no) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); q.onerror = no; });
      for (const r of all) if (r?.edits) out.push({ photo: r.name, radial: /radial/.test(JSON.stringify(r.edits.code)), y1: r.edits.masks?.map((m) => m.y1), code: r.edits.code && { y1: r.edits.code.masks?.map((m) => m.y1), files: r.edits.code.files.map((f) => f.file + ' ' + /to: .*/.exec(f.text)?.[0]) } }); } db.close(); } return JSON.stringify(out); })()`);

  const wide = async () => {
    await page.eval("document.querySelector('.pic[aria-label=\"wide.png\"]').click()");
    await page.wait("document.querySelector('footer .mono').textContent.includes('wide') && !document.querySelector('nav button').disabled", 'the wide photo');
  };
  const apply = () => page.eval("[...document.querySelectorAll('.panel button')].find((b) => /^Apply/.test(b.textContent.trim())).click()");

  await step('copied to a tall photo, it covers the same share of it', async () => {
    await open(await make('tall.png', 600, 900));
    await wide();
    await press('g'); await press('a', { metaKey: true }); await page.settle();
    // Only the masks, so their place is worked out without the look.
    await page.eval("(() => { for (const l of document.querySelectorAll('.panel .check')) if (/^(Light and colour|Masks)$/.test(l.textContent.trim())) l.querySelector('input').click(); })()"); await page.settle();
    await apply();
    await soon(async () => assert.match(await status(), /Edits copied to/));
    const copied = `${await status()} ${await stored()}`;
    await page.eval("document.querySelector('.gallery .pic[aria-label=\"tall.png\"]').click()");
    await page.wait("document.querySelector('footer .mono').textContent.includes('tall') && !document.querySelector('nav button').disabled", 'the tall photo');
    await press('Escape'); await page.settle();
    const at = [0.04, 0.15, 0.25, 0.3, 0.45, 0.9]; // 40% down is where it ends; sized for the wide photo it would be 27%
    let got;
    try {
      await soon(async () => { got = (await read(at.map((y) => [0.5, y]))).map((p) => p[0]); assert.ok(got[0] < got[4] - 15 && got[3] < got[4] - 1 && Math.abs(got[4] - got[5]) < 2, `${got}`); });
    } catch (e) { console.log(`copied: ${copied}\nopened: ${await stored()}`); throw e; }
    await press('i'); await page.settle();
    assert.ok((await files()).some((t) => /sky\.yaml/.test(t)));
  });

  await step('copied with a mistake in the file, the last good mask still lands in the right place', async () => {
    await wide(); await page.eval("[...document.querySelectorAll('.file')].find((e) => /sky\\.yaml/.test(e.textContent)).click()"); await page.settle();
    const good = await text(); assert.match(good, /kind: Mask/);
    await type(good.replace('  look:', '  radial:\n    size: 30%\n  look:')); assert.match(await problems(), /one shape/);
    await press('g'); await press('a', { metaKey: true }); await page.settle(); await apply();
    await soon(async () => {
      const tall = JSON.parse(await stored()).find((p) => p.photo === 'tall.png');
      assert.match(tall.code.files.join(), /sky\.yaml/); assert.ok(tall.radial && Math.abs(tall.y1[0] - 0.4) < 1e-9 && Math.abs(tall.code.y1[0] - 0.4) < 1e-9, JSON.stringify(tall));
    });
  });
  noErrors();
});
