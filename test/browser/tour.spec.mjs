// The tour for newcomers, and the settings page.
import assert from 'node:assert/strict';
import { sleep, test } from './kit.mjs';

const TITLE = "document.querySelector('.tour h2')?.textContent";
const kit = ({ app, page: pw }) => {
  const { page, has, shot } = app;
  const at = (title) => page.wait(`${TITLE} === ${JSON.stringify(title)}`, `step "${title}"`, 20_000);
  /** The card is on screen and beside what is lit. The light takes a moment to get there. */
  const beside = (sel) => app.soon(async () => {
    const r = await page.eval(`(() => { const b = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }; return { card: b(document.querySelector('.tour')), lit: b(document.querySelector('.shade')), it: b(document.querySelector(${JSON.stringify(sel)})), w: innerWidth, h: innerHeight, wide: document.documentElement.scrollWidth }; })()`);
    const { card: c, lit: l, it } = r;
    assert.ok(c[0] >= 0 && c[1] >= 0 && c[2] <= r.w && c[3] <= r.h && r.wide <= r.w, `on screen: ${JSON.stringify(r)}`);
    assert.ok(c[2] <= l[0] || c[0] >= l[2] || c[3] <= l[1] || c[1] >= l[3], `beside: ${JSON.stringify(r)}`);
    assert.ok(l[0] <= Math.max(0, it[0]) && l[1] <= Math.max(0, it[1]) && l[2] >= Math.min(r.w, it[2]) && l[3] >= Math.min(r.h, it[3]), `lit: ${JSON.stringify(r)}`);
  });
  return { page, has, shot, pw, at, beside, key: (k) => pw.keyboard.press(k), stored: (k) => page.eval(`localStorage.getItem(${JSON.stringify(k)})`) };
};
const SLIDER = '.slider:has(#shadows)', COMPARE = '.view [aria-label="Before and after"]';

test.describe('a newcomer', () => {
  test.use({ newcomer: true });
  for (const [width, height] of [[1280, 800], [375, 667]]) test(`is shown around at ${width}`, async ({ app, page: view }) => {
    const { page, has, shot, pw, at, beside, key, stored } = kit({ app, page: view }), { URL_, reopen } = app;
    await pw.setViewportSize({ width, height });
    await at('Start with a photo'); await beside('.empty .big'); await shot(`tour-1-${width}`);
    await page.goto(URL_); await at('Start with a photo'); // left in the middle: it comes back
    await page.click('Use a sample photo');
    await at('Move a slider'); assert.match(await page.eval("document.querySelector('footer .mono').textContent"), /sample\.jpe?g/);
    await beside(SLIDER); await shot(`tour-2-${width}`);
    // The real slider, through the shade.
    const gone = "['.tour', '.shade'].every((s) => getComputedStyle(document.querySelector(s)).opacity === '0')";
    // It is away for a moment only: the page itself watches, a slow computer would miss it from here.
    await page.eval(`(() => { const look = () => { if (document.querySelector('.tour') && ${gone}) window.__gone = true; else setTimeout(look, 10); }; look(); })()`);
    const s = await app.box('#shadows'); await app.drag(s.x + s.width / 2, s.y + s.height / 2, s.x + s.width * 0.65, s.y + s.height / 2);
    assert.ok(await app.value('shadows') > 10);
    await page.wait('window.__gone', 'card and shade to make way'); await shot(`tour-2b-${width}`);
    await at('See what you changed'); await beside(COMPARE);
    const b = await app.box(COMPARE); await app.click(b.x + b.width / 2, b.y + b.height / 2);
    assert.ok(await has(`${COMPARE}.on`), 'before and after is on'); await sleep(300); await shot(`tour-3-${width}`);
    await at('Save the result'); assert.equal(await has(`${COMPARE}.on`), false, 'and off again'); await beside(width > 820 ? 'nav .solid' : '#tab-export'); await shot(`tour-4-${width}`);
    await page.click('Done'); assert.equal(await has('.tour'), false); assert.equal(await stored('pandora.tour'), 'done');
    // Once is enough, for each mode.
    await reopen(); await page.wait("!!document.querySelector('.frame canvas')", 'the photo'); await sleep(500); assert.equal(await has('.tour'), false);
    const ide = () => (width > 820 ? page.click('IDE') : page.eval("document.getElementById('tab-ide').click()"));
    await ide(); await at('A look is a file'); await beside(width > 820 ? '.ide .side' : '.ide .files'); await shot(`tour-ide-1-${width}`);
    await page.click('Next'); await at('Type to edit'); await sleep(400); await shot(`tour-ide-2-${width}`);
    await page.click('Next'); await at('The same photo'); await sleep(400); await shot(`tour-ide-3-${width}`);
    await page.eval("document.querySelector('.tour').focus()"); await key('Escape'); assert.equal(await has('.tour'), false);
    await page.eval("document.getElementById('tab-edit')?.click() ?? [...document.querySelectorAll('.modes button')][0].click()"); await ide(); await sleep(300); assert.equal(await has('.tour'), false);
    app.noErrors();
  });

  test('sees the result first, also when drawing it takes long', async ({ app, page: view }) => {
    const { page, at } = kit({ app, page: view });
    await at('Start with a photo'); await page.click('Use a sample photo'); await at('Move a slider');
    // From here on the first drawing takes longer than the tour waits. When it is ready the clock starts.
    await page.eval(`(() => { const gl = WebGL2RenderingContext.prototype, draw = gl.drawArrays; let slow = true; window.__shown = 0;
      gl.drawArrays = function (...a) { draw.apply(this, a); if (slow && this.canvas.isConnected) { slow = false; for (const end = performance.now() + 2000; performance.now() < end;); window.__shown = performance.now(); } };
      new MutationObserver(() => { if (!window.__moved && document.querySelector('#tour-title')?.textContent === 'See what you changed') window.__moved = performance.now(); }).observe(document.body, { subtree: true, childList: true, characterData: true }); })()`);
    const s = await app.box('#shadows'); await app.click(s.x + s.width * 0.65, s.y + s.height / 2);
    await at('See what you changed');
    const seen = await page.eval('window.__shown && window.__moved - window.__shown');
    assert.ok(seen > 1300, `the result was there for ${Math.round(seen)} ms`);
  });
  test('can skip it, use a photo of their own, or wander off', async ({ app, page: view }) => {
    const { page, has, at, beside, key, stored } = kit({ app, page: view }), { open, photo, slide, reopen } = app;
    await at('Start with a photo'); await open(photo); await at('Move a slider');
    await page.click('Crop'); await page.wait("[...document.querySelectorAll('.tour button')].some((b) => b.textContent === 'Show me where')");
    await page.click('Show me where'); await at('Move a slider'); await beside(SLIDER);
    await slide('shadows', 30); await at('See what you changed');
    await page.eval("document.querySelector('.tour').focus()"); await key('Escape'); assert.equal(await has('.tour'), false); assert.equal(await stored('pandora.tour'), 'done');
    await reopen(); await sleep(800); assert.equal(await has('.tour'), false);
  });
});

test('settings: themes, text, reset, and the tour again', async ({ app, page: view }) => {
  const { page, has, shot, pw, at, key, stored } = kit({ app, page: view }), { open, photo, reopen, slide, mean } = app;
  assert.equal(await has('.tour'), false);
  const settings = async () => { await page.click('Pandora settings', 'nav'); await page.wait("!!document.querySelector('dialog[open]')"); };
  const theme = (k) => pw.locator(`dialog input[value=${k}]`).check({ force: true });
  const colour = (sel = 'body') => page.eval(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).backgroundColor`);
  const paper = await colour();
  await settings(); assert.ok(await page.eval("[...document.querySelectorAll('dialog button')].find((b) => b.textContent === 'Tour of IDE mode').disabled")); await page.click('Close', 'dialog');
  await open(photo); await slide('exposure', 20); const plain = await mean();
  const seen = new Set([paper]);
  for (const k of ['grey', 'ink']) {
    await settings(); await theme(k); await shot(`settings-${k}`); await page.click('Close', 'dialog');
    const now = await colour(); assert.ok(!seen.has(now)); seen.add(now);
    const same = await mean(); assert.ok(same.every((v, i) => Math.abs(v - plain[i]) < 0.5), 'the photo itself does not change');
    await shot(`theme-${k}`); await page.click('IDE'); await page.settle(); await shot(`theme-${k}-ide`); await page.click('Manual');
  }
  const ink = await colour(); await reopen(); assert.equal(await colour(), ink, 'kept');
  // Same as device follows it, also while the page is open.
  await settings(); await theme('device'); await page.click('Close', 'dialog');
  await pw.emulateMedia({ colorScheme: 'light' }); assert.equal(await colour(), paper); await pw.emulateMedia({ colorScheme: 'dark' }); await page.settle(); assert.equal(await colour(), ink);
  // Large text fits, on a computer and on phones.
  await settings(); await page.click('Large', 'dialog'); await page.eval("[...document.querySelectorAll('dialog .check')].find((l) => /Halftone/.test(l.textContent)).click()"); await page.click('Keep all', 'dialog');
  assert.equal(await page.eval("getComputedStyle(document.querySelector('.stage')).backgroundImage"), 'none');
  await page.click('Close', 'dialog');
  for (const [w, h] of [[1280, 800], [900, 700], [375, 667], [320, 568]]) {
    await pw.setViewportSize({ width: w, height: h }); await page.settle(); await page.wait("!!document.querySelector('.frame canvas')");
    const wide = () => page.eval("[document.documentElement.scrollWidth, innerWidth, ...[...document.querySelectorAll('header, nav, dialog, .tabbar')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.tagName)]");
    let r = await wide(); assert.ok(r[0] <= r[1] && r.length === 2, `${w}: ${r}`); await shot(`large-${w}`);
    if (w <= 820) assert.ok(await page.eval("document.querySelector('header').getBoundingClientRect().height") < 70, `${w}: one line`);
    await settings(); r = await wide(); assert.ok(r[0] <= r[1] && r.length === 2, `${w} settings: ${r}`); await shot(`settings-large-${w}`); await page.click('Close', 'dialog');
  }
  await pw.setViewportSize({ width: 1280, height: 800 }); await page.settle();
  // Reset: the settings go, the work stays.
  assert.equal(await stored('pandora.metadata'), 'all');
  const kept = await stored('pandora.examples');
  await settings(); await page.click('Reset settings', 'dialog'); await page.click('Cancel', 'dialog'); assert.equal(await stored('pandora.text'), 'large');
  await page.click('Reset settings', 'dialog'); await page.click('Yes, reset settings', 'dialog'); await page.settle();
  assert.deepEqual(await Promise.all(['pandora.theme', 'pandora.text', 'pandora.dots', 'pandora.metadata', 'pandora.manifest'].map(stored)), [null, null, null, 'strip', '']);
  assert.equal(await colour(), paper); assert.equal(await app.value('exposure'), 20); assert.equal(await stored('pandora.examples'), kept);
  await page.click('Show the tour again', 'dialog'); await at('Move a slider'); await key('Escape'); assert.equal(await has('.tour'), false, 'the card has the focus');
  await settings(); await page.click('Tour of IDE mode', 'dialog'); await at('A look is a file'); assert.ok(await has('.app.ide')); await page.click('Skip the tour');
  app.noErrors();
});
