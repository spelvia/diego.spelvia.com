// The notice that the app has a new name and address: small, closed for good with one click,
// and it takes nothing with it.
import assert from 'node:assert/strict';
import { test } from './kit.mjs';

for (const [width, height] of [[1280, 800], [375, 667]]) test(`the notice about the new address at ${width}`, async ({ app, page: pw }) => {
  const { page, has, shot, open, photo, slide, value, reopen, noErrors } = app;
  await pw.setViewportSize({ width, height });
  const box = (sel) => page.eval(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; })()`);
  assert.ok(await has('.moved')); await shot(`moved-${width}`);
  assert.match(await page.eval("document.querySelector('.moved p').textContent"), /now called Diego Studio, at diego\.spelvia\.com\. Photos kept here stay here, so save the ones you want\./);
  assert.deepEqual(await page.eval("(({ href, target, rel }) => [href, target, rel])(document.querySelector('.moved a'))"), ['https://diego.spelvia.com/', '_blank', 'noopener noreferrer']);
  await open(photo); await slide('exposure', 20); await shot(`moved-open-${width}`);
  const it = await box('.moved'), head = await box('header'), main = await box('main');
  assert.ok(it.top >= head.bottom - 1 && it.bottom <= main.top + 1 && it.left >= 0 && it.right <= width, 'beside everything else, over nothing');
  assert.ok(it.bottom - it.top < 64, `small: ${it.bottom - it.top}`); assert.equal(await page.eval('document.documentElement.scrollWidth'), width);
  await page.click('Close this notice'); assert.ok(!await has('.moved')); assert.equal(await value('exposure'), 20);
  await reopen(); await page.wait("!!document.querySelector('.frame canvas')", 'the photo of before');
  assert.ok(!await has('.moved'), 'closed for good'); assert.equal(await value('exposure'), 20);
  noErrors();
});
