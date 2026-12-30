// Two pictures into one on the canvas: built by hand, with the keyboard, on a phone, and
// the numbers that come out. See kit.mjs.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { file as whole } from '../aureliano.js';
import { sleep, test } from './kit.mjs';

const FILES = {
  'light.yaml': whole('process: 2\nvalues:\n  light: { default: 40, min: -100, label: Light }\nlook:\n  exposure: = values.light\n', 'light'),
  'half.yaml': whole('crop: { to: [50%, 100%] }\n', 'half', 'Geometry'),
  'sky.yaml': whole('process: 2\nlinear: { from: [50%, 0%], to: [50%, 100%] }\nlook: {}\n', 'sky', 'Mask'),
  'pipe.yaml': whole('jobs:\n  bright:\n    use: [light.yaml]\n  dark:\n    use: [{ file: light.yaml, values: { light: -40 } }]\noutputs:\n  a: { from: bright, format: png }\n  b: { from: dark, format: png }\n', 'pipe', 'Pipeline'),
};

test('two pictures in one', async ({ app }) => {
  const { page, soon, step, shot, open, photo, tmp, noErrors } = app;
  await app.seed(FILES);
  await open(photo);
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const box = async (id) => { await page.eval(`document.querySelector('[data-box="${id}"]').click()`); await page.settle(); };
  const ready = (n) => page.wait(`document.querySelectorAll('.board .card canvas').length === ${n}`, `${n} pictures`);
  /** The middle of a box's picture, and a row near its top and bottom. */
  const look = (id) => page.eval(`(() => { const c = document.querySelector('[data-box="${id}"] canvas'), at = (y) => [...c.getContext('2d').getImageData(c.width >> 1, Math.floor(c.height * y), 1, 1).data].slice(0, 3); return { top: at(0.02), mid: at(0.5), low: at(0.98), shape: c.width / c.height }; })()`);
  const pick = (label, value) => page.eval(`(() => { const l = [...document.querySelectorAll('.inspect label')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)})), s = l.querySelector('select'), o = [...s.options].find((e) => e.textContent === ${JSON.stringify(value)}); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const near = (a, b, most = 2) => a.every((v, i) => Math.abs(v - b[i]) <= most);
  const light = (v) => ((v / 255 + 0.055) / 1.055) ** 2.4;

  await step('a blend is made from a box, and shows half of both', async () => {
    await page.click('IDE'); await page.settle();
    await page.eval("document.querySelector('[data-path=\"pipe.yaml\"]').click()");
    await ready(3);
    await box('job-bright');
    await pick('Blend with', 'dark');
    await soon(async () => assert.match(await text(), /blend: \{ from: bright, blend: \{ with: dark, amount: 50 \} \}/));
    await ready(4);
    const [a, b, c] = [await look('job-bright'), await look('job-dark'), await look('job-blend')];
    a.mid.forEach((v, i) => { if (Math.min(v, b.mid[i]) > 12) assert.ok(Math.abs(light(c.mid[i]) - (light(v) + light(b.mid[i])) / 2) < 0.012, `${v} and ${b.mid[i]} gave ${c.mid[i]}`); });
    assert.equal(await page.eval("document.querySelectorAll('.card:has([data-box=\"job-blend\"]) .port').length"), 2);
    await page.click('Export from here');
    await soon(async () => assert.match(await text(), /blend: \{ from: blend \}/));
    await box('job-blend');
    await shot('blend');
  });

  await step('the amount and the mask', async () => {
    const before = await text();
    await page.eval("(() => { const s = document.querySelector('.inspect .amount input'); for (const v of [60, 80, 100]) { s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); } s.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await soon(async () => { assert.match(await text(), /amount: 100/); assert.ok(near((await look('job-blend')).mid, (await look('job-dark')).mid)); });
    await page.click('Undo'); await soon(async () => assert.equal(await text(), before)); // one step
    await pick('Mask', 'sky.yaml');
    await soon(async () => assert.match(await text(), /blend: \{ mask: sky\.yaml, with: dark, amount: 50 \}/));
    await soon(async () => { const a = await look('job-bright'), c = await look('job-blend'); assert.ok(near(c.low, a.low) && !near(c.top, a.top), JSON.stringify([a, c])); });
    await shot('blend-mask');
    await pick('Mask', 'none, everywhere'); await soon(async () => assert.equal(await text(), before));
  });

  await step('the two swap, by list and by line, and never in a circle', async () => {
    const before = await text();
    await pick('Below', 'dark'); await soon(async () => assert.match(await text(), /from: dark, blend: \{ with: bright/));
    const at = (sel) => page.eval(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const port = async (id, n) => at(`.card:has([data-box="${id}"]) .port:nth-of-type(${n})`);
    await app.drag(...await port('job-blend', 1), ...await at('[data-box="job-dark"]')); await page.settle();
    await soon(async () => assert.equal(await text(), before));
    await app.drag(...await port('job-dark', 1), ...await at('[data-box="job-blend"]')); await page.settle();
    assert.equal(await text(), before);
    await app.drag(...await port('job-blend', 1), ...await at('[data-box="photo"]')); await page.settle();
    await soon(async () => assert.match(await text(), /with: null/));
    await page.click('Undo'); await soon(async () => assert.equal(await text(), before));
  });

  await step('the keyboard alone changes what is on top', async () => {
    const before = await text();
    await page.eval("[...document.querySelectorAll('.inspect label')].find((e) => e.textContent.trim().startsWith('Amount')).querySelector('input').focus()");
    const key = async (k, code) => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code }); await page.settle(); };
    await key('ArrowRight', 39);
    await soon(async () => assert.match(await text(), /amount: 51/));
    await page.click('Undo'); await soon(async () => assert.equal(await text(), before));
    const names = await page.eval("[...document.querySelectorAll('.inspect select, .inspect input')].map((e) => e.closest('label')?.textContent.trim().split(' ')[0] ?? '')");
    for (const n of ['Below', 'On', 'Amount', 'Mask', 'Add', 'Blend']) assert.ok(names.includes(n), `${n} in ${names}`);
  });

  await step('files: from the photo, a blend on a blend, and one that is off', async () => {
    const before = await text(), type = async (t) => { await page.eval("document.querySelector('.editor textarea').select()"); await page.send('Input.insertText', { text: t }); await page.settle(); };
    const more = whole('jobs:\n  end: { from: more, blend: { with: skip, amount: 30 } }\n  more: { from: both, blend: { with: null, amount: 40 } }\n  both: { from: bright, blend: { with: dark, amount: 70, mask: sky.yaml } }\n  skip: { from: more, off: true, blend: { with: bright, amount: 100 } }\n  bright: { use: [light.yaml] }\n  dark: { use: [{ file: light.yaml, values: { light: -40 } }] }\noutputs:\n  both: { from: both, format: png }\n  more: { from: more, format: png }\n  end: { from: end, format: png }\n  skip: { from: skip, format: png }\n', 'pipe', 'Pipeline');
    await type(more); await soon(async () => assert.equal(await page.eval("document.querySelector('.pipe .stale')"), null)); await ready(7);
    await box('photo'); await page.click('Export all 4');
    const paths = ['both', 'more', 'end', 'skip'].map((n) => join(tmp, `my-photo-${n}.png`));
    for (const p of paths) await soon(async () => assert.ok(existsSync(p), p));
    await sleep(200);
    // "skip" is off, so all three are one picture.
    for (const p of paths.slice(2)) assert.deepEqual(readFileSync(p), readFileSync(paths[1]));
    assert.notDeepEqual(readFileSync(paths[0]), readFileSync(paths[1]));
    if (process.env.KEEP_FILES) { for (const p of [...paths, photo]) copyFileSync(p, join(process.env.KEEP_FILES, basename(p))); for (const [n, t] of Object.entries({ ...FILES, 'pipe.yaml': more })) writeFileSync(join(process.env.KEEP_FILES, n), t); }
    await type(before);
  });

  await step('two sizes are refused, on the box and in a file', async () => {
    const before = await text(), type = async (t) => { await page.eval("document.querySelector('.editor textarea').select()"); await page.send('Input.insertText', { text: t }); await page.settle(); };
    await type(before.replace('    use: [light.yaml]\n', '    use: [light.yaml, half.yaml]\n'));
    await box('job-blend');
    await soon(async () => assert.match(await page.eval("document.querySelector('.inspect .bad')?.textContent ?? ''"), /same size, but these are/));
    await page.click('Export from here').catch(() => {});
    await box('out-blend'); await page.click('Export this one');
    await soon(async () => assert.match(await page.eval('document.body.textContent'), /could not be made: blend: A blend needs two pictures of the same size/));
    await type(before);
  });

  await step('a job that a blend needs goes, or says why not', async () => {
    const before = await text();
    await box('job-dark'); await page.click('Remove');
    await soon(async () => assert.match(await text(), /with: null/));
    await page.click('Undo'); await soon(async () => assert.equal(await text(), before));
  });
  await sleep(100);
  noErrors();
});

test('two pictures in one on a phone', async ({ app }) => {
  const { page, soon, shot, open, photo, noErrors } = app;
  await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await app.seed(FILES); await open(photo);
  await page.click('Code'); await page.settle(); await page.click('Files'); await page.settle();
  await page.eval("document.querySelector('[data-path=\"pipe.yaml\"]').click()"); await page.settle();
  const card = (n) => page.eval(`[...document.querySelectorAll('.list .card')].find((e) => e.querySelector('b').textContent === ${JSON.stringify(n)}).click()`);
  const select = (label, value) => page.eval(`(() => { const s = [...document.querySelectorAll('.inspect label')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)})).querySelector('select'); s.value = [...s.options].find((e) => e.textContent === ${JSON.stringify(value)}).value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await page.wait("document.querySelectorAll('.list .card canvas').length === 3", 'three pictures');
  await card('bright'); await page.settle(); await select('Blend with', 'dark');
  await page.wait("document.querySelectorAll('.list .card canvas').length === 4", 'the blend');
  await soon(async () => assert.equal(await page.eval("document.querySelector('.inspect .top b').textContent"), 'blend'));
  await select('Mask', 'sky.yaml');
  await soon(async () => assert.match(await page.eval("document.querySelector('.list .card.on .note').textContent"), /50% of dark, sky/));
  // Everything can be touched and nothing sticks out.
  assert.deepEqual(await page.eval("[...document.querySelectorAll('.inspect select, .inspect .pill, .inspect .link, .inspect .amount')].map((e) => e.getBoundingClientRect()).filter((r) => r.height < 43.5 || r.right > innerWidth + 0.5 || r.left < 0).length"), 0);
  assert.ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'));
  await page.eval("document.querySelector('.inspect .amount').scrollIntoView({ block: 'center' })"); await page.settle();
  await shot('blend-phone');
  noErrors();
});
