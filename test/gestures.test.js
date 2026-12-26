import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gestures } from '../src/lib/gestures.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function setup() {
  const on = {}, log = [];
  const el = { addEventListener: (k, fn) => (on[k] = fn), removeEventListener() {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  gestures(el, { enabled: () => true, onpan: (x, y) => log.push(`pan ${x},${y}`), onzoom() {}, ontoggle: () => log.push('toggle'), ontap: () => { log.push('tap'); return false; }, onhold: (v) => log.push(v ? 'hold' : 'release') });
  return { log, send: (type, x, y, timeStamp) => on[type]({ type, clientX: x, clientY: y, timeStamp, pointerId: 1, button: 0, target: { closest: () => null } }) };
}

// timeStamp is when the finger moved; the handler may run much later.
test('a quick drag handled late still pans, and does not stay on the original', async () => {
  const { log, send } = setup();
  send('pointerdown', 0, 0, 0); await wait(300);
  send('pointermove', 50, 0, 40); send('pointermove', 80, 0, 60); send('pointerup', 80, 0, 80);
  assert.deepEqual(log, ['hold', 'release', 'pan 50,0', 'pan 30,0']);
});

test('a real press and hold does not pan, and a quick tap handled late is a tap', async () => {
  const a = setup();
  a.send('pointerdown', 0, 0, 0); await wait(300); a.send('pointermove', 50, 0, 400); a.send('pointerup', 50, 0, 500);
  assert.deepEqual(a.log, ['hold', 'release']);
  const b = setup();
  b.send('pointerdown', 0, 0, 0); await wait(300); b.send('pointerup', 0, 0, 50);
  assert.deepEqual(b.log, ['hold', 'release', 'tap']);
});
