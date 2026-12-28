// Vim keys in the editor, with real key presses. What each key does is in test/vim.test.js. See kit.mjs.
import assert from 'node:assert/strict';
import { sleep } from './harness.mjs';
import { file as whole } from '../pandora.js';
import { run } from './kit.mjs';

await run(async ({ page, soon, reopen, step, shot, status, open, seed, has, mean, photo, noErrors }) => {
  const T = "document.querySelector('.editor textarea')";
  const text = () => page.eval(`${T}.value`), readOnly = () => page.eval(`${T}.readOnly`), inCode = () => page.eval(`document.activeElement === ${T}`);
  const CODES = { Escape: 27, Enter: 13, Tab: 9, Backspace: 8, ArrowDown: 40, ArrowRight: 39, F1: 112 };
  /** A key as the browser gives it: letters also type, unless the page says no. */
  const key = async (k, modifiers = 0) => {
    const letter = [...k].length === 1, typed = letter && !(modifiers & 6);
    await page.send('Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', key: k, windowsVirtualKeyCode: CODES[k] ?? (/[a-z0-9]/i.test(k) ? k.toUpperCase().charCodeAt(0) : 0), modifiers, ...(typed && { text: k }), ...(k === 'Enter' && { type: 'keyDown', text: '\r' }) });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: CODES[k] ?? 0, modifiers });
  };
  /** Keys as in Vim's own help: "cwabc<Esc>". */
  const keys = async (s) => { for (const k of s.match(/<[A-Za-z]+>|[^]/gu)) await key({ '<Esc>': 'Escape', '<CR>': 'Enter', '<BS>': 'Backspace', '<Tab>': 'Tab' }[k] ?? k); await page.settle(); };
  const mode = () => page.eval("document.querySelector('.marks .vim')?.textContent ?? null");
  const caret = () => page.eval("document.querySelector('.marks').textContent.match(/Ln (\\d+), Col (\\d+)/).slice(1).map(Number)");
  const menu = async (name, item) => { await page.eval(`[...document.querySelectorAll('.menus .top')].find((b) => b.textContent === '${name}').click()`); await page.settle(); await page.eval(`(() => { const b = [...document.querySelectorAll('.menus [role=menu] button')].find((b) => b.textContent.includes('${item}'));  b.focus(); b.click(); })()`); await page.settle(); };
  const go = async (p) => { await page.eval(`document.querySelector('[data-path=${JSON.stringify(p)}]').click()`); await page.settle(); };
  const tabs = () => page.eval("[...document.querySelectorAll('.tab .open')].map((b) => b.title)");
  const MAC = await page.eval('/Mac/.test(navigator.platform)'), MOD = MAC ? 4 : 2;
  const START = whole('look:\n  contrast: 10\n  grain: 20\n');

  await open(photo);
  await page.click('IDE'); await page.settle();
  await step('off at first; plain typing is as it was; on from the menu, and remembered', async () => {
    assert.equal(await mode(), null); assert.equal(await readOnly(), false);
    await page.eval(`${T}.focus(); ${T}.select()`); await page.send('Input.insertText', { text: START }); await page.settle();
    await sleep(700);
    await menu('View', 'Vim keys');
    assert.equal(await mode(), 'normal'); assert.ok(await inCode()); assert.equal(await readOnly(), true);
    await sleep(500); await reopen(); await page.wait(T, 'IDE mode'); await page.settle();
    assert.equal(await mode(), 'normal'); assert.equal(await text(), START);
    await page.eval(`${T}.focus()`);
  });

  await step('commands change the text and the photo; letters are not shortcuts of the app', async () => {
    await keys('gg'); assert.deepEqual(await caret(), [1, 1]);
    await keys('/contrast<CR>'); assert.deepEqual(await caret(), [7, 5]);
    await shot('vim-search');
    const before = await mean();
    await keys('wwcw-90<Esc>');
    assert.match(await text(), /contrast: -90\n/); assert.deepEqual(await caret(), [7, 17]);
    await soon(async () => assert.notDeepEqual(await mean(), before));
    const good = await text();
    for (const k of 'IWJZYGEHMC?') { await key('Escape'); await key(k); await key('Escape'); await key('Escape'); if (await has('.ask')) { await keys('<Esc>'); } }
    assert.ok(await has('.editor') && !await has('dialog') && !await has('.gallery'));
    for (let i = 0; i < 12 && await text() !== good; i++) await keys('u'); // J joins lines, for one
    assert.equal(await text(), good); assert.ok(await inCode());
    await page.eval(`${T}.blur()`); await page.eval(`${T}.focus()`);
  });

  await step('undo: one insert session is one step, however long it takes; so is one command', async () => {
    await keys('gg/grain<CR>'); const was = await text();
    await keys('o'); assert.equal(await mode(), 'insert'); assert.equal(await readOnly(), false);
    await keys('fa'); await sleep(750); await keys('de: 5'); await sleep(750); await keys('0<Esc>');
    assert.equal(await text(), was.replace('grain: 20\n', 'grain: 20\n    fade: 50\n'));
    await sleep(700);
    await keys('dd'); assert.equal(await text(), was);
    await keys('u'); assert.match(await text(), /fade: 50/);
    await keys('u'); assert.equal(await text(), was, 'all that was typed at once');
    await key('r', 2); await page.settle(); assert.match(await text(), /fade: 50/);
    await key('z', MOD); await page.settle(); assert.equal(await text(), was, 'the shortcut of the app too');
    await keys('gg/grain<CR>wwx'); await keys('.'); await page.settle(); assert.match(await text(), /grain: \n/);
    await keys('2u'); assert.equal(await text(), was);
  });

  await step('a file that is not on the photo has the same undo, and text goes from one to the other', async () => {
    await seed({ 'mine.yaml': whole('look:\n  fade: 5\n', 'mine') }); await page.settle();
    await keys('gg/grain<CR>yy');
    await go('mine.yaml'); assert.equal(await mode(), 'normal');
    const was = await text();
    await keys('G'); await keys('kp'); assert.match(await text(), /fade: 5\n {4}grain: 20\n/);
    await keys('A'); await keys('1'); await sleep(750); await keys('2<Esc>'); assert.match(await text(), /grain: 2012\n/);
    await keys('u'); assert.match(await text(), /grain: 20\n/); await keys('u'); assert.equal(await text(), was);
    await key('r', 2); await page.settle(); assert.match(await text(), /grain: 20\n/);
  });

  await step(':w saves, :q asks, :q! does not; on the photo the tab stays', async () => {
    await keys(':w<CR>'); assert.match(await status(), /Saved mine\.yaml/); assert.ok(await inCode());
    await keys('dd'); await page.eval('window.__asked = 0; window.confirm = () => { window.__asked++; return false; }');
    await keys(':q<CR>'); assert.equal(await page.eval('window.__asked'), 1); assert.ok((await tabs()).includes('mine.yaml'));
    await keys(':q!<CR>'); assert.equal(await page.eval('window.__asked'), 1); assert.ok(!(await tabs()).includes('mine.yaml')); assert.ok(await inCode());
    await keys(':q<CR>'); assert.match(await status(), /is on this photo, so its tab stays/);
    await keys(':nope<CR>'); assert.match(await status(), /":nope" is not a command here/);
    await keys(':3<CR>'); assert.deepEqual(await caret(), [3, 1]);
    await keys(':'); assert.ok(await has('.ask')); await shot('vim-command'); await keys('<BS>'); assert.ok(!await has('.ask')); assert.ok(await inCode());
  });

  await step('suggestions and Enter work in insert mode; one Esc leaves both; then Tab leaves the editor', async () => {
    await keys('gg/look<CR>'); await keys('osat');
    assert.ok(await has('#code-suggestions'));
    await keys('<CR>'); assert.match(await text(), /look:\n {4}saturation: \n/);
    await keys('5<CR>vib'); assert.ok(await has('#code-suggestions'));
    await keys('<Esc>'); assert.ok(!await has('#code-suggestions')); assert.equal(await mode(), 'normal');
    assert.match(await text(), /saturation: 5\n {4}vib\n/);
    await keys('u'); assert.doesNotMatch(await text(), /satur/);
    await keys('<Tab>'); assert.ok(!await inCode()); await page.eval(`${T}.focus()`);
  });

  await step('selections: with v, with the mouse, and copied by the browser', async () => {
    const picked = () => page.eval(`${T}.value.slice(${T}.selectionStart, ${T}.selectionEnd)`);
    await keys('gg/contrast<CR>ve'); assert.equal(await mode(), 'visual'); assert.equal(await picked(), 'contrast');
    await keys('V'); assert.equal(await mode(), 'visual line'); await shot('vim-visual'); await keys('<Esc>');
    const spot = await page.eval("(() => { const d = [...document.querySelectorAll('.editor pre > div')].find((e) => e.textContent.includes('grain')).getBoundingClientRect(); return { x: d.x + 60, y: d.y + 10 }; })()");
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount });
    await page.settle();
    assert.match(await picked(), /^grain/); assert.equal(await mode(), 'visual');
    await keys('<Esc>'); assert.equal(await mode(), 'normal'); assert.equal((await caret())[0], 8);
    await keys('gg'); await page.eval(`(() => { const d = new DataTransfer(); d.setData('text/plain', '# pasted\\n'); ${T}.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await page.settle();
    assert.match(await text(), /^# pasted\napiVersion/); await keys('u'); assert.match(await text(), /^apiVersion/);
  });

  await step('text from an input method is typed in insert mode, and cannot get in otherwise', async () => {
    const was = await text();
    await page.send('Input.insertText', { text: 'あ' }); await page.settle(); assert.equal(await text(), was);
    await keys('ggO# '); await page.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await page.send('Input.insertText', { text: '日本' }); await keys('<Esc>');
    assert.match(await text(), /^# 日本\n/); assert.equal(await mode(), 'normal');
    // The caret is where the letter is, also with wide ones.
    const off = await page.eval("(() => { const b = document.querySelector('.vim-caret').getBoundingClientRect(), l = document.querySelector('.editor pre div'), r = document.createRange(); let n = l.lastChild; while (n.nodeType !== 3 || !n.data.includes('本')) n = n.previousSibling ?? n.lastChild; r.setStart(n, n.data.indexOf('本')); r.setEnd(n, n.data.indexOf('本') + 1); const q = r.getBoundingClientRect(); return [Math.abs(b.x - q.x), Math.abs(b.width - q.width), b.width, q.width, l.textContent]; })()").catch((e) => [String(e)]);
    assert.ok(off.slice(0, 2).every((v) => v < 1.5), `${off}`);
    await keys('u'); assert.equal(await text(), was);
  });

  await step('the app\'s own shortcuts and dialogs still work', async () => {
    await key('p', MOD); await page.settle(); assert.ok(await has('dialog[open]'));
    await page.send('Input.insertText', { text: 'vim' }); await page.settle();
    assert.match(await page.eval("document.querySelector('dialog li').textContent"), /Vim keys\s*on/);
    await key('Enter'); await page.settle();
    assert.equal(await mode(), null); assert.equal(await readOnly(), false, 'off again, from the palette'); assert.ok(!await has('.vim-caret'));
    await page.eval(`${T}.focus()`); await key('x'); await page.settle(); assert.ok((await text()).includes('x')); await key('z', MOD);
    await menu('View', 'Vim keys'); assert.equal(await mode(), 'normal');
  });

  // The browser can keep its caret in a closed dialog, and then drops what is typed. Not every time, so look at the caret too.
  await step('after the palette or the list of shortcuts closes, typing goes on in the code', async () => {
    await menu('View', 'Vim keys'); await page.eval(`${T}.focus()`);
    for (const [name, open] of [['palette', () => key('p', MOD)], ['shortcuts', () => menu('Help', 'Shortcuts')], ['palette', () => key('p', MOD)], ['palette', () => key('p', MOD)]]) {
      await open(); assert.ok(await has('dialog[open]'), name);
      await key('Escape'); await page.settle(); assert.ok(!await has('dialog'), name);
      assert.ok(await inCode(), name); assert.ok(await page.eval("getSelection().anchorNode.matches?.('.paper') ?? false"), `the caret after the ${name}`);
      const was = await text(); await key('x'); await page.settle(); assert.equal((await text()).length, was.length + 1, name);
      await key('z', MOD); await page.settle(); assert.equal(await text(), was, name);
    }
    await menu('View', 'Vim keys'); assert.equal(await mode(), 'normal');
  });

  await step('for screen readers: the mode is said, the field for commands has a name', async () => {
    assert.equal(await page.eval("document.querySelector('.marks .vim').getAttribute('aria-live')"), 'polite');
    await keys('/'); assert.equal(await page.eval("document.activeElement.getAttribute('aria-label')"), 'Search'); await keys('<Esc>'); assert.ok(await inCode());
  });

  await step('not on phones', async () => {
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(300); await page.settle();
    assert.equal(await readOnly(), false); assert.ok(!await has('.vim-caret'));
    await page.send('Emulation.clearDeviceMetricsOverride'); await page.settle();
  });
  noErrors();
});
