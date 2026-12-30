// The manifest stored inside an exported photo: only when asked for, and it brings the
// edits back on the original. Run `npm run build` first, or `npm run test:app -- embed`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { embedManifest, manifestIn } from '../../src/lib/embed.js';
import { sha256 } from '../../src/lib/manifest.js';
import { sleep, test } from './kit.mjs';

test('the manifest in the photo', async ({ app }) => {
  const { page, soon, tmp, step, shot, status, open, save, slide, box, drag, has, value, photo, setText, noErrors } = app;
  const tick = (on) => page.eval(`(() => { const c = [...document.querySelectorAll('label.check')].find((l) => /Store the manifest/.test(l.textContent)).querySelector('input'); if (c.checked !== ${on}) c.click(); return c.checked; })()`);
  const checked = () => page.eval("[...document.querySelectorAll('label.check')].find((l) => /Store the manifest/.test(l.textContent)).querySelector('input').checked");
  const pick = (...paths) => page.files('input[accept*=".dng"]', paths);
  const same = (a, b) => page.eval(`(async () => { const px = async (s) => { const b = await createImageBitmap(new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(b.width, b.height).getContext('2d'); c.drawImage(b, 0, 0); return c.getImageData(0, 0, b.width, b.height).data; };
    const [x, y] = await Promise.all([px('${Buffer.from(a).toString('base64')}'), px('${Buffer.from(b).toString('base64')}')]); return x.length === y.length && x.every((v, i) => v === y[i]); })()`);
  let own;

  await step('off at first, and then nothing of it is in the file', async () => {
    await open(photo);
    await page.click('Masks'); await page.click('Brush', '.panel'); await page.settle();
    const b = await box(); await drag(b.x + b.width * 0.6, b.y + b.height * 0.3, b.x + b.width * 0.8, b.y + b.height * 0.6); await page.settle(); await slide('mask-exposure', 60);
    await page.click('Edit'); await slide('exposure', 15);
    await page.click('Export'); assert.equal(await checked(), false);
    for (const [label, ext] of [['JPEG', 'jpg'], ['PNG', 'png'], ['WebP', 'webp']]) {
      await page.click('Export'); await page.click(label);
      await setText('.suffixed input', `off-${ext}`); await tick(false); const off = await save(`off-${ext}.${ext}`);
      await setText('.suffixed input', `on-${ext}`); await tick(true); const on = await save(`on-${ext}.${ext}`);
      assert.match(await status(), /Its manifest is in it/);
      assert.equal(manifestIn(off), null); assert.ok(!Buffer.from(off).includes('diego.spelvia.com'));
      const text = manifestIn(on);
      assert.match(text, /exposure: 15/); assert.match(text, /brush:/); assert.ok(text.includes(await sha256(readFileSync(photo))));
      assert.doesNotMatch(text, /Testcam|iso:/);
      assert.deepEqual(Buffer.from(embedManifest(off, ext, text, 1200, 800)), Buffer.from(on), `${ext}: only the manifest is new`);
      assert.ok(await same(off, on), `${ext}: the same picture`);
      own ??= join(tmp, `on-${ext}.${ext}`);
    }
    if (await page.eval("[...document.querySelectorAll('.chip')].some((c) => c.textContent === 'TIFF')")) {
      await page.click('Export'); await page.click('TIFF'); await setText('.suffixed input', 'on-tif'); await page.click('Export'); assert.match(manifestIn(await save('on-tif.tif')), /bits: 16/);
    }
    await page.click('Export'); await page.click('JPEG'); await shot('store-manifest');
    if (process.env.KEEP_FILES) for (const f of ['on-jpg.jpg', 'on-png.png']) copyFileSync(join(tmp, f), join(process.env.KEEP_FILES, f));
    if (process.env.KEEP_FILES) copyFileSync(photo, join(process.env.KEEP_FILES, 'my photo.jpg'));
  });

  await step('the choice is remembered', async () => {
    await app.reopen(); await page.wait("!!document.querySelector('.frame canvas')", 'the photo'); await page.click('Export'); assert.equal(await checked(), true);
  });

  await step('opened as a photo it is a photo, and the manifest waits to be asked', async () => {
    await page.click('Edit'); await page.click('Reset all'); assert.equal(await value('exposure'), 0);
    await open(own);
    assert.match(await status(), /holds a manifest of how it was made/); assert.equal(await value('exposure'), 0);
    await page.click('Export'); await shot('stored-manifest'); await page.click('Use the manifest in this photo');
    await soon(async () => assert.match(await status(), /The edits from on-jpg\.jpg are on my photo\.jpg now\. Undo takes them back\./));
    assert.match(await page.eval("document.querySelector('footer .mono').textContent"), /^\s*my-photo\./); assert.equal(await value('exposure'), 15);
    await page.click('Undo'); assert.equal(await value('exposure'), 0);
  });

  await step('a photo with a bad one, or without its original, opens like any other', async () => {
    const text = manifestIn(readFileSync(own)), plain = readFileSync(photo), put = (name, t) => { const p = join(tmp, name); writeFileSync(p, embedManifest(plain, 'jpg', t, 1200, 800)); return p; };
    const use = async (message) => { await page.click('Export'); await page.click('Use the manifest in this photo'); await soon(async () => { assert.ok(await has('footer .err')); assert.match(await status(), message); }); await page.click('Dismiss'); };
    await open(put('bad.jpg', text.replace('exposure: 15', 'exposure: loud'))); await use(/^bad\.jpg, line \d+: /);
    await open(put('gone.jpg', text.replace('file: "my photo.jpg"', 'file: "lost.jpg"').replace(await sha256(plain), 'a'.repeat(64)))); await use(/This manifest is for lost\.jpg\. Open that photo first/);
  });

  await step('many at once, each with its own', async () => {
    await app.press('g'); await page.settle(); await app.press('a', { metaKey: true }); await page.settle(); await page.click('Export 4 photos as ZIP');
    const zip = join(tmp, 'diego-photos.zip'); await soon(() => readFileSync(zip)); await soon(async () => assert.match(await status(), /Saved 4 photos\./));
    const names = execFileSync('unzip', ['-Z1', zip]).toString().trim().split('\n'), found = names.map((n) => /file: "(.*)"/.exec(manifestIn(execFileSync('unzip', ['-p', zip, n], { maxBuffer: 1e8 })))[1]);
    assert.deepEqual(found.sort(), ['bad.jpg', 'gone.jpg', 'my photo.jpg', 'on-jpg.jpg']);
  });

  await step('one from when the app was called Pandora is not read, and is gone from every export', async () => {
    const old = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pandora="https://pandora.spelvia.com/ns/manifest/1.0/"><pandora:Manifest>apiVersion: pandora/v1\nkind: Edit\nmetadata:\n  name: secret\n</pandora:Manifest></rdf:Description></rdf:RDF></x:xmpmeta>';
    const body = Buffer.from(`http://ns.adobe.com/xap/1.0/\0${old}`), head = Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]), plain = readFileSync(photo), from = join(tmp, 'older.jpg');
    writeFileSync(from, Buffer.concat([plain.subarray(0, 2), head, body, plain.subarray(2)]));
    await open(from); assert.doesNotMatch(await status(), /manifest/);
    await page.click('Export'); assert.ok(!await page.eval("document.body.textContent.includes('Use the manifest in this photo')"));
    for (const [label, ext] of [['JPEG', 'jpg'], ['PNG', 'png'], ['WebP', 'webp'], ['TIFF', 'tif']]) for (const keep of ['Remove', 'Keep all']) for (const on of [false, true]) {
      if (!await page.eval(`[...document.querySelectorAll('.chip')].some((c) => c.textContent.trim() === '${label}')`)) continue; // no TIFF on a phone
      await page.click('Export'); await page.click(label); await page.click(keep); await tick(on);
      const name = `gone-${ext}-${keep === 'Remove' ? 1 : 2}-${on ? 1 : 2}`; await setText('.suffixed input', name);
      const out = await save(`${name}.${ext}`), text = Buffer.from(out).toString('latin1');
      assert.doesNotMatch(text, /pandora|secret/i, name); assert.equal(manifestIn(out) !== null, on, name);
    }
  });
  await sleep(100); noErrors();
});
