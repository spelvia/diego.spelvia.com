// IDE mode when things are awkward: phones, narrow windows, full storage, damaged
// data, two browser tabs, other photos, and names for screen readers. See kit.mjs.
import assert from 'node:assert/strict';
import { copyFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { file as whole } from '../aureliano.js';
import { SOME_FILES, sleep, test } from './kit.mjs';

test('workbench', async ({ app }) => {
  const { page, soon, reopen, tmp, URL_, step, shot, status, open, press, has, seed, mean, photo, drag, noErrors } = app;
  const text = () => page.eval("document.querySelector('.editor textarea').value");
  const type = async (t) => { await page.eval("(() => { const f = document.querySelector('.editor textarea'); f.focus(); f.select(); })()"); await page.send('Input.insertText', { text: t }); await page.settle(); };
  const CODES = { Enter: 13, Escape: 27, F1: 112 };
  const key = async (k, modifiers = 0) => { for (const t of ['rawKeyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type: t, key: k, code: k, windowsVirtualKeyCode: CODES[k] ?? k.toUpperCase().charCodeAt(0), modifiers }); await page.settle(); };
  const go = async (p) => { await page.eval(`document.querySelector('[data-path=${JSON.stringify(p)}]').click()`); await page.settle(); };
  const front = () => page.eval("document.querySelector('.tab.on .open').title");
  const tabs = () => page.eval("[...document.querySelectorAll('.tab .open')].map((b) => b.textContent.replace('!', ''))");
  const problems = () => page.eval("document.getElementById('code-problems').textContent.trim()");
  const stored = (k) => page.eval(`JSON.parse(localStorage.getItem(${JSON.stringify(k)}))`);
  const near = (a, b, by = 2) => a.every((v, i) => Math.abs(v - b[i]) <= by);
  const MOD = await page.eval('/Mac/.test(navigator.platform)') ? 4 : 2;
  const size = async (width, mobile = false) => { await page.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile }); await sleep(300); await page.settle(); };
  const pic = async (name) => { await page.eval(`document.querySelector('.pic[aria-label="${name}"]').click()`); await page.wait(`document.querySelector('footer .mono').textContent.includes('${name.split('.')[0]}') && !document.querySelector('nav button').disabled`, name); await page.settle(); };

  const one = join(tmp, 'one.jpg'), two = join(tmp, 'two.jpg');
  copyFileSync(photo, one); copyFileSync(photo, two);
  await open(one);
  await page.click('IDE');
  await seed(SOME_FILES);

  await step('another photo while a file is open: the tab and its text stay, each photo keeps its own code', async () => {
    await type(whole(`look:\n  brightness: 40\n`));
    await go('two-tone.yaml');
    await type(whole(``, 'draft'));
    await open(two);
    assert.equal(await front(), 'two-tone.yaml');
    assert.equal(await text(), whole(``, 'draft'));
    await type(whole(``, 'draft-two')); await sleep(700);
    await go('photo.yaml');
    assert.doesNotMatch(await text(), /brightness/, 'the second photo has no edits');
    await pic('one.jpg');
    assert.match(await text(), /brightness: 40/);
    await go('two-tone.yaml');
    assert.equal(await text(), whole(``, 'draft-two'));
  });

  await step('unsaved text survives Manual, all photos and back', async () => {
    await page.click('Manual'); await page.click('IDE'); await page.settle();
    await go('two-tone.yaml'); assert.match(await text(), /draft-two/);
    await page.eval('document.activeElement.blur()'); await press('g'); await page.settle(); assert.ok(await has('.gallery'));
    await press('g'); await page.settle();
    await go('two-tone.yaml'); assert.match(await text(), /draft-two/);
  });

  await step('a mistake in a file the photo extends: click it to go there', async () => {
    await go('photo.yaml'); await type(whole(`extends: base/film.yaml\nlook:\n  contrast: 5\n`));
    const good = await mean();
    await go('base/film.yaml'); await type(whole(`look:\n  brightnes: 90\n`)); await key('s', MOD);
    await go('photo.yaml');
    assert.match(await problems(), /base\/film\.yaml 7:5.*brightness/);
    assert.ok(near(await mean(), good), 'the photo keeps its look');
    await page.eval("document.querySelector('#code-problems button').click()"); await page.settle();
    assert.equal(await front(), 'base/film.yaml');
    assert.match(await page.eval("document.querySelector('.marks').textContent"), /1 problem.*Ln 7, Col 5/);
    await type(SOME_FILES['base/film.yaml']); await key('s', MOD);
    await go('photo.yaml'); assert.match(await problems(), /No problems/);
  });

  await step('two files with one name, a middle click, and saying no', async () => {
    for (const name of ['a/look.yaml', 'b/look.yaml']) {
      await page.click('New'); await page.settle();
      await page.eval(`(() => { const i = document.getElementById('code-name'); i.value = '${name}'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await page.settle();
      await page.click('Create'); await page.settle();
    }
    assert.deepEqual((await tabs()).slice(-2), ['a/look.yaml', 'b/look.yaml'], 'told apart by their folder');
    await page.eval("document.querySelector('.tab.on .open').dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true }))"); await page.settle();
    assert.equal((await tabs()).at(-1), 'look.yaml');
    await page.click('New'); await page.settle();
    await page.eval("(() => { const i = document.getElementById('code-name'); i.value = 'a/look'; i.dispatchEvent(new Event('input', { bubbles: true })); })()"); await page.settle();
    await page.click('Create'); assert.match(await status(), /already a file/); await page.click('Cancel');
    await page.eval('window.confirm = () => false'); await go('a/look.yaml'); await page.click('Delete'); await page.settle();
    assert.ok(Object.hasOwn(await stored('pandora.files'), 'a/look.yaml'));
  });

  await step('files changed in another browser tab show up here', async () => {
    await page.eval(`(() => { const f = JSON.parse(localStorage.getItem('pandora.files')); f['elsewhere.yaml'] = 'pandora: 1\\n'; localStorage.setItem('pandora.files', JSON.stringify(f)); dispatchEvent(new StorageEvent('storage', { key: 'pandora.files' })); })()`);
    assert.ok(await has('[data-path="elsewhere.yaml"]'));
  });

  await step('shortcuts: F1, nothing found, Save from anywhere, none behind a dialog', async () => {
    await page.eval('document.activeElement.blur()');
    await key('F1'); assert.ok(await has('dialog[open]'));
    await page.send('Input.insertText', { text: 'zzzz' }); await page.settle();
    assert.match(await page.eval("document.querySelector('dialog').textContent"), /Nothing with that name/);
    await key('Enter'); assert.ok(await has('dialog[open]'), 'Enter does nothing then');
    await key('b', MOD); assert.ok(await has('.side'), 'the side bar stays');
    await key('Escape'); assert.ok(!await has('dialog[open]'));
    await go('a/look.yaml'); await type(whole(``, 'anywhere'));
    await page.eval('document.activeElement.blur()'); await key('s', MOD);
    assert.match((await stored('pandora.files'))['a/look.yaml'], /anywhere/);
    assert.ok(await has('.editor'), 'not the export settings');
  });

  await step('drag the divider with the mouse; it has limits', async () => {
    const x = () => page.eval("(() => { const r = document.querySelector('.divider').getBoundingClientRect(); return r.x + r.width / 2; })()"), width = () => page.eval("document.querySelector('.stage').clientWidth");
    const w = await width(), at = await x();
    await drag(at, 300, at - 100, 300); await page.settle(); assert.ok(Math.abs(await width() - w - 100) < 6);
    await drag(await x(), 300, 5, 300); await page.settle();
    assert.ok(await page.eval("document.querySelector('.code').clientWidth > 200"), 'the code keeps some room');
    await page.eval("document.querySelector('.divider').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))"); await page.settle();
    assert.ok(Math.abs(await width() - w) < 3);
  });

  // ---- each of these was a bug once -----------------------------------------------
  const nameIt = async (v) => { await page.settle(); await page.eval(`(() => { const i = document.getElementById('code-name'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); })()`); await key('Enter'); };
  const inCode = () => page.eval("document.activeElement === document.querySelector('.editor textarea')");
  const undo = () => key('z', MOD);
  const yes = (v) => page.eval(`window.__asked = []; window.confirm = (m) => { window.__asked.push(m); return ${v}; }`), asked = () => page.eval('window.__asked.length');

  await step('use, undo, use again: one tab each, and unsaved text is not lost', async () => {
    await yes(true);
    await go('clean-raw.yaml'); await page.click('Apply to this photo'); await page.settle();
    for (let i = 0; i < 2; i++) {
      await go('two-tone.yaml'); await type(whole(`look:\n  brightness: 30\n`, 'mine'));
      await page.click('Apply to this photo'); await page.settle();
      assert.equal(await front(), 'two-tone.yaml, on this photo');
      assert.ok(await inCode());
      await undo();
      assert.equal(await front(), 'clean-raw.yaml, on this photo');
      assert.ok(await inCode(), 'the keyboard is still in the code');
      const t = await tabs(); assert.equal(new Set(t).size, t.length, `${t}`);
      await go('two-tone.yaml'); assert.match(await text(), /name: mine/);
    }
    await undo(); await key('s', MOD);
  });

  await step('undo is about the file in front, also from the title bar', async () => {
    await go('clean-raw.yaml'); const own = await text();
    await go('a/look.yaml'); const was = await text();
    await type(whole(``, 'changed')); await page.click('Save'); await page.settle();
    assert.ok(await inCode(), 'Save gives the keyboard back');
    await page.eval('document.activeElement.blur()'); await undo();
    assert.equal(await text(), was);
    await page.click('Redo'); await page.settle(); assert.match(await text(), /changed/);
    await page.click('Undo'); await page.settle(); assert.equal(await text(), was);
    await go('clean-raw.yaml'); assert.equal(await text(), own, 'the photo was left alone');
    await go('a/look.yaml'); await page.click('Manual'); await page.click('IDE'); await page.settle();
    assert.equal(await front(), 'a/look.yaml', 'the same file is in front');
    await page.click('Redo'); await page.settle(); assert.match(await text(), /changed/, 'and its steps are still there');
  });

  await step('after Save as and closing a tab, letters are only letters', async () => {
    await go('a/look.yaml'); await key('s', MOD | 8); await nameIt('c/new');
    assert.equal(await front(), 'c/new.yaml'); assert.ok(await inCode());
    await page.click('Close c/new.yaml'); await page.settle(); assert.ok(await inCode());
    await key('s', MOD | 8); await page.settle(); await key('Escape'); assert.ok(await inCode());
  });

  await step('closing a tab, then another photo: its own code is in front', async () => {
    await go('photo.yaml').catch(() => go('clean-raw.yaml'));
    await go('elsewhere.yaml'); await page.click('Close elsewhere.yaml'); await page.settle();
    while (!/on this photo/.test(await front())) { await page.eval("document.querySelector('.tab.on .close').click()"); await page.settle(); }
    await pic('two.jpg'); assert.match(await front(), /on this photo/);
    await pic('one.jpg'); assert.match(await front(), /on this photo/);
  });

  await step('arrow keys go through photos without landing in the code', async () => {
    await pic('two.jpg'); await go('two-tone.yaml'); await page.click('Apply to this photo'); await page.settle();
    await pic('one.jpg'); const names = [await front()];
    await page.eval('document.activeElement.blur()');
    const side = await page.eval("(() => { const l = [...document.querySelectorAll('.strip .pic')].map((e) => e.getAttribute('aria-label')); return l.indexOf('two.jpg') > l.indexOf('one.jpg') ? 'ArrowRight' : 'ArrowLeft'; })()");
    await press(side); await page.wait("document.querySelector('footer .mono').textContent.includes('two') && !document.querySelector('nav button').disabled", 'the other photo'); await page.settle();
    names.push(await front()); assert.notEqual(names[0], names[1], 'two different files');
    assert.ok(!await inCode()); const code = await text();
    await key('p'); assert.equal(await text(), code);
    await press('u'); await pic('one.jpg');
  });

  await step('no typing into a photo that is on its way out', async () => {
    const three = join(tmp, 'three.jpg'); copyFileSync(photo, three);
    await page.eval("window.__seen = false; new MutationObserver(() => { if (document.querySelector('.editor textarea')?.readOnly) window.__seen = true; }).observe(document.querySelector('.panel'), { subtree: true, attributes: true, childList: true })");
    await open(three);
    assert.ok(await page.eval('window.__seen'), 'read-only while the new photo opened');
    assert.ok(!await page.eval("document.querySelector('.editor textarea').readOnly"));
    await pic('one.jpg');
  });

  await step('two browser tabs: neither throws away what the other stored', async () => {
    // The other window writes, and its news has not arrived here yet.
    await page.eval(`(() => { const t = JSON.parse(localStorage.getItem('pandora.tabs')); t.drafts['theirs.yaml'] = 'pandora: 1'; localStorage.setItem('pandora.tabs', JSON.stringify(t)); const f = JSON.parse(localStorage.getItem('pandora.files')); f['theirs2.yaml'] = 'pandora: 1'; localStorage.setItem('pandora.files', JSON.stringify(f)); })()`);
    await go('b/look.yaml'); await type(whole(``, 'b'));
    assert.ok(Object.hasOwn((await stored('pandora.tabs')).drafts, 'theirs.yaml'));
    await key('s', MOD); assert.ok(Object.hasOwn(await stored('pandora.files'), 'theirs2.yaml'));
    assert.ok(await has('[data-path="theirs2.yaml"]'));
    await page.click('Manual');
    await page.eval(`(() => { const f = JSON.parse(localStorage.getItem('pandora.files')); f['late.yaml'] = 'pandora: 1'; localStorage.setItem('pandora.files', JSON.stringify(f)); dispatchEvent(new StorageEvent('storage', { key: 'pandora.files' })); })()`);
    await page.click('IDE'); await page.settle(); assert.ok(await has('[data-path="late.yaml"]'), 'heard in Manual too');
  });

  await step('a newer file is not replaced by the older copy of a photo without asking', async () => {
    await pic('one.jpg');
    await go('late.yaml'); await page.click('Apply to this photo'); await page.settle();
    await type(whole(``, 'first')); await yes(false); await key('s', MOD);
    assert.equal(await asked(), 0, 'its own file: no question');
    await undo(); assert.doesNotMatch(await text(), /first/, 'saving is not an undo step');
    await key('s', MOD); assert.equal(await asked(), 0, 'nor after undo');
    await pic('two.jpg');
    await go('late.yaml'); await type(whole(``, 'newer')); await key('s', MOD);
    await pic('one.jpg'); assert.equal(await front(), 'late.yaml, on this photo');
    await key('s', MOD);
    assert.equal(await asked(), 1); assert.match((await stored('pandora.files'))['late.yaml'], /newer/);
    await yes(true); await key('s', MOD); assert.doesNotMatch((await stored('pandora.files'))['late.yaml'], /newer/);
  });

  await step('saving over an unsaved draft clears it; a new parent changes the photo', async () => {
    await yes(true);
    await go('two-tone.yaml'); await type(whole(``, 'old-draft'));
    await go('late.yaml'); await type(whole('extends: base/new.yaml\n', 'late')); assert.match(await problems(), /Cannot find/);
    const before = await mean();
    await go('a/look.yaml'); await type(whole(`look:\n  brightness: -80\n`));
    await key('s', MOD | 8); await nameIt('base/new');
    await soon(async () => assert.ok((await mean())[0] < before[0] - 10));
    await go('late.yaml'); await key('s', MOD | 8); await nameIt('two-tone');
    assert.equal(await front(), 'two-tone.yaml, on this photo');
    assert.ok(!Object.hasOwn((await stored('pandora.tabs')).drafts, 'two-tone.yaml'));
  });

  await step('a very long name is still there after a reload', async () => {
    await key('s', MOD | 8); await nameIt('n'.repeat(98));
    const long = Object.keys(await stored('pandora.files')).find((k) => k.startsWith('nnn'));
    assert.equal(long.length, 100);
    await sleep(700); await reopen(); await page.wait("document.querySelector('.editor textarea')", 'IDE mode');
    assert.ok(await has(`[data-path="${long}"]`));
    await yes(true);
  });

  await step('menus by touch: tapping the next one opens it', async () => {
    const tap = (n) => page.eval(`(() => { const b = [...document.querySelectorAll('.menus .top')].find((b) => b.textContent === '${n}'); b.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'touch' })); b.click(); })()`);
    await tap('File'); await tap('Edit'); await page.settle();
    assert.equal(await page.eval("document.querySelector('.menus [role=menu]')?.getAttribute('aria-label')"), 'Edit');
    await key('Escape');
  });

  await step('narrow windows: nothing sticks out or overlaps in the title bar', async () => {
    for (const w of [1100, 1000, 900, 821]) {
      await size(w);
      const bad = await page.eval(`(() => { const all = [...document.querySelectorAll('.wordmark, .menus .top, .command, nav > *')].map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width), out = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push('page is wider');
        for (const [e, r] of all) if (r.right > innerWidth + 1) out.push('outside: ' + e.textContent);
        all.forEach(([a, r], i) => all.slice(i + 1).forEach(([b, q]) => { if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1) out.push(a.textContent.trim() + ' over ' + b.textContent.trim()); })); return out; })()`);
      if (bad.length) await shot(`narrow-${w}`);
      assert.deepEqual(bad, [], `at ${w} px`);
    }
    await page.send('Emulation.clearDeviceMetricsOverride'); await page.settle();
  });

  const unnamed = () => page.eval(`(() => { const out = []; for (const e of document.querySelectorAll('button, input, select, textarea, a, [role=separator]')) { if (e.closest('[aria-hidden=true]')) continue; if (!(e.getAttribute('aria-label') || e.placeholder || e.textContent.trim() || [...(e.labels ?? [])].some((l) => l.textContent.trim()))) out.push(e.outerHTML.slice(0, 120)); }
    const ids = [...document.querySelectorAll('[id]')].map((e) => e.id); out.push(...ids.filter((v, i) => ids.indexOf(v) !== i).map((v) => 'duplicate id ' + v)); return out; })()`);
  await step('every control has a name, and ids are unique', async () => {
    assert.deepEqual(await unnamed(), []);
    await page.click('Search in files'); await page.settle(); assert.deepEqual(await unnamed(), []);
    await page.click('Files'); await page.click('Save as'); await page.settle(); assert.deepEqual(await unnamed(), []);
    await page.click('Cancel');
  });

  await step('a phone: open a file, change it, save it, use it', async () => {
    await size(390, true);
    assert.ok(!await has('.side'), 'the files are out of the way');
    assert.ok(!await has('.menus'));
    await page.click('Files'); await page.settle(); await go('a/look.yaml');
    assert.ok(!await has('.side'), 'and again after choosing one');
    await type(whole(`values:\n  mood: 40\nlook:\n  brightness: = values.mood\n`));
    await page.click('Save'); await page.click('Apply to this photo'); await page.settle();
    assert.equal(await front(), 'a/look.yaml, on this photo');
    assert.ok(await has('#value-mood'));
    assert.ok(await page.eval('document.documentElement.scrollWidth <= innerWidth'), 'nothing sticks out');
    assert.deepEqual(await unnamed(), []);
    await shot('workbench-phone');
    await page.send('Emulation.clearDeviceMetricsOverride'); await page.settle();
  });

  await step('no room to keep unsaved text: the app says so, and the text stays', async () => {
    await page.eval("window.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('full'); }");
    await go('two-tone.yaml'); await type(whole(``, 'full'));
    assert.match(await status(), /would not keep unsaved text/);
    await key('s', MOD); assert.match(await status(), /would not save the file/);
    assert.equal(await text(), whole(``, 'full'));
    assert.ok(await has('.tab.on .dot'), 'still marked as not saved');
    assert.ok(await page.eval("(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()"), 'asks before closing');
    await page.eval('Storage.prototype.setItem = window.__set'); await page.click('Dismiss');
    await key('s', MOD); assert.match((await stored('pandora.files'))['two-tone.yaml'], /full/);
  });

  await step('damaged and hostile saved tabs do not break the page', async () => {
    for (const bad of ['{', '[]', '{"open":7,"drafts":"x"}', JSON.stringify({ open: ['gone.yaml', '../../x.yaml', '__proto__.yaml', '<img src=x>.yaml'], drafts: { '__proto__.yaml': 'pandora: 1', '/etc/passwd': 'x', 'constructor.yaml': 'pandora: 1\nname: <img src=x onerror=alert(1)>' } })]) {
      await sleep(700); await reopen();
      await page.wait("document.querySelector('.editor textarea')", 'IDE mode');
      await page.eval(`localStorage.setItem('pandora.tabs', ${JSON.stringify(bad)})`);
      await page.goto(URL_);
      await page.wait("document.querySelector('.editor textarea')", 'IDE mode');
    }
    assert.ok(await has('[data-path="constructor.yaml"]') && await has('[data-path="__proto__.yaml"]'));
    assert.ok(!await has('[data-path*="passwd"]') && !await has('[data-path^=".."]'));
    await go('constructor.yaml'); assert.match(await text(), /onerror/);
    assert.equal(await page.eval("document.querySelectorAll('.panel img').length"), 0);
    assert.equal(await page.eval("({}).open === undefined && Object.prototype.toString.call({})"), '[object Object]');
  });
  noErrors();
});

// A file from a stranger can name its values as it likes.
test('values named like what every object has', async ({ app }) => {
  const { page, step, open, has, value, slide, photo, reopen, noErrors } = app;
  const NAMES = ['constructor', 'toString', 'valueOf', 'hasOwnProperty'];
  await open(photo); await page.click('IDE'); await page.settle();
  await step('each gets its slider, with the value the file gives', async () => {
    await page.eval("(() => { const f = document.querySelector('.editor textarea'); f.focus(); f.select(); })()");
    await page.send('Input.insertText', { text: whole(`values:\n${NAMES.map((n, i) => `  ${n}: ${i + 1}\n`).join('')}look:\n  contrast: = values.constructor\n`) });
    await page.settle();
    for (const [i, n] of NAMES.entries()) { assert.ok(await has(`#value-${n}`), n); assert.equal(await value(`value-${n}`), i + 1); }
    noErrors();
  });
  await step('moving one works, also after a reload', async () => {
    await slide('value-constructor', 30); await page.settle(); assert.equal(await value('value-constructor'), 30);
    await reopen(); await page.wait("document.querySelector('#value-constructor')", 'the values');
    assert.equal(await value('value-constructor'), 30); assert.equal(await value('value-toString'), 2);
    noErrors();
  });
});
