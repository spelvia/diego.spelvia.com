// Shared by the browser suites: serves dist/ with its production headers
// (wrangler dev), opens it with Playwright, and offers helpers to drive the app.
//   SHOTS=dir   save screenshots
//   THROTTLE=n  a processor n times slower, to find tests that rely on speed
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { test as base } from '@playwright/test';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { buildExif, embedExif } from '../../src/lib/metadata.js';

const SLOW = +(process.env.SLOW ?? 1);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms * SLOW));

/** Files to work with, as the person's own: { path: text }. */
export const SOME_FILES = Object.fromEntries(['base/film.yaml', 'night-street.yaml', 'two-tone.yaml', 'clean-raw.yaml'].map((p) => [p, readFileSync(new URL(`../../node_modules/pandorabox/examples/${p}`, import.meta.url), 'utf8')]));

/** What the suites use to drive a page: short names on top of Playwright's page. */
export async function driver(pw) {
  const cdp = await pw.context().newCDPSession(pw), send = (method, params) => cdp.send(method, params), log = [];
  cdp.on('Log.entryAdded', ({ entry }) => log.push(`${entry.level}: ${entry.text} ${entry.url ?? ''}`));
  await send('Log.enable'); await send('Page.enable'); // Page: for scripts that run before the page's own
  pw.on('pageerror', (e) => log.push(`exception: ${e.stack ?? e}`));
  // confirm() and "leave this page?" would block everything after.
  pw.on('dialog', (d) => { page.dialogs.push(d.message() || d.type()); (page.accept ? d.accept() : d.dismiss()).catch(() => {}); });
  const page = {
    send, log, dialogs: [], accept: true,
    // Not Playwright's evaluate(): that uses eval() in the page for a text, which the site's CSP refuses.
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async wait(expression, what = expression, ms = 30_000) {
      for (const end = Date.now() + ms * SLOW; Date.now() < end; await sleep(100)) {
        if (await page.eval(expression).catch(() => false)) return;
      }
      throw new Error(`timed out waiting for ${what}. Status: ${await page.eval("document.querySelector('[role=status]')?.textContent").catch(() => '?')}\n${log.join('\n')}`);
    },
    // Two frames and a task later, whatever was asked for has been drawn.
    settle: () => page.eval('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r))))'),
    async goto(url) { await pw.goto(url); await page.wait("!!document.querySelector('#app *, #result')", 'page load'); },
    files: (selector, paths) => pw.locator(selector).first().setInputFiles(paths),
    click: (text, within = 'body') => page.eval(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(within)} + ' button')].find((b) => (${within.includes('.menus')} || !b.closest('.menus')) && [b.textContent.trim(), b.getAttribute('aria-label')].includes(${JSON.stringify(text)})); if (!b || b.disabled) throw new Error('no button ' + ${JSON.stringify(text)}); b.click(); })()`),
    screenshot: (path) => pw.screenshot({ path }),
  };
  return page;
}

export const test = base.extend({
  newcomer: [false, { option: true }], // true: never here before, so the tour starts
  /** The app, open in a clean browser profile, with its own server. */
  app: async ({ page: pw, newcomer }, use, info) => {
    const PORT = 8831 + info.parallelIndex * 10, URL_ = `http://localhost:${PORT}/`;
    const tmp = mkdtempSync(join(tmpdir(), 'pandora-app-')), shots = process.env.SHOTS;
    const server = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--inspector-port', '0',
      '--persist-to', join(tmp, 'wrangler')], // own state, so runs can overlap
    { stdio: 'ignore', detached: true });
    const stopServer = async () => {
      try { process.kill(-server.pid); } catch { /* already stopped */ }
      for (let i = 0; i < 50; i++) { if (!await fetch(URL_).catch(() => null)) return; await sleep(200); }
      throw new Error('server did not stop');
    };
    const step = (name, fn) => base.step(name, fn);
    try {
      for (let i = 0; !(await fetch(URL_).catch(() => null))?.ok; i++) {
        if (i > 200) throw new Error('wrangler dev did not start');
        await sleep(300);
      }
      const page = await driver(pw);
      if (!newcomer) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { for (const k of ['pandora.tour', 'pandora.tour-ide']) localStorage.setItem(k, 'done'); } catch {}" });
      if (process.env.THROTTLE) await page.send('Emulation.setCPUThrottlingRate', { rate: +process.env.THROTTLE });
      // Under its own name only once it is complete.
      pw.on('download', async (d) => { const to = join(tmp, d.suggestedFilename()); await d.saveAs(`${to}.part`); renameSync(`${to}.part`, to); });
      const shot = (n) => shots && page.screenshot(join(shots, `${n}.png`));
      const status = () => page.eval("document.querySelector('[role=status]').textContent.trim()");
      /** Try a check until it passes, for what the app does in its own time. Fails after 10 s. */
      const soon = async (check) => { for (const end = Date.now() + 10_000 * +(process.env.SLOW ?? 1); ; await sleep(100)) { try { return await check(); } catch (e) { if (Date.now() > end) throw e; } } };
      let touched = Date.now() / 1000;
      const open = async (path, ms) => {
        utimesSync(path, ++touched, touched); // a new date makes it a new photo, not the one already in the library
        await page.wait("!document.querySelector('nav button').disabled", 'idle');
        await page.eval("window.__before = document.querySelector('footer .mono').textContent");
        await page.files('input[accept*=".dng"]', [path]);
        await page.wait("!document.querySelector('nav button').disabled && document.querySelector('footer .mono').textContent !== window.__before", `opening ${basename(path)}`, ms);
        await sleep(300);
      };
      const save = async (name) => {
        await page.click('Export'); await page.click('Export image');
        const path = join(tmp, name);
        for (let i = 0; i < 300 && !existsSync(path); i++) await sleep(100);
        assert.ok(existsSync(path), `${name} was not saved; have ${readdirSync(tmp)}`);
        await page.wait("!document.querySelector('nav button').disabled", 'the end of the export'); // the last edit is stored after it
        await sleep(200);
        return new Uint8Array(readFileSync(path));
      };
      const setText = (sel, v) => page.eval(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      const slide = (id, v) => page.eval(`(() => { const s = document.getElementById('${id}'); s.value = ${v}; for (const t of ['input', 'change']) s.dispatchEvent(new Event(t, { bubbles: true })); })()`);
      // Mean colour of the preview, read from a screenshot-free redraw.
      const mean = async () => {
          await page.settle();
        const box = await page.eval("(() => { const r = document.querySelector('.frame canvas').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()");
        const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { ...box, scale: 1 } });
        return page.eval(`(async () => { const b = Uint8Array.from(atob(${JSON.stringify(data)}), (c) => c.charCodeAt(0));
          const i = await createImageBitmap(new Blob([b])), c = new OffscreenCanvas(64, 64).getContext('2d'); c.drawImage(i, 0, 0, 64, 64);
          const d = c.getImageData(0, 0, 64, 64).data, s = [0, 0, 0]; for (let k = 0; k < d.length; k++) if (k % 4 < 3) s[k % 4] += d[k] / 4096; return s; })()`);
      };

      // Colours of the preview at points [x, y] (0..1), as [[r, g, b], ...].
      const box = (sel = '.frame canvas') => page.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()`);
      const colours = (b64, points) => page.eval(`(async () => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(${JSON.stringify('@')}), (c) => c.charCodeAt(0))])), c = new OffscreenCanvas(i.width, i.height).getContext('2d', { willReadFrequently: true }); c.drawImage(i, 0, 0);
        return ${JSON.stringify('#')}.map(([x, y]) => [...c.getImageData(Math.min(i.width - 1, Math.floor(x * i.width)), Math.min(i.height - 1, Math.floor(y * i.height)), 1, 1).data].slice(0, 3)); })()`.replace('"@"', JSON.stringify(b64)).replace('"#"', JSON.stringify(points)));
      const read = async (points) => {
        await page.wait("!document.querySelector('.arriving')", 'the photo itself, not its small picture');
        await sleep(150);
        await page.settle();
        const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { ...await box(), scale: 1 } });
        return colours(data, points);
      };
      const mouse = (type, x, y, extra = {}) => page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' || (type === 'mouseMoved') ? 1 : 0, clickCount: 1, ...extra });
      const click = (x, y) => Promise.all([mouse('mousePressed', x, y), mouse('mouseReleased', x, y)]);
      const drag = async (x, y, x2, y2) => { await mouse('mousePressed', x, y); await mouse('mouseMoved', (x + x2) / 2, (y + y2) / 2); await mouse('mouseMoved', x2, y2); await mouse('mouseReleased', x2, y2); };
      const press = (key, extra = {}) => page.eval(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} }))`);
      const has = async (sel) => { await page.settle(); return page.eval(`!!document.querySelector(${JSON.stringify(sel)})`); };
      const value = (id) => page.eval(`+document.getElementById(${JSON.stringify(id)}).value`);

      /** Puts files in Your files, as another browser tab would. */
      const seed = (files) => page.eval(`(() => { const f = JSON.parse(localStorage.getItem('pandora.files') ?? '{}'); localStorage.setItem('pandora.files', JSON.stringify({ ...f, ...${JSON.stringify(files)} })); dispatchEvent(new StorageEvent('storage', { key: 'pandora.files' })); })()`);

      /** Reload once the app no longer asks before closing: then it says everything is stored. */
      const reopen = async () => {
        for (let i = 0; await page.eval("(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })()"); i++) { assert.ok(i < 300, 'the edits were never saved'); await sleep(100); }
        await page.goto(URL_);
      };

      await page.goto(URL_);
      // A gradient JPEG made in the page, given EXIF with a location.
      const b64 = await page.eval(`(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
        const g = x.createLinearGradient(0, 0, 1200, 800); g.addColorStop(0, '#102040'); g.addColorStop(1, '#f0c090'); x.fillStyle = g; x.fillRect(0, 0, 1200, 800);
        return c.toDataURL('image/jpeg', 0.95).split(',')[1]; })()`);
      const txt = (s) => ({ type: 2, count: s.length + 1, data: new TextEncoder().encode(s + '\0') });
      const deg = (d) => ({ type: 5, count: 3, data: new Uint8Array(new Uint32Array([d, 1, 30, 1, 0, 1]).buffer) });
      const exif = buildExif({
        ifd0: new Map([[0x010f, txt('Testcam')], [0x0110, txt('T-1')]]), exif: new Map([[0x9003, txt('2026:12:25 10:00:00')]]),
        gps: new Map([[1, txt('S')], [2, deg(8)], [3, txt('E')], [4, deg(115)]]),
      }, { location: true, w: 1200, h: 800 });
      const photo = join(tmp, 'my photo.jpg');
      writeFileSync(photo, embedExif(new Uint8Array(Buffer.from(b64, 'base64')), 'jpg', exif, 1200, 800));


      // Requests the tests expect to be blocked, and one-browser permission names,
      // and speed hints about the tests' own canvases and software rendering.
      const noErrors = () => assert.deepEqual(page.log.filter((l) => !/Content Security Policy|Unrecognized feature|willReadFrequently|GL Driver Message \(OpenGL, Performance/i.test(l)), [], 'console errors');
      await use({ page, soon, reopen, tmp, URL_, step, shot, status, open, save, setText, slide, mean, box, colours, read, mouse, click, drag, press, has, seed, value, photo, stopServer, noErrors });
    } finally {
      await stopServer().catch(() => {});
      rmSync(tmp, { recursive: true, force: true });
    }
  },
});
