// Aureliano files to play with, on the built manual with its production headers.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from '@playwright/test';

const content = new URL('../content/', import.meta.url);
const PAGES = readdirSync(content, { recursive: true }).filter((f) => /^(ide|files)\/.*\.mdx$/.test(f)).map((f) => [`/${f.replace(/\.mdx$/, '')}`, readFileSync(new URL(f, content), 'utf8').split('<Play').length - 1]);
const NONE = ['/ide/pipelines', '/files/geometry']; // the player has one file for light and colour

test.beforeEach(({ page }) => {
  page.bad = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message/.test(m.text())) page.bad.push(m.text()); });
  page.on('pageerror', (e) => page.bad.push(String(e)));
});
/** One part, once the engine and the photo are there. */
async function part(page, title) {
  await page.addStyleTag({ content: '.navbar { position: static !important; }' }); // or it lies on some of the pictures
  const d = page.locator(`.play[aria-label="${title}"]`);
  await d.scrollIntoViewIfNeeded();
  await d.locator('.play-say p').first().waitFor({ timeout: 30_000 });
  return Object.assign(d, { code: d.locator('textarea'), say: async () => (await d.locator('.play-say').innerText()).replaceAll('\n', ' ') });
}
const picture = async (page, d) => { await page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame); });
  // Without the edge: how much of its last row is seen depends on where the page is scrolled to.
  const canvas = d.locator('canvas'); await canvas.scrollIntoViewIfNeeded(); const b = await canvas.boundingBox();
  return (await page.screenshot({ clip: { x: Math.round(b.x) + 2, y: Math.round(b.y) + 2, width: Math.floor(b.width) - 6, height: Math.floor(b.height) - 6 } })).toString('base64');
};

for (const [path, count] of PAGES) for (const width of [1280, 375]) test(`${path} at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  const all = page.locator('.play');
  assert.equal(await all.count(), count); assert.ok(count > 0 || NONE.includes(path));
  for (let i = 0; i < count; i++) {
    const d = await part(page, await all.nth(i).getAttribute('aria-label')), first = await d.code.inputValue(), plain = await picture(page, d);
    assert.match(first, /^apiVersion: aureliano\/v1\nkind: /); assert.match(await d.say(), /^The photo gets \w/);
    // What is typed lies exactly on what is coloured.
    assert.equal((await d.locator('pre').textContent()).trimEnd(), first.trimEnd());
    const fit = await d.evaluate((el) => { const a = el.querySelector('pre').getBoundingClientRect(), b = el.querySelector('textarea'); return [Math.abs(a.height - b.clientHeight), b.scrollHeight - b.clientHeight, b.scrollWidth - b.clientWidth]; });
    assert.ok(fit.every((v) => v <= 1), `${fit}`);
    for (const b of await d.locator('.try-row', { hasText: 'Ideas' }).locator('button').all()) {
      await b.click(); assert.notEqual(await d.code.inputValue(), first);
      if (/mistake/.test(await b.innerText())) { assert.match(await d.say(), /^Line \d+: /); assert.equal(await picture(page, d), plain, 'the last good look'); } else assert.notEqual(await picture(page, d), plain, await b.innerText());
      await d.getByRole('button', { name: 'Reset' }).click(); assert.equal(await picture(page, d), plain);
    }
    if (process.env.SHOTS) await d.screenshot({ path: `${process.env.SHOTS}/play${path.replaceAll('/', '-')}-${i}-${width}.png` });
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the width');
  assert.deepEqual(page.bad, []);
});

test('typing, mistakes, undo, values and the ISO', async ({ page }) => {
  await page.goto('/ide/first-preset');
  const d = await part(page, 'A warm evening'), first = await d.code.inputValue(), plain = await picture(page, d);
  await d.code.evaluate((el) => { const at = el.value.indexOf('shadows: 20') + 'shadows: 20'.length; el.focus(); el.setSelectionRange(at, at); });
  await page.keyboard.press('Enter'); await page.keyboard.type('exposure: 40');
  assert.ok((await d.code.inputValue()).includes('\n    shadows: 20\n    exposure: 40\n'), 'Enter keeps the indentation');
  assert.match(await d.say(), /Exposure 40/); const light = await picture(page, d); assert.notEqual(light, plain);
  await page.keyboard.type('x'); assert.match(await d.say(), /^Line 10: /); assert.equal(await d.locator('.play-lines .bad').innerText(), '10'); assert.equal(await picture(page, d), light);
  for (let i = 0; i < 40 && await d.code.inputValue() !== first; i++) await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await d.code.inputValue(), first, 'the browser\'s undo'); assert.equal(await picture(page, d), plain);
  const hold = d.getByRole('button', { name: 'Hold for before' }); await hold.hover(); await page.mouse.down(); assert.notEqual(await picture(page, d), plain); await page.mouse.up(); assert.equal(await picture(page, d), plain);
  const v = await part(page, 'One slider for it'), at40 = await picture(page, v); await v.getByLabel('warmth').fill('100'); assert.match(await v.say(), /Temperature 50/); assert.notEqual(await picture(page, v), at40);
  const n = await part(page, 'It knows the ISO'); assert.match(await n.say(), /Noise reduction 10/); await n.getByRole('button', { name: '6400' }).click(); assert.match(await n.say(), /Noise reduction 50/);
  await page.goto('/ide/recipes');
  const c = await part(page, 'Black and white'), soft = await picture(page, c); await c.getByRole('button', { name: 'hard' }).click(); assert.match(await c.say(), /Contrast 45/); assert.notEqual(await picture(page, c), soft);
  assert.deepEqual(page.bad, []);
});

test('the handles of a mask write its place, and leave the rest alone', async ({ page }) => {
  await page.goto('/ide/recipes');
  const d = await part(page, 'A softer sky'), first = await d.code.inputValue(), plain = await picture(page, d), grip = d.locator('.try-handle').nth(1), at = await grip.boundingBox();
  await page.mouse.move(at.x + 16, at.y + 16); await page.mouse.down(); await page.mouse.move(at.x + 80, at.y - 60, { steps: 5 }); await page.mouse.up();
  const now = await d.code.inputValue(), to = await grip.boundingBox();
  assert.ok(Math.abs(to.x - at.x - 64) < 3 && Math.abs(to.y - at.y + 76) < 3, 'the handle follows');
  assert.notEqual(now, first); assert.notEqual(await picture(page, d), plain);
  assert.deepEqual(now.split('\n').filter((l, i) => l !== first.split('\n')[i]).map((l) => l.trim().split(':')[0]), ['to']);
  assert.match(now, /exposure: = -values\.amount/);
  await grip.press('ArrowDown'); assert.notEqual(await d.code.inputValue(), now);
  // And the other way round: typed numbers move the handle.
  await d.code.fill(first.replace('to: [50%, 45%]', 'to: [10%, 90%]')); await picture(page, d);
  const end = await grip.boundingBox(); assert.ok(end.x < at.x && end.y > at.y);
  assert.deepEqual(page.bad, []);
});
