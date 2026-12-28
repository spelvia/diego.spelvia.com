// A throwaway Brave/Chrome profile driven over the DevTools protocol.
// BROWSER overrides the browser path. ANGLE=swiftshader forces software GL.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const browserPath = process.env.BROWSER ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
// SLOW=3 waits three times as long: CI has no GPU.
const SLOW = +(process.env.SLOW ?? 1);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms * SLOW));

export async function launch({ port, size = '1280,900' }) {
  const profile = mkdtempSync(join(tmpdir(), 'pandora-test-'));
  const args = ['--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${size}`, 'about:blank'];
  if (process.env.ANGLE) args.unshift(`--use-angle=${process.env.ANGLE}`, '--enable-unsafe-swiftshader');
  // For CI: a window would also get events from the machine's own cursor.
  if (process.env.HEADLESS) args.unshift('--headless=new');
  const browser = spawn(browserPath, args, { stdio: 'ignore' });
  const close = async () => { browser.kill(); await sleep(500); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); };

  let target;
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(250);
    target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json()).catch(() => null);
  }
  if (!target) { await close(); throw new Error('browser did not start'); }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map(), log = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { pending.get(d.id)?.(d); pending.delete(d.id); }
    else if (d.method === 'Log.entryAdded') log.push(`${d.params.entry.level}: ${d.params.entry.text} ${d.params.entry.url ?? ''}`);
    // confirm() and "leave this page?" would block every later command.
    else if (d.method === 'Page.javascriptDialogOpening') { page.dialogs.push(d.params.message || d.params.type); send('Page.handleJavaScriptDialog', { accept: page.accept }); }
    else if (d.method === 'Runtime.exceptionThrown') log.push(`exception: ${d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text}`);
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    pending.set(++id, (d) => (d.error ? rej(new Error(`${method}: ${d.error.message}`)) : res(d.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
  await Promise.all(['Page', 'Runtime', 'Log', 'DOM'].map((d) => send(`${d}.enable`)));

  // Focus events fire even while another window is in front.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });

  const page = {
    send, log, close, dialogs: [], accept: true,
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
    async goto(url) { await send('Page.navigate', { url }); await page.wait("document.readyState === 'complete' && !!document.querySelector('#app *, #result')", 'page load'); },
    async files(selector, paths) {
      const { root } = await send('DOM.getDocument');
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
      await send('DOM.setFileInputFiles', { nodeId, files: paths });
    },
    click: (text, within = 'body') => page.eval(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(within)} + ' button')].find((b) => (${within.includes('.menus')} || !b.closest('.menus')) && [b.textContent.trim(), b.getAttribute('aria-label')].includes(${JSON.stringify(text)})); if (!b || b.disabled) throw new Error('no button ' + ${JSON.stringify(text)}); b.click(); })()`),
    async screenshot(path) { writeFileSync(path, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); },
  };
  return page;
}
