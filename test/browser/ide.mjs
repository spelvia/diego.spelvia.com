// IDE mode: code and sliders for the same photo, suggestions, mistakes, files,
// undo, reload, copying to other photos. See kit.mjs.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from './harness.mjs';
import { buildExif, embedExif, readMetadata } from '../../src/lib/metadata.js';
import { run } from './kit.mjs';

await run(async ({ page, soon, reopen, tmp, step, shot, status, open, press, has, value, mean, photo, noErrors }) => {
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const focus = () => page.eval("(() => { const t = document.querySelector('.editor textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()");
  const insert = (t) => page.send('Input.insertText', { text: t });
  const type = async (t) => { await page.eval("document.querySelector('.editor textarea').select()"); await insert(t); await page.settle(); };
  const KEYS = { Enter: 13, Tab: 9, Escape: 27, ArrowDown: 40, ArrowUp: 38 };
  const key = async (k, modifiers = 0) => { for (const t of ['rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type: t, key: k, code: k, windowsVirtualKeyCode: KEYS[k] ?? k.toUpperCase().charCodeAt(0), modifiers }); await page.settle(); };
  const problems = () => page.eval("document.getElementById('code-problems').textContent.trim()");
  const options = () => page.eval("[...document.querySelectorAll('#code-suggestions li span')].map((e) => e.textContent)");
  const near = (a, b, by = 2) => a.every((v, i) => Math.abs(v - b[i]) <= by);
  const H = 'pandora: 1\n';
  // The same picture as two cameras would have saved it.
  const bytes = new Uint8Array(readFileSync(photo)), meta = readMetadata(bytes, 'jpeg');
  const withIso = (name, iso) => {
    const m = { ...meta, exif: new Map([[0x8827, { type: 3, count: 1, data: new Uint8Array([iso & 255, iso >> 8]) }]]) }, path = join(tmp, name);
    writeFileSync(path, embedExif(bytes, 'jpg', buildExif(m, { location: false, w: 1200, h: 800 }), 1200, 800));
    return path;
  };
  const dark = withIso('dark.jpg', 6400), bright = withIso('bright.jpg', 100);

  await open(bright);
  const plain = await mean();
  await step('switch to IDE; typing changes the photo and the sliders', async () => {
    await page.click('IDE');
    assert.match(await text(), /^pandora: 1\nname: My look/);
    await type(`${H}look:\n  brightness: 60\n`);
    await soon(async () => assert.ok((await mean())[0] > plain[0] + 15));
    assert.match(await problems(), /No problems/);
    await shot('ide');
    await page.click('Manual');
    assert.equal(await value('brightness'), 60);
  });

  await step('a slider changes one line; comments and formulas stay; undo brings the formula back', async () => {
    await page.click('IDE');
    const mine = `${H}values:\n  mood: { default: 40, min: 0, max: 80, label: Mood }\nlook:\n  contrast: = values.mood / 2   # half\n  brightness: 10\n`;
    await type(mine);
    await page.click('Manual');
    assert.equal(await value('contrast'), 20);
    await page.eval("(() => { const s = document.getElementById('brightness'); s.value = 33; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); })()");
    await page.click('IDE');
    assert.equal(await text(), mine.replace('brightness: 10', 'brightness: 33'));
    await page.click('Manual');
    await page.eval("(() => { const s = document.getElementById('contrast'); s.value = -7; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); })()");
    await page.click('IDE');
    assert.match(await text(), /contrast: -7 {3}# half/);
    await page.click('Undo');
    assert.match(await text(), /contrast: = values\.mood \/ 2 {3}# half/);
    await page.eval("(() => { const s = document.getElementById('value-mood'); s.value = 80; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); })()");
    assert.equal(await text(), mine.replace('brightness: 10', 'brightness: 33'), 'a value slider does not touch the text');
    await page.click('Manual');
    assert.equal(await value('contrast'), 40);
    await page.click('IDE');
  });

  await step('mistakes: the place, the photo keeps its look, and sliders win when asked', async () => {
    await type(`${H}look:\n  brightness: 50\n`);
    await soon(async () => assert.ok((await mean())[0] > plain[0] + 12));
    const good = await mean();
    await type(`${H}look:\n  brightnes: 50\n`);
    assert.match(await problems(), /3:3.*Did you mean "brightness"/);
    assert.ok(near(await mean(), good));
    assert.equal(await page.eval("document.querySelector('.gutter .bad')?.textContent"), '3');
    await shot('ide-mistake');
    await page.click('Manual');
    await page.eval("(() => { const s = document.getElementById('fade'); s.value = 20; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); })()");
    await page.click('IDE');
    assert.match(await text(), /brightnes: 50/, 'your text is not thrown away');
    assert.match(await problems(), /sliders changed/);
    await page.click('Write new code from the sliders');
    assert.equal(await text(), `${H}look:\n  brightness: 50\n  fade: 20\n`);
  });

  await step('keyboard: suggestions, Enter, Tab, undo, and no app shortcuts while typing', async () => {
    await type(H);
    await focus();
    await insert('lo');
    assert.deepEqual(await options(), ['look']);
    await key('Enter');
    assert.equal(await text(), `${H}look:\n  `);
    await key('Escape');
    await insert('grad');
    await key('Tab');
    assert.equal(await text(), `${H}look:\n  grading:\n    `);
    await key('Escape');
    await insert('ba');
    await key('Enter'); await insert('= photo.i');
    assert.deepEqual(await options(), ['iso']);
    await key('Escape');
    await insert('so ?? 0');
    assert.match(await problems(), /No problems/);
    await key('Escape'); await key('Enter');
    assert.ok((await text()).endsWith('\n    '), 'the same indentation');
    await key('Tab', 8);
    assert.ok((await text()).endsWith('0\n  '), 'Shift+Tab goes back');
    await insert('contrast: 5');
    await sleep(700);
    await insert('0');
    await sleep(700);
    await key('z', 4);
    assert.match(await text(), /contrast: 5$/);
    await key('z', 12);
    assert.match(await text(), /contrast: 50$/);
    await insert(' # g p x 5 ?');
    for (const k of ['g', 'i', 'x', '?']) await key(k);
    assert.ok(await has('.editor textarea') && !await has('dialog') && !await has('.gallery'), 'letters are only letters');
    await key('Escape'); await key('Tab');
    assert.equal(await page.eval("document.activeElement.tagName !== 'TEXTAREA'"), true, 'Esc, then Tab leaves');
  });

  await step('a long file scrolls with the caret, down and up', async () => {
    const seen = (t) => page.eval(`(() => { const e = document.querySelector('.editor').getBoundingClientRect(), r = [...document.querySelectorAll('.editor pre > div')].find((d) => d.textContent.includes(${JSON.stringify(t)})).getBoundingClientRect(); return r.top >= e.top && r.bottom <= e.bottom; })()`);
    await type(`${H}${'\n'.repeat(80)}`); await insert('# end'); await page.settle();
    assert.ok(await seen('# end'));
    await page.eval("document.querySelector('.editor textarea').setSelectionRange(0, 0)"); await insert('# top '); await page.settle();
    assert.ok(await seen('# top') && !await seen('# end'));
  });

  await step('files: open an example that extends another, save it, open it again, delete it', async () => {
    const pick = (p) => page.eval(`(() => { const s = document.querySelector('[aria-label="Open a file"]'); s.value = ${JSON.stringify(p)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await pick('night-street.yaml'); await page.settle();
    assert.match(await text(), /extends: base\/film\.yaml/);
    assert.match(await problems(), /No problems/);
    assert.ok(await has('#value-strength') && await has('#value-mood'), 'sliders of both files');
    await shot('ide-example');
    await page.eval("(() => { const i = document.getElementById('code-name'); i.value = 'looks/mine'; i.dispatchEvent(new Event('input', { bubbles: true })); })()");
    await page.click('Save');
    assert.match(await status(), /Saved looks\/mine\.yaml/);
    // Its base is now beside the folder, not in it.
    assert.match(await problems(), /Cannot find "looks\/base\/film\.yaml"/);
    await type((await text()).replace('extends: base', 'extends: ../base'));
    assert.match(await problems(), /No problems/);
    await page.click('Save');
    await pick('two-tone.yaml'); await page.settle();
    await page.click('green and pink');
    await pick('looks/mine.yaml'); await page.settle();
    assert.match(await text(), /extends: \.\.\/base/);
    await page.eval('window.confirm = () => true');
    await page.click('Delete');
    assert.equal(await page.eval("Object.keys(JSON.parse(localStorage.getItem('pandora.files'))).length"), 0);
  });

  await step('after a reload the code, its values and the mode are still there', async () => {
    const mine = `${H}values:\n  mood: 40\nlook:\n  contrast: = values.mood\n  brightness: = if(photo.iso > 3200, -60, 60) # by ISO\n`;
    await type(mine);
    await page.eval("(() => { const s = document.getElementById('value-mood'); s.value = 10; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); })()");
    await sleep(700);
    await reopen();
    await page.wait("document.querySelector('.editor textarea')", 'IDE mode again');
    assert.equal(await text(), mine);
    assert.equal(await value('value-mood'), 10);
  });

  await step('leaving at once after typing still keeps the last letters', async () => {
    const was = await text();
    // The pause that normally saves never comes.
    await page.eval("window.__timer = window.setTimeout; window.setTimeout = (f, ms, ...a) => (ms === 600 ? 1e9 : window.__timer(f, ms, ...a))");
    await focus(); await insert('# last');
    await page.eval("Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.visibilityState");
    const stored = () => page.eval(`new Promise((ok, no) => { const o = indexedDB.open('pandora'); o.onerror = no; o.onsuccess = () => { const q = o.result.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => { o.result.close(); ok(q.result.map((p) => p.edits?.code?.text ?? '').join()); }; }; })`);
    await soon(async () => assert.ok((await stored()).includes('# last')));
    await page.eval('window.setTimeout = window.__timer');
    await page.click('Undo');
    assert.equal(await text(), was);
  });

  await step('copied to another photo, the code adapts to that photo', async () => {
    await open(dark);
    await page.eval("document.querySelector('.pic[aria-label=\"bright.jpg\"]').click()");
    await page.wait("document.querySelector('.editor textarea')?.value.includes('by ISO')", 'the bright photo', 8000);
    await page.click('Manual');
    assert.equal(await value('brightness'), 60);
    await press('g'); await press('a', { metaKey: true }); await page.settle();
    await page.eval("[...document.querySelectorAll('.panel button')].find((b) => /^(Apply|Copy)/.test(b.textContent.trim())).click()");
    await soon(async () => assert.match(await status(), /Edits copied to 1 photo/));
    await page.eval("document.querySelector('.gallery .pic[aria-label=\"dark.jpg\"]').click()");
    await page.wait("document.querySelector('footer .mono').textContent.includes('dark') && !document.querySelector('nav button').disabled", 'the dark photo');
    await press('Escape'); await page.settle();
    assert.equal(await value('brightness'), -60);
    assert.equal(await value('contrast'), 10);
    await press('i'); await page.settle();
    assert.match(await text(), /by ISO/);
  });

  await step('a file from outside; a hostile one is only an error', async () => {
    const path = join(tmp, 'outside.yaml');
    writeFileSync(path, `${H}name: <img src=x onerror=alert(1)>\nlook:\n  brightness: = constructor.constructor("alert(1)")()\n`);
    await page.files('input[accept=".yaml,.yml"]', [path]);
    await soon(async () => assert.match(await problems(), /Unknown name "constructor"/));
    assert.equal(await page.eval("document.querySelectorAll('.editor img').length"), 0);
  });

  await step('a preset replaces the code; the phone has a Code tab', async () => {
    await page.click('Manual');
    await press('l'); await page.settle();
    await page.click('Matte'); await page.click('IDE');
    assert.match(await text(), /name: Matte\nlook:/);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await page.settle(); await sleep(300);
    await shot('ide-phone');
    assert.ok(await has('#tab-ide.on'));
    assert.ok(await page.eval("document.documentElement.scrollWidth <= 390"), 'nothing sticks out');
    await page.eval("document.getElementById('tab-edit').click()"); await page.settle();
    assert.ok(!await has('.editor'));
    await page.eval("document.getElementById('tab-ide').click()"); await page.settle();
    assert.ok(await has('.editor'));
  });
  noErrors();
});
