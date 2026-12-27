// Masks: brush, linear and radial, measured on the picture. Run `npm run build`
// first, or `npm run test:app -- masks`.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from './harness.mjs';
import { MASK_SLIDERS } from '../../src/lib/masks.js';
import { run } from './kit.mjs';

await run(async ({ page, tmp, URL_, step, shot, open, save, slide, box, read, drag, press, has, value, photo, noErrors }) => {
  // Colour patches with a fine pattern, so every slider has something to change.
  const file = join(tmp, 'field.png');
  writeFileSync(file, Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 400; const x = c.getContext('2d');
    for (let i = 0; i < 80; i++) for (let j = 0; j < 40; j++) { x.fillStyle = 'hsl(' + (Math.floor(i / 10) * 45) + ' 40% ' + (25 + 5 * Math.floor(j / 5) + ((i + j) % 2) * 6) + '%)'; x.fillRect(i * 10, j * 10, 10, 10); }
    return c.toDataURL('image/png').split(',')[1]; })()`), 'base64'));
  await open(photo); // with two photos the strip is there from the start, so the preview keeps its size
  await open(file);
  // Right beside an edge of the pattern, where sharpen and texture act.
  const grid = Array.from({ length: 128 }, (_, i) => [((i % 16) * 50 + 30.5) / 800, (Math.floor(i / 16) * 50 + 26.5) / 400]);
  // The middles of the pattern's squares: the same on a sharper screen and in a file.
  const centres = grid.map(([x, y]) => [x + 5 / 800, y - 2 / 400]);
  const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
  const far = (a, b) => Math.max(...a.map((p, i) => Math.max(...p.map((v, k) => Math.abs(v - b[i][k])))));
  const base = await read(grid), added = async (pts, ref) => (await read(pts)).map((p, i) => lum(p) - lum(ref[i]));
  const chip = (name) => page.click(name, '.panel'), masks = () => page.eval("document.querySelectorAll('[aria-label=Masks] button').length");
  const paint = async (x, y, x2, y2) => { const b = await box(); await drag(b.x + b.width * x, b.y + b.height * y, b.x + b.width * x2, b.y + b.height * y2); };

  await step('a mask over the whole photo equals the main slider, for every slider', async () => {
    await page.click('Masks'); await page.click('Add brush mask'); await chip('Invert'); // nothing painted, inverted: everything
    const wrong = [], used = new Set();
    for (const v of [60, -60]) for (const [id] of MASK_SLIDERS) {
      if (id === 'sharpen' && v < 0) continue; // the main slider has no minus
      await slide(`mask-${id}`, v); const masked = await read(grid); await slide(`mask-${id}`, 0);
      await page.click('Edit'); await slide(id, v); const main = await read(grid); await slide(id, 0); await page.click('Masks');
      if (far(masked, main) > 1) wrong.push(`${id} ${v}: off by ${far(masked, main)}`);
      if (far(main, base) > 4) used.add(id);
    }
    assert.deepEqual(wrong, []); assert.equal(used.size, MASK_SLIDERS.length, `only ${[...used]} changed anything`);
    await page.click('Edit'); await slide('sharpen', 80); await page.click('Masks'); await slide('mask-sharpen', -100);
    assert.ok(far(await read(grid), base) <= 1, 'a mask can take sharpening away');
    await page.click('Edit'); await page.click('Reset all'); await page.click('Masks'); assert.equal(await masks(), 0, 'Reset all removes masks');
  });

  await step('brush: red while nothing changes, paint, erase, undo, off, delete', async () => {
    const line = [[0.3, 0.53], [0.45, 0.53], [0.8, 0.53], [0.3, 0.1]], ref = await read(line);
    await page.click('Add brush mask'); await paint(0.2, 0.5, 0.5, 0.5);
    const red = await read(line); assert.ok(red[0][0] > ref[0][0] + 40 && far([red[2], red[3]], [ref[2], ref[3]]) <= 2, 'the area is red'); await shot('mask-red');
    await slide('mask-exposure', 60); let d = await added(line, ref); assert.ok(d[0] > 25 && d[1] > 25 && Math.abs(d[2]) < 2 && Math.abs(d[3]) < 2, `painted ${d}`);
    await chip('Erase'); await paint(0.3, 0.4, 0.3, 0.65); d = await added(line, ref); assert.ok(d[0] < 6 && d[1] > 25, `erased ${d}`);
    await page.click('Undo'); d = await added(line, ref); assert.ok(d[0] > 25, 'undo brings it back'); await page.click('Redo'); assert.ok((await added(line, ref))[0] < 6); await page.click('Undo');
    await chip('Turn off'); assert.ok(far(await read(line), ref) <= 2, 'off'); await chip('Turn off');
    await chip('Show area'); assert.ok((await read(line))[0][0] > 150); await press('o'); assert.ok((await added(line, ref))[0] > 25);
    await press('x'); assert.equal(await page.eval("document.querySelector('[aria-label=Brush] .on').textContent"), 'Paint');
    await press(']'); assert.equal(await value('brush-size'), 35); await press('['); assert.equal(await value('brush-size'), 30);
    await chip('Delete'); assert.equal(await masks(), 0); assert.ok(far(await read(line), ref) <= 2); await page.click('Undo'); assert.ok((await added(line, ref))[0] > 25);
    await page.click('Edit'); await page.click('Reset all'); await page.click('Masks');
  });

  await step('brush: two fingers zoom and leave no stroke; a finger paints', async () => {
    await page.click('Add brush mask'); await slide('mask-exposure', 60);
    const b = await box(), at = (x, y, id) => ({ x: b.x + b.width * x, y: b.y + b.height * y, id }), touch = (type, ...touchPoints) => page.send('Input.dispatchTouchEvent', { type, touchPoints });
    await touch('touchStart', at(0.45, 0.5, 1)); await touch('touchStart', at(0.45, 0.5, 1), at(0.55, 0.5, 2));
    for (let i = 1; i <= 5; i++) await touch('touchMove', at(0.45 - i * 0.03, 0.5, 1), at(0.55 + i * 0.03, 0.5, 2));
    await touch('touchEnd'); await sleep(100);
    assert.ok(await has('[aria-label="Fit the photo on screen"]'), 'zoomed'); await page.click('Fit the photo on screen'); assert.ok(far(await read(grid), base) <= 1, 'no stroke');
    await touch('touchStart', at(0.3, 0.53, 1)); await touch('touchMove', at(0.35, 0.53, 1)); await touch('touchMove', at(0.4, 0.53, 1)); await touch('touchEnd');
    assert.ok(far(await read(grid), base) > 25, 'painted by touch');
    await page.click('Edit'); await page.click('Reset all'); await page.click('Masks');
  });

  await step('linear and radial: where they act, handles by mouse and keyboard', async () => {
    const spots = [[0.53, 0.03], [0.53, 0.95], [0.03, 0.53], [0.53, 0.53]], ref = await read(spots);
    const grip = async (name) => { const r = await box(`[aria-label="${name}"]`); return [r.x + r.width / 2, r.y + r.height / 2]; };
    await page.click('Add linear mask'); assert.ok(await has('.shape')); await slide('mask-exposure', 60); await shot('mask-linear');
    let d = await added(spots, ref); assert.ok(d[0] > 25 && Math.abs(d[1]) < 2, `linear ${d}`);
    const a = await grip('Full effect'), b = await grip('No effect'), whole = await box();
    await drag(...a, whole.x + whole.width / 2, whole.y + whole.height * 0.98); await drag(...b, whole.x + whole.width / 2, whole.y + whole.height * 0.5);
    d = await added(spots, ref); assert.ok(Math.abs(d[0]) < 2 && d[1] > 25, `turned over ${d}`);
    await page.click('Undo'); await page.click('Undo'); assert.ok((await added(spots, ref))[0] > 25);
    const y = (await grip('Move the gradient'))[1]; await page.eval(`document.querySelector('[aria-label="Move the gradient"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }))`);
    await page.settle(); assert.ok(Math.abs((await grip('Move the gradient'))[1] - y - 20) < 1.5, 'arrow keys'); await chip('Delete');
    await page.click('Add radial mask'); await slide('mask-exposure', 60); await shot('mask-radial');
    d = await added(spots, ref); assert.ok(d[3] > 25 && Math.abs(d[0]) < 2 && Math.abs(d[2]) < 2, `radial ${d}`);
    const m = await grip('Move the ellipse'); await drag(...m, whole.x + whole.width * 0.05, m[1]);
    d = await added(spots, ref); assert.ok(d[2] > 25 && Math.abs(d[3]) < 2, `moved ${d}`);
    await chip('Invert'); d = await added(spots, ref); assert.ok(Math.abs(d[2]) < 6 && d[3] > 25, `inverted ${d}`); await chip('Invert');
  });

  await step('masks stay on the subject when the photo is turned and cropped', async () => {
    // The radial mask is at the left middle. A turn to the right puts it at the top middle.
    const lit = async (pts) => { const on = await read(pts); await chip('Turn off'); const off = await read(pts); await chip('Turn off'); return on.map((p, i) => lum(p) - lum(off[i])); };
    await page.click('Crop'); await page.click('Rotate right'); await page.click('Masks'); let d = await lit([[0.47, 0.04], [0.04, 0.47], [0.47, 0.96]]);
    assert.ok(d[0] > 25 && Math.abs(d[1]) < 2 && Math.abs(d[2]) < 2, `turned ${d}`);
    const g = await box('[aria-label="Move the ellipse"]'), f = await box(); assert.ok(Math.abs(g.x + g.width / 2 - f.x - f.width / 2) < 2 && Math.abs(g.y + g.height / 2 - f.y - f.height * 0.05) < 3, 'the handle too');
    await page.click('Undo');
  });

  await step('several masks at once; a reload brings them back', async () => {
    await chip('Delete'); const plain = await read(centres);
    await page.click('Add radial mask'); await slide('mask-exposure', 40);
    await page.click('Add brush mask'); await paint(0.5, 0.2, 0.9, 0.8); await slide('mask-saturation', -100); await slide('mask-clarity', 50); await page.click('Add linear mask'); await slide('mask-exposure', -40);
    await chip('Show area'); assert.equal(await masks(), 3); await chip('Show area'); const seen = await read(centres); assert.ok(far(seen, plain) > 40);
    // Saved, not merely long enough: a busy computer takes longer.
    for (let i = 0; i < 100 && !await page.eval("new Promise((res) => { const r = indexedDB.open('pandora'); r.onsuccess = () => { const q = r.result.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => { r.result.close(); res(q.result.some((p) => p.edits.masks.length === 3 && p.edits.masks[2].adj.exposure === -40)); }; }; })"); i++) await sleep(100);
    await page.goto(URL_); await page.wait("!!document.querySelector('.frame canvas') && !document.querySelector('nav button').disabled", 'the saved photo'); await sleep(300);
    const again = await read(centres); assert.ok(far(again, seen) <= 3, `same picture after a reload: ${JSON.stringify([seen, again])}`); await page.click('Masks'); assert.equal(await masks(), 3);
  });

  await step('at most eight masks, and a preset leaves them alone', async () => {
    while (await masks() < 8) await page.click('Add radial mask');
    assert.ok(await page.eval("document.querySelector('[aria-label=\"Add brush mask\"]').disabled"));
    await page.click('Presets'); await page.click('Vivid'); await page.click('Masks'); assert.equal(await masks(), 8);
    await page.click('Undo'); while (await masks() > 3) await page.click('Undo');
  });

  await step('export matches the preview, without the red area', async () => {
    const seen = await read(centres); await page.click('Linear 1', '.panel'); await chip('Show area'); assert.ok(far(await read(centres), seen) > 40);
    await page.click('Export'); await page.click('PNG'); await save('field-pandora.png');
    // Opened again, so both are read from the same screen with the same colour profile.
    // Its rounding alone gives up to 3, also without masks.
    await open(join(tmp, 'field-pandora.png')); const off = far(await read(centres), seen); assert.ok(off <= 4, `off by ${off}`);
    await page.click('Masks'); assert.equal(await masks(), 0, 'a new photo starts without masks');
  });
  noErrors();
});
