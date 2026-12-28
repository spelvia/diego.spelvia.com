// IDE mode: code and sliders for the same photo, suggestions, mistakes, files,
// undo, reload, copying to other photos. See kit.mjs.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from './harness.mjs';
import { buildExif, embedExif, readMetadata } from '../../src/lib/metadata.js';
import { file as whole } from '../pandora.js';
import { SOME_FILES, run } from './kit.mjs';

await run(async ({ page, soon, reopen, tmp, step, shot, status, open, press, has, seed, value, mean, photo, noErrors }) => {
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const focus = () => page.eval("(() => { const t = document.querySelector('.editor textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); })()");
  const insert = (t) => page.send('Input.insertText', { text: t });
  const type = async (t) => { await page.eval("document.querySelector('.editor textarea').select()"); await insert(t); await page.settle(); };
  const KEYS = { Enter: 13, Tab: 9, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37 };
  const key = async (k, modifiers = 0) => { for (const t of ['rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type: t, key: k, code: k, windowsVirtualKeyCode: KEYS[k] ?? k.toUpperCase().charCodeAt(0), modifiers }); await page.settle(); };
  const problems = () => page.eval("document.getElementById('code-problems').textContent.trim()");
  const options = () => page.eval("[...document.querySelectorAll('#code-suggestions li span')].map((e) => e.textContent)");
  const near = (a, b, by = 2) => a.every((v, i) => Math.abs(v - b[i]) <= by);
  const H = whole();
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
    assert.match(await text(), /^apiVersion: pandora\/v1\nkind: Preset\nmetadata:\n {2}name: my-look\n/);
    await type(whole(`look:\n  brightness: 60\n`));
    await soon(async () => assert.ok((await mean())[0] > plain[0] + 15));
    assert.match(await problems(), /No problems/);
    await shot('ide');
    await page.click('Manual');
    assert.equal(await value('brightness'), 60);
  });

  await step('a slider changes one line; comments and formulas stay; undo brings the formula back', async () => {
    await page.click('IDE');
    const mine = whole(`values:\n  mood: { default: 40, min: 0, max: 80, label: Mood }\nlook:\n  contrast: = values.mood / 2   # half\n  brightness: 10\n`);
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
    await type(whole(`look:\n  brightness: 50\n`));
    await soon(async () => assert.ok((await mean())[0] > plain[0] + 12));
    const good = await mean();
    await type(whole(`look:\n  brightnes: 50\n`));
    assert.match(await problems(), /7:5.*Did you mean "brightness"/);
    assert.ok(near(await mean(), good));
    assert.equal(await page.eval("document.querySelector('.gutter .bad')?.textContent"), '7');
    await shot('ide-mistake');
    await page.click('Manual');
    await page.eval("(() => { const s = document.getElementById('fade'); s.value = 20; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); })()");
    await page.click('IDE');
    assert.match(await text(), /brightnes: 50/, 'your text is not thrown away');
    assert.match(await problems(), /sliders or masks changed/);
    await page.click('Write new code from the sliders');
    assert.equal(await text(), whole('look:\n  brightness: 50\n  fade: 20\n', 'my-look'));
  });

  await step('keyboard: suggestions, Enter, Tab, undo, and no app shortcuts while typing', async () => {
    await type(H);
    await focus();
    await insert('  lo');
    assert.deepEqual(await options(), ['look']);
    await key('Enter');
    assert.equal(await text(), `${H}  look:\n    `);
    await key('Escape');
    await insert('grad');
    await key('Tab');
    assert.equal(await text(), `${H}  look:\n    grading:\n      `);
    await key('Escape');
    await insert('ba');
    await key('Enter'); await insert('= photo.i');
    assert.deepEqual(await options(), ['iso']);
    await key('Escape');
    await insert('so ?? 0');
    assert.match(await problems(), /No problems/);
    await key('Escape'); await key('Enter');
    assert.ok((await text()).endsWith('\n      '), 'the same indentation');
    await key('Tab', 8);
    assert.ok((await text()).endsWith('0\n    '), 'Shift+Tab goes back');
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
    const seen = (t) => page.eval(`(() => { const e = document.querySelector('.editor').getBoundingClientRect(), r = [...document.querySelectorAll('.editor pre > div')].find((d) => d.textContent.includes(${JSON.stringify(t)})).getBoundingClientRect(); return r.top >= e.top - 1 && r.bottom <= e.bottom + 1; })()`);
    await type(`${H}${'\n'.repeat(80)}`); await insert('# end'); await page.settle();
    assert.ok(await seen('# end'));
    await page.eval("document.querySelector('.editor textarea').setSelectionRange(0, 0)"); await insert('# top '); await page.settle();
    assert.ok(await seen('# top') && !await seen('# end'));
  });

  const go = async (p) => { await page.eval(`document.querySelector('[data-path=${JSON.stringify(p)}]').click()`); await page.settle(); };
  const tabs = () => page.eval("[...document.querySelectorAll('.tab .open')].map((b) => b.title)");
  const front = () => page.eval("document.querySelector('.tab.on .open').title");
  const setName = async (v) => { await page.eval(`(() => { const i = document.getElementById('code-name'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await page.settle(); };
  const MAC = await page.eval('/Mac/.test(navigator.platform)'), MOD = MAC ? 4 : 2;

  await step('files open in tabs and leave the photo alone until used', async () => {
    await page.eval('window.confirm = () => true');
    await seed(SOME_FILES);
    await type(whole(`look:\n  brightness: 5\n`));
    const was = await mean();
    await go('night-street.yaml');
    assert.match(await text(), /extends: base\/film\.yaml/);
    assert.match(await problems(), /No problems/);
    assert.deepEqual(await tabs(), ['photo.yaml, on this photo', 'night-street.yaml']);
    assert.ok(near(await mean(), was, 1), 'only looking');
    await page.click('Apply to this photo'); await page.settle();
    assert.equal(await front(), 'night-street.yaml, on this photo');
    assert.deepEqual(await tabs(), ['photo.yaml, on this photo', 'night-street.yaml, on this photo'], 'on top of what was there');
    assert.ok(await has('#value-strength') && await has('#value-mood'), 'sliders of both files');
    await shot('ide-example');
  });

  await step('several files: the last wins, order, whose setting it is, sliders of each, taking off', async () => {
    const applied = async () => (await tabs()).filter((t) => /on this photo/.test(t)).map((t) => t.split(',')[0]);
    const sets = async () => { await page.click('Settings'); return page.eval("[...document.querySelectorAll('.sets button')].map((b) => [...b.children].map((e) => e.textContent).join(' '))"); };
    const both = await mean();
    await go('base/film.yaml'); await page.click('Apply to this photo'); await page.settle();
    assert.deepEqual(await applied(), ['photo.yaml', 'night-street.yaml', 'base/film.yaml']);
    assert.ok((await sets()).includes('contrast -8 base/film.yaml'));
    assert.ok((await sets()).includes('highlights -25 night-street.yaml'));
    assert.ok((await sets()).includes('brightness 5 photo.yaml'));
    assert.ok(await has('#value-strength') && await has('#value-1-strength'), 'each file has its own');
    assert.deepEqual(await page.eval("[...document.querySelectorAll('.values .kicker')].map((e) => e.textContent)"), ['night-street', 'film']);
    await shot('ide-several');
    await page.click('Earlier'); await page.settle();
    assert.deepEqual(await applied(), ['photo.yaml', 'base/film.yaml', 'night-street.yaml']);
    assert.equal(await front(), 'base/film.yaml, on this photo');
    assert.ok((await sets()).includes('contrast 22 night-street.yaml'));
    await page.click('Manual');
    await page.eval("(() => { for (const [id, v] of [['contrast', 9], ['dehaze', 6]]) { const s = document.getElementById(id); s.value = v; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); } })()");
    await page.click('IDE'); await page.settle();
    assert.ok((await sets()).includes('contrast 9 night-street.yaml') && (await sets()).includes('dehaze 6 photo.yaml'));
    await page.click('Undo'); await page.click('Undo'); await page.settle();
    await go('base/film.yaml'); await page.click('Take off'); await page.settle();
    assert.deepEqual(await applied(), ['photo.yaml', 'night-street.yaml']);
    assert.ok(near(await mean(), both, 1));
    await page.click('Undo'); await page.settle(); assert.equal((await applied()).length, 3);
    await page.click('Redo'); await page.settle(); assert.equal((await applied()).length, 2);
    await page.click('Problems');
  });

  await step('a file the photo extends: saving it changes the photo, its undo is its own', async () => {
    await go('base/film.yaml');
    const before = await mean(), film = await text();
    await type(whole(`values:\n  strength: 100\nlook:\n  brightness: -80\n`, 'film'));
    assert.ok(await has('.tab.on .dot'), 'marked as not saved');
    await focus(); await key('z', MOD);
    assert.equal(await text(), film, 'undo in the file');
    await key('z', MOD | 8);
    assert.match(await text(), /brightness: -80/);
    assert.ok(near(await mean(), before, 1), 'not saved yet');
    await key('s', MOD);
    assert.match(await status(), /Saved base\/film\.yaml.*it follows/);
    await soon(async () => assert.ok((await mean())[0] < before[0] - 10));
    await type(film); await key('s', MOD);
    await soon(async () => assert.ok(near(await mean(), before)));
  });

  await step('save as, a missing parent, a new file, close with unsaved text', async () => {
    await go('night-street.yaml');
    await page.click('Save as'); await page.settle();
    await setName('looks/mine');
    await page.click('Save file'); await page.settle();
    assert.match(await status(), /Saved looks\/mine\.yaml/);
    assert.equal(await front(), 'looks/mine.yaml, on this photo');
    // Its base is now beside the folder, not in it.
    assert.match(await problems(), /Cannot find "looks\/base\/film\.yaml"/);
    await type((await text()).replace('extends: base', 'extends: ../base'));
    assert.match(await problems(), /No problems/);
    await page.click('Save');
    await page.click('New'); await page.settle();
    await setName('evening');
    await page.click('Create'); await page.settle();
    assert.equal(await front(), 'evening.yaml');
    assert.match(await text(), /name: evening\nspec:\n {2}look:/);
    await type(whole(`look:\n  brightnes: 5\n`));
    assert.match(await problems(), /7:5.*Did you mean/);
    await shot('ide-tabs');
    await sleep(700); await reopen();
    await page.wait("document.querySelector('.editor textarea')", 'IDE mode again');
    assert.ok((await tabs()).includes('evening.yaml'), 'tabs are still open');
    await go('evening.yaml');
    assert.match(await text(), /brightnes: 5/, 'unsaved text is still there');
    await page.eval('window.confirm = () => false'); await page.click('Close evening.yaml'); await page.settle();
    assert.equal(await front(), 'evening.yaml');
    await page.eval('window.confirm = () => true'); await page.click('Close evening.yaml'); await page.settle();
    assert.ok(!(await tabs()).includes('evening.yaml'));
    await go('evening.yaml');
    assert.match(await text(), /contrast: 0/, 'the saved text');
  });

  await step('go to file, search, side bar and the width of the photo', async () => {
    await focus(); await key('p', MOD);
    assert.ok(await has('dialog[open]'));
    await insert('two-t'); await shot('ide-palette'); await key('Enter');
    assert.equal(await front(), 'two-tone.yaml');
    assert.ok(!await has('dialog[open]'));
    await key('f', MOD | 8);
    await insert('green and pink'); await page.settle();
    await shot('ide-search');
    await page.eval("document.querySelector('.hit').click()"); await page.settle();
    assert.match(await page.eval("document.querySelector('.marks').textContent"), /Ln [1-9]\d*, Col/);
    await key('b', MOD); assert.ok(!await has('.side'));
    await key('b', MOD); assert.ok(await has('.side'));
    const w = () => page.eval("document.querySelector('.stage').clientWidth"), was = await w();
    assert.ok(await page.eval("(() => { const d = document.querySelector('.divider').getBoundingClientRect(), s = document.querySelector('.stage').getBoundingClientRect(); return Math.abs(d.x + 4 - s.x) < 2; })()"), 'the divider is on the line');
    await page.eval("document.querySelector('.divider').focus()"); await key('ArrowLeft');
    assert.ok(await w() > was);
  });

  await step('the menu bar: mouse, keyboard, and the same commands in the palette', async () => {
    const top = (n) => page.eval(`[...document.querySelectorAll('.menus .top')].find((b) => b.textContent === '${n}').click()`);
    const labels = () => page.eval("[...document.querySelectorAll('.menus [role=menu] span')].map((e) => e.textContent)");
    await top('File'); await page.settle();
    await shot('menu');
    assert.ok((await labels()).includes('Save as…'));
    await key('ArrowRight'); assert.ok((await labels()).includes('Reset all'));
    await key('ArrowRight'); assert.ok((await labels()).includes('Side bar'));
    await key('Escape'); assert.deepEqual(await labels(), []);
    assert.equal(await page.eval('document.activeElement.textContent'), 'View');
    await key('ArrowDown'); await key('g'); assert.ok(!await has('.gallery'), 'letters do not reach the app');
    await key('Escape');
    await top('View'); await page.settle(); await page.click('Side bar', '.menus').catch(() => page.eval("[...document.querySelectorAll('.menus [role=menu] button')].find((b) => b.textContent.includes('Side bar')).click()"));
    await page.settle(); assert.ok(!await has('.side'));
    await key('b', MOD);
    await page.click('Manual'); await page.settle();
    await key('p', MOD); await insert('ide'); await key('Enter'); await page.settle();
    assert.ok(await has('.editor'), 'the palette works in Manual too');
  });

  await step('delete your files', async () => {
    for (const p of ['evening.yaml', 'looks/mine.yaml', ...Object.keys(SOME_FILES)]) { await go(p); await page.click('Delete'); await page.settle(); }
    assert.equal(await page.eval("Object.keys(JSON.parse(localStorage.getItem('pandora.files'))).length"), 0);
    await page.eval("document.querySelector('.tab .open').click()"); await page.settle();
    while (await page.eval("[...document.querySelectorAll('.tab .open')].filter((b) => /on this photo/.test(b.title)).length") > 1) { await page.eval("[...document.querySelectorAll('.tab .open')].findLast((b) => /on this photo/.test(b.title)).click()"); await page.settle(); await page.click('Take off'); await page.settle(); }
  });

  await step('after a reload the code, its values and the mode are still there', async () => {
    const mine = whole(`values:\n  mood: 40\nlook:\n  contrast: = values.mood\n  brightness: = if(photo.iso > 3200, -60, 60) # by ISO\n`);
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
    const stored = () => page.eval(`new Promise((ok, no) => { const o = indexedDB.open('pandora'); o.onerror = no; o.onsuccess = () => { const q = o.result.transaction('photos').objectStore('photos').getAll(); q.onsuccess = () => { o.result.close(); ok(q.result.map((p) => (p.edits?.code?.files ?? []).map((f) => f.text).join()).join()); }; }; })`);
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
    writeFileSync(path, whole('look:\n  brightness: = constructor.constructor("alert(1)")()\n').replace('name: test', 'name: test\n  description: <img src=x onerror=alert(1)>'));
    await page.files('input[accept=".yaml,.yml"]', [path]);
    await soon(async () => assert.match(await problems(), /Unknown name "constructor"/));
    assert.equal(await page.eval("document.querySelectorAll('.editor img').length"), 0);
  });

  await step('a preset replaces the code; the phone has a Code tab', async () => {
    await page.click('Manual');
    await press('l'); await page.settle();
    await page.click('Matte'); await page.click('IDE');
    assert.match(await text(), /name: matte\nspec:\n {2}look:/);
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
