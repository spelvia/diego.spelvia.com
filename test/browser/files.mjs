// Everything that goes in and out: formats, drop, paste, damaged and hostile
// files, RAW (a DNG made in code), export options, sharing, storage failures,
// and the response headers. Run `npm run build` first, or `npm run test:app`.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, readMetadata } from '../../src/lib/metadata.js';
import { GIF, makeBmp, makeDng, makeUnknownDng } from '../fixtures.mjs';
import { sleep } from './harness.mjs';
import { run } from './kit.mjs';

const near = (a, b, by = 6) => a.every((v, i) => Math.abs(v - b[i]) <= by);

await run(async ({ page, tmp, URL_, step, shot, status, open, save, setText, slide, mean, read, has, value, photo, noErrors }) => {
  const foot = () => page.eval("document.querySelector('footer .mono').textContent.trim()");
  const file = (name, bytes) => { const p = join(tmp, name); writeFileSync(p, bytes); return p; };
  const pick = (path) => page.files('input[accept*=".dng"]', [path]);
  const canvas = async (w, h, type, draw) => Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const x = c.getContext('2d'); ${draw}; return c.toDataURL('${type}').split(',')[1]; })()`), 'base64');
  const refused = async (what, message) => {
    await page.wait("!!document.querySelector('footer .err')", `${what} to be refused`);
    assert.match(await status(), message, what);
    await page.click('Dismiss');
    assert.equal(await has('footer .err'), false);
  };
  // Drop or paste a file made in the page.
  const give = (kind, name, type, bytes, size) => page.eval(`(() => { const f = new File([Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'), (c) => c.charCodeAt(0))], ${JSON.stringify(name)}, { type: '${type}' });
    const d = new DataTransfer(); d.items.add(f);
    ${size ? `Object.defineProperty(File.prototype, 'size', { configurable: true, get: () => ${size} });` : ''}
    window.dispatchEvent(${kind === 'paste' ? "new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })" : "new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })"}); })()`);

  await step('headers: a strict policy on every path', async () => {
    const get = async (path) => (await fetch(URL_ + path)).headers;
    const index = await get(''), csp = index.get('content-security-policy');
    for (const rule of ["default-src 'none'", "script-src 'self'", "connect-src 'none'", "frame-ancestors 'none'", "form-action 'none'", "base-uri 'none'"]) assert.ok(csp.split('; ').includes(rule), rule);
    assert.doesNotMatch(csp, /unsafe|https?:|\*/);
    assert.equal(index.get('x-content-type-options'), 'nosniff'); assert.equal(index.get('referrer-policy'), 'no-referrer');
    assert.equal(index.get('cross-origin-opener-policy'), 'same-origin'); assert.match(index.get('strict-transport-security'), /max-age=\d{8}/);
    const html = await (await fetch(URL_)).text();
    assert.doesNotMatch(html, /<script(?![^>]*src=)|\son\w+=|(src|href)="https?:/i, 'no inline code and nothing from other sites');
    const sw = await fetch(URL_ + 'sw.js'), js = await sw.text(), raw = js.match(/\/raw\/\w+\/worker\.js/)[0].slice(1);
    assert.match(sw.headers.get('content-security-policy'), /connect-src 'self'/); assert.doesNotMatch(sw.headers.get('content-security-policy'), /wasm/); assert.match(sw.headers.get('cache-control'), /no-cache/);
    for (const path of ['assets/index-gone.js', 'assets/index-gone.css', 'raw/gone/worker.js', 'gone']) {
      const r = await fetch(URL_ + path); assert.equal(r.status, 404, path);
      assert.doesNotMatch(r.headers.get('cache-control') ?? '', /immutable|max-age=[1-9]/, `${path} must not be kept`);
    }
    const worker = await get(raw); assert.match(worker.get('content-security-policy'), /'wasm-unsafe-eval'/); assert.doesNotMatch(worker.get('content-security-policy'), /'unsafe-eval'|https?:/);
  });

  await step('opens PNG, WebP, GIF and BMP, whatever the file is called', async () => {
    const red = "x.fillStyle = '#c02020'; x.fillRect(0, 0, 300, 200)";
    const files = [['a.png', await canvas(300, 200, 'image/png', red), 'png'], ['b.webp', await canvas(300, 200, 'image/webp', red), 'webp'], ['c.gif', GIF, 'gif'], ['d.bmp', makeBmp(300, 200, [192, 32, 32]), 'bmp'], ['e.txt', await canvas(300, 200, 'image/png', red), 'png']];
    for (const [name, bytes, format] of files) {
      await open(file(name, bytes));
      assert.match(await foot(), new RegExp(`^${name[0]}\\.${format} `), name);
      if (format !== 'gif') { const [c] = await read([[0.5, 0.5]]); assert.ok(near(c, [192, 32, 32], 10), `${name}: ${c}`); }
    }
  });

  await step('refuses files that are not photos, are empty, damaged or too big, and keeps the open photo', async () => {
    await open(photo); const before = await foot();
    await pick(file('x.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')); await refused('SVG', /Not a supported image/);
    await pick(file('page.jpg', '<html><script>alert(1)</script>')); await refused('HTML named .jpg', /Not a supported image/);
    await pick(file('empty.jpg', '')); await refused('empty', /empty/);
    await pick(file('cut.jpg', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]))); await refused('damaged JPEG', /could not be decoded/);
    await pick(file('cut.dng', makeDng(64, 48, () => [1, 1, 1]).subarray(0, 90))); await refused('damaged RAW', /RAW file could not be decoded/);
    await pick(file('fake.heic', new Uint8Array([0, 0, 0, 24, ...Buffer.from('ftypheic'), ...Array(40).fill(0)]))); await refused('HEIC outside Safari', /cannot decode HEIC/);
    await give('drop', 'big.jpg', 'image/jpeg', [0xff, 0xd8, 0xff], 201 * 1024 * 1024); await refused('over 200 MB', /over 200 MB/);
    await page.eval('delete File.prototype.size');
    assert.equal(await foot(), before); assert.ok(await has('.frame canvas'));
  });

  await step('drop and paste open a photo; pasted text does not', async () => {
    const green = await canvas(320, 200, 'image/png', "x.fillStyle = '#208020'; x.fillRect(0, 0, 320, 200)");
    await give('drop', 'dropped.png', 'image/png', green); await page.wait("document.querySelector('footer .mono').textContent.includes('dropped.png')", 'dropped photo');
    await give('paste', 'pasted.png', 'image/png', green); await page.wait("document.querySelector('footer .mono').textContent.includes('pasted.png')", 'pasted photo');
    await give('paste', 'note.txt', 'text/plain', Buffer.from('hello')); await sleep(300);
    assert.match(await foot(), /pasted\.png/);
    // The drop hint shows only while dragging.
    await page.eval("window.dispatchEvent(new DragEvent('dragover', { cancelable: true }))"); await sleep(50); assert.ok(await has('.drop'));
    await page.eval("window.dispatchEvent(new DragEvent('dragleave'))"); await sleep(50); assert.equal(await has('.drop'), false);
  });

  await step('a photo taken sideways is shown and exported upright', async () => {
    const { buildExif, embedExif } = await import('../../src/lib/metadata.js');
    // Left half red, right half blue; orientation 6 means "turn clockwise".
    const jpg = await canvas(400, 200, 'image/jpeg', "x.fillStyle = '#c00000'; x.fillRect(0, 0, 200, 200); x.fillStyle = '#0000c0'; x.fillRect(200, 0, 200, 200)");
    const exif = buildExif({ ifd0: new Map([[0x0110, { type: 2, count: 5, data: new TextEncoder().encode('Side\0') }]]), exif: new Map(), gps: new Map() }, { location: false, w: 400, h: 200 });
    const at = Buffer.from(exif).indexOf(Buffer.from([0x12, 0x01, 3, 0, 1, 0, 0, 0, 1, 0])); assert.ok(at > 0); exif[at + 8] = 6;
    await open(file('side.jpg', embedExif(new Uint8Array(jpg), 'jpg', exif, 400, 200)));
    assert.match(await foot(), /200×400/);
    const [top, bottom] = await read([[0.5, 0.2], [0.5, 0.8]]); assert.ok(top[0] > 150 && bottom[2] > 150, `${top} / ${bottom}`);
    await page.click('Export'); await page.click('Keep all'); await setText('.suffixed input', 'upright');
    const out = Buffer.from(await save('upright.jpg')); assert.ok(out.includes(Buffer.from([0x12, 0x01, 3, 0, 1, 0, 0, 0, 1, 0])), 'no longer marked as sideways');
    await page.click('Remove');
  });

  await step('very large photos are scaled down, and the app says so', async () => {
    await open(file('huge.png', await canvas(6000, 4000, 'image/png', "x.fillStyle = '#808080'; x.fillRect(0, 0, 6000, 4000)")), 60_000);
    assert.match(await status(), /6000×4000.* scaled to 50\d\d×33\d\d/);
  });

  await step('RAW: colours, highlight headroom, metadata', async () => {
    // Left: warm, right: grey, top strip: brighter than white after exposure.
    const dng = file('tiny.dng', makeDng(320, 240, (x, y) => (y < 60 ? [0.9, 0.9, 0.9] : x < 160 ? [0.3, 0.08, 0.05] : [0.18, 0.18, 0.18])));
    await open(dng, 60_000);
    assert.match(await foot(), /^tiny\.dng · 3\d\d×2\d\d$/); await shot('raw-made');
    const [strip, warm, grey] = await read([[0.5, 0.1], [0.25, 0.6], [0.75, 0.6]]);
    assert.ok(warm[0] > warm[1] + 40 && warm[1] >= warm[2] - 2, `warm: ${warm}`);
    assert.ok(Math.max(...grey) - Math.min(...grey) <= 4 && grey[0] > 60 && grey[0] < 190, `grey: ${grey}`);
    assert.ok(strip[0] > grey[0] + 40, `strip: ${strip}`);
    await page.click('Edit'); await slide('exposure', -50); const [, , dark] = await read([[0, 0], [0, 0], [0.75, 0.6]]); assert.ok(dark[0] < grey[0] - 25);
    await page.click('Export'); await page.click('Keep all'); await setText('.suffixed input', 'raw');
    assert.equal(describe(readMetadata(await save('raw.jpg'), 'jpeg')).camera, 'Testcam R-1');
    await page.click('Remove');
  });

  await step('RAW of an unknown kind opens the preview inside it, and says so', async () => {
    const preview = await canvas(320, 240, 'image/jpeg', "x.fillStyle = '#208020'; x.fillRect(0, 0, 320, 240)");
    await open(file('odd.dng', makeUnknownDng(640, 480, new Uint8Array(preview), 320, 240)), 60_000);
    assert.match(await status(), /could not be decoded, so the preview JPEG/); assert.match(await foot(), /320×240/);
    const [c] = await read([[0.5, 0.5]]); assert.ok(near(c, [32, 128, 32], 10), `${c}`);
  });

  await step('export: quality, size, and the file matches the preview', async () => {
    await open(photo); await page.click('Edit'); await slide('exposure', 30); await slide('saturation', 40);
    const spots = [[0.2, 0.2], [0.5, 0.5], [0.8, 0.8]], seen = await read(spots);
    await page.click('Export'); await page.click('PNG'); await setText('.suffixed input', 'match');
    const same = await page.eval(`(async () => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob('${Buffer.from(await save('match.png')).toString('base64')}'), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return ${JSON.stringify(spots)}.map(([x, y]) => [...c.getImageData(x * i.width, y * i.height, 1, 1).data].slice(0, 3)); })()`);
    same.forEach((c, i) => assert.ok(near(c, seen[i], 4), `file ${c} vs preview ${seen[i]}`));
    await page.click('JPEG'); await slide('quality', 100); await setText('.suffixed input', 'fine'); const fine = await save('fine.jpg');
    await slide('quality', 40); await setText('.suffixed input', 'rough'); assert.ok((await save('rough.jpg')).length < fine.length * 0.7);
    await page.click('50%'); await setText('.suffixed input', 'half'); const half = await save('half.jpg');
    assert.equal(await page.eval(`createImageBitmap(new Blob([Uint8Array.from(atob('${Buffer.from(half).toString('base64')}'), (c) => c.charCodeAt(0))])).then((i) => i.width + 'x' + i.height)`), '600x400');
    await setText('.suffixed input', '///'); await save('my-photo-pandora.jpg'); // an unusable name falls back
  });

  await step('share: the edited file, a second tap when needed, cancel and failure', async () => {
    const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.shared = []; window.shareError = null;
      navigator.canShare = () => true; navigator.share = async ({ files }) => { if (window.shareError) { const e = window.shareError; window.shareError = null; throw new DOMException('x', e); } window.shared.push([files[0].name, files[0].type, files[0].size]); };` });
    await page.goto(URL_); await page.wait("!!document.querySelector('#exposure')", 'photo to come back'); await page.click('Export');
    const idle = () => page.wait("!document.querySelector('nav button').disabled", 'idle');
    await setText('.suffixed input', 'shared'); await page.click('Share or save to Photos'); await page.wait('window.shared.length === 1', 'share');
    const [name, type, size] = (await page.eval('window.shared'))[0]; assert.equal(name, 'shared.jpg'); assert.equal(type, 'image/jpeg'); assert.ok(size > 1000);
    await page.eval("window.shareError = 'NotAllowedError'"); await idle(); await page.click('Share or save to Photos'); await page.wait("[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Share (ready)')", 'second tap');
    await page.click('Share (ready)'); await page.wait('window.shared.length === 2', 'second share');
    await page.eval("window.shareError = 'AbortError'"); await idle(); await page.click('Share or save to Photos'); await sleep(500); assert.equal(await has('footer .err'), false, 'closing the sheet is not an error');
    await page.eval("window.shareError = 'DataError'"); await idle(); await page.click('Share or save to Photos'); await refused('failed share', /Sharing failed/);
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  });

  await step('two tabs: edits are never saved next to another photo', async () => {
    // Another tab replaces the saved photo; the next edit here must save this photo again.
    await page.eval("new Promise((res) => { const r = indexedDB.open('pandora', 1); r.onsuccess = () => { const t = r.result.transaction('session', 'readwrite'), s = t.objectStore('session'); s.put({ id: 'other', file: new Blob(['x']) }, 'photo'); s.put({ id: 'other', adj: {} }, 'edits'); t.oncomplete = () => { r.result.close(); res(); }; }; })");
    await page.click('Edit'); await slide('exposure', -20); await sleep(900);
    const ids = await page.eval("new Promise((res) => { const r = indexedDB.open('pandora', 1); r.onsuccess = () => { const s = r.result.transaction('session').objectStore('session'), p = s.get('photo'), e = s.get('edits'); e.onsuccess = () => { r.result.close(); res([p.result.id, e.result.id, p.result.file.size > 1000]); }; }; })");
    assert.equal(ids[0], ids[1]); assert.notEqual(ids[0], 'other'); assert.ok(ids[2]);
  });

  await step('damaged saved data does not break the page', async () => {
    await page.eval("new Promise((res) => { const r = indexedDB.open('pandora', 1); r.onsuccess = () => { const t = r.result.transaction('session', 'readwrite'), s = t.objectStore('session'); s.put({ id: 'a', file: 'not a file' }, 'photo'); s.put({ id: 'a', adj: 5, geo: 'x' }, 'edits'); t.oncomplete = () => { r.result.close(); res(); }; }; })");
    await page.eval("localStorage.setItem('pandora.presets', '{oops'); localStorage.setItem('pandora.copied', '[[')");
    await page.goto(URL_); await sleep(500); assert.equal(await has('.frame'), false);
    await open(photo); assert.equal(await value('exposure'), 0);
  });
  noErrors();

  await step('no storage: editing works, the app says so, and leaving asks', async () => {
    const { identifier } = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "indexedDB.open = () => { throw new Error('blocked'); }; Storage.prototype.setItem = () => { throw new Error('full'); };" });
    await page.goto(URL_); await open(photo); await sleep(300);
    assert.match(await status(), /would not keep a copy/);
    const before = await mean(); await slide('exposure', 40); await sleep(600); assert.ok((await mean())[1] > before[1] + 10);
    await page.click('Presets'); await page.click('Save as preset'); await sleep(100); await setText('.name input', 'Temp'); await page.click('Save'); await sleep(100);
    assert.match(await status(), /would not save the preset/); await page.click('Dismiss');
    await page.files('input[accept*=".xmp"]', [file('p.json', JSON.stringify({ app: 'pandora', presets: [{ name: 'In', look: { exposure: 5 } }] }))]); await sleep(200);
    assert.match(await status(), /would not save the preset/); assert.ok(await page.eval("[...document.querySelectorAll('.preset span')].some((s) => s.textContent === 'In')"));
    // Browsers ask only after a real click on the page.
    const { x, y } = await page.eval("(() => { const r = document.querySelector('.tabbar .on').getBoundingClientRect(); return { x: r.x + 5, y: r.y + 5 }; })()");
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    page.dialogs.length = 0; await page.goto(URL_); assert.deepEqual(page.dialogs, ['beforeunload']);
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  });
});
