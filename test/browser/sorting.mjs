// Stars, picks and rejects, filters and order. Run `npm run build` first, or
// `npm run test:app -- sorting`.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildExif, embedExif } from '../../src/lib/metadata.js';
import { sleep } from './harness.mjs';
import { run } from './kit.mjs';

await run(async ({ page, soon, tmp, URL_, step, shot, status, slide, press, has, value, noErrors }) => {
  const idle = () => page.wait("!document.querySelector('nav button').disabled && !document.querySelector('.arriving') && !/Adding|Opening/.test(document.querySelector('[role=status]').textContent)", 'idle');
  const names = () => page.eval("[...document.querySelectorAll('.pic')].map((b) => b.getAttribute('aria-label')).join(' ')"), now = () => page.eval("document.querySelector('.pic[aria-current]')?.getAttribute('aria-label') ?? document.querySelector('footer .mono').textContent.trim().split(' ')[0].replace('.jpeg', '.jpg')");
  const said = (name) => page.eval(`document.querySelector('.pic[aria-label="${name}"]')?.getAttribute('aria-description') ?? ''`);
  const key = async (k, code = '', shiftKey = false) => { await press(k, { code, shiftKey }); await idle(); };
  const digit = (n, shift) => key(shift ? '!@#$%'[n - 1] : String(n), `Digit${n}`, shift);
  const choose = async (label, v) => { await page.eval(`(() => { const s = document.querySelector('select[aria-label="${label}"]'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await page.settle(); };
  const stored = () => page.eval("new Promise((res) => { const r = indexedDB.open('pandora'); r.onsuccess = () => { const q = r.result.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => { r.result.close(); res(q.result.map((p) => [p.name, p.stars, p.flag, p.edits.adj.exposure ?? 0].join()).sort().join(' ')); }; }; })");
  const go = async (n) => { await page.click(n); await idle(); };
  // Added as b, a10, a9, c. Taken in the order c, a9, b; a10 has no date of its own.
  const make = async (name, colour, date) => {
    const jpg = new Uint8Array(Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '${colour}'; x.fillRect(0, 0, 300, 200); return c.toDataURL('image/jpeg').split(',')[1]; })()`), 'base64')), path = join(tmp, name);
    const text = date && new TextEncoder().encode(date + '\0');
    writeFileSync(path, date ? embedExif(jpg, 'jpg', buildExif({ ifd0: new Map([[0x0110, { type: 2, count: 2, data: new Uint8Array([84, 0]) }]]), exif: new Map([[0x9003, { type: 2, count: text.length, data: text }]]), gps: new Map() }, { location: false, w: 300, h: 200 }), 300, 200) : jpg); return path;
  };
  const files = [await make('b.jpg', '#b03030', '2026:03:03 10:00:00'), await make('a10.jpg', '#30a030'), await make('a9.jpg', '#3030b0', '2026:02:02 10:00:00'), await make('c.jpg', '#a0a030', '2026:01:01 10:00:00')];
  await page.files('input[accept*=".dng"]', files); await page.wait("document.querySelectorAll('.pic').length === 4", 'four photos'); await idle();

  await step('buttons and keys set stars and flags, and each photo keeps its own', async () => {
    await page.click('3 stars'); await page.click('Pick'); await sleep(50); assert.equal(await said('b.jpg'), '3 stars, picked'); await page.click('3 stars'); await sleep(50); assert.equal(await said('b.jpg'), 'picked', 'pressed again: cleared');
    await digit(4); assert.equal(await said('b.jpg'), '4 stars, picked'); await digit(2, true); assert.equal(await now(), 'a10.jpg', 'Shift goes on'); assert.equal(await said('b.jpg'), '2 stars, picked'); assert.equal(await said('a10.jpg'), '');
    await key('X', 'KeyX', true); assert.equal(await now(), 'a9.jpg'); assert.equal(await said('a10.jpg'), 'rejected'); await key('p'); await digit(5); await key('u'); assert.equal(await said('a9.jpg'), '5 stars'); await key('0', 'Digit0'); assert.equal(await said('a9.jpg'), ''); await digit(5);
    assert.equal(await has('.preset'), false, 'P no longer opens the presets'); await shot('marks');
    await go('c.jpg'); await key('P', 'KeyP', true); assert.equal(await now(), 'c.jpg', 'the last one stays'); assert.equal(await said('c.jpg'), 'picked');
  });

  await step('marks and edits are stored next to each other, and come back', async () => {
    await page.click('Edit'); await slide('exposure', 20); await digit(1); await sleep(800); await soon(async () => assert.equal(await stored(), 'a10.jpg,0,-1,0 a9.jpg,5,0,0 b.jpg,2,1,0 c.jpg,1,1,20'));
    // Another tab marks the open photo; an edit here must not undo that.
    await page.eval("new Promise((res) => { const r = indexedDB.open('pandora'); r.onsuccess = () => { const t = r.result.transaction('photos', 'readwrite'), s = t.objectStore('photos'), q = s.getAll(); q.onsuccess = () => s.put({ ...q.result.find((p) => p.name === 'c.jpg'), stars: 3 }); t.oncomplete = () => { r.result.close(); res(); }; }; })");
    await slide('exposure', 25); await sleep(800); await soon(async () => assert.match(await stored(), /c\.jpg,3,1,25/)); await page.eval("document.dispatchEvent(new Event('visibilitychange'))"); await sleep(300); assert.equal(await said('c.jpg'), '3 stars, picked, edited');
    await page.goto(URL_); await page.wait("!!document.querySelector('.frame canvas')", 'the photo'); await idle(); assert.equal(await now(), 'c.jpg'); assert.equal(await value('exposure'), 25); assert.equal(await said('a10.jpg'), 'rejected'); assert.equal(await said('b.jpg'), '2 stars, picked');
  });

  await step('order: as added, by date taken, by name; it is remembered', async () => {
    assert.equal(await names(), 'b.jpg a10.jpg a9.jpg c.jpg'); await press('g'); await choose('Sort', 'name'); assert.equal(await names(), 'a9.jpg a10.jpg b.jpg c.jpg');
    await choose('Sort', 'taken'); assert.equal(await names(), 'c.jpg a9.jpg b.jpg a10.jpg');
    // Photos added before dates were noted: looked up when needed.
    await page.eval("new Promise((res) => { const r = indexedDB.open('pandora'); r.onsuccess = () => { const t = r.result.transaction('photos', 'readwrite'), s = t.objectStore('photos'), q = s.getAll(); q.onsuccess = () => q.result.forEach((p) => { delete p.taken; s.put(p); }); t.oncomplete = () => { r.result.close(); res(); }; }; })");
    await page.goto(URL_); await page.wait("[...document.querySelectorAll('.pic')].map((b) => b.getAttribute('aria-label')).join(' ') === 'c.jpg a9.jpg b.jpg a10.jpg'", 'dates looked up'); await idle();
    await go('a9.jpg'); await key('ArrowRight'); assert.equal(await now(), 'b.jpg', 'arrows follow the order');
  });

  await step('filters: what is shown, stepping, and marking out of view', async () => {
    await press('g'); await choose('Show', 'open'); assert.equal(await names(), 'c.jpg a9.jpg b.jpg'); assert.match(await page.eval("document.querySelector('.gallery h2').textContent"), /3 of 4 photos/); await choose('Stars', 3); assert.equal(await names(), 'c.jpg a9.jpg'); await shot('filter');
    await page.eval("document.querySelector('select').dispatchEvent(new KeyboardEvent('keydown', { key: '1', code: 'Digit1', bubbles: true }))"); await choose('Stars', 0); assert.equal(await said('b.jpg'), '2 stars, picked', 'keys in a menu do not rate');
    await page.click('Done'); await sleep(50); assert.match(await page.eval("document.querySelector('.bar').textContent"), /3 of 4/); await go('c.jpg'); await key('ArrowRight'); await key('ArrowRight'); await key('ArrowRight'); assert.equal(await now(), 'b.jpg', 'the rejected one is skipped');
    // Rejecting takes it out of the strip; it stays open, and the arrows go on from there.
    await go('a9.jpg'); await key('x'); assert.equal(await names(), 'c.jpg b.jpg'); assert.equal(await now(), 'a9.jpg'); await key('ArrowRight'); assert.equal(await now(), 'b.jpg');
    await press('g'); await choose('Show', 'none'); assert.equal(await names(), ''); assert.match(await page.eval("document.querySelector('.gallery').textContent"), /No photos match/); await page.click('Show all'); await sleep(50); assert.equal((await names()).split(' ').length, 4);
  });

  await step('the grid: keys mark the photo in focus and move on', async () => {
    const focus = (n) => page.eval(`document.querySelector('.gallery .pic[aria-label="${n}"]').focus()`), at = () => page.eval("document.activeElement.getAttribute('aria-label')");
    const type = async (k, code, shiftKey = false) => { await page.eval(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', code: '${code}', shiftKey: ${shiftKey}, bubbles: true, cancelable: true }))`); await page.settle(); };
    await focus('c.jpg'); await type('$', 'Digit4', true); assert.equal(await said('c.jpg'), '4 stars, picked, edited'); assert.equal(await at(), 'a9.jpg'); await type('u', 'KeyU'); assert.equal(await said('a9.jpg'), '5 stars'); assert.equal(await at(), 'a9.jpg');
    await choose('Show', 'open'); await focus('a9.jpg'); await type('x', 'KeyX'); assert.equal(await names(), 'c.jpg b.jpg'); assert.equal(await at(), 'b.jpg', 'the next one has the focus'); await page.click('Show all');
  });

  await step('remove the rejected ones: asks, keeps the rest', async () => {
    page.dialogs.length = 0; page.accept = false; await page.click('Remove 2 rejected'); await sleep(200); assert.match(page.dialogs.join(), /the 2 rejected photos and any edits/); assert.equal((await names()).split(' ').length, 4); page.accept = true;
    await page.click('a9.jpg'); await idle(); await press('g'); await page.click('Remove 2 rejected'); await idle(); assert.equal(await names(), 'c.jpg b.jpg'); await soon(async () => assert.match(await status(), /Removed 2 photos/)); assert.equal(await now(), 'c.jpg', 'the open one was rejected: another opens'); assert.ok(await has('.gallery')); await soon(async () => assert.equal(await stored(), 'b.jpg,2,1,0 c.jpg,4,1,25'));
  });

  await step('new photos clear the filter; marks work without storage too', async () => {
    await choose('Stars', 4); assert.equal(await names(), 'c.jpg'); await page.files('input[accept*=".dng"]', files.slice(1, 3)); await page.wait("document.querySelectorAll('.pic').length === 4", 'all four'); await idle();
    if (await has('.gallery')) await press('g'); await page.click('Export'); await page.eval("document.querySelector('.check input').click()"); await sleep(400); await page.files('input[accept*=".dng"]', files); await page.wait("document.querySelectorAll('.pic').length === 4", 'four again'); await idle();
    const asks = () => page.eval("(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()");
    await go('b.jpg'); assert.equal(await asks(), false); await digit(3); assert.equal(await asks(), true, 'stars would be lost'); await page.click('Export'); await page.eval("document.querySelector('.check input').click()"); await sleep(900); await soon(async () => assert.match(await stored(), /b\.jpg,3,0,0/)); assert.equal(await asks(), false);
  });

  await step('phone: marks and filters fit', async () => {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(300); await page.click('Edit'); await page.click('Pick'); await sleep(200); await shot('phone-marks'); assert.ok(await page.eval("document.documentElement.scrollWidth <= 390 && document.querySelector('.stage').clientHeight > 230"));
    await page.click('All photos'); await sleep(200); await choose('Show', 'picked'); await page.files('input[accept*=".dng"]', files.slice(0, 1)); await page.wait("/already/.test(document.querySelector('[role=status]').textContent)", 'a message'); await press('g'); await choose('Show', 'picked'); await shot('phone-filter');
    assert.ok(await page.eval("(() => { const d = [...document.querySelectorAll('.gallery .pill')].find((b) => b.textContent === 'Done').getBoundingClientRect(); return !!document.elementFromPoint(d.x + d.width / 2, d.y + d.height / 2).closest('.pill'); })()"), 'a message does not cover Done'); assert.ok(await page.eval("document.documentElement.scrollWidth <= 390 && document.querySelector('.gallery').clientHeight > 250")); await page.send('Emulation.clearDeviceMetricsOverride');
  });
  noErrors();
});
