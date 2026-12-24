// Runs test/browser/grain.html in Brave/Chrome (a throwaway profile, driven
// over the DevTools protocol) and checks that grain survives export.
// BROWSER overrides the browser path. ANGLE=swiftshader forces software GL.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const browserPath = process.env.BROWSER ?? '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const PORT = 8823, CDP = 9334;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = await createServer({ server: { port: PORT, strictPort: true }, logLevel: 'error' });
await server.listen();
const profile = mkdtempSync(join(tmpdir(), 'pandora-test-'));
const args = ['--no-first-run', '--no-default-browser-check', '--disable-extensions',
  `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, '--window-size=400,300', 'about:blank'];
if (process.env.ANGLE) args.unshift(`--use-angle=${process.env.ANGLE}`, '--enable-unsafe-swiftshader');
const browser = spawn(browserPath, args, { stdio: 'ignore' });

try {
  let target;
  for (let i = 0; i < 40 && !target; i++) {
    await sleep(250);
    target = await fetch(`http://127.0.0.1:${CDP}/json/new?http://localhost:${PORT}/test/browser/grain.html`, { method: 'PUT' })
      .then((r) => r.json()).catch(() => null);
  }
  if (!target) throw new Error('browser did not start');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); pending.get(d.id)?.(d); pending.delete(d.id); };
  const evaluate = (expression) => new Promise((res) => {
    pending.set(++id, (d) => res(d.result?.result?.value));
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression } }));
  });

  let text = 'running';
  for (let i = 0; i < 360 && /^running/.test(text ?? 'running'); i++) {
    await sleep(500);
    text = await evaluate("document.getElementById('result')?.textContent");
  }
  ws.close();
  if (!text?.startsWith('RESULT ')) throw new Error(text ?? 'no result');

  const r = JSON.parse(text.slice(7));
  console.log(`renderer: ${r.renderer}\nfragment int precision (min/max/bits): ${JSON.stringify(r.precision)}`);
  console.table(r.results);
  let failed = false;
  for (const f of ['jpeg', 'png']) {
    const base = r.results.find((x) => x.format === f && x.grain === 0);
    for (const x of r.results.filter((x) => x.format === f && x.grain > 0)) {
      // Grain must add clearly measurable noise in the file, also at phone width.
      if (x.full < base.full + 1 || x.phone1170 < base.phone1170 + 1) {
        console.error(`FAIL ${f} grain ${x.grain}: no grain in the exported file`);
        failed = true;
      }
    }
  }
  if (failed) process.exitCode = 1; else console.log('PASS: grain is present in exported files');
} finally {
  browser.kill();
  await server.close();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}
