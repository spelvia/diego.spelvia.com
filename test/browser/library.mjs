// Many photos: adding, switching, each with its own edits, removing, storage,
// two tabs, and the photo saved by the version before. Run `npm run build` first,
// or `npm run test:app -- library`.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeDng, makeUnknownDng } from '../fixtures.mjs';
import { sleep } from './harness.mjs';
import { run } from './kit.mjs';

await run(async ({ page, soon, reopen, tmp, URL_, step, shot, status, slide, read, press, has, value, save, setText, photo, noErrors }) => {
  const canvas = async (w, h, colour, type = 'image/png') => Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const x = c.getContext('2d'); x.fillStyle = '${colour}'; x.fillRect(0, 0, ${w}, ${h}); return c.toDataURL('${type}').split(',')[1]; })()`), 'base64');
  const file = (name, bytes) => { const p = join(tmp, name); writeFileSync(p, bytes); return p; };
  const pick = (...paths) => page.files('input[accept*=".dng"]', paths);
  const idle = () => page.wait("!document.querySelector('nav button').disabled && !document.querySelector('.arriving') && !/Adding|Opening/.test(document.querySelector('[role=status]').textContent)", 'idle');
  const names = () => page.eval("[...document.querySelectorAll('.pic')].map((b) => b.getAttribute('aria-label'))"), now = () => page.eval("document.querySelector('.pic[aria-current]')?.getAttribute('aria-label')");
  const mid = async () => (await read([[0.5, 0.5]]))[0], near = (a, b, by = 6) => a.every((v, i) => Math.abs(v - b[i]) <= by);
  const go = async (name) => { await page.click(name, page.grid ? '.gallery' : '.strip'); await idle(); };
  const db = (body) => page.eval(`new Promise((res, rej) => { const r = indexedDB.open('pandora'); r.onerror = rej; r.onsuccess = () => { const d = r.result, t = d.transaction(['photos', 'files'], 'readwrite'), photos = t.objectStore('photos'), files = t.objectStore('files'); let out; ${body}; t.oncomplete = () => { d.close(); res(out); }; }; })`);
  const stored = () => db("const p = photos.getAll(), f = files.getAllKeys(); f.onsuccess = () => { out = { photos: p.result.map((x) => [x.name, x.edits.adj.exposure ?? 0]).sort(), files: f.result.length }; }");
  // Average colour of a thumbnail, by name.
  const thumb = (name) => page.eval(`(async () => { const i = document.querySelector('.pic[aria-label="${name}"] img'); if (!i) return null; await i.decode(); const c = new OffscreenCanvas(8, 8).getContext('2d'); c.drawImage(i, 0, 0, 8, 8); return { px: [...c.getImageData(4, 4, 1, 1).data].slice(0, 3), w: i.naturalWidth, h: i.naturalHeight }; })()`);

  const red = file('red.png', await canvas(600, 400, '#b03030')), green = file('green.png', await canvas(400, 600, '#30a030')), blue = file('blue.jpg', await canvas(600, 400, '#3030b0', 'image/jpeg'));
  const raw = file('grey.dng', makeDng(320, 240, () => [0.18, 0.18, 0.18])), odd = file('odd.dng', makeUnknownDng(640, 480, new Uint8Array(await canvas(320, 240, '#a08020', 'image/jpeg')), 320, 240)), bad = file('notes.txt', 'hello');

  await step('the photo kept by the version before comes along', async () => {
    await page.eval(`(async () => { const gone = indexedDB.deleteDatabase('pandora'); await new Promise((r) => (gone.onsuccess = r));
      const f = new File([Uint8Array.from(atob('${(await canvas(600, 400, '#b03030')).toString('base64')}'), (c) => c.charCodeAt(0))], 'old.png', { type: 'image/png' });
      await new Promise((res) => { const r = indexedDB.open('pandora', 1); r.onupgradeneeded = () => r.result.createObjectStore('session'); r.onsuccess = () => { const t = r.result.transaction('session', 'readwrite'), s = t.objectStore('session'); s.put({ id: 'one', file: f }, 'photo'); s.put({ id: 'one', adj: { exposure: 25 }, outName: 'kept' }, 'edits'); t.oncomplete = () => { r.result.close(); res(); }; }; }); })()`);
    await page.goto(URL_); await page.wait("!!document.querySelector('#exposure')", 'the old photo'); await idle();
    assert.equal(await value('exposure'), 25); assert.match(await page.eval("document.querySelector('footer .mono').textContent"), /old\.png/); assert.equal(await has('.strip'), false, 'one photo needs no strip');
    await page.click('Export'); assert.equal(await page.eval("document.querySelector('.suffixed input').value"), 'kept'); await page.click('Remove this photo'); await sleep(300); await soon(async () => assert.deepEqual(await stored(), { photos: [], files: 0 }));
  });

  await step('several files at once: the first opens, the rest follow, others are refused by name', async () => {
    await pick(red, green, bad, blue, raw, odd); await page.wait("document.querySelectorAll('.pic').length === 5 && !!document.querySelector('footer .err')", 'five photos');
    assert.deepEqual(await names(), ['red.png', 'green.png', 'blue.jpg', 'grey.dng', 'odd.dng']); await soon(async () => assert.match(await status(), /1 of 6 files was not added\. notes\.txt: Not a supported/)); await page.click('Dismiss');
    assert.equal(await now(), 'red.png'); assert.ok(near(await mid(), [176, 48, 48])); await soon(async () => assert.equal((await stored()).files, 5)); await shot('strip');
    const t = await thumb('green.png'); assert.ok(near(t.px, [48, 160, 48], 10) && t.h > t.w, JSON.stringify(t)); assert.ok(near((await thumb('odd.dng')).px, [160, 128, 32], 14), 'the preview inside a RAW'); assert.equal(await thumb('grey.dng'), null, 'no preview inside');
  });

  await step('each photo keeps its own edits, undo steps and file name', async () => {
    await page.click('Edit'); await slide('exposure', 40); await page.click('Export'); await setText('.suffixed input', 'my red'); await page.click('Edit');
    await go('green.png'); assert.equal(await value('exposure'), 0); assert.ok(near(await mid(), [48, 160, 48])); await slide('exposure', -30); const dark = await mid(); assert.ok(dark[1] < 140);
    await go('red.png'); assert.equal(await value('exposure'), 40); assert.ok((await mid())[0] > 190); await page.click('Undo'); assert.equal(await value('exposure'), 0); await page.click('Redo');
    await page.click('Export'); assert.equal(await page.eval("document.querySelector('.suffixed input').value"), 'my red'); assert.ok((await save('my red.jpg')).length > 500);
    await go('green.png'); assert.ok(near(await mid(), dark, 1)); assert.ok(await page.eval("document.querySelector('.tabbar .on').textContent.trim() === 'Export'"), 'the tool stays'); await page.click('Edit');
    assert.ok(near((await thumb('green.png')).px, dark, 12), 'the small picture shows the edits'); assert.equal(await page.eval("document.querySelectorAll('.pic .mark').length"), 2);
    await go('grey.dng'); await page.wait(`!!document.querySelector('.pic[aria-label="grey.dng"] img')`, 'its picture, once opened');
  });

  await step('a RAW file taken sideways gets an upright small picture', async () => {
    const two = Buffer.from(await page.eval("(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 240; const x = c.getContext('2d'); x.fillStyle = '#c00000'; x.fillRect(0, 0, 160, 240); x.fillStyle = '#0000c0'; x.fillRect(160, 0, 160, 240); return c.toDataURL('image/jpeg').split(',')[1]; })()"), 'base64');
    const upright = async (sel, what) => { const [w, h, top, bottom] = await page.eval(`(async () => { const i = document.querySelector('${sel}'); await i.decode(); const c = new OffscreenCanvas(240, 320).getContext('2d'); c.drawImage(i, 0, 0); return [i.naturalWidth, i.naturalHeight, [...c.getImageData(120, 40, 1, 1).data], [...c.getImageData(120, 280, 1, 1).data]]; })()`); assert.deepEqual([w, h], [240, 320], what); assert.ok(top[0] > 150 && bottom[2] > 150, `${what}: ${top} / ${bottom}`); };
    const side = file('side.dng', makeUnknownDng(640, 480, new Uint8Array(two), 320, 240, 6)), extra = file('extra.png', await canvas(300, 200, '#808080')), pic = '.pic[aria-label="side.dng"] img';
    await pick(extra, side); await page.wait("document.querySelectorAll('.pic').length === 7", 'two more'); await idle(); await upright(pic, 'before opening');
    await go('side.dng'); assert.match(await page.eval("document.querySelector('footer .mono').textContent"), /240×320/); const [a, b] = await read([[0.5, 0.2], [0.5, 0.8]]); assert.ok(a[0] > 150 && b[2] > 150, `opened: ${a} / ${b}`);
    await slide('exposure', 5); await sleep(700); await upright(pic, 'after opening'); await page.click('Undo'); await go('grey.dng'); await press('g'); await page.click('Remove extra.png'); await sleep(300); await press('g');
    await press('g'); await page.click('Remove side.dng'); await sleep(300); await press('g');
  });

  await step('keys and quick clicks: the last one asked for is shown', async () => {
    await press('ArrowRight'); await soon(async () => assert.equal(await now(), 'odd.dng')); await idle(); await press('ArrowRight'); await idle(); assert.equal(await now(), 'odd.dng', 'the end');
    for (const n of ['red.png', 'grey.dng', 'green.png', 'blue.jpg']) await page.click(n, '.strip'); await idle(); assert.equal(await now(), 'blue.jpg'); assert.ok(near(await mid(), [48, 48, 176], 8)); assert.equal(await value('exposure'), 0);
    await press('ArrowLeft'); await press('ArrowLeft'); await idle(); assert.equal(await now(), 'red.png'); assert.equal(await value('exposure'), 40);
    // A slider keeps its own arrow keys; a crop in progress is kept when leaving.
    await page.eval("document.querySelector('#exposure').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))"); await sleep(100); assert.equal(await now(), 'red.png');
    await page.click('Crop'); await page.click('1:1'); await go('green.png'); await go('red.png'); assert.deepEqual(await page.eval("(() => { const r = document.querySelector('.frame').getBoundingClientRect(); return Math.round(r.width - r.height); })()"), 0);
  });

  await step('a file that is there already is opened, not added again', async () => {
    await pick(green); await idle(); assert.equal(await now(), 'green.png'); await soon(async () => assert.match(await status(), /already in the library/)); assert.equal(await value('exposure'), -30);
    await pick(red, blue); await page.wait("/already in the library/.test(document.querySelector('[role=status]').textContent)", 'the message'); assert.equal((await names()).length, 5);
  });

  await step('a reload brings back every photo and the open one', async () => {
    await sleep(600); page.dialogs.length = 0; await reopen(); await page.wait("!!document.querySelector('.frame canvas')", 'the photo'); await idle();
    assert.deepEqual(page.dialogs, []); assert.equal(await now(), 'green.png'); assert.equal((await names()).length, 5); assert.equal(await value('exposure'), -30);
    await go('red.png'); assert.equal(await value('exposure'), 40);
  });

  await step('the grid: open, keyboard, remove one', async () => {
    await press('g'); assert.ok(await has('.gallery')); assert.equal(await has('.strip'), false); await shot('grid'); page.grid = true;
    assert.match(await page.eval("document.querySelector('.panel').textContent"), /5 photos kept, \d+ [KM]B\./);
    await press('Escape'); assert.equal(await has('.gallery'), false); await press('g');
    const key = (k) => page.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true }))`), focus = () => page.eval("document.activeElement.getAttribute('aria-label')");
    await page.eval("document.querySelector('.gallery .pic').focus()"); await key('ArrowRight'); await key('ArrowRight'); assert.equal(await focus(), 'blue.jpg'); await key('ArrowLeft'); assert.equal(await focus(), 'green.png');
    page.dialogs.length = 0; await page.click('Remove odd.dng'); await sleep(300); assert.deepEqual(page.dialogs, [], 'nothing to lose'); assert.equal((await names()).length, 4);
    page.accept = false; await page.click('Remove green.png'); await sleep(300); assert.match(page.dialogs.join(), /Remove green\.png and its edits/); assert.equal((await names()).length, 4);
    page.accept = true;
    // Storage held up until the test lets go: until the copy is gone, nothing else can be asked for.
    await page.eval("new Promise((res) => { const r = indexedDB.open('pandora'); r.onsuccess = () => { const d = r.result, s = d.transaction(['photos', 'files'], 'readwrite').objectStore('photos'); window.held = true; const hold = () => { if (window.held) s.count().onsuccess = hold; else d.close(); }; hold(); res(); }; })");
    await page.click('Remove red.png'); await page.settle();
    assert.ok(await page.eval("document.querySelector('nav button').disabled && [...document.querySelectorAll('.pic')].every((b) => b.disabled)"), 'busy while removing'); await page.eval('window.held = false'); await idle(); assert.deepEqual(await names(), ['green.png', 'blue.jpg', 'grey.dng']); assert.equal(await now(), 'green.png', 'the next one opens behind the grid'); assert.ok(await has('.gallery'));
    await go('blue.jpg'); page.grid = false; assert.equal(await has('.gallery'), false); assert.ok(near(await mid(), [48, 48, 176], 8)); await sleep(300);
    await soon(async () => assert.deepEqual((await stored()).photos.map((p) => p[0]), ['blue.jpg', 'green.png', 'grey.dng'])); await soon(async () => assert.equal((await stored()).files, 3));
  });

  const front = () => page.eval("document.dispatchEvent(new Event('visibilitychange'))").then(() => sleep(400));
  await step('another tab: its photos appear, and removing the open one there does not lose it here', async () => {
    await db("const p = photos.getAll(), k = files.getAllKeys(), f = files.getAll(); f.onsuccess = () => { const b = p.result.find((x) => x.name === 'blue.jpg'); photos.put({ ...b, id: 'other', name: 'other.jpg', added: b.added + 1e9 }); files.put(f.result[k.result.indexOf(b.id)], 'other'); photos.delete(b.id); files.delete(b.id); }");
    await front(); assert.deepEqual(await names(), ['green.png', 'blue.jpg', 'grey.dng', 'other.jpg']);
    await slide('exposure', 15); const saved = async () => (await stored()).photos.map((p) => p.join()).join(' '); for (let i = 0; i < 50 && !/blue/.test(await saved()); i++) await sleep(100);
    await soon(async () => assert.equal(await saved(), 'blue.jpg,15 green.png,-30 grey.dng,0 other.jpg,0')); await soon(async () => assert.equal((await stored()).files, 4));
    await go('other.jpg'); assert.equal(await value('exposure'), 0);
  });

  await step('a photo missing from storage is reported, and the open one stays', async () => {
    await db("const p = photos.getAll(); p.onsuccess = () => files.delete(p.result.find((x) => x.name === 'grey.dng').id)");
    await page.click('grey.dng', '.strip'); await page.wait("!!document.querySelector('footer .err')", 'the message'); await soon(async () => assert.match(await status(), /grey\.dng is no longer/)); assert.equal(await now(), 'other.jpg'); assert.ok(near(await mid(), [48, 48, 176], 8));
    await page.click('Dismiss'); await press('g'); await page.click('Remove grey.dng'); await sleep(300); await press('g');
  });

  await step('not keeping photos: they work until the page closes, and edits ask first', async () => {
    await page.click('Export'); page.accept = false; page.dialogs.length = 0; await page.eval("document.querySelector('.check input').click()"); await sleep(200);
    assert.match(page.dialogs.join(), /the other 2 photos leave/); assert.ok(await page.eval("document.querySelector('.check input').checked")); await soon(async () => assert.equal((await stored()).files, 3));
    page.accept = true; await page.eval("document.querySelector('.check input').click()"); await sleep(400); await soon(async () => assert.equal((await stored()).files, 0)); assert.equal(await has('.strip'), false);
    await pick(red, green); await page.wait("document.querySelectorAll('.pic').length === 3", 'three'); await idle(); assert.equal(await now(), 'red.png'); await soon(async () => assert.equal((await stored()).files, 0));
    await page.click('Edit'); await slide('exposure', 22); await go('green.png'); assert.equal(await value('exposure'), 0); await go('red.png'); assert.equal(await value('exposure'), 22); await go('green.png');
    assert.equal(await page.eval("(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()"), true, 'the edited one is not open, but would be lost');
    await page.click('Export'); await page.eval("document.querySelector('.check input').click()"); await sleep(800); await soon(async () => assert.deepEqual((await stored()).photos, [['green.png', 0], ['other.jpg', 0], ['red.png', 22]]));
    assert.equal(await page.eval("(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()"), false);
  });

  await step('no room: a warning before, and what does not fit still works', async () => {
    await page.eval("navigator.storage.estimate = async () => ({ quota: 1000, usage: 900 })"); page.dialogs.length = 0; page.accept = false; await pick(blue, raw); await sleep(400);
    assert.match(page.dialogs.join(), /has room for about 1 KB/); assert.equal((await names()).length, 3);
    await page.eval("(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k) { if (this.name === 'files') queueMicrotask(() => this.transaction.abort()); return put.call(this, v, k); }; })()");
    page.accept = true; await pick(blue, raw); await page.wait("document.querySelectorAll('.pic').length === 5", 'five'); await idle(); await soon(async () => assert.match(await status(), /would not keep a copy/)); await soon(async () => assert.equal((await stored()).files, 3));
    await page.click('Edit'); await slide('exposure', 12); await go('red.png'); await slide('exposure', 33); await go('blue.jpg'); assert.equal(await value('exposure'), 12); await soon(async () => assert.deepEqual((await stored()).photos, [['green.png', 0], ['other.jpg', 0], ['red.png', 33]], 'kept photos still save'));
    await page.click('Export'); assert.match(await page.eval("document.querySelector('.panel').textContent"), /2 photos could not be kept/);
  });

  await step('phone: strip, grid and every control named', async () => {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(300); await page.click('Edit'); await sleep(200); await shot('phone-strip');
    assert.ok(await page.eval("document.documentElement.scrollWidth <= 390 && document.querySelector('.stage').clientHeight > 250")); await page.click('All photos'); await sleep(200); await shot('phone-grid');
    assert.ok(await page.eval("document.documentElement.scrollWidth <= 390 && document.querySelector('.gallery').clientHeight > 250")); assert.deepEqual(await page.eval("[...document.querySelectorAll('button')].filter((b) => !b.getAttribute('aria-label') && !b.textContent.trim()).map((b) => b.outerHTML)"), []);
    await page.send('Emulation.clearDeviceMetricsOverride');
  });

  await step('removing a photo while a drawing of it is still waiting', async () => {
    // Hold drawing back, ask for one, remove the photo, then let the drawing run.
    await press('Escape'); if (await has('.gallery')) await page.click('Done'); await page.click('Edit'); const name = await now();
    await page.eval("(() => { const raf = window.requestAnimationFrame, stop = window.cancelAnimationFrame; let id = 1e6; window.waiting = new Map(); window.requestAnimationFrame = (f) => { waiting.set(++id, f); return id; }; window.cancelAnimationFrame = (i) => waiting.delete(i); window.release = () => { window.requestAnimationFrame = raf; window.cancelAnimationFrame = stop; const all = [...waiting.values()]; waiting.clear(); all.forEach((f) => f(performance.now())); }; })()");
    await slide('exposure', 44); await sleep(50); await page.click('Export'); await sleep(50);
    // It runs right after the photo closes, before the next one opens.
    await page.eval("(async () => { [...document.querySelectorAll('.panel button')].find((b) => b.textContent.trim() === 'Remove this photo').click(); await new Promise((r) => setTimeout(r)); window.none = !document.querySelector('.frame'); window.had = waiting.size; release(); })()");
    assert.deepEqual(await page.eval('[none, had > 0]'), [true, true], 'a drawing waited while no photo was open'); await idle();
    assert.equal(await has('.frame canvas'), true, `another photo opens after ${name}: ${await page.eval("document.querySelector('.stage').textContent.trim().slice(0, 80)")}`); assert.notEqual(await now(), name);
  });

  await step('remove all: asks, then nothing is left', async () => {
    page.dialogs.length = 0; await page.click('Export'); await page.click('Remove all 4'); await sleep(400); assert.match(page.dialogs.join(), /Remove all 4 photos/); await soon(async () => assert.deepEqual(await stored(), { photos: [], files: 0 }));
    await page.goto(URL_); await sleep(400); assert.equal(await has('.frame'), false); assert.equal(await has('.strip'), false);
    await pick(photo); await page.wait("!!document.querySelector('#exposure')", 'a new start');
  });
  noErrors();
});
