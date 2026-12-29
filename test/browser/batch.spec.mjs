// Many photos at once: selecting, copying edits, undo, export as ZIP, sharing,
// removing. Run `npm run build` first, or `npm run test:app -- batch`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, readMetadata } from '../../src/lib/metadata.js';
import { sleep, test } from './kit.mjs';

test('batch', async ({ app }) => {
  const { page, soon, reopen, tmp, URL_, step, shot, status, slide, read, press, has, value, save, setText, photo, noErrors } = app;
  const idle = () => page.wait("!document.querySelector('nav button').disabled && !document.querySelector('.arriving, progress') && !/Adding|Opening/.test(document.querySelector('[role=status]').textContent)", 'idle');
  const canvas = async (name, w, h, colour) => { const p = join(tmp, name); writeFileSync(p, Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, ${w}, 0); g.addColorStop(0, '${colour}'); g.addColorStop(1, '#808080'); x.fillStyle = g; x.fillRect(0, 0, ${w}, ${h}); return c.toDataURL('image/png').split(',')[1]; })()`), 'base64')); return p; };
  const box = (n, shift = false) => page.eval(`document.querySelector('[aria-label="Select ${n}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: ${shift} }))`).then(() => page.settle());
  const chosen = () => page.eval("[...document.querySelectorAll('.box input:checked')].map((i) => i.getAttribute('aria-label').slice(7)).join(' ')"), heading = () => page.eval("document.querySelector('.panel .kicker').textContent");
  const part = async (label, on) => { await page.eval(`(() => { const i = [...document.querySelectorAll('.panel .check')].find((l) => l.textContent.trim() === '${label}').querySelector('input'); if (i.checked !== ${on}) i.click(); })()`); await page.settle(); };
  const stored = (n) => page.eval(`new Promise((res) => { const r = indexedDB.open('pandora'); r.onsuccess = () => { const q = r.result.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => { r.result.close(); const { edits: e, stars, flag } = q.result.find((p) => p.name === '${n}'); res([e.adj.exposure ?? 0, +e.geo.crop.w.toFixed(2), e.geo.rot, e.masks.length, e.spots.length, stars, flag].join()); }; }; })`);
  const thumb = (n) => page.eval(`(async () => { const i = document.querySelector('.pic[aria-label="${n}"] img'); await i.decode(); const c = new OffscreenCanvas(8, 8).getContext('2d'); c.drawImage(i, 0, 0, 8, 8); return [c.getImageData(1, 4, 1, 1).data[0], i.naturalWidth, i.naturalHeight]; })()`);
  const go = async (n) => { if (await has('.gallery')) await press('Escape'), await press('Escape'); await page.click(n, '.strip'); await idle(); };
  const grid = async () => { if (!await has('.gallery')) await press('g'); await page.settle(); };
  const file = async (name) => { const p = join(tmp, name); for (let i = 0; i < 150 && !existsSync(p); i++) await sleep(100); assert.ok(existsSync(p), `${name} was not saved; have ${readdirSync(tmp)}`); await sleep(200); return p; };
  // Read and taken away, as the next one has the same name.
  const unzip = (p) => { execFileSync('unzip', ['-tqq', p]); const out = Object.fromEntries(execFileSync('unzip', ['-Z1', p]).toString().trim().split('\n').map((n) => [n, execFileSync('unzip', ['-p', p, n], { maxBuffer: 1e8 })])); rmSync(p); return out; };

  const files = [await canvas('a.png', 600, 400, '#803030'), await canvas('b.png', 400, 600, '#308030'), await canvas('c.png', 600, 400, '#303080'), photo];
  await page.files('input[accept*=".dng"]', files); await page.wait("document.querySelectorAll('.pic').length === 4", 'four photos'); await idle();

  await step('selecting: boxes, Shift, keys, and never what the filter hides', async () => {
    await grid(); await box('a.png'); assert.equal(await heading(), '1 photo selected'); await box('c.png', true); assert.equal(await chosen(), 'a.png b.png c.png'); await box('b.png'); assert.equal(await chosen(), 'a.png c.png');
    await press('Escape'); assert.equal(await chosen(), ''); assert.ok(await has('.gallery')); await press('a', { ctrlKey: true }); await page.settle(); assert.equal(await heading(), '4 photos selected'); await page.click('Select none'); await sleep(50);
    const key = (k, shiftKey = false) => page.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', shiftKey: ${shiftKey}, bubbles: true, cancelable: true }))`).then(() => page.settle());
    await page.eval("document.querySelector('.gallery .pic').focus()"); await key(' '); await key('ArrowRight'); await key('ArrowRight'); await key(' ', true); assert.equal(await chosen(), 'a.png b.png c.png');
    await page.eval("document.querySelector('.pic[aria-label=\"b.png\"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true }))"); await page.settle(); assert.equal(await chosen(), 'a.png c.png', 'Cmd and click'); assert.ok(await has('.gallery'), 'does not open it');
    await page.click('4 stars', '.panel'); await page.click('Pick', '.panel'); await sleep(500); await soon(async () => assert.match(await stored('a.png'), /,4,1$/)); await soon(async () => assert.match(await stored('c.png'), /,4,1$/)); await soon(async () => assert.match(await stored('b.png'), /,0,0$/));
    await press('a', { metaKey: true }); await page.eval("(() => { const s = document.querySelector('select[aria-label=Show]'); s.value = 'picked'; s.dispatchEvent(new Event('change', { bubbles: true })); })()"); await page.settle(); assert.equal(await heading(), '2 photos selected', 'hidden ones are left out'); await page.click('Show all'); await page.click('Select none');
  });

  await step('copying light and colour: only that, to all, with new small pictures; undone in one step', async () => {
    await go('a.png'); await page.click('Edit'); await slide('exposure', 40); await page.click('Crop'); await page.click('1:1'); await page.click('Apply'); await page.click('Masks'); await page.click('Add linear mask'); await slide('mask-exposure', -50); await sleep(700);
    await go('b.png'); await page.click('Edit'); await slide('exposure', -10); await sleep(700); await go('a.png'); await grid();
    const before = [await thumb('b.png'), await thumb('c.png')]; await press('a', { metaKey: true }); await page.settle(); await shot('batch');
    await page.click('Apply to 3 photos'); await idle(); await soon(async () => assert.match(await status(), /Edits copied to 3 photos/)); await soon(async () => assert.equal(await stored('b.png'), '40,1,0,0,0,0,0')); await soon(async () => assert.equal(await stored('c.png'), '40,1,0,0,0,4,1'));
    const after = [await thumb('b.png'), await thumb('c.png')]; assert.ok(after[0][0] > before[0][0] + 10 && after[1][0] > before[1][0] + 10, `${before} -> ${after}`); assert.ok(after[0][2] > after[0][1], 'still upright');
    // One of them is edited afterwards: undo leaves that one alone.
    await go('c.png'); assert.equal(await value('exposure'), 40); await slide('exposure', 55); await sleep(700); await grid(); await page.click('Undo'); await idle(); await soon(async () => assert.match(await status(), /Undone for 2 photos\. 1 photo edited since kept its edits/));
    await soon(async () => assert.match(await stored('b.png'), /^-10,/)); await soon(async () => assert.match(await stored('c.png'), /^55,/)); await soon(async () => assert.match(await stored('my photo.jpg'), /^0,/)); assert.ok(Math.abs((await thumb('b.png'))[0] - before[0][0]) <= 3); assert.equal(await page.eval("[...document.querySelectorAll('nav button')].find((b) => b.getAttribute('aria-label') === 'Undo').disabled"), true);
  });

  await step('copying crop, masks and spots too, also to a photo of another shape', async () => {
    await go('a.png'); await page.click('Crop'); await slide('angle', 12); await page.click('Apply'); await sleep(700); await grid(); await page.click('Select none').catch(() => {}); await box('b.png'); await part('Crop, rotation and perspective', true); await part('Masks', true); await part('Light and colour', false); await page.click('Apply to 1 photo'); await idle();
    const s = await stored('b.png'); assert.match(s, /^-10,/, 'its own light stays'); assert.match(s, /,1,0,0,0$/, 'one mask'); await go('b.png'); await page.click('Masks'); assert.equal(await page.eval("document.querySelectorAll('[aria-label=Masks] button').length"), 1); await page.click('Crop'); assert.equal(await value('angle'), 12); await page.click('Cancel');
    // Undo while that photo is the open one: it changes on the spot, and can be undone itself.
    await grid(); await page.click('Undo'); await idle(); await page.click('Done'); await page.click('Masks'); assert.equal(await page.eval("document.querySelectorAll('[aria-label=Masks] button').length"), 0); await page.click('Undo'); assert.equal(await page.eval("document.querySelectorAll('[aria-label=Masks] button').length"), 1); await page.click('Redo'); await sleep(700);
  });

  let single;
  await step('exporting: a ZIP with the same files as one by one', async () => {
    await go('a.png'); await page.click('Export'); await setText('.suffixed input', 'same'); await sleep(600); single = Buffer.from(await save('same.jpg')); await go('c.png'); await page.click('Export'); await setText('.suffixed input', 'same'); await sleep(700);
    await grid(); await press('a', { metaKey: true }); await page.settle(); await page.click('Export 4 photos as ZIP'); const out = unzip(await file('pandora-photos.zip')); await idle(); await soon(async () => assert.match(await status(), /Saved 4 photos\./));
    assert.deepEqual(Object.keys(out), ['same.jpg', 'b-pandora.jpg', 'same-2.jpg', 'my-photo-pandora.jpg']); assert.ok(out['same.jpg'].equals(single), 'byte for byte'); assert.equal(readMetadata(new Uint8Array(out['my-photo-pandora.jpg']), 'jpeg'), null, 'no metadata unless asked for');
  });

  await step('exporting: settings, metadata, a missing photo, and one photo without a ZIP', async () => {
    await page.click('Keep, no location'); await page.click('50%'); await page.eval("new Promise((res) => { const r = indexedDB.open('pandora'); r.onsuccess = () => { const t = r.result.transaction(['photos', 'files'], 'readwrite'), q = t.objectStore('photos').getAll(); q.onsuccess = () => t.objectStore('files').delete(q.result.find((p) => p.name === 'b.png').id); t.oncomplete = () => { r.result.close(); res(); }; }; })");
    await page.click('Export 4 photos as ZIP'); const out = unzip(await file('pandora-photos.zip')); await idle(); await soon(async () => assert.match(await status(), /1 photo could not be exported\. b\.png: It is no longer/)); assert.equal(Object.keys(out).length, 3);
    const d = describe(readMetadata(new Uint8Array(out['my-photo-pandora.jpg']), 'jpeg')); assert.equal(d.camera, 'Testcam T-1'); assert.equal(d.location, false);
    assert.equal(await page.eval(`createImageBitmap(new Blob([Uint8Array.from(atob('${out['my-photo-pandora.jpg'].toString('base64')}'), (c) => c.charCodeAt(0))])).then((i) => i.width + 'x' + i.height)`), '600x400');
    await page.click('Dismiss'); await page.click('Remove', '.panel'); await page.click('100%'); await page.click('Select none'); await box('c.png'); await page.click('PNG'); await page.click('Export 1 photo'); assert.equal(readFileSync(await file('same.png')).subarray(1, 4).toString(), 'PNG'); await idle(); await page.click('JPEG');
  });

  await step('cancelling an export saves nothing, and the page asks before closing meanwhile', async () => {
    await press('a', { metaKey: true }); await page.settle(); const had = readdirSync(tmp).length;
    // Hold every encoding until told otherwise.
    await page.eval("(() => { const real = HTMLCanvasElement.prototype.toBlob; window.held = []; HTMLCanvasElement.prototype.toBlob = function (...a) { held.push(() => real.apply(this, a)); }; window.letGo = () => { HTMLCanvasElement.prototype.toBlob = real; held.forEach((f) => f()); }; })()");
    await page.click('Export 4 photos as ZIP'); await page.wait('window.held.length === 1', 'the first one to be encoded'); assert.equal(await page.eval("document.querySelector('.panel .mono').textContent"), '1 of 4'); await shot('exporting');
    assert.equal(await page.eval("(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()"), true); await press('g'); await page.click('Edit'); await page.settle(); assert.ok(await has('.gallery progress, .panel progress'), 'it stays in view');
    await page.click('Cancel'); await page.settle(); assert.equal(await page.eval("[...document.querySelectorAll('.panel .block button')].map((b) => b.textContent.trim() + b.disabled).join()"), 'Stopping after this one…true'); await page.eval('letGo()'); await idle(); await soon(async () => assert.match(await status(), /Export stopped/)); await sleep(300); assert.equal(readdirSync(tmp).length, had);
  });

  await step('sharing several, with a second tap when needed', async () => {
    const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "window.shared = []; window.late = true; navigator.canShare = () => true; navigator.share = async ({ files }) => { if (window.late) { window.late = false; throw new DOMException('x', 'NotAllowedError'); } window.shared.push(files.map((f) => f.name + ' ' + f.type)); };" });
    await reopen(); await page.wait("!!document.querySelector('.frame canvas')", 'the photo'); await idle(); await grid(); await box('a.png'); await box('c.png'); await page.click('Share or save to Photos', '.panel'); await page.wait("document.querySelector('.panel').textContent.includes('(ready)')", 'second tap'); await page.click('Share 2 photos (ready)'); await page.wait('window.shared.length === 1', 'share');
    assert.deepEqual(await page.eval('window.shared[0]'), ['same.jpg image/jpeg', 'same.jpg image/jpeg']); await page.settle(); await soon(async () => assert.doesNotMatch(await status(), /ready/)); await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  });

  await step('phone: select and act; then remove the selection, and work without storage', async () => {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(300); await shot('phone-batch'); assert.ok(await page.eval("document.documentElement.scrollWidth <= 390 && document.querySelector('.gallery').clientHeight > 250")); await page.send('Emulation.clearDeviceMetricsOverride'); await sleep(200);
    await page.click('Select none'); await box('b.png'); await box('my photo.jpg'); page.dialogs.length = 0; await page.click('Remove 2 photos'); await idle(); assert.match(page.dialogs.join(), /Remove these 2 photos and any edits/); assert.equal(await page.eval("document.querySelectorAll('.pic').length"), 2);
    await go('a.png'); await page.click('Export'); await page.eval("document.querySelector('.keeps input').click()"); await sleep(400); await page.files('input[accept*=".dng"]', files.slice(1, 3)); await page.wait("document.querySelectorAll('.pic').length === 3", 'three'); await idle();
    await page.click('Edit'); await slide('exposure', 30); await grid(); await press('a', { metaKey: true }); await page.settle(); await part('Light and colour', true); await page.click('Apply to 2 photos'); await idle(); await go('c.png'); assert.equal(await value('exposure'), 30);
    const asks = () => page.eval("(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()"); assert.equal(await asks(), true); await grid(); await press('a', { metaKey: true }); await page.settle(); await page.click('Export 3 photos as ZIP'); await file('pandora-photos.zip'); await idle(); assert.equal(await asks(), false, 'all of them are exported');
  });
  noErrors();
});
