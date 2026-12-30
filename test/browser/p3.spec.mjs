// Photos with more colours than sRGB, from opening to the exported file; what a
// mask can do with process 2; and photos that were edited before it.
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeDng } from '../fixtures.mjs';
import { colourProfile } from '../../src/lib/icc.js';
import { coloursOf } from '../../src/lib/profile.js';
import { readTiff } from '../tiff.mjs';
import { at } from './process2/cases.mjs';
import { test } from './kit.mjs';

test('p3', async ({ app }) => {
  const { page, tmp, step, shot, status, open, save, setText, slide, has, photo, noErrors, press, soon, reopen, value } = app;
  let count = 0;
  const as = async (format, ext) => { const name = `p3-${++count}`; await page.click('Export'); await page.click(format); await setText('.suffixed input', name); return save(`${name}.${ext}`); };
  /** How far two pictures are apart in P3's numbers: [on average, at most]. */
  const apart = (a, b) => page.eval(`(async () => { const px = async (s) => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(i.width, i.height).getContext('2d', { colorSpace: 'display-p3' }); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height).data; };
    const a = await px('${Buffer.from(a).toString('base64')}'), b = await px('${Buffer.from(b).toString('base64')}'); let sum = 0, most = a.length === b.length ? 0 : 999; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; most = Math.max(most, d); } return [sum / a.length, most]; })()`);
  // Pure P3 colours: sRGB has none of them.
  const c = await page.eval("(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d', { colorSpace: 'display-p3' }); ['color(display-p3 1 0 0)', 'color(display-p3 0 1 0)', 'color(display-p3 0.9 0.4 0.1)'].forEach((f, i) => { x.fillStyle = f; x.fillRect(i * 100, 0, 100, 200); }); return c.toDataURL('image/png').split(',')[1]; })()");
  const p3 = join(tmp, 'p3.png'), bytes = Buffer.from(c, 'base64');
  writeFileSync(p3, bytes);

  await step('nothing is lost between opening and exporting', async () => {
    assert.equal(await coloursOf(new Uint8Array(bytes), 'png'), 'p3');
    await open(p3);
    const png = await as('PNG', 'png');
    assert.equal(await coloursOf(png, 'png'), 'p3');
    const [mean, most] = await apart(bytes, png);
    assert.ok(mean < 0.02 && most <= 1, `${mean} ${most}`); // only rounding
    for (const [name, ext] of [['JPEG', 'jpg'], ['WebP', 'webp']]) {
      const b = await as(name, ext);
      assert.equal(await coloursOf(b, name.toLowerCase()), 'p3', name);
      assert.ok((await apart(bytes, b))[0] < 2, name);
    }
    if (await page.eval("[...document.querySelectorAll('.panel button')].some((b) => b.textContent.trim() === 'TIFF')")) {
      const t = readTiff(await as('TIFF', 'tif'));
      assert.deepEqual(Buffer.from(t.icc), Buffer.from(colourProfile('p3')));
      assert.deepEqual([...t.px.slice(0, 3)], [65535, 0, 0]);
    }
    await shot('p3-export');
  });

  await step('sRGB when asked for, with metadata kept too', async () => {
    await page.click('Export'); await page.click('sRGB');
    const png = await as('PNG', 'png');
    assert.equal(await coloursOf(png, 'png'), 'srgb');
    assert.ok((await apart(bytes, png))[1] > 20);
    await page.click('Export'); await page.click('P3');
  });

  await step('the same picture as the command draws', async () => {
    const own = join(tmp, 'phone.png'); copyFileSync(at('phone.png'), own); await open(own); await page.click('Edit');
    for (const [k, v] of Object.entries({ exposure: 40, highlights: -70, shadows: 50, whites: 15, blacks: -20, contrast: 30, brightness: 10, fade: 10 })) await slide(k, v);
    const [mean, most] = await apart(readFileSync(at('phone-light.png')), await as('PNG', 'png'));
    assert.ok(mean < 0.2 && most <= 3, `${mean} ${most}`);
  });

  await step('a mask with curves, colours and toning of its own', async () => {
    await page.click('Masks'); await page.click('Add linear mask');
    const before = await as('PNG', 'png');
    await page.click('Masks'); await page.click('Mixer'); await slide('satRed', -100); await page.click('Orange'); await slide('satOrange', -100); await shot('mask-mixer');
    await page.click('Grading'); await slide('gradeShadowsHue', 220); await slide('gradeShadowsSat', 80); await shot('mask-grading');
    await page.click('More sliders'); await slide('mask-grain', 40);
    assert.ok((await apart(before, await as('PNG', 'png')))[0] > 0.5);
    await page.click('Masks'); await page.click('More sliders *'); assert.equal(await value('mask-grain'), 40);
    await page.click('Mixer *'); await page.click('Grading *'); await page.click('Curves'); await shot('mask-curves');
    await page.click('Reset mask sliders'); assert.ok((await apart(before, await as('PNG', 'png')))[1] <= 1);
  });

  await step('RAW keeps the colours the camera saw', async () => {
    const raw = join(tmp, 'wide.dng'); writeFileSync(raw, makeDng(240, 160, (x) => (x < 80 ? [0.5, 0.05, 0.05] : x < 160 ? [0.05, 0.5, 0.05] : [0.3, 0.3, 0.3])));
    await open(raw, 60_000); await shot('raw-wide');
    assert.equal(await coloursOf(await as('PNG', 'png'), 'png'), 'p3');
  });

  for (const [what, path] of [['a photo', photo], ['a RAW photo', join(tmp, 'wide.dng')]]) await step(`${what} edited before keeps its look until asked`, async () => {
    await open(path, 60_000); await page.click('Edit'); await slide('contrast', 60); await slide('exposure', 40);
    const now = await as('PNG', 'png');
    // As it was stored then: without the process.
    await reopen(); await page.wait("!document.querySelector('nav button').disabled && !!document.querySelector('.frame canvas')", 'the photo');
    await page.eval(`(async () => { const db = await new Promise((r) => { const q = indexedDB.open('pandora'); q.onsuccess = () => r(q.result); }); const t = db.transaction('photos', 'readwrite'), s = t.objectStore('photos');
      const all = await new Promise((r) => { const q = s.getAll(); q.onsuccess = () => r(q.result); }); for (const p of all) { delete p.edits.adj.process; delete p.edits.develop; s.put(p); } await new Promise((r) => { t.oncomplete = r; }); db.close(); })()`);
    await reopen(); await page.wait("!document.querySelector('nav button').disabled && !!document.querySelector('.frame canvas')", 'the photo');
    await page.click('Edit'); assert.equal(await value('contrast'), 60); await shot('old-process');
    const old = await as('PNG', 'png'); assert.ok((await apart(now, old))[1] > 8, 'drawn as before');
    await page.click('Edit'); await page.click('Use the new processing'); assert.match(await status(), /new processing|RAW file again/); // RAW is decoded again for it
    await page.wait("!/RAW file again/.test(document.body.textContent) && !document.querySelector('nav button').disabled", 'the photo');
    assert.ok((await apart(now, await as('PNG', 'png')))[1] <= 1);
    await press('z', { metaKey: true }); await page.click('Edit'); await soon(async () => assert.ok(await page.eval("[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Use the new processing')")));
  });

  noErrors();
});
