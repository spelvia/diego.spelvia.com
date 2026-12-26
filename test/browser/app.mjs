// End to end, on the built site with its production headers (wrangler dev):
// edit, curves, presets, metadata, file name, RAW, CSP, and offline with the
// server stopped. Run `npm run build` first.
//   RAW_SAMPLES=dir  only decode every file in dir, then go offline
//   PORT=n PART=1|2  run halves at once on different ports
//   SHOTS=dir        save screenshots
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { buildExif, describe, embedExif, readMetadata } from '../../src/lib/metadata.js';
import { launch, sleep } from './harness.mjs';

const PORT = +(process.env.PORT ?? 8831), URL_ = `http://localhost:${PORT}/`;
const tmp = mkdtempSync(join(tmpdir(), 'pandora-app-')), shots = process.env.SHOTS;
const server = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--inspector-port', '0',
  '--persist-to', join(tmp, 'wrangler')] // own state, so runs can overlap
  , { stdio: 'ignore', detached: true });
const stopServer = async () => {
  try { process.kill(-server.pid); } catch { /* already stopped */ }
  for (let i = 0; i < 50; i++) { if (!await fetch(URL_).catch(() => null)) return; await sleep(200); }
  throw new Error('server did not stop');
};
// PART=1 or PART=2 runs half of the independent steps (marked 1 and 2).
const PART = +(process.env.PART ?? 0);
const step = async (name, fn, part = 0) => {
  if (PART && part && part !== PART) return;
  const t = Date.now(); await fn(); console.log(`ok  ${name} (${((Date.now() - t) / 1000).toFixed(1)}s)`); };
let page;

try {
  for (let i = 0; !(await fetch(URL_).catch(() => null))?.ok; i++) {
    if (i > 100) throw new Error('wrangler dev did not start');
    await sleep(300);
  }
  page = await launch({ port: PORT + 500 });
  await page.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: tmp });
  const shot = (n) => shots && page.screenshot(join(shots, `${n}.png`));
  const status = () => page.eval("document.querySelector('[role=status]').textContent.trim()");
  const open = async (path, ms) => {
    await page.wait("!document.querySelector('nav button').disabled", 'idle');
    await page.eval("window.__before = document.querySelector('footer .mono').textContent");
    await page.files('input[accept*=".dng"]', [path]);
    await page.wait("!document.querySelector('nav button').disabled && document.querySelector('footer .mono').textContent !== window.__before", `opening ${basename(path)}`, ms);
    await sleep(300);
  };
  const save = async (name) => {
    await page.click('Export'); await page.click('Export image');
    const path = join(tmp, name);
    for (let i = 0; i < 100 && !existsSync(path); i++) await sleep(100);
    assert.ok(existsSync(path), `${name} was not saved; have ${readdirSync(tmp)}`);
    await sleep(200);
    return new Uint8Array(readFileSync(path));
  };
  const setText = (sel, v) => page.eval(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const slide = (id, v) => page.eval(`(() => { const s = document.getElementById('${id}'); s.value = ${v}; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); })()`);
  // Mean colour of the preview, read from a screenshot-free redraw.
  const mean = async () => {
    const box = await page.eval("(() => { const r = document.querySelector('.frame canvas').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()");
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } });
    return page.eval(`(async () => { const b = Uint8Array.from(atob(${JSON.stringify(data)}), (c) => c.charCodeAt(0));
      const i = await createImageBitmap(new Blob([b])), c = new OffscreenCanvas(64, 64).getContext('2d'); c.drawImage(i, 0, 0, 64, 64);
      const d = c.getImageData(0, 0, 64, 64).data, s = [0, 0, 0]; for (let k = 0; k < d.length; k++) if (k % 4 < 3) s[k % 4] += d[k] / 4096; return s; })()`);
  };

  await page.goto(URL_);
  // A gradient JPEG made in the page, given EXIF with a location.
  const b64 = await page.eval(`(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 1200, 800); g.addColorStop(0, '#102040'); g.addColorStop(1, '#f0c090'); x.fillStyle = g; x.fillRect(0, 0, 1200, 800);
    return c.toDataURL('image/jpeg', 0.95).split(',')[1]; })()`);
  const txt = (s) => ({ type: 2, count: s.length + 1, data: new TextEncoder().encode(s + '\0') });
  const deg = (d) => ({ type: 5, count: 3, data: new Uint8Array(new Uint32Array([d, 1, 30, 1, 0, 1]).buffer) });
  const exif = buildExif({
    ifd0: new Map([[0x010f, txt('Testcam')], [0x0110, txt('T-1')]]), exif: new Map([[0x9003, txt('2026:12:25 10:00:00')]]),
    gps: new Map([[1, txt('S')], [2, deg(8)], [3, txt('E')], [4, deg(115)]]),
  }, { location: true, w: 1200, h: 800 });
  const photo = join(tmp, 'my photo.jpg');
  writeFileSync(photo, embedExif(new Uint8Array(Buffer.from(b64, 'base64')), 'jpg', exif, 1200, 800));

  await step('opens a JPEG', async () => { await open(photo); assert.match(await page.eval("document.querySelector('footer .mono').textContent"), /1200×800/); });
  const plain = await mean();
  const dir = process.env.RAW_SAMPLES;
  const raws = dir ? readdirSync(dir).filter((f) => !f.startsWith('.')) : [];
  if (!dir) {

  await step('curve: add a point, picture brightens, undo restores', async () => {
    await page.eval("document.querySelector('.curves svg').scrollIntoView({ block: 'center' })");
    const r = await page.eval("(() => { const r = document.querySelector('.curves svg').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; })()");
    const at = (fx, fy) => ({ x: r.x + r.w * fx, y: r.y + r.w * (1 - fy) });
    const mouse = (type, p) => page.send('Input.dispatchMouseEvent', { type, ...p, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', at(0.5, 0.5)); await mouse('mouseMoved', at(0.45, 0.6)); await mouse('mouseMoved', at(0.4, 0.75)); await mouse('mouseReleased', at(0.4, 0.75));
    await sleep(200);
    const up = await mean();
    assert.ok(up[1] > plain[1] + 25, `expected brighter: ${plain} -> ${up}`);
    await shot('curves');
    await page.click('Undo'); await sleep(200);
    const back = await mean();
    assert.ok(Math.abs(back[1] - plain[1]) < 1, `undo: ${plain} vs ${back}`);
  }, 1);

  await step('presets: groups, amount, save, reload, import Lightroom', async () => {
    await page.click('Presets'); await page.click('B&W', '.tabs'); await shot('previews');
    // Previews are drawn, differ from each other, and black and white ones are grey.
    const cells = await page.eval("[...document.querySelectorAll('.preset canvas')].map((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let r = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; b += d[i + 2]; } return [r * 4 / d.length, b * 4 / d.length]; })");
    assert.equal(cells.length, 6); assert.ok(cells[0][0] > cells[0][1] + 5, `none keeps colour: ${cells[0]}`);
    assert.ok(Math.abs(cells[2][0] - cells[2][1]) < 2 && cells[2][0] > 5, `Noir is grey: ${cells[2]}`);
    await page.click('Noir'); await sleep(200);
    const m = await mean();
    assert.ok(Math.abs(m[0] - m[2]) < 2, `not grey: ${m}`);
    await page.eval("(() => { const s = document.querySelector('#amount'); s.value = 0; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await sleep(200);
    const zero = await mean();
    assert.ok(Math.abs(zero[0] - plain[0]) < 1, `amount 0 should match the original: ${plain} vs ${zero}`);
    await page.click('Classic', '.tabs'); await page.click('Vivid');
    await page.click('Save as preset'); await sleep(100);
    await setText('.name input', '<b>Mine</b>'); await page.click('Save'); await sleep(200);
    assert.equal(await page.eval("document.querySelectorAll('.preset b').length"), 0);
    await shot('presets');
    const xmp = join(tmp, 'lr.xmp');
    writeFileSync(xmp, `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/" crs:Exposure2012="+1.00" crs:Clarity2012="+20"><crs:Name><rdf:Alt><rdf:li xml:lang="x-default">Bright LR</rdf:li></rdf:Alt></crs:Name><crs:ToneCurvePV2012><rdf:Seq><rdf:li>0, 30</rdf:li><rdf:li>255, 255</rdf:li></rdf:Seq></crs:ToneCurvePV2012></rdf:Description></rdf:RDF></x:xmpmeta>`);
    await page.files('input[accept*=".xmp"]', [xmp]);
    await page.wait("[...document.querySelectorAll('.preset')].some((b) => b.textContent === 'Bright LR')", 'imported preset');
    assert.match(await status(), /left out: texture, clarity and dehaze/);
    await page.click('Bright LR'); await sleep(200);
    await page.click('Edit');
    assert.equal(await page.eval("document.querySelector('#exposure').value"), '50');
    assert.ok((await mean())[1] > plain[1] + 25);
    await page.click('Reset all');
  }, 1);

  await step('autosave: edits survive a reload, replacing asks, clearing deletes', async () => {
    const value = () => page.eval("document.querySelector('#exposure')?.value");
    const saved = () => page.eval("new Promise((res) => { const r = indexedDB.open('pandora', 1); r.onsuccess = () => { const q = r.result.transaction('session').objectStore('session').getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result.join()); }; }; })");
    await slide('exposure', 40); await page.click('Crop'); await page.click('Rotate left', '.tools'); await page.click('Export');
    await setText('.suffixed input', 'kept name'); await sleep(900);
    const before = await mean();
    page.dialogs.length = 0;
    await page.goto(URL_); await page.wait("!!document.querySelector('#exposure')", 'photo to come back');
    assert.deepEqual(page.dialogs, [], 'saved edits must not ask on reload');
    assert.equal(await value(), '40');
    await page.click('Export'); assert.equal(await page.eval("document.querySelector('.suffixed input').value"), 'kept name'); await page.click('Edit');
    await sleep(300);
    const after = await mean();
    assert.ok(before.every((v, i) => Math.abs(v - after[i]) < 1), `${before} vs ${after}`);
    // Refusing to replace an edited photo keeps it.
    page.accept = false;
    await page.files('input[accept*=".dng"]', [photo]); await sleep(500);
    assert.match(page.dialogs.join(), /Open another photo/); assert.equal(await value(), '40');
    page.accept = true;
    // A photo that crashed the tab while opening is offered, not reopened.
    await page.eval("localStorage.setItem('pandora.restoring', '1')");
    await page.goto(URL_); await page.wait("!!document.querySelector('.last')", 'offer to try again');
    await page.click('Try again'); await page.wait("!!document.querySelector('#exposure')", 'photo to come back');
    assert.equal(await page.eval("localStorage.getItem('pandora.restoring')"), null);
    // Turned off: nothing stored.
    await page.click('Export');
    await page.eval("document.querySelector('.check input').click()"); await sleep(300);
    assert.equal(await saved(), '');
    await page.eval("document.querySelector('.check input').click()"); await sleep(500);
    assert.equal(await saved(), 'edits,photo');
    await page.click('Clear saved photo'); await sleep(500);
    assert.equal(await saved(), '');
    await page.goto(URL_); await sleep(500);
    assert.equal(await value(), undefined);
    await open(photo);
  }, 2);

  await step('controls: typed values, tabs, crop, shortcuts, section reset', async () => {
    const exposure = () => page.eval("document.querySelector('#exposure').value");
    const type = (v) => page.eval(`(() => { const i = document.querySelector('[aria-label="Exposure value"]'); i.focus(); i.value = ${JSON.stringify(v)}; i.blur(); })()`);
    const press = (key, extra = {}) => page.eval(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} }))`);
    const tab = () => page.eval("document.querySelector('.tabbar .on').textContent.trim()");
    await type('35'); assert.equal(await exposure(), '35');
    await type('-999'); assert.equal(await exposure(), '-100');
    await type('abc'); assert.equal(await exposure(), '-100');
    assert.equal(await page.eval(`document.querySelector('[aria-label="Exposure value"]').value`), '-100');
    await page.click('Reset Light'); assert.equal(await exposure(), '0');
    await press('c'); assert.equal(await tab(), 'Crop');
    await page.click('1:1'); await sleep(100); await shot('crop');
    await press('Enter'); assert.equal(await tab(), 'Edit');
    await press('s', { metaKey: true }); assert.equal(await tab(), 'Export');
    assert.match(await page.eval("document.querySelector('.tool-body .mono:not(span)').textContent"), /800 × 800/);
    await press('z', { metaKey: true }); await sleep(50);
    assert.match(await page.eval("document.querySelector('.tool-body .mono:not(span)').textContent"), /1200 × 800/);
    await press('c'); await page.click('1:1'); await press('Escape'); await page.click('Export'); await sleep(50);
    assert.match(await page.eval("document.querySelector('.tool-body .mono:not(span)').textContent"), /1200 × 800/, 'Esc drops the crop');
    await press('?'); await sleep(100); await shot('shortcuts'); await page.click('Close'); await sleep(100);
    assert.equal(await page.eval("!!document.querySelector('dialog')"), false);
    await page.click('Edit'); await shot('edit');
  }, 2);

  await step('straighten: crop follows, export has no empty corners', async () => {
    const dims = () => page.eval("document.querySelector('.tool-body .mono:not(span)').textContent");
    const boxNow = () => page.eval("(() => { const r = document.querySelector('.crop .rect').getBoundingClientRect(), f = document.querySelector('.frame').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width / f.width, h: r.height / f.height }; })()");
    await page.click('Crop'); await slide('angle', 20); await sleep(200); await shot('straighten');
    const small = await boxNow(); assert.ok(small.w < 0.8 && small.w > 0.4, JSON.stringify(small));
    await slide('angle', 0); assert.ok((await boxNow()).w > 0.999, 'back to 0 restores the box');
    await slide('angle', 20); await sleep(100);
    // Dragging the box far out stops at the photo's edge.
    const b = await boxNow(), f = await page.eval("(() => { const r = document.querySelector('.crop .rect').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
    const mouse = (type, x, y) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await mouse('mousePressed', f.x, f.y); await mouse('mouseMoved', f.x - 300, f.y - 200); await mouse('mouseReleased', f.x - 300, f.y - 200);
    const after = await boxNow(); assert.ok(Math.abs(after.w - b.w) < 1e-3 && Math.hypot(after.x - b.x, after.y - b.y) < 30, 'the largest box has nowhere to go');
    await page.click('Apply'); await page.click('Export'); assert.doesNotMatch(await dims(), /1200 × 800/);
    await page.click('PNG'); await setText('.suffixed input', 'level');
    const png = await save('level.png');
    const low = await page.eval(`(async () => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob('${Buffer.from(png).toString('base64')}'), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); const d = c.getImageData(0, 0, i.width, i.height).data; let m = 255; for (let k = 3; k < d.length; k += 4) m = Math.min(m, d[k]); return m; })()`);
    assert.equal(low, 255, 'every exported pixel is photo');
    await page.click('JPEG'); await page.click('Undo'); assert.match(await dims(), /1200 × 800/);
    await page.click('Edit');
  }, 2);

  await step('zoom, pan, press and hold, before/after', async () => {
    const amount = () => page.eval("document.querySelector('.view .amount').textContent");
    const b = await page.eval("(() => { const r = document.querySelector('.stage').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; })()");
    const mouse = (type, x, y, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
    assert.equal(await amount(), 'Fit');
    const fit = await mean();
    for (let i = 0; i < 2; i++) { await mouse('mousePressed', b.x, b.y); await mouse('mouseReleased', b.x, b.y); }
    await sleep(200); assert.notEqual(await amount(), 'Fit', 'double-click zooms');
    await mouse('mousePressed', b.x, b.y); await mouse('mouseMoved', b.x - 200, b.y - 200); await mouse('mouseMoved', b.x - 420, b.y - 330); await mouse('mouseReleased', b.x - 420, b.y - 330);
    await sleep(200); const corner = await mean();
    // At 100% the stage shows 82% of this photo; its far corner averages 18 brighter.
    assert.ok(corner[0] > fit[0] + 14, `panned to the bright corner: ${fit} vs ${corner}`); await shot('zoomed');
    await page.click('Fit the photo on screen');
    for (let i = 0; i < 10; i++) await mouse('mouseWheel', b.x, b.y, { deltaX: 0, deltaY: -40, modifiers: 2, buttons: 0 });
    await sleep(100); assert.notEqual(await amount(), 'Fit', 'pinch zooms');
    for (let i = 0; i < 30; i++) await mouse('mouseWheel', b.x, b.y, { deltaX: 0, deltaY: 40, modifiers: 2, buttons: 0 });
    await sleep(100); assert.equal(await amount(), 'Fit');
    await slide('exposure', 60); await sleep(200); const bright = await mean();
    await mouse('mousePressed', b.x, b.y); await sleep(500);
    assert.ok(Math.abs((await mean())[1] - fit[1]) < 8, 'holding shows the original');
    await mouse('mouseReleased', b.x, b.y); await sleep(200);
    assert.ok(Math.abs((await mean())[1] - bright[1]) < 1, 'letting go shows the edit');
    await page.click('Before and after'); await sleep(200); const half = await mean(); await shot('split');
    assert.ok(half[1] > fit[1] + 5 && half[1] < bright[1] - 5, `half and half: ${fit[1]} ${half[1]} ${bright[1]}`);
    await page.click('Before and after'); await page.click('Reset Light');
    // A phone can take the GPU away while the page is in the background.
    await page.eval("(async () => { const x = document.querySelector('.frame canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); x.loseContext(); await new Promise((r) => setTimeout(r, 200)); x.restoreContext(); })()");
    await sleep(500); const back = await mean();
    assert.ok(Math.abs(back[1] - fit[1]) < 1, `redrawn after losing the GPU: ${fit} vs ${back}`);
  }, 2);

  await step('tone: whites and blacks, clipping, white balance, copy and paste', async () => {
    const value = (id) => page.eval(`+document.getElementById('${id}').value`), count = () => page.eval("[...document.querySelectorAll('.histogram .mono')].map((e) => e.textContent)");
    await page.click('Edit'); await sleep(200);
    const base = await mean();
    assert.deepEqual(await count(), ['Black 0%', 'White 0%']);
    await slide('whites', 100); await sleep(200); const up = await mean();
    assert.ok(up[0] > base[0] + 15, `whites: ${base} ${up}`); assert.notEqual((await count())[1], 'White 0%');
    await page.click('Show clipping'); await sleep(200); await shot('clipping');
    const warned = await mean(); assert.ok(warned[1] < up[1] - 3, `red overlay: ${up} vs ${warned}`);
    await page.click('Hide clipping'); await slide('whites', 0);
    await slide('blacks', -100); await sleep(200); assert.ok((await mean())[2] < base[2] - 10);
    await slide('exposure', -100); await sleep(200); assert.notEqual((await count())[0], 'Black 0%');
    await slide('blacks', 0); await slide('exposure', 0);
    // Pick the middle: its brownish colour must come out grey.
    await page.click('Pick white balance'); await sleep(100);
    const b = await page.eval("(() => { const r = document.querySelector('.frame canvas').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...b, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
    await sleep(300); assert.ok(await value('temperature') < -20, 'cooler');
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { x: b.x - 2, y: b.y - 2, width: 4, height: 4, scale: 1 } });
    const spot = await page.eval(`(async () => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(${JSON.stringify(data)}), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(1, 1).getContext('2d'); c.drawImage(i, 0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); })()`);
    assert.ok(Math.max(...spot) - Math.min(...spot) <= 6, `not grey: ${spot}`);
    const t = await value('temperature');
    await page.click('Copy settings'); await page.click('Reset all'); assert.equal(await value('temperature'), 0);
    await page.click('Paste settings'); assert.equal(await value('temperature'), t);
    await page.click('Reset all');
  }, 1);

  await step('colour: mixer changes one colour only, grading tints by brightness', async () => {
    // Eight colour patches over a grey ramp.
    const patches = join(tmp, 'patches.png');
    const hues = [0, 30, 60, 120, 180, 240, 280, 320];
    writeFileSync(patches, Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 400; const x = c.getContext('2d');
      ${JSON.stringify(hues)}.forEach((h, i) => { x.fillStyle = 'hsl(' + h + ' 60% 45%)'; x.fillRect(i * 100, 0, 100, 200); x.fillStyle = 'hsl(0 0% ' + (5 + i * 12.5) + '%)'; x.fillRect(i * 100, 200, 100, 200); });
      return c.toDataURL('image/png').split(',')[1]; })()`), 'base64'));
    await open(patches); await page.click('Edit');
    // Read the 16 patches as [r, g, b] from a screenshot.
    const read = async () => {
      await sleep(250);
      const box = await page.eval("(() => { const r = document.querySelector('.frame canvas').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()");
      const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } });
      return page.eval(`(async () => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(${JSON.stringify(data)}), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(i.width, i.height).getContext('2d', { willReadFrequently: true }); c.drawImage(i, 0, 0);
        return Array.from({ length: 16 }, (_, k) => [...c.getImageData((k % 8 + 0.5) * i.width / 8, (k < 8 ? 0.25 : 0.75) * i.height, 1, 1).data].slice(0, 3)); })()`);
    };
    const diff = (a, b) => a.map((p, i) => Math.max(...p.map((v, k) => Math.abs(v - b[i][k]))));
    const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
    const base = await read();
    await page.click('Mixer'); await page.click('Blue', '.swatches');
    await slide('satBlue', -100); let now = await read(), d = diff(base, now); await shot('mixer');
    assert.ok(d[5] > 60 && Math.max(...now[5]) - Math.min(...now[5]) <= 3, `blue went grey: ${now[5]}`);
    assert.ok(d.every((v, i) => i === 5 || v <= 3), `only blue changed: ${d}`);
    await slide('satBlue', 0); await slide('lumBlue', 100); now = await read(); d = diff(base, now);
    assert.ok(lum(now[5]) > lum(base[5]) + 15 && d.every((v, i) => i === 5 || v <= 3), `brighter blue: ${d}`);
    await slide('lumBlue', 0); await page.click('Green', '.swatches'); await slide('hueGreen', 100); now = await read(); d = diff(base, now);
    assert.ok(now[3][2] > base[3][2] + 40 && d.every((v, i) => i === 3 || v <= 3), `green toward aqua: ${now[3]} ${d}`);
    await page.click('Reset Mixer'); assert.ok(Math.max(...diff(base, await read())) <= 1);
    await page.click('Grading'); await slide('gradeShadowsHue', 240); await slide('gradeShadowsSat', 100); now = await read(); await shot('grading');
    const blue = (p) => p[2] - p[0];
    assert.ok(blue(now[9]) > 40 && blue(now[9]) > blue(now[12]) + 15 && blue(now[15]) < 6, `shadows only: ${now.slice(8).map(blue)}`);
    // The wheel: straight down is hue 180.
    await page.click('Highlights'); await sleep(100); await page.eval("document.querySelector('.wheel').scrollIntoView({ block: 'center' })");
    const w = await page.eval("(() => { const r = document.querySelector('.wheel').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * 0.9 }; })()");
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...w, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
    await sleep(100); assert.deepEqual(await page.eval("[+document.getElementById('gradeHighlightsHue').value, Math.round(document.getElementById('gradeHighlightsSat').value / 10)]"), [180, 8]);
    await page.click('Reset all'); assert.ok(Math.max(...diff(base, await read())) <= 1);
    await open(photo);
  }, 1);

  await step('phone layout: photo and tools stay on screen', async () => {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(400);
    for (const t of ['Presets', 'Edit', 'Crop', 'Export']) {
      await page.click(t); await sleep(300); await shot(`phone-${t.toLowerCase()}`);
      const m = await page.eval("(() => { const c = document.querySelector('.frame').getBoundingClientRect(), b = document.querySelector('.tabbar').getBoundingClientRect(), d = document.documentElement; return { top: c.top, bottom: b.bottom, h: c.height, wide: d.scrollWidth, tall: d.scrollHeight }; })()");
      assert.ok(m.top >= 0 && m.h > 150 && m.bottom <= 844 && m.wide <= 390 && m.tall <= 844, `${t}: ${JSON.stringify(m)}`);
    }
    await page.click('Edit');
    const touch = (type, ...p) => page.send('Input.dispatchTouchEvent', { type, touchPoints: p.map(([x, y], id) => ({ x, y, id })) });
    await touch('touchStart', [180, 250], [210, 250]); await touch('touchMove', [140, 250], [250, 250]); await touch('touchMove', [60, 250], [330, 250]); await touch('touchEnd');
    await sleep(200); assert.match(await page.eval("document.querySelector('.view .amount').textContent"), /%/, 'pinch zooms'); await shot('phone-zoom');
    await page.click('Fit the photo on screen');
    assert.equal(await page.eval("document.querySelectorAll('.block .sliders').length"), 1);
    await page.click('Curves', '.picker'); await sleep(200); await shot('phone-curves');
    await page.click('Mixer', '.picker'); await sleep(200); await shot('phone-mixer');
    await page.click('Grading', '.picker'); await sleep(200); await shot('phone-grading');
    await page.click('Light', '.picker');
    await page.send('Emulation.clearDeviceMetricsOverride'); await sleep(300);
  }, 2);

  await step('export: file name and the three metadata choices', async () => {
    const field = '.suffixed input'; await page.click('Export');
    assert.equal(await page.eval(`document.querySelector('${field}').value`), 'my-photo-pandora');
    await setText(field, 'Stripped / 1');
    assert.equal(readMetadata(await save('Stripped  1.jpg'), 'jpeg'), null);
    await page.click('Keep, no location'); await setText(field, 'no place');
    assert.deepEqual(describe(readMetadata(await save('no place.jpg'), 'jpeg')), { camera: 'Testcam T-1', date: '2026-12-25 10:00', location: false });
    await page.click('Keep all');
    for (const [chip, ext, format] of [['JPEG', 'jpg', 'jpeg'], ['PNG', 'png', 'png'], ['WebP', 'webp', 'webp']]) {
      await page.click(chip); await setText(field, 'full');
      const bytes = await save(`full.${ext}`);
      assert.equal(describe(readMetadata(bytes, format)).location, true, ext);
      const dims = await page.eval(`createImageBitmap(new Blob([Uint8Array.from(atob('${Buffer.from(bytes).toString('base64')}'), (c) => c.charCodeAt(0))])).then((i) => i.width + 'x' + i.height)`);
      assert.equal(dims, '1200x800', `${ext} still opens`);
    }
    await page.click('JPEG'); await page.click('Remove');
    await page.eval("document.querySelector('.suffixed').scrollIntoView({ block: 'center' })"); await shot('export');
  }, 1);

  }

  for (const f of raws) {
    await step(`RAW ${f}`, async () => {
      await open(join(dir, f), 90_000);
      const foot = await page.eval("document.querySelector('footer .mono').textContent.trim()"), s = await status(), m = await mean();
      console.log(`    ${foot} | ${s} | mean ${m.map(Math.round)}`);
      await page.click('Presets'); await shot(`raw-${f}`); await page.click('Edit');
      assert.doesNotMatch(foot, /\.jpeg/, 'opened the preview, not the RAW data');
      assert.ok(m[0] + m[1] + m[2] > 30, 'black picture');
      await slide('exposure', -100); await sleep(200);
      assert.ok((await mean())[1] < m[1] - 10, 'exposure works on RAW');
      await shot(`raw-dark-${f}`);
      await page.click('Export'); await setText('.suffixed input', f); await page.click('Keep all');
      const bytes = await save(`${f}.jpg`);
      assert.ok(describe(readMetadata(bytes, 'jpeg')).camera, 'camera kept');
    });
  }

  await step('the page itself still cannot use the network or run wasm', async () => {
    assert.equal(await page.eval("fetch('/').then(() => 'open', () => 'blocked')"), 'blocked');
    assert.equal(await page.eval("fetch('https://example.com/').then(() => 'open', () => 'blocked')"), 'blocked');
    assert.equal(await page.eval("WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => 'open', () => 'blocked')"), 'blocked');
  });
  // The requests blocked just above, and one-browser permission names.
  const expected = /Content Security Policy|Unrecognized feature/i;
  assert.deepEqual(page.log.filter((l) => !expected.test(l)), [], 'console errors');

  await step('works with the server stopped', async () => {
    await page.wait("navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller)", 'offline copy');
    await stopServer();
    await page.goto(URL_);
    assert.equal(await page.eval("fetch('/').then(() => 'open', () => 'blocked')"), 'blocked', 'offline copy keeps its CSP');
    await page.wait("document.querySelector('footer').textContent.includes('Ready offline')", 'offline label');
    await page.wait("!!document.querySelector('#exposure')", 'the last photo, offline', 90_000);
    await page.click('Export'); await page.click('Clear saved photo'); await sleep(300);
    await open(photo);
    if (!dir && PART !== 2) { await page.click('Presets'); await page.click('Yours', '.tabs'); await page.click('<b>Mine</b>'); }
    await page.click('Export'); await setText('.suffixed input', 'offline'); await save('offline.jpg');
    if (raws.length) await open(join(dir, raws[0]), 90_000);
    if (!dir) await shot('offline');
  });
  console.log('PASS');
} catch (e) {
  console.error('FAIL', e, page?.log.slice(-15));
  process.exitCode = 1;
} finally {
  await page?.close();
  await stopServer().catch(() => {});
  rmSync(tmp, { recursive: true, force: true });
}
