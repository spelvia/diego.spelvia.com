import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from '@playwright/test';

const content = new URL('../content/', import.meta.url);
const PAGES = readdirSync(content, { recursive: true }).filter((f) => f.endsWith('.mdx')).map((f) => [`/${f.replace(/\.mdx$/, '').replace(/^intro$/, '')}`, readFileSync(new URL(f, content), 'utf8').split('<Try').length - 1]).filter(([, n]) => n);

test.beforeEach(({ page }) => {
  page.bad = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GL Driver Message/.test(m.text())) page.bad.push(m.text()); });
  page.on('pageerror', (e) => page.bad.push(String(e)));
});
/** One demo, drawn. */
async function demo(page, title) {
  const d = page.locator(`.try[aria-label="${title}"]`);
  await d.scrollIntoViewIfNeeded();
  await d.locator('canvas').waitFor({ timeout: 30_000 });
  return d;
}
// A change is drawn a frame or two later, however slow the machine is.
const picture = async (page, d) => { await page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame); }); return (await d.locator('canvas').screenshot()).toString('base64'); };

for (const [path, count] of PAGES) for (const width of [1280, 375]) test(`${path} at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  const all = page.locator('.try');
  assert.equal(await all.count(), count);
  assert.ok(count > 0);
  for (let i = 0; i < count; i++) {
    const d = await demo(page, await all.nth(i).getAttribute('aria-label')), plain = await picture(page, d), seen = new Set([plain]);
    // Every idea and tab works, each idea gives another picture, and Reset brings the photo back.
    for (const b of await d.locator('.try-row', { hasText: 'Ideas' }).locator('button').all()) { await b.click(); const now = await picture(page, d); assert.ok(!seen.has(now), await b.innerText()); seen.add(now); }
    for (const b of await d.locator('[aria-label="Which sliders"] button').all()) { await b.click(); assert.ok(await d.locator('input[type=range]').count()); }
    await d.getByRole('button', { name: 'Reset' }).click();
    assert.equal(await picture(page, d), plain, 'reset');
    if (process.env.SHOTS) await d.screenshot({ path: `${process.env.SHOTS}/try${path.replaceAll('/', '-')}-${i}-${width}.png` });
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the width');
  assert.deepEqual(page.bad, []);
});

test('sliders, the photo before, and presets', async ({ page }) => {
  await page.goto('/edit/light-and-colour');
  const d = await demo(page, 'Play with light'), plain = await picture(page, d);
  await d.getByLabel('Exposure').fill('60');
  const light = await picture(page, d);
  assert.notEqual(light, plain);
  const hold = d.getByRole('button', { name: 'Hold for before' });
  await hold.hover(); await page.mouse.down();
  assert.equal(await picture(page, d), plain);
  await page.mouse.up();
  assert.equal(await picture(page, d), light);
  await page.goto('/edit/presets');
  const p = await demo(page, 'Try the presets'), before = await picture(page, p);
  await p.getByRole('button', { name: 'Noir' }).click();
  assert.notEqual(await picture(page, p), before);
  assert.deepEqual(page.bad, []);
});

test('handles: with the mouse and with the keys', async ({ page }) => {
  await page.goto('/edit/masks');
  const d = await demo(page, 'Darken only the sky'), area = await picture(page, d), grip = d.locator('.try-handle').nth(1), at = await grip.boundingBox();
  await page.mouse.move(at.x + 16, at.y + 16); await page.mouse.down(); await page.mouse.move(at.x + 60, at.y + 120, { steps: 4 }); await page.mouse.up();
  const moved = await picture(page, d), to = await grip.boundingBox();
  assert.notEqual(moved, area);
  assert.ok(Math.abs(to.x - at.x - 44) < 3 && Math.abs(to.y - at.y - 104) < 3, 'the handle follows');
  await grip.press('ArrowDown');
  assert.notEqual(await picture(page, d), moved);
  await page.goto('/edit/curves-mixer-grading');
  const c = await demo(page, 'Bend the curve'), line = await picture(page, c), mid = c.getByRole('slider', { name: 'Middle tones' });
  await mid.press('ArrowUp');
  assert.equal(await mid.getAttribute('aria-valuenow'), '52');
  assert.notEqual(await picture(page, c), line);
  assert.deepEqual(page.bad, []);
});
