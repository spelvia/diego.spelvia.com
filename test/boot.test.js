// public/boot.js in a make-believe page: when it reloads, and that it never loops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'), code = read('public/boot.js');
const script = (src) => ({ tagName: 'SCRIPT', src }), link = (rel, href) => ({ tagName: 'LINK', rel, href });
const OWN = 'https://pandora.test/assets/index-1.js';

/** One load of the page. */
function load(sessionStorage) {
  class Element { constructor(o = {}) { Object.assign(this, { style: {}, children: [], dataset: {} }, o); } setAttribute() {} addEventListener() {} append(...c) { this.children.push(...c); } replaceChildren(...c) { this.children = c; } }
  const heard = {}, timers = [], app = new Element(), page = { reloads: 0, app };
  const window = {
    Element, URL, sessionStorage, setTimeout: (f) => timers.push(f),
    location: { origin: 'https://pandora.test', reload: () => page.reloads++ },
    document: { documentElement: new Element(), body: new Element(), getElementById: () => app, createElement: () => new Element() },
    addEventListener: (k, f) => { heard[k] = f; }, removeEventListener: (k, f) => { if (heard[k] === f) delete heard[k]; },
  };
  if (sessionStorage === 'blocked') Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('SecurityError'); } });
  runInNewContext(code, window);
  page.missing = (what = script(OWN)) => { heard.error?.({ target: new Element(what) }); for (const f of timers.splice(0)) f(); };
  page.tell = (name) => { heard[name]?.({ preventDefault() {} }); for (const f of timers.splice(0)) f(); };
  page.asks = () => app.children[0]?.children.length === 2; // the message with its button
  return page;
}
const storage = (kept = new Map()) => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) });

test('a missing file: one reload, then the message; a good start allows one again', () => {
  const s = storage();
  let p = load(s); p.missing(); p.missing(); assert.equal(p.reloads, 1); assert.ok(!p.asks());
  for (let i = 0; i < 3; i++) { p = load(s); p.missing(); assert.equal(p.reloads, 0); assert.ok(p.asks()); }
  load(s).tell('pandora:started');
  p = load(s); p.missing(link('stylesheet', 'https://pandora.test/assets/index-1.css')); assert.equal(p.reloads, 1);
  load(s).tell('pandora:started');
  p = load(s); p.tell('pandora:failed'); assert.equal(p.reloads, 1, 'the rest of the app');
});

test('storage that is blocked, absent, full or forgets: no reload at all', () => {
  const full = { ...storage(), setItem() { throw new Error('QuotaExceededError'); } }, forgets = { ...storage(), setItem() {} };
  for (const s of ['blocked', null, full, forgets]) { const p = load(s); p.missing(); assert.equal(p.reloads, 0); assert.ok(p.asks()); }
});

test('nothing reloads an app that has started, and other files do not count', () => {
  const p = load(storage()); p.tell('pandora:started'); p.missing(); p.tell('pandora:failed'); assert.equal(p.reloads, 0); assert.equal(p.app.children.length, 0);
  const q = load(storage());
  for (const e of [script('https://other.test/assets/x.js'), script('chrome-extension://x/assets/x.js'), script(''), link('icon', 'https://pandora.test/favicon.svg'), link('modulepreload', OWN), { tagName: 'IMG', src: OWN }]) q.missing(e);
  assert.equal(q.reloads, 0); assert.equal(q.app.children.length, 0);
});

test('the page has it first, as a file, and the app speaks to it', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('<script src="/boot.js"></script>') > 0 && html.indexOf('/boot.js') < html.indexOf('type="module"'));
  assert.ok(read('src/main.js').includes("'pandora:failed'") && read('src/start.js').includes("'pandora:started'"));
});
