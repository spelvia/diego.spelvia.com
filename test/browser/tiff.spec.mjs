// 16-bit TIFF export: as many shades as the RAW file holds, and the same
// picture as a PNG. Run `npm run build` first, or `npm run test:app -- tiff`.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeBmp, makeDng } from '../fixtures.mjs';
import { readMetadata } from '../../src/lib/metadata.js';
import { readTiff } from '../tiff.mjs';
import { sleep, test } from './kit.mjs';

test('tiff', async ({ app }) => {
  const { page, soon, tmp, URL_, step, shot, status, open, save, setText, slide, box, click, drag, press, has, photo, noErrors } = app;
  const file = (name, bytes) => { const p = join(tmp, name); writeFileSync(p, bytes); return p; };
  let count = 0;
  const as = async (format, ext) => { const name = `out${++count}`; await page.click('Export'); await page.click(format); await setText('.suffixed input', name); return save(`${name}.${ext}`); };
  /**
   * Export as TIFF and as PNG; the TIFF, once both are the same picture. The PNG is rounded to 8 bits,
   * RAW to 10 before that, and the browser's own drawing moves a few values by 1.
   */
  const both = async (what, by = 1.6) => {
    const t = readTiff(await as('TIFF', 'tif')), b64 = Buffer.from(await as('PNG', 'png')).toString('base64');
    const [w, h, data] = await page.eval(`(async () => { const b = await createImageBitmap(new Blob([Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(b.width, b.height).getContext('2d', { colorSpace: '${Buffer.from(t.icc).includes('Display P3') ? 'display-p3' : 'srgb'}' }); c.fillStyle = '#fff'; c.fillRect(0, 0, b.width, b.height); c.drawImage(b, 0, 0);
      const d = c.getImageData(0, 0, b.width, b.height).data; let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); return [b.width, b.height, btoa(s)]; })()`);
    assert.deepEqual([t.w, t.h], [w, h], what);
    const px = Buffer.from(data, 'base64'); let worst = 0, at = '', sum = 0;
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) { const e = t.px[i * 3 + c] / 257 - px[i * 4 + c], d = Math.abs(e); sum += e; if (d > worst) { worst = d; at = `${i % w},${Math.floor(i / w)}`; } }
    assert.ok(worst <= by, `${what}: ${worst} apart at ${at}`);
    assert.ok(Math.abs(sum / (w * h * 3)) < 0.1, `${what}: ${sum / (w * h * 3)} apart on average`);
    return t;
  };
  // Software drawing, as on CI, has half floats in place of 16-bit integers.
  const exact = await page.eval("!!document.createElement('canvas').getContext('webgl2').getExtension('EXT_texture_norm16')");
  const many = exact ? 5000 : 800; // the ramp below has 452 shades in 10 bits, 974 in half floats
  const shades = (t) => new Set(t.px.filter((_, i) => i % 3 === 1)).size;
  const note = () => page.eval("[...document.querySelectorAll('.panel .fine')].map((p) => p.textContent).join(' ')");
  const W = 480, H = 320, ramp = file('ramp.dng', makeDng(W, H, (x, y) => Array(3).fill(0.05 + 0.6 * (y * W + x) / (W * H))));

  await step('RAW: far more shades than 10 bits have, the same picture as the PNG', async () => {
    await open(ramp, 60_000); await page.click('Export'); await page.click('TIFF'); assert.match(await note(), /16 bits per colour, for printing.* about 9\d\d KB/); await shot('tiff');
    const t = await both('untouched', 2), n = shades(t); assert.ok(n > many, `${n} shades`); assert.equal(t.strips, 1);
    // Smooth from left to right: no steps, which would show as bands.
    let jump = 0; for (let y = 20; y < t.h - 20; y += 40) for (let x = 20; x < t.w - 20; x++) { const i = (y * t.w + x) * 3; jump = Math.max(jump, Math.abs(t.px[i + 4] - t.px[i + 1])); } assert.ok(jump < (exact ? 40 : 120), `steps of ${jump}`);
  });

  await step('edits, spots and masks are in it', async () => {
    await page.click('Edit'); await slide('exposure', -20); await slide('shadows', 60); await slide('clarity', 40); await slide('vignette', 50); await slide('noise', 30);
    await page.click('Heal'); const f = await box(); await click(f.x + f.width * 0.3, f.y + f.height * 0.4); await page.click('Masks'); await page.click('Add brush mask'); const m = await box();
    await drag(m.x + m.width * 0.6, m.y + m.height * 0.3, m.x + m.width * 0.8, m.y + m.height * 0.6); await slide('mask-exposure', 60);
    await page.click('Crop'); await slide('angle', 5); await slide('tilt-v', 30); await page.click('Apply'); assert.ok(shades(await both('edited', 2.5)) > 2000); await page.click('Edit'); await page.click('Reset all');
  });

  await step('larger than one tile and one strip; smaller sizes; see-through areas are white', async () => {
    await open(file('wide.bmp', makeBmp(4300, 700, (x, y) => [x % 256, y % 256, (x + y) % 256]))); await page.click('Export'); await page.click('TIFF'); assert.match(await note(), /holds 8 bits per colour, so TIFF adds size/);
    assert.equal((await both('wide')).strips, 2); await page.click('50%'); assert.equal((await both('half')).w, 2150); await page.click('100%');
    const clear = await page.eval("(() => { const c = document.createElement('canvas'); c.width = 200; c.height = 100; const x = c.getContext('2d'); x.fillStyle = '#c02020'; x.fillRect(0, 0, 100, 100); x.fillStyle = 'rgba(0, 0, 0, 0.5)'; x.fillRect(100, 0, 50, 100); return c.toDataURL().split(',')[1]; })()");
    await open(file('clear.png', Buffer.from(clear, 'base64'))); const t = await both('see-through', 2.5); assert.equal(t.px.at(-1), 65535);
  });

  await step('metadata: none by default, kept when asked, always with a colour profile', async () => {
    await open(photo); let b = await as('TIFF', 'tif'); assert.ok(readTiff(b).icc.length > 500); let m = readMetadata(b, 'raw'); assert.equal(m.ifd0.has(0x0110), false); assert.equal(m.exif.size + m.gps.size, 0);
    const labels = await page.eval("[...document.querySelectorAll('.field .chip')].map((c) => c.textContent.trim())"); await page.click(labels[2]); b = await as('TIFF', 'tif'); m = readMetadata(b, 'raw'); assert.ok(m.ifd0.has(0x0110) && m.exif.has(0x9003) && m.gps.has(2)); await soon(async () => assert.match(await status(), /includes the location/));
    await page.click(labels[1]); m = readMetadata(await as('TIFF', 'tif'), 'raw'); assert.ok(m.exif.has(0x9003)); assert.equal(m.gps.size, 0); await page.click(labels[0]);
  });

  await step('several in one ZIP, RAW ones at full depth', async () => {
    await press('g'); await page.wait("document.querySelectorAll('.pic').length >= 4", 'the grid'); await press('a', { ctrlKey: true }); await page.click('TIFF'); assert.match(await note(), /Other photos hold only 8/);
    await page.eval("[...document.querySelectorAll('button')].find((b) => /^Export \\d+ photos as ZIP$/.test(b.textContent.trim())).click()"); const path = join(tmp, 'pandora-photos.zip'); for (let i = 0; i < 300 && !existsSync(path); i++) await sleep(100); assert.ok(existsSync(path), `${readdirSync(tmp)}`); await sleep(300);
    const zip = readFileSync(path), v = new DataView(zip.buffer, zip.byteOffset, zip.length), found = {}; for (let at = 0; v.getUint32(at, true) === 0x04034b50;) { const n = v.getUint16(at + 26, true), size = v.getUint32(at + 18, true), name = zip.toString('utf8', at + 30, at + 30 + n); found[name] = new Uint8Array(zip.subarray(at + 30 + n, at + 30 + n + size)); at += 30 + n + size; }
    const raw = Object.keys(found).find((n) => /^out|ramp/.test(n) && shades(readTiff(found[n])) > many); assert.ok(raw, `${Object.keys(found)}`); assert.ok(Object.keys(found).every((n) => n.endsWith('.tif'))); await press('g');
  });

  await step('phones do not offer it', async () => {
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: 'coarse' }] }); await page.send('Emulation.setTouchEmulationEnabled', { enabled: true }); await sleep(800); await page.goto(URL_); await page.wait("!!document.querySelector('.frame canvas')", 'the photo'); await page.click('Export');
    assert.equal(await page.eval("matchMedia('(pointer: coarse)').matches"), true); const chips = await page.eval("[...document.querySelectorAll('.panel .chip')].map((c) => c.textContent.trim())"); assert.ok(chips.includes('PNG') && !chips.includes('TIFF'), `${chips}`);
  });
  noErrors();
});
