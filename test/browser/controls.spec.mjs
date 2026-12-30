// Every control, checked by its effect on the picture: all sliders, presets,
// curves, crop handles, rotate and flip, undo, shortcuts, keyboard use, names
// for screen readers. Run `npm run build` first, or `npm run test:app`.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep, test } from './kit.mjs';

test('controls', async ({ app }) => {
  const { page, soon, tmp, step, status, open, save, colours, setText, slide, mean, box, read, drag, press, has, value, photo, noErrors } = app;
  const HUES = [0, 30, 60, 120, 180, 240, 280, 320];
  // Top: eight colours. Bottom: greys from nearly black to nearly white.
  const chart = join(tmp, 'chart.png');
  writeFileSync(chart, Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 400; const x = c.getContext('2d');
    ${JSON.stringify(HUES)}.forEach((h, i) => { x.fillStyle = 'hsl(' + h + ' 60% 45%)'; x.fillRect(i * 100, 0, 100, 200); x.fillStyle = 'hsl(0 0% ' + (5 + i * 12.5) + '%)'; x.fillRect(i * 100, 200, 100, 200); });
    return c.toDataURL('image/png').split(',')[1]; })()`), 'base64'));
  const spots = Array.from({ length: 16 }, (_, k) => [(k % 8 + 0.5) / 8, k < 8 ? 0.25 : 0.75]);
  const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2], chroma = (p) => Math.max(...p) - Math.min(...p);
  const same = (a, b, by = 2) => a.every((p, i) => p.every((v, k) => Math.abs(v - b[i][k]) <= by));
  await open(chart);
  const base = await read(spots), G = 8; // greys start at 8: 8 is darkest, 15 lightest

  // [slider, value, check(after)]; `base` is the untouched chart.
  const up = (i, by = 8) => (a) => lum(a[i]) > lum(base[i]) + by, down = (i, by = 8) => (a) => lum(a[i]) < lum(base[i]) - by, still = (i, by = 5) => (a) => Math.abs(lum(a[i]) - lum(base[i])) <= by;
  const all = (...f) => (a) => f.every((g) => g(a));
  const SLIDERS = [
    ['exposure', 50, all(up(G + 3), up(0))], ['exposure', -50, all(down(G + 3), down(G + 7))],
    ['brightness', 60, all(up(G + 3, 25), still(G + 7, 10))], ['brightness', -60, down(G + 3)],
    ['contrast', 60, all(down(G + 1), up(G + 6))], ['contrast', -60, all(up(G + 1), down(G + 6))],
    ['highlights', -80, all(down(G + 7), still(G + 1))], ['highlights', 60, all(up(G + 6), still(G + 1))],
    ['shadows', 80, all(up(G + 1), still(G + 7))], ['shadows', -80, all(down(G + 1, 3), still(G + 7))],
    ['whites', 80, up(G + 6)], ['whites', -80, down(G + 7)],
    ['blacks', 80, up(G)], ['blacks', -80, down(G + 1)],
    ['fade', 100, all(up(G), down(G + 7))],
    ['temperature', 80, (a) => a[G + 4][0] > a[G + 4][2] + 20], ['temperature', -80, (a) => a[G + 4][2] > a[G + 4][0] + 20],
    ['kelvin', 3500, (a) => a[G + 4][2] > a[G + 4][0] + 20], ['kelvin', 11000, (a) => a[G + 4][0] > a[G + 4][2] + 20],
    ['tint', 80, (a) => a[G + 4][0] > a[G + 4][1] + 8], ['tint', -80, (a) => a[G + 4][1] > a[G + 4][0] + 8],
    ['saturation', -100, (a) => a.every((p) => chroma(p) <= 3)], ['saturation', 60, (a) => chroma(a[1]) > chroma(base[1]) + 20 && chroma(a[G + 4]) <= 3],
    ['vibrance', 100, (a) => chroma(a[1]) > chroma(base[1]) + 8], ['vibrance', -100, (a) => chroma(a[1]) < chroma(base[1]) - 8],
    ['hue', 67, (a) => a[0][1] > a[0][0] + 40], // a third of a turn: red becomes green
  ];
  await step(`light and colour: ${SLIDERS.length} slider settings do what they say, and undo restores`, async () => {
    const wrong = [];
    for (const [id, v, check] of SLIDERS) {
      await slide(id, v); const after = await read(spots);
      if (!check(after)) wrong.push(`${id} ${v}: ${after.join(' ')}`);
      await page.click('Undo'); assert.equal(await value(id), id === 'kelvin' ? 6500 : 0, id);
    }
    assert.deepEqual(wrong, [], `untouched: ${base.join(' ')}`);
    assert.ok(same(await read(spots), base), 'back to the start');
  });

  await step('detail: sharpen, vignette and grain', async () => {
    // Zoomed in, so the preview shows real pixels beside the edge at x = 400.
    await page.click('Zoom to 100%'); await sleep(200);
    const b = await box(), line = Array.from({ length: 9 }, (_, i) => [0.5 + (i - 4) / b.width, 0.75]);
    const before = (await read(line)).map(lum); await slide('sharpen', 100); const after = (await read(line)).map(lum);
    assert.ok(Math.min(...after) < Math.min(...before) - 5 && Math.max(...after) > Math.max(...before) + 5, `edge ${before.map(Math.round)} -> ${after.map(Math.round)}`);
    await slide('sharpen', 0); await page.click('Fit the photo on screen');
    const ends = [[0.01, 0.98], [0.99, 0.98], [0.45, 0.6]], flat = await read(ends);
    await slide('vignette', 100); let v = await read(ends); assert.ok(lum(v[1]) < lum(flat[1]) - 40 && Math.abs(lum(v[2]) - lum(flat[2])) < 8, `dark corners ${v}`);
    await slide('vignette', -100); v = await read(ends); assert.ok(lum(v[0]) > lum(flat[0]) * 1.5 && Math.abs(lum(v[2]) - lum(flat[2])) < 8, `light corners ${flat} -> ${v}`); await slide('vignette', 0);
    const field = Array.from({ length: 40 }, (_, i) => [0.51 + i * 0.0025, 0.7]), spread = (a) => Math.max(...a.map(lum)) - Math.min(...a.map(lum));
    assert.ok(spread(await read(field)) <= 2); await slide('grain', 100); assert.ok(spread(await read(field)) > 15, 'grain');
    await page.click('Reset Effects'); assert.ok(same(await read(spots), base));
  });

  await step('curves: each channel, keyboard, removing a point, reset', async () => {
    await page.eval("document.querySelector('.curves svg').scrollIntoView({ block: 'center' })"); await sleep(100);
    const b = await box('.curves svg'), at = (x, y) => [b.x + b.width * x, b.y + b.height * (1 - y)], points = () => page.eval("document.querySelectorAll('.curves circle').length");
    for (const [name, k] of [['Red', 0], ['Green', 1], ['Blue', 2]]) {
      await page.click(name, '.curves'); await drag(...at(0.5, 0.5), ...at(0.5, 0.75)); const a = await read(spots);
      assert.ok([0, 1, 2].every((c) => (c === k ? a[G + 4][c] > base[G + 4][c] + 25 : Math.abs(a[G + 4][c] - base[G + 4][c]) <= 2)), `${name}: ${base[G + 4]} -> ${a[G + 4]}`);
      await page.click('Reset', '.curves'); assert.ok(same(await read(spots), base), `${name} reset`);
    }
    await page.click('RGB', '.curves'); await drag(...at(0.5, 0.5), ...at(0.5, 0.6)); assert.equal(await points(), 3);
    const key = (k) => page.eval(`document.querySelector('.curves svg').dispatchEvent(new KeyboardEvent('keydown', { key: '${k}', bubbles: true, cancelable: true }))`);
    const first = await mean(); await key('ArrowUp'); await key('ArrowUp'); await key('ArrowUp'); await key('ArrowUp'); await key('ArrowUp'); await sleep(200); assert.ok((await mean())[1] > first[1] + 2);
    await key('Delete'); assert.equal(await points(), 2);
    await drag(...at(0.5, 0.5), ...at(0.4, 0.7)); assert.equal(await points(), 3); await drag(...at(0.4, 0.7), ...at(0.4, 1.3)); assert.equal(await points(), 2, 'dragged out');
    await page.click('Reset all');
  });

  await step('rotate and flip move the picture the right way', async () => {
    const order = async (pts) => (await read(pts)).map((p) => base.findIndex((q) => q.every((v, i) => Math.abs(v - p[i]) <= 5)));
    await page.click('Crop'); // corners: top-left, top-right, bottom-left, bottom-right; kept off the crop handles
    const c = [[0.06, 0.2], [0.94, 0.2], [0.06, 0.8], [0.94, 0.8]], tall = [[0.2, 0.06], [0.8, 0.06], [0.2, 0.94], [0.8, 0.94]];
    assert.deepEqual(await order(c), [0, 7, 8, 15]);
    await page.click('Flip horizontal'); assert.deepEqual(await order(c), [7, 0, 15, 8]);
    await page.click('Flip vertical'); assert.deepEqual(await order(c), [15, 8, 7, 0]);
    await page.click('Flip vertical'); await page.click('Flip horizontal');
    await page.click('Rotate right'); await sleep(200); assert.deepEqual(await order(tall), [8, 0, 15, 7]);
    await page.click('Rotate left'); await page.click('Rotate left'); await sleep(200); assert.deepEqual(await order(tall), [7, 15, 0, 8]);
    await page.click('Rotate right'); await sleep(200); assert.deepEqual(await order(c), [0, 7, 8, 15]);
  });

  await step('crop box: corners, edges, fixed shapes, arrow keys, reset', async () => {
    const rect = async () => { const f = await box('.frame'), r = await box('.crop .rect'); return { x: (r.x - f.x) / f.width, y: (r.y - f.y) / f.height, w: r.width / f.width, h: r.height / f.height, px: r }; };
    const handle = async (h, dx, dy) => { const b = await box(`.crop .${h}`), x = b.x + b.width / 2, y = b.y + b.height / 2; await drag(x, y, x + dx, y + dy); await sleep(100); };
    const f = await box('.frame');
    await handle('se', -f.width / 4, -f.height / 2); let r = await rect(); assert.ok(Math.abs(r.w - 0.75) < 0.01 && Math.abs(r.h - 0.5) < 0.01 && r.x < 0.01, JSON.stringify(r));
    await handle('w', f.width / 4, 0); r = await rect(); assert.ok(Math.abs(r.x - 0.25) < 0.01 && Math.abs(r.w - 0.5) < 0.01);
    await page.eval("document.querySelector('.crop .rect').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }))"); await sleep(100);
    assert.ok(Math.abs((await rect()).x - 0.3) < 0.01, 'arrow keys');
    await drag(r.px.x + r.px.width / 2, r.px.y + r.px.height / 2, 5, 5); await sleep(100); r = await rect(); assert.ok(r.x < 0.01 && r.y < 0.01 && Math.abs(r.w - 0.5) < 0.01, 'stops at the photo edge');
    for (const [name, ratio] of [['Original', 2], ['1:1', 1], ['4:5', 0.8], ['3:2', 1.5], ['16:9', 16 / 9], ['9:16', 9 / 16]]) {
      await page.click(name); await sleep(60); r = await rect(); assert.ok(Math.abs(r.px.width / r.px.height - ratio) < 0.02, `${name}: ${r.px.width / r.px.height}`);
      if (name !== 'Original') { await handle('se', -60, -10); r = await rect(); assert.ok(Math.abs(r.px.width / r.px.height - ratio) < 0.03, `${name} after a drag`); }
    }
    await page.click('Reset'); await sleep(60); r = await rect(); assert.ok(r.w > 0.999 && r.h > 0.999);
    await page.click('Cancel');
  });

  await step('presets: hover, None, overwrite, delete, export and import, bad files', async () => {
    await page.click('Presets'); await page.click('Classic', '.tabs');
    const none = await read(spots), names = () => page.eval("[...document.querySelectorAll('.preset span')].map((s) => s.textContent)");
    // Sent to the page directly: the computer's own cursor would interfere with a real hover.
    const pointer = (type, find) => page.eval(`${find}.dispatchEvent(new PointerEvent('${type}', { pointerType: 'mouse' }))`);
    await pointer('pointerenter', "[...document.querySelectorAll('.preset')].find((b) => b.textContent.trim() === 'Vivid')"); assert.ok(!same(await read(spots), none, 5), 'hover shows the look');
    await pointer('pointerleave', "document.querySelector('.grid')"); assert.ok(same(await read(spots), none), 'leaving takes it away');
    await page.click('Vivid'); await page.click('None'); assert.ok(same(await read(spots), none), 'None');
    const keep = async (preset, name) => { await page.click('Classic', '.tabs'); await page.click(preset); await page.click('Save as preset'); await sleep(80); await setText('.name input', name); await page.click('Save'); await sleep(120); };
    await keep('Warm', 'Mine'); await keep('Cool', 'Second'); await keep('Matte', 'Mine'); await soon(async () => assert.match(await status(), /"Mine" updated/));
    assert.deepEqual((await names()).sort(), ['Mine', 'None', 'Second']);
    await page.click('Export all'); const path = join(tmp, 'pandora-presets.json'); for (let i = 0; i < 50 && !existsSync(path); i++) await sleep(100); await sleep(100);
    const saved = JSON.parse(readFileSync(path, 'utf8')); assert.equal(saved.presets.find((p) => p.name === 'Mine').look.fade, 45);
    page.accept = false; await page.click('Mine'); await page.click('Delete selected'); await sleep(100); assert.ok((await names()).includes('Mine'), 'refusing keeps it');
    page.accept = true; await page.click('Delete selected'); await sleep(100); assert.deepEqual((await names()).sort(), ['None', 'Second']);
    const give = (n, text) => { const p = join(tmp, n); writeFileSync(p, text); return page.files('input[accept*=".xmp"]', [p]); };
    await page.files('input[accept*=".xmp"]', [path]); await sleep(300); assert.deepEqual((await names()).sort(), ['Mine', 'None', 'Second']);
    for (const [n, text, message] of [['a.json', '{oops', /Not a preset file/], ['b.json', '{"app":"other"}', /No presets found/], ['c.xmp', '<x/>', /no Lightroom settings/]]) { await give(n, text); await page.wait("!!document.querySelector('footer .err')", n); await soon(async () => assert.match(await status(), message)); await page.click('Dismiss'); }
    await page.click('Edit'); await page.click('Reset all');
  });

  await step('undo and redo, by button and by keyboard', async () => {
    await slide('exposure', 10); await slide('contrast', 20); await page.click('Undo'); assert.deepEqual([await value('exposure'), await value('contrast')], [10, 0]);
    await press('z', { ctrlKey: true }); assert.equal(await value('exposure'), 0); await press('z', { metaKey: true, shiftKey: true }); await page.click('Redo'); assert.deepEqual([await value('exposure'), await value('contrast')], [10, 20]);
    await press('z', { ctrlKey: true }); await slide('fade', 5); assert.ok(await page.eval("[...document.querySelectorAll('nav button')].find((b) => b.getAttribute('aria-label') === 'Redo').disabled"), 'a new edit ends redo');
    await page.click('Reset all');
  });

  await step('view shortcuts, folding, divider, messages', async () => {
    const amount = () => page.eval("document.querySelector('.view .amount').textContent");
    await press('z'); assert.match(await amount(), /%/); await press('+'); const a = parseInt(await amount()); await press('-'); assert.ok(parseInt(await amount()) < a); await press('z'); assert.equal(await amount(), 'Fit');
    await press('l'); assert.ok(await has('.preset')); await press('e');
    await slide('exposure', 60); await press('y'); await sleep(100); assert.ok(await has('.line'));
    const half = await read(spots); assert.ok(same([half[G + 1]], [base[G + 1]]) && lum(half[G + 5]) > lum(base[G + 5]) + 10, 'before on the left');
    // In a window, the computer's own cursor can interrupt a drag: allow another try.
    const f = await box('.frame'), at = async () => { const l = await box('.line'); return (l.x + 16 - f.x) / f.width; };
    for (let i = 0; i < 3 && await at() < 0.85; i++) { await drag(f.x + f.width * await at(), f.y + 40, f.x + f.width * 0.9, f.y + 40); await sleep(100); }
    assert.ok(same([(await read(spots))[G + 5]], [base[G + 5]]), 'dragged right');
    await press('y'); await page.eval("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '\\\\', bubbles: true }))"); await sleep(100); assert.ok(same(await read(spots.slice(1)), base.slice(1)), 'held key shows the original');
    await page.eval("document.body.dispatchEvent(new KeyboardEvent('keyup', { key: '\\\\', bubbles: true }))"); await page.click('Reset all');
    await press('j'); assert.equal(await page.eval("document.querySelector('.histogram button').textContent"), 'Hide clipping'); await press('j');
    await press('w'); assert.ok(await has('.picking')); await press('Escape'); assert.equal(await has('.picking'), false);
    await page.click('Light', '.head'); assert.equal(await has('#exposure'), false); await page.click('Light', '.head'); assert.ok(await has('#exposure'));
    await page.click('Copy settings').then(() => assert.fail('nothing to copy'), () => {});
    await slide('exposure', 5); await page.click('Copy settings'); await sleep(50); await soon(async () => assert.match(await status(), /copied/));
    await page.wait("document.querySelector('[role=status]').textContent === ''", 'the message to go away', 15_000); await page.click('Reset all');
  });

  await step('every control has a name, and ids are unique', async () => {
    const bad = [];
    for (const width of [0, 390]) {
      if (width) { await page.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(300); }
      for (const tab of ['Presets', 'Edit', 'Heal', 'Masks', 'Crop', 'Export']) {
        await page.click(tab); await sleep(100);
        if (tab === 'Masks') for (const m of ['brush', 'linear', 'radial']) await page.click(`Add ${m} mask`);
        if (tab === 'Edit' && !width) for (const s of ['Mixer', 'Grading']) await page.click(s, '.head').catch(() => {});
        bad.push(...await page.eval(`(() => { const out = []; for (const e of document.querySelectorAll('button, input, select, textarea, [role=slider], [role=application], [role=img]')) { if (e.closest('[aria-hidden=true]')) continue; if (!(e.getAttribute('aria-label') || e.placeholder || e.textContent.trim() || [...(e.labels ?? [])].some((l) => l.textContent.trim()))) out.push('${tab} ${width}: ' + e.outerHTML.slice(0, 120)); }
          const ids = [...document.querySelectorAll('[id]')].map((e) => e.id); out.push(...ids.filter((v, i) => ids.indexOf(v) !== i).map((v) => 'duplicate id ' + v)); return out; })()`));
      }
    }
    await page.send('Emulation.clearDeviceMetricsOverride'); assert.deepEqual(bad, []);
  });

  await step('texture, clarity, dehaze and noise reduction, and the export matches', async () => {
    // Left: a veiled checkerboard. Middle: grey with light and colour noise. Right: dark, past a hard edge.
    const file = join(tmp, 'detail.png');
    writeFileSync(file, Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 400; const x = c.getContext('2d'), d = x.createImageData(800, 400);
      let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5);
      for (let j = 0; j < 400; j++) for (let i = 0; i < 800; i++) { const k = (j * 800 + i) * 4, n = rnd() * 40;
        for (let ch = 0; ch < 3; ch++) d.data[k + ch] = i < 300 ? (((i >> 3) + (j >> 3)) % 2 ? 190 : 160) : i < 600 ? 130 + n + rnd() * 50 : 30;
        d.data[k + 3] = 255; }
      x.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1]; })()`), 'base64'));
    await open(file); await page.click('Edit');
    const patch = (x0, y0, w, h, by) => Array.from({ length: w * h }, (_, i) => [(x0 + (i % w) * by + 0.5) / 800, (y0 + Math.floor(i / w) * by + 0.5) / 400]);
    const places = { veil: patch(100, 150, 20, 20, 4), noise: patch(400, 150, 20, 20, 3), near: patch(596, 50, 1, 100, 3), far: patch(603, 50, 1, 100, 3) }, points = Object.values(places).flat();
    const sd = (a) => { const m = a.reduce((s, v) => s + v, 0) / a.length; return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length); }, avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const stats = (a) => { const v = a.slice(0, 400), n = a.slice(400, 800); return { mean: avg(v.map(lum)), contrast: sd(v.map(lum)), noise: sd(n.map(lum)), colour: sd(n.map((p) => p[0] - p[2])), edge: avg(a.slice(800, 900).map(lum)) - avg(a.slice(900).map(lum)) }; };
    const now = async () => stats(await read(points)), zero = await now(), text = (o) => JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(1) : v));
    const wrong = [], check = async (id, v, ok) => { await slide(id, v); const s = await now(); if (!ok(s)) wrong.push(`${id} ${v}: ${text(s)}`); await slide(id, 0); };
    await check('clarity', 100, (s) => s.contrast > zero.contrast * 1.3); await check('clarity', -100, (s) => s.contrast < zero.contrast * 0.7);
    await check('texture', 100, (s) => s.contrast > zero.contrast * 1.15); await check('texture', -100, (s) => s.noise < zero.noise * 0.8);
    await check('dehaze', 80, (s) => s.contrast > zero.contrast * 1.3); await check('dehaze', -80, (s) => s.contrast < zero.contrast * 0.8 && s.edge < zero.edge * 0.9);
    await check('noise', 80, (s) => s.noise < zero.noise * 0.5 && s.edge > zero.edge * 0.85);
    await check('noiseColour', 80, (s) => s.colour < zero.colour * 0.5 && s.edge > zero.edge * 0.85);
    assert.deepEqual(wrong, [], `untouched: ${text(zero)}`);
    for (const [id, v] of [['clarity', 60], ['texture', 40], ['dehaze', 40], ['noise', 50], ['noiseColour', 50]]) await slide(id, v);
    const preview = await now(); await page.click('Export'); await page.click('PNG');
    const out = stats(await colours(Buffer.from(await save('detail-pandora.png')).toString('base64'), points));
    for (const k of Object.keys(out)) assert.ok(Math.abs(out[k] - preview[k]) < Math.max(2.5, preview[k] * 0.06), `export ${text(out)}, preview ${text(preview)}`);
  });
  await open(photo);
  noErrors();
});
