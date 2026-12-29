import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FIRST, THEMES, loadUi, storeUi, themeFor } from '../src/lib/settings.js';
import { IDE_STEPS, STEPS, placeCard, tourEnded, tourStarted, wantsIdeTour, wantsTour } from '../src/lib/tour.js';

const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
const storage = (from = {}) => { const m = new Map(Object.entries(from)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, all: () => Object.fromEntries(m) }; };
const blocked = new Proxy({}, { get() { throw new Error('blocked'); } });

test('settings are kept, and only what differs from the start is stored', () => {
  const s = storage(), ui = { theme: 'ink', text: 'large', dots: false };
  storeUi(s, ui); assert.deepEqual(loadUi(s), ui);
  storeUi(s, FIRST); assert.deepEqual(s.all(), {}); assert.deepEqual(loadUi(s), FIRST);
  assert.deepEqual(loadUi(storage({ 'pandora.theme': '"><b>', 'pandora.text': '9', 'pandora.dots': '?' })), FIRST);
  assert.deepEqual(loadUi(blocked), FIRST); storeUi(blocked, ui); assert.deepEqual(loadUi(null), FIRST);
  assert.deepEqual(['paper', 'grey', 'ink'].map((t) => themeFor(t, true)), ['paper', 'grey', 'ink']);
  assert.deepEqual([themeFor('device', false), themeFor('device', true)], ['paper', 'ink']);
});

test('every theme has every colour, and its text can be read', () => {
  const light = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  let names;
  for (const theme of THEMES.map(([k]) => k).filter((k) => k !== 'device')) {
    const block = css.slice(css.indexOf(`[data-theme='${theme}'] {`)).split('}')[0], c = Object.fromEntries([...block.matchAll(/--([\w-]+): (#\w{6});/g)].map((m) => [m[1], m[2]]));
    names ??= Object.keys(c); assert.deepEqual(Object.keys(c), names, theme); assert.ok(names.length >= 16);
    const pairs = [...['ink', 'muted', 'bad'].flatMap((t) => ['paper', 'paper-deep', 'field'].map((on) => [t, on])), ...names.filter((n) => n.startsWith('code-')).map((n) => [n, 'field']), ['bar-ink', 'bar'], ['ink', 'found']];
    for (const [t, on] of pairs) assert.ok(contrast(c[t], c[on]) >= 4.5, `${theme}: ${t} on ${on} is ${contrast(c[t], c[on]).toFixed(2)}`);
  }
});

test('the tour is for newcomers, and comes back only when it was left in the middle', () => {
  const s = storage();
  assert.equal(wantsTour(s), true); tourStarted(s); assert.equal(wantsTour(s), true); tourEnded(s, false); assert.equal(wantsTour(s), false);
  assert.equal(wantsTour(storage({ 'pandora.examples': 'kept' })), false, 'was here before there was a tour');
  assert.equal(wantsTour(storage({ other: '1' })), true);
  assert.equal(wantsIdeTour(s), true); tourEnded(s, true); assert.equal(wantsIdeTour(s), false);
  assert.equal(wantsIdeTour(storage({ 'pandora.mode': 'manual' })), false);
  assert.equal(wantsTour(blocked), false); assert.equal(wantsIdeTour(blocked), false); tourEnded(blocked);
  for (const step of [...STEPS, ...IDE_STEPS]) assert.ok(step.at.length && step.title && step.text.length < 160, step.id);
});

test('the card is beside what it explains and always inside the window', () => {
  const card = { w: 320, h: 180 }, hits = (p, a) => p.x < a.x + a.w && p.x + card.w > a.x && p.y < a.y + a.h && p.y + card.h > a.y;
  for (const view of [{ w: 1280, h: 800 }, { w: 375, h: 667 }, { w: 344, h: 500 }]) {
    for (let x = 0; x < view.w; x += 37) for (let y = 0; y < view.h; y += 41) for (const side of [[], ['right'], ['above']]) {
      const at = { x, y, w: 40, h: 30 }, p = placeCard(at, card, view, side);
      assert.ok(p.x >= 12 && p.y >= 12 && p.x + card.w <= view.w - 12 && p.y + card.h <= view.h - 12, JSON.stringify({ at, p, view }));
      if (view.h > 600) assert.ok(!hits(p, at), JSON.stringify({ at, p, view }));
    }
    const over = placeCard({ x: 0, y: 0, ...view }, card, view); assert.equal(over.y + card.h, view.h - 12);
    assert.equal(placeCard(null, card, view).x, (view.w - card.w) / 2);
  }
});
