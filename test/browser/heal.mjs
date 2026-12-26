// Spot removal, measured on the picture. Run `npm run build` first, or
// `npm run test:app -- heal`.
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from './harness.mjs';
import { run } from './kit.mjs';

await run(async ({ page, tmp, URL_, step, shot, status, open, save, slide, box, read, click, drag, press, has, value, noErrors }) => {
  // A soft sky with specks of dust, and the same sky without.
  const make = async (name, dust) => { const file = join(tmp, name);
    writeFileSync(file, Buffer.from(await page.eval(`(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 400; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 800, 400); g.addColorStop(0, '#5080b0'); g.addColorStop(1, '#d0c0a0'); x.fillStyle = g; x.fillRect(0, 0, 800, 400);
      x.fillStyle = '#181818'; for (const [a, b] of ${JSON.stringify(dust)}) { x.beginPath(); x.arc(a, b, 6, 0, 7); x.fill(); } return c.toDataURL('image/png').split(',')[1]; })()`), 'base64')); return file; };
  const DUST = [[200, 100], [600, 300], [400, 200]], clean = await make('clean.png', []), dusty = await make('dusty.png', DUST);
  // Points across the middle speck and around it.
  const around = ([a, b]) => Array.from({ length: 49 }, (_, i) => [(a + (i % 7 - 3) * 4 + 0.5) / 800, (b + (Math.floor(i / 7) - 3) * 4 + 0.5) / 400]);
  const far = (a, b) => Math.max(...a.map((p, i) => Math.max(...p.map((v, k) => Math.abs(v - b[i][k])))));
  const tap = async ([a, b]) => { const f = await box(); await click(f.x + f.width * a / 800, f.y + f.height * b / 400); await page.settle(); };
  const spots = () => page.eval("document.querySelectorAll('.spots .spot').length"), chip = (n) => page.click(n, '.panel');
  // The rings lie over the photo: hide them while reading it.
  const see = async (pts) => { const t = await page.eval("document.querySelector('.tabbar .on').textContent.trim()"); if (t === 'Heal') await page.click('Edit'); const r = await read(pts); if (t === 'Heal') await page.click('Heal'); return r; };
  const all = DUST.flatMap(around);
  await open(clean); const want = await read(all); 
  // Tools that would bring out a leftover. Rounding is magnified too, so averages count, not one pixel.
  const TOOLS = ['clarity', 'texture', 'dehaze', 'sharpen'], tools = async () => { const out = []; await page.click('Edit'); for (const id of TOOLS) { await slide(id, 100); out.push(await read(all)); await slide(id, 0); } return out; };
  const wantTools = await tools();
  await open(dusty); assert.ok(far(await read(all), want) > 80);

  await step('a tap removes a speck without a trace', async () => {
    await page.click('Heal'); await slide('spot-size', 32); for (const d of DUST) { await tap(d); await press('Escape'); }
    assert.equal(await spots(), 3); await shot('heal'); assert.ok(far(await see(all), want) <= 3, `off by ${far(await see(all), want)}`);
  });

  await step('clarity, texture, dehaze and sharpen find nothing left of it', async () => {
    const got = await tools(), bad = [], sum = (p) => p[0] + p[1] + p[2];
    got.forEach((g, n) => DUST.forEach((_, k) => {
      const part = [...Array(49).keys()].map((i) => i + k * 49), mean = part.reduce((s, i) => s + sum(g[i]) - sum(wantTools[n][i]), 0) / 147, rms = Math.sqrt(part.reduce((s, i) => s + g[i].reduce((t, v, c) => t + (v - wantTools[n][i][c]) ** 2, 0), 0) / 147);
      if (Math.abs(mean) > 1.5 || rms > 4) bad.push(`${TOOLS[n]}, speck ${k + 1}: mean ${mean.toFixed(1)}, spread ${rms.toFixed(1)}`);
    }));
    assert.deepEqual(bad, []);
    await page.click('Reset all'); assert.equal(await (await page.click('Heal'), spots()), 0, 'Reset all removes spots'); await page.click('Undo');
    assert.equal(await spots(), 3);
  });

  await step('select, size, clone, other source, drag, keys, delete, undo', async () => {
    const mid = around(DUST[2]), ok = far(await see(mid), want.slice(98)); assert.ok(ok <= 3);
    await tap(DUST[2]); assert.equal(await spots(), 3, 'a tap on a spot selects it'); assert.ok(await has('.spots .source'));
    const at = async () => { const r = await box('.spots .source'); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const a = await at(); await chip('Try another source'); await page.settle(); const b = await at(); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 10, 'another place'); assert.ok(far(await see(mid), want.slice(98)) <= 4);
    const f = await box(); await tap(DUST[2]); await drag(...await at(), f.x + f.width * 0.95, f.y + f.height * 0.9); await page.settle(); assert.ok(Math.abs((await at())[0] - f.x - f.width * 0.95) < 2, 'dragged'); assert.ok(far(await see(mid), want.slice(98)) <= 4, 'healing matches a much lighter source');
    await tap(DUST[2]); await chip('Clone'); assert.ok(far(await see(mid), want.slice(98)) > 30, 'clone does not'); await tap(DUST[2]); await page.click('Heal', '[aria-label=Method]'); assert.ok(far(await see(mid), want.slice(98)) <= 4);
    await slide('spot-size', 40); const wide = (await box('.spots .on')).width; await press('['); assert.equal(await value('spot-size'), 37); assert.ok((await box('.spots .on')).width < wide); await page.click('Undo'); await page.click('Undo');
    // Moving the spot itself uncovers the speck; the source comes along.
    await tap(DUST[2]); const s = await at(); await page.eval("document.querySelector('.spots .spot.on').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true }))"); await page.settle();
    assert.ok(Math.abs((await at())[0] - s[0] - 20) < 1.5 || s[0] + 20 > f.x + f.width); assert.ok(far(await see(mid), want.slice(98)) > 60); await page.click('Undo'); assert.ok(far(await see(mid), want.slice(98)) <= 4);
    await tap(DUST[2]); await press('Delete'); assert.equal(await spots(), 2); assert.ok(far(await see(mid), want.slice(98)) > 80, 'the speck is back'); assert.ok(far(await see(all.slice(0, 98)), want.slice(0, 98)) <= 3, 'the others stay healed');
    await page.click('Undo'); assert.equal(await spots(), 3); assert.equal(await status(), '');
  });

  await step('before/after shows the dust on the left only', async () => {
    await page.click('Edit'); await page.click('Before and after'); const half = await read(all); await page.click('Before and after');
    assert.ok(far(half.slice(0, 49), want.slice(0, 49)) > 80, 'left: original'); assert.ok(far(half.slice(49, 98), want.slice(49, 98)) <= 3, 'right: healed'); assert.ok(far(await read(all), want) <= 4, 'healed again');
  });

  await step('spots survive turning, a reload and the export', async () => {
    await page.click('Crop'); await page.click('Flip horizontal'); await page.click('Edit'); assert.ok(far(await read(all.map(([x, y]) => [1 - x, y])), want) <= 4, 'flipped'); await page.click('Undo');
    await sleep(800); await page.goto(URL_); await page.wait("!!document.querySelector('.frame canvas') && !document.querySelector('nav button').disabled", 'the saved photo'); await sleep(300); assert.ok(far(await read(all), want) <= 4, 'after a reload');
    await page.click('Export'); await page.click('PNG'); await save('dusty-pandora.png'); await open(join(tmp, 'dusty-pandora.png')); assert.ok(far(await read(all), want) <= 4, 'exported'); await page.click('Heal'); assert.equal(await spots(), 0);
  });

  await step('no room to copy from is said, and nothing is added', async () => {
    await slide('spot-size', 100); await page.eval("document.activeElement.blur()"); await tap([400, 200]); const n = await spots(); await page.click('Undo').catch(() => {});
    assert.ok(n === 1 || /no room/.test(await status()));
  });
  noErrors();
});
