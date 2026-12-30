// Just after a deploy: the page is there, its new script or styles not yet.
// One reload, then a message; never a loop, never once the app has started.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { driver, sleep, test } from './kit.mjs';

const WAIT = 8000; // as in public/boot.js

/** The built site behind a server that can miss files, as after a deploy: `missing` says which. */
async function edge(URL_, missing) {
  const state = { missing, rename: null, missed: 0 };
  const server = createServer(async (req, res) => {
    try {
      let path = req.url;
      if (state.missing?.test(path)) { state.missed++; path = '/assets/gone.js'; }
      else if (state.rename) path = path.replace(state.rename[1], state.rename[0]);
      const r = await fetch(new URL(path, URL_), { redirect: 'manual' });
      let body = Buffer.from(await r.arrayBuffer());
      if (req.url === '/' && state.rename) body = Buffer.from(body.toString().replace(...state.rename));
      const headers = Object.fromEntries([...r.headers].filter(([k]) => !['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'etag'].includes(k)));
      res.writeHead(r.status, headers).end(body);
    } catch { res.destroy(); }
  });
  await new Promise((r) => server.listen(0, 'localhost', r));
  return Object.assign(state, { url: `http://localhost:${server.address().port}/`, close: () => { server.closeAllConnections(); server.close(); } });
}

const trying = "/Trying again/.test(document.querySelector('#app')?.textContent)", asks = "document.querySelector('#app [role=alert] button')?.textContent === 'Try again'", started = "!!document.querySelector('#app nav button')";

for (const [name, missing, run, before] of [
  ['the script is missing once: one reload, and the app starts', /^\/assets\/index-.*\.js/, once],
  ['the styles are missing once: the app waits for them', /^\/assets\/index-.*\.css/, once],
  ['the rest of the app is missing once: one reload', /^\/assets\/start-.*\.js/, once],
  ['the script stays missing: one reload, then the message', /^\/assets\/index-.*\.js/, async ({ page, site, loads, shot }) => {
    await page.wait(trying); await shot('reload-wait');
    await page.wait(asks); assert.equal(loads(), 2); await shot('reload-message');
    await sleep(WAIT + 2000); assert.equal(loads(), 2, 'no more reloads');
    await page.click('Try again'); await page.wait(asks); await sleep(500); assert.equal(loads(), 3, 'the button reloads once');
    site.missing = null; await page.click('Try again'); await page.wait(started); assert.equal(loads(), 4);
  }],
  ['the styles stay missing: one reload, then the message', /^\/assets\/index-.*\.css/, async ({ page, loads, shot }) => {
    await page.wait(asks); await shot('reload-no-styles'); await sleep(WAIT + 2000); assert.equal(loads(), 2);
    assert.equal(await page.eval(started), false);
  }],
  ['storage is blocked: the message at once, no loop', /^\/assets\/index-.*\.js/, async ({ page, loads }) => {
    await page.wait(asks); await sleep(WAIT + 2000); assert.equal(loads(), 1);
  }, "Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } })"],
  ['the app has started: missing files later do not reload it', null, async ({ page, site, loads }) => {
    await page.wait(started); site.missing = /gone/;
    await page.eval("window.__same = true; for (const [tag, set] of [['script', { type: 'module', src: '/assets/gone.js' }], ['link', { rel: 'stylesheet', href: '/assets/gone.css' }]]) document.head.append(Object.assign(document.createElement(tag), set)); import('/assets/gone-too.js').catch(() => {}); new Worker('/raw/gone/worker.js'); 0");
    await sleep(WAIT + 2000);
    assert.ok(site.missed >= 4, `only ${site.missed} were asked for`); assert.equal(loads(), 1); assert.equal(await page.eval(`window.__same && ${started} && !${trying}`), true);
  }],
  ['a returning visitor, with the offline copy, after a new deploy', null, async ({ page, site, loads, pw }) => {
    await page.wait(started); await page.wait('navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller)', 'the offline worker');
    const old = await page.eval("document.querySelector('script[type=module]').src.split('/').pop()");
    for (let deploy = 1; deploy <= 2; deploy++) {
      const fresh = `index-Deploy${deploy}.js`;
      site.rename = [old, fresh]; site.missing = new RegExp(fresh);
      await pw.goto(site.url); await page.wait(trying); site.missing = null;
      await page.wait(started); assert.equal(loads(), 1 + deploy * 2);
      assert.ok(await page.eval(`document.querySelector('script[type=module]').src.endsWith('${fresh}')`));
    }
  }],
]) test(name, async ({ app, browser }) => {
  const site = await edge(app.URL_, missing), context = await browser.newContext({ viewport: null });
  try {
    const pw = await context.newPage(), page = await driver(pw);
    let n = 0; pw.on('framenavigated', (f) => { if (f === pw.mainFrame() && f.url() === site.url) n++; });
    if (before) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: before });
    await pw.goto(site.url);
    await run({ page, pw, site, loads: () => n, shot: async (s) => process.env.SHOTS && page.screenshot(`${process.env.SHOTS}/${s}.png`) });
    assert.deepEqual(page.log.filter((l) => /Content.Security.Policy|exception/i.test(l)), []);
  } finally { await context.close(); site.close(); }
});

async function once({ page, site, loads }) {
  await page.wait(trying); assert.equal(await page.eval(started), false);
  site.missing = null;
  await page.wait(started); assert.equal(loads(), 2);
  assert.equal(await page.eval('sessionStorage.length'), 0, 'a later deploy can reload again');
  assert.ok(await page.eval("getComputedStyle(document.querySelector('.app')).display === 'grid'"), 'with its styles');
  await sleep(WAIT + 2000); assert.equal(loads(), 2);
}
