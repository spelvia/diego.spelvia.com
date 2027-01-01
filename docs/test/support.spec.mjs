// The privacy policy and the support page, as built: with the address that the build was given.
import assert from 'node:assert/strict';
import { test } from '@playwright/test';
import { supportEmail } from '../support-email.mjs';

const address = supportEmail();

for (const path of ['/privacy', '/support']) for (const width of [1280, 375]) test(`${path} at ${width}`, async ({ page, request }) => {
  const bad = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) bad.push(m.text()); });
  page.on('pageerror', (e) => bad.push(String(e)));
  // In the page itself, also without scripts, and nobody on the way may change it.
  const res = await request.get(path);
  assert.equal(res.status(), 200); assert.match(res.headers()['cache-control'], /no-transform/);
  assert.ok((await res.text()).includes(`<a href="mailto:${address}">${address}</a>`), address);
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  const link = page.locator('article a[href^="mailto:"]');
  assert.equal(await link.count(), 1); assert.equal(await link.getAttribute('href'), `mailto:${address}`); assert.equal(await link.innerText(), address);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/web${path.replace('/', '-')}-${width}.png`, fullPage: true });
  const other = path === '/privacy' ? '/support' : '/privacy';
  await page.locator(`footer a[href="${other}"]`).click();
  await page.waitForURL(`**${other}`); await page.goBack(); await page.waitForURL(`**${path}`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits the width');
  assert.deepEqual(bad, []);
});
