// Vim keys for the code editor: the part of Vim that people use every day. No
// page and no text field in here: keys and the text go in, what to do comes out.
//
// press(key, text) -> null when the key is not for Vim, else
//   { text, changed, sel: [from, to], act, say, prompt }
// text: the new text. sel: what to select; from = to is only a place. act: 'undo',
// 'redo', 'save', 'close' ..., with `times`. prompt: '/', '?' or ':' asks for a line of
// text, which goes to answer(). Text that is cut or copied stays in `kept`, never on
// the clipboard of the computer.
import { newLine } from './editor.js';

const MORE = 'more', BAD = 'bad';
const OPERATORS = new Set(['d', 'c', 'y', '>', '<']);
const SAME = { ArrowLeft: 'h', Backspace: 'h', ArrowRight: 'l', ' ': 'l', ArrowUp: 'k', ArrowDown: 'j', Home: '0', End: '$', Delete: 'x', '_': '^', '+': 'Enter', PageDown: 'C-f', PageUp: 'C-b' };
const MOTIONS = new Set([...'hjklwbeWBE0^$G{};,%nN*#-', 'Enter', 'C-d', 'C-u', 'C-f', 'C-b']);
const SHORT = { x: ['d', 'l'], X: ['d', 'h'], D: ['d', '$'], C: ['c', '$'], s: ['c', 'l'] };
const COMMANDS = new Set([...'iIaAoOpPJu.vV', 'C-r']);
const CHANGES = new Set([...'iIaAoOpPJr']);
const PAIRS = { '(': '()', ')': '()', b: '()', '[': '[]', ']': '[]', '{': '{}', '}': '{}', B: '{}' };
const MOST = 9999;

// ---- places in a text ------------------------------------------------------------

const low = (t, i) => /[\uDC00-\uDFFF]/.test(t[i] ?? '');
const next = (t, i) => (i >= t.length ? t.length : low(t, i + 1) ? i + 2 : i + 1);
const prev = (t, i) => (i <= 0 ? 0 : low(t, i - 1) ? i - 2 : i - 1);
const bol = (t, i) => (i > 0 ? t.lastIndexOf('\n', i - 1) + 1 : 0);
const eol = (t, i) => { const n = t.indexOf('\n', i); return n < 0 ? t.length : n; };
const lastOn = (t, i) => { const a = bol(t, i), e = eol(t, i); return e > a ? prev(t, e) : e; };
const first = (t, i) => bol(t, i) + /^[ \t]*/.exec(t.slice(bol(t, i), eol(t, i)))[0].length;
const rowOf = (t, i) => t.slice(0, i).split('\n').length - 1;
/** Where a row starts; the last one when there are not so many. */
function startOf(t, row) {
  let i = 0;
  for (; row > 0; row--) { const e = eol(t, i); if (e === t.length) break; i = e + 1; }
  return i;
}
/** 0 white space, 1 letters and numbers, 2 the rest. big: anything that is not white space. */
const kind = (c, big) => (!c || /\s/.test(c) ? 0 : big || /[\p{L}\p{N}_]/u.test(c) ? 1 : 2);

function wordOn(t, i, big) {
  const k = kind(t[i], big);
  if (k) while (i < t.length && kind(t[i], big) === k) i++;
  for (; i < t.length && !kind(t[i], big); i++) if (t[i] === '\n' && t[i + 1] === '\n') return i + 1; // an empty line is a word
  return i;
}
function wordBack(t, i, big) {
  for (i--; i > 0 && !kind(t[i], big); i--) if (t[i] === '\n' && t[i - 1] === '\n') return i;
  if (i <= 0) return 0;
  const k = kind(t[i], big);
  while (i > 0 && kind(t[i - 1], big) === k) i--;
  return i;
}
function wordEnd(t, i, big) {
  const was = i;
  for (i++; i < t.length && !kind(t[i], big);) i++;
  if (i >= t.length) return was;
  const k = kind(t[i], big);
  while (i + 1 < t.length && kind(t[i + 1], big) === k) i++;
  return i;
}
function paragraph(t, i, by) {
  const lines = t.split('\n');
  let r = rowOf(t, i);
  while (lines[r] === '') r += by;
  while (lines[r]) r += by;
  return r < 0 ? 0 : r >= lines.length ? t.length : startOf(t, r);
}
/** The bracket that belongs to the one at i. */
function partner(t, i) {
  const pair = PAIRS[t[i]], by = t[i] === pair[0] ? 1 : -1;
  for (let n = 0, j = i; j >= 0 && j < t.length; j += by) {
    if (t[j] === pair[0]) n += by; else if (t[j] === pair[1]) n -= by;
    if (!n) return j;
  }
  return null;
}

/** All places of a query: plain text; small letters also find capitals. */
export function places(t, { text, word }) {
  const small = text === text.toLowerCase(), hay = small ? t.toLowerCase() : t, out = [];
  if (!text || hay.length !== t.length) return out; // a letter that changes length in lower case
  for (let i = hay.indexOf(text); i >= 0; i = hay.indexOf(text, i + text.length)) {
    if (!word || (kind(t[i - 1]) !== 1 && kind(t[i + text.length]) !== 1)) out.push(i);
  }
  return out;
}

/** iw, a", i( ...: { from, to, lines } or null. */
function object(t, at, around, c) {
  const wide = (from, to) => { // with the white space after it, or else the one before
    if (!around) return { from, to };
    const after = /^[ \t]*/.exec(t.slice(to, eol(t, to)))[0].length;
    const before = from - /[ \t]*$/.exec(t.slice(bol(t, from), from))[0].length;
    return after ? { from, to: to + after } : { from: before === bol(t, from) ? from : before, to }; // not the space a line starts with
  };
  if (c === 'w' || c === 'W') {
    const a = bol(t, at), e = eol(t, at), k = kind(t[at], c === 'W');
    if (at >= e) return { from: at, to: at };
    let from = at, to = at + 1;
    while (from > a && kind(t[from - 1], c === 'W') === k) from--;
    while (to < e && kind(t[to], c === 'W') === k) to++;
    if (around && !k) { const next = kind(t[to], c === 'W'); while (to < e && kind(t[to], c === 'W') === next) to++; return { from, to }; }
    return wide(from, to);
  }
  if (c === '"' || c === "'" || c === '`') {
    const a = bol(t, at), line = t.slice(a, eol(t, at));
    for (let i = line.indexOf(c); i >= 0;) {
      const j = line.indexOf(c, i + 1);
      if (j < 0) return null;
      if (a + j >= at) return around ? wide(a + i, a + j + 1) : { from: a + i + 1, to: a + j };
      i = line.indexOf(c, j + 1);
    }
    return null;
  }
  if (c === 'p') {
    const lines = t.split('\n').map((l) => l.trim()), row = rowOf(t, at), none = lines[row] === '';
    let from = row, to = row;
    while (from > 0 && (lines[from - 1] === '') === none) from--;
    while (to < lines.length - 1 && (lines[to + 1] === '') === none) to++;
    if (around) {
      const was = to;
      while (to < lines.length - 1 && (lines[to + 1] === '') !== none) to++;
      if (to === was && !none) while (from > 0 && lines[from - 1] === '') from--;
    }
    return { from: startOf(t, from), to: eol(t, startOf(t, to)), lines: true };
  }
  const pair = PAIRS[c];
  if (!pair) return null;
  let open = at;
  if (t[at] === pair[1]) open = partner(t, at);
  else if (t[at] !== pair[0]) {
    for (let n = 0; open >= 0; open--) { if (open < at && t[open] === pair[1]) n++; if (t[open] === pair[0] && !n--) break; }
    if (open < 0) { open = t.indexOf(pair[0], at); if (open < 0 || open > eol(t, at)) return null; } // not in one: the next on this line
  }
  const close = open === null ? null : partner(t, open);
  return close === null ? null : around ? { from: open, to: close + 1 } : { from: open + 1, to: close };
}

// ---- keys -> one command ---------------------------------------------------------

/** What the keys so far mean: a command, MORE when it is not finished, or BAD. */
function parse(keys, visual) {
  let i = 0;
  const digits = () => { let s = ''; while (/^\d$/.test(keys[i] ?? '') && (s || keys[i] !== '0')) s += keys[i++]; return s ? Math.min(+s, MOST) : 0; };
  const letter = () => { const c = keys[i++]; return c === undefined ? MORE : c === 'Enter' ? '\n' : [...c].length === 1 ? c : BAD; };
  const motion = (raw) => {
    const k = SAME[raw] ?? raw;
    if (k === 'g') return keys[i] === undefined ? MORE : keys[i++] === 'g' ? { move: 'gg' } : BAD;
    if (/^[fFtT]$/.test(k)) { const c = letter(); return c === MORE || c === BAD ? c : { move: k, c }; }
    if (k === '/' || k === '?') return { ask: k };
    return MOTIONS.has(k) ? { move: k } : BAD;
  };
  const inside = (k) => { const c = letter(); return c === MORE || c === BAD ? c : { object: c, around: k === 'a' }; };
  const n = digits(), raw = keys[i++], k = SAME[raw] ?? raw;
  if (k === undefined) return MORE;
  const and = (more, extra) => (typeof more === 'string' ? more : { ...more, ...extra });
  const replaced = () => { const c = letter(); return c === MORE || c === BAD ? c : { cmd: 'r', c, count: n }; };
  if (visual) {
    if (OPERATORS.has(k)) return { op: k, count: n };
    const op = { x: 'd', X: 'd', D: 'd', s: 'c', C: 'c', S: 'c', Y: 'y' }[k];
    if (op) return { op, count: n, whole: /[XDCSY]/.test(k) };
    if (k === 'i' || k === 'a') return and(inside(k), { count: n });
    if (k === 'r') return replaced();
    if ('vVoJpP:'.includes(k)) return { cmd: k, count: n };
    return and(motion(raw), { count: n });
  }
  if (OPERATORS.has(k)) {
    const m = digits(), raw2 = keys[i++], count = n || m ? Math.min((n || 1) * (m || 1), MOST) : 0;
    if (raw2 === undefined) return MORE;
    if (raw2 === k) return { op: k, lines: true, count };
    return and(raw2 === 'i' || raw2 === 'a' ? inside(raw2) : motion(raw2), { op: k, count });
  }
  if (SHORT[k]) return { op: SHORT[k][0], move: SHORT[k][1], count: n };
  if (k === 'S' || k === 'Y') return { op: k === 'S' ? 'c' : 'y', lines: true, count: n };
  if (k === 'r') return replaced();
  if (COMMANDS.has(k) || k === ':') return { cmd: k, count: n };
  return and(motion(raw), { count: n });
}

// ---- the editor's state ------------------------------------------------------------

/** max: the longest text. One for all files, so text can be taken from one to another. */
export function createVim({ max = Infinity } = {}) {
  let mode = 'normal', keys = [], at = 0, anchor = 0, want = 0;
  let kept = { text: '', lines: false }, found = null, query = null, shown = false;
  let last = null, typing = null, asked = null; // last: the change that "." does again
  let t = '', out = null, half = 12, locked = false;

  const visual = () => mode === 'visual' || mode === 'lines';
  const settle = () => { if (mode === 'normal') at = Math.min(at, lastOn(t, Math.min(at, t.length))); at = Math.max(0, at); };
  const column = () => at - bol(t, at);
  function span() {
    const a = Math.min(anchor, at), b = Math.max(anchor, at);
    return mode === 'lines' ? [bol(t, a), eol(t, b)] : [a, next(t, b)];
  }
  function change(v) {
    if (v === t) return true;
    if (v.length > max) { out.say = 'This file is as long as it can be.'; return false; }
    t = v; out.changed = true;
    return true;
  }
  const splice = (from, to, insert = '') => change(t.slice(0, from) + insert + t.slice(to));
  function finish() {
    settle();
    return { ...out, text: t, sel: visual() ? span() : [at, at] };
  }

  /** { to, how }: how is 'before' (up to it), 'on' (with it) or 'lines'. null: cannot go there. */
  function go({ move: m, c }, count, op) {
    const n = count || 1, times = (f) => { let i = at; for (let k = 0; k < n; k++) i = f(t, i); return i; }, end = eol(t, at);
    const big = m === 'W' || m === 'B' || m === 'E';
    if (m === 'h') { const a = bol(t, at); let i = at; for (let k = 0; k < n && i > a; k++) i = prev(t, i); return i === at ? null : { to: i, how: 'before' }; }
    if (m === 'l') { const stop = op || visual() ? end : lastOn(t, at); let i = at; for (let k = 0; k < n && i < stop; k++) i = next(t, i); return i === at ? null : { to: i, how: 'before' }; }
    if (['j', 'k', 'C-d', 'C-u', 'C-f', 'C-b'].includes(m)) {
      const down = m === 'j' || m === 'C-d' || m === 'C-f', by = m.length === 1 ? n : /[du]/.test(m) ? half : half * 2, row = rowOf(t, at), rows = t.split('\n').length;
      const r = Math.min(rows - 1, Math.max(0, row + (down ? by : -by)));
      if (r === row) return null;
      const a = startOf(t, r), i = Math.min(a + want, lastOn(t, a));
      return { to: low(t, i) ? i - 1 : i, how: 'lines', column: true };
    }
    if (m === 'Enter' || m === '-') { const r = rowOf(t, at) + (m === '-' ? -n : n); return r < 0 || r >= t.split('\n').length ? null : { to: first(t, startOf(t, r)), how: 'lines' }; }
    if (m === 'w' || m === 'W') {
      if (op === 'c' && kind(t[at], big)) { // cw leaves the space after the word
        let i = at;
        for (let k = 0; k < n; k++) { if (k) i = wordEnd(t, i, big); else while (i + 1 < t.length && kind(t[i + 1], big) === kind(t[at], big)) i++; }
        return { to: i, how: 'on' };
      }
      let i = at;
      for (let k = 1; k < n; k++) i = wordOn(t, i, big);
      let to = wordOn(t, i, big);
      if (op) { const cut = /\n\s*$/.exec(t.slice(i, to)); if (cut?.index === 0 && i === at) return { to: at, how: 'lines' }; if (cut) to = i + cut.index; } // the last word of a line does not pull up the next line
      return to === at ? null : { to, how: 'before' };
    }
    if (m === 'b' || m === 'B') return at ? { to: times((x, i) => wordBack(x, i, big)), how: 'before' } : null;
    if (m === 'e' || m === 'E') return { to: times((x, i) => wordEnd(x, i, big)), how: 'on' };
    if (m === '0') return { to: bol(t, at), how: 'before' };
    if (m === '^') return { to: first(t, at), how: 'before' };
    if (m === '$') { const e = eol(t, startOf(t, rowOf(t, at) + n - 1)); return { to: op || visual() ? e : lastOn(t, e), how: 'before', end: true }; }
    if (m === 'gg' || m === 'G') return { to: first(t, startOf(t, count ? count - 1 : m === 'G' ? Infinity : 0)), how: 'lines' };
    if (m === '{' || m === '}') return { to: times((x, i) => paragraph(x, i, m === '}' ? 1 : -1)), how: 'before' };
    if (m === '%') {
      let i = at;
      while (i < end && !'()[]{}'.includes(t[i])) i++;
      const to = i < end ? partner(t, i) : null;
      return to === null ? null : { to, how: 'on' };
    }
    if (/^[fFtT]$/.test(m)) { found = { m, c }; return look(m, c, n, false); }
    if (m === ';' || m === ',') { if (!found) return null; const back = found.m === found.m.toLowerCase() ? found.m.toUpperCase() : found.m.toLowerCase(); return look(m === ';' ? found.m : back, found.c, n, true); }
    if (m === '*' || m === '#') {
      let i = at;
      while (i < end && kind(t[i]) !== 1) i++;
      const w = i < end && object(t, i, false, 'w');
      if (!w) return null;
      query = { text: t.slice(w.from, w.to).toLowerCase(), word: true, by: m === '*' ? 1 : -1 };
      at = w.from;
      return seek(1, n);
    }
    return m === 'n' || m === 'N' ? seek(m === 'n' ? 1 : -1, n) : null;
  }
  function look(m, c, n, again) {
    const by = m === 'f' || m === 't' ? 1 : -1, till = m === 't' || m === 'T', a = bol(t, at), e = eol(t, at);
    let i = again && till ? at + by : at; // else ; after t would stay where it is
    for (; n > 0; n--) { do i += by; while (i >= a && i < e && !t.startsWith(c, i)); if (i < a || i >= e) return null; }
    return { to: till ? i - by : i, how: by > 0 ? 'on' : 'before' };
  }
  function seek(way, n) {
    if (!query) { out.say = 'Nothing to search for yet. Type / and some text.'; return null; }
    shown = true;
    const list = places(t, query), by = query.by * way;
    if (!list.length) { out.say = `"${query.text}" is not in this file.`; return null; }
    const i = by > 0 ? list.findIndex((p) => p > at) : list.findLastIndex((p) => p < at);
    const start = i >= 0 ? i : by > 0 ? 0 : list.length - 1, size = list.length;
    return { to: list[(((start + by * (n - 1)) % size) + size) % size], how: 'before' };
  }
  /** Up to the start of a line is up to the end of the one before. */
  function area(r) {
    const a = Math.min(at, r.to), b = Math.max(at, r.to);
    if (r.how === 'before' && b === bol(t, b) && rowOf(t, a) < rowOf(t, b)) return [a, b - 1, a <= first(t, a)];
    return [a, r.how === 'on' ? next(t, b) : b, r.how === 'lines'];
  }

  function insert(place, cmd, n = 1) {
    at = place; mode = 'insert';
    typing = { cmd, before: t, start: at, n };
  }
  /** What was typed since insert mode began: letters taken away before it, and new text. */
  function typed() {
    const { before, start } = typing, end = before.length - start;
    if (t.slice(t.length - end) !== before.slice(start) || t.length < end) return null;
    let same = 0;
    while (same < start && same < t.length - end && t[same] === before[same]) same++;
    return { back: start - same, text: t.slice(same, t.length - end) };
  }
  function leave() {
    const w = typing && typed();
    if (w && typing.cmd) {
      typing.cmd.typed = w;
      if (typing.n > 1 && w.text) { const end = t.length - (typing.before.length - typing.start); if (splice(end, end, w.text.repeat(typing.n - 1))) at = end + w.text.length * (typing.n - 1); }
    }
    typing = null; mode = 'normal';
    if (at > bol(t, at)) at = prev(t, at);
    want = column();
  }

  /** Does d, c, y, > or < to a part of the text. */
  function operate(op, from, to, lines, cmd, times = 1) {
    if (lines) { from = bol(t, from); to = eol(t, to); }
    const row = first(t, from);
    if (op === '>' || op === '<') {
      const a = bol(t, from), b = eol(t, Math.max(from, to - (!lines && to > from ? 1 : 0))), room = '  '.repeat(Math.min(times, 20));
      splice(a, b, t.slice(a, b).split('\n').map((l) => (op === '>' ? l && room + l : l.replace(new RegExp(`^ {1,${room.length}}`), ''))).join('\n'));
      at = first(t, a);
      return;
    }
    if (from === to && !lines) { if (op === 'c') insert(from, cmd); return; }
    kept = { text: t.slice(from, to), lines };
    if (op === 'y') { at = lines && cmd.lines ? at : from; return; }
    if (op === 'c') {
      if (lines) from = row; // the new text starts as far in as the old
      if (splice(from, to)) insert(from, cmd);
      return;
    }
    if (!lines) { splice(from, to); at = from; return; }
    const whole = to < t.length ? [from, to + 1] : [Math.max(0, from - 1), to];
    splice(...whole);
    at = first(t, Math.min(from, t.length));
  }
  function put(before, n) {
    if (!kept.text && !kept.lines) return;
    const { text, lines } = kept;
    if (lines) {
      const all = Array(n).fill(text).join('\n'), a = before ? bol(t, at) : eol(t, at);
      if (splice(a, a, before ? `${all}\n` : `\n${all}`)) at = first(t, before ? a : a + 1);
      return;
    }
    const a = before || eol(t, at) === bol(t, at) ? at : next(t, at), all = text.repeat(n);
    if (splice(a, a, all)) at = text.includes('\n') ? a : prev(t, a + all.length);
  }
  function join(from, n) {
    at = from;
    for (let k = 0; k < n; k++) {
      const e = eol(t, at);
      if (e === t.length) return;
      const b = first(t, e + 1);
      splice(e, b, b === eol(t, b) || t[b] === ')' || e === bol(t, at) || /[ \t]/.test(t[e - 1]) ? '' : ' ');
      at = e;
    }
  }

  function run(cmd, again = false) {
    if (cmd.ask) { asked = { ...cmd, by: cmd.ask === '/' ? 1 : -1 }; out.prompt = cmd.ask; return; }
    const { op, cmd: name, count } = cmd, n = count || 1, changes = (op && op !== 'y') || CHANGES.has(name);
    if (locked && (changes || name === '.')) { out.say = 'Another photo is opening. Try again in a moment.'; return; }
    const was = visual() ? { area: span(), lines: mode === 'lines' || cmd.whole } : null;
    if (changes && !again) last = was ? { ...cmd, span: was.lines ? { rows: rowOf(t, was.area[1]) - rowOf(t, was.area[0]) } : { size: was.area[1] - was.area[0] } } : cmd;
    const mine = again ? cmd : changes ? last : cmd;

    if (name === ':') { mode = 'normal'; asked = { ask: ':' }; out.prompt = ':'; return; }
    if (cmd.span && again) { // a change to a selection, done again from here
      const { rows, size } = cmd.span, from = rows === undefined ? at : bol(t, at), to = rows === undefined ? Math.min(t.length, at + size) : eol(t, startOf(t, rowOf(t, at) + rows));
      reshape(cmd, from, to, rows !== undefined, mine);
      want = column();
      return;
    }
    if (was && (op || 'rJpP'.includes(name))) { mode = 'normal'; reshape(cmd, ...was.area, was.lines, mine); settle(); want = column(); return; }

    if (cmd.object) {
      const o = object(t, at, cmd.around, cmd.object);
      if (!o) return;
      if (op) operate(op, o.from, o.to, !!o.lines, mine);
      else if (o.lines || o.to > o.from) { anchor = o.from; at = o.lines ? bol(t, o.to) : prev(t, o.to); mode = o.lines ? 'lines' : 'visual'; }
      settle(); want = column();
      return;
    }
    if (op && cmd.lines) {
      const rows = t.split('\n').length, end = Math.min(rows - 1, rowOf(t, at) + n - 1);
      operate(op, at, startOf(t, end), true, mine);
      if (op !== 'y') want = column();
      return;
    }
    if (cmd.move) {
      const from = at, r = go(cmd, count, op);
      if (!r) { at = from; if (op === 'c' && /^[hlwW]$/.test(cmd.move)) insert(at, mine); return; }
      if (op) {
        at = from;
        const [a, b, lines] = area(r);
        operate(op, a, b, lines, mine);
        if (op === 'y' && lines) at = Math.min(from, r.to);
      } else at = r.to;
      settle();
      if (!r.column || op) want = r.end && !op ? Infinity : column();
      return;
    }
    switch (name) {
      case 'i': insert(at, mine, n); break;
      case 'I': insert(first(t, at), mine, n); break;
      case 'a': insert(Math.min(eol(t, at), next(t, at)), mine, n); break;
      case 'A': insert(eol(t, at), mine, n); break;
      case 'o': case 'O': {
        const below = name === 'o', a = below ? eol(t, at) : bol(t, at), room = below ? newLine(t, a) : `${t.slice(a, first(t, at))}\n`;
        if (splice(a, a, room)) insert(a + room.length - (below ? 0 : 1), mine);
        break;
      }
      case 'p': case 'P': put(name === 'P', n); want = column(); break;
      case 'J': join(at, Math.max(1, n - 1)); want = column(); break;
      case 'r': {
        let to = at;
        for (let k = 0; k < n; k++) { if (to >= eol(t, at)) return; to = next(t, to); }
        if (splice(at, to, cmd.c === '\n' ? '\n' : cmd.c.repeat(n))) at = cmd.c === '\n' ? at + 1 : at + cmd.c.length * (n - 1);
        want = column();
        break;
      }
      case 'u': out.act = 'undo'; out.times = Math.min(n, 100); break;
      case 'C-r': out.act = 'redo'; out.times = Math.min(n, 100); break;
      case 'v': case 'V': {
        const to = name === 'v' ? 'visual' : 'lines';
        if (!visual()) anchor = at;
        mode = mode === to ? 'normal' : to;
        break;
      }
      case '.': if (last) repeat(count); break;
      default:
    }
  }
  /** One that could not be done is not for "." to do again. */
  function attempt(cmd) {
    const was = last;
    run(cmd);
    if (!out.changed && mode !== 'insert') last = was;
  }
  /** A command on a selection. */
  function reshape(cmd, from, to, lines, mine) {
    if (cmd.op) { operate(cmd.op, from, to, lines, mine, cmd.count || 1); return; }
    if (cmd.cmd === 'J') { join(from, Math.max(1, rowOf(t, Math.max(from, to - 1)) - rowOf(t, from))); return; }
    if (cmd.cmd === 'r') { splice(from, to, t.slice(from, to).replace(/[^\n]/gu, () => cmd.c)); at = from; return; }
    const old = t.slice(from, to), { text, lines: whole } = kept; // p: the text that was there is kept instead
    if (!text && !whole) return;
    if (splice(from, to, whole && !lines ? `\n${text}\n` : text)) { at = lines || whole ? first(t, whole && !lines ? from + 1 : from) : prev(t, from + text.length); kept = { text: old, lines }; }
  }
  function repeat(count) {
    const cmd = { ...last, count: count || last.count }, w = last.typed;
    run(cmd, true);
    if (mode !== 'insert') return;
    const n = 'iIaA'.includes(cmd.cmd ?? '-') ? cmd.count || 1 : 1;
    if (w) { const from = Math.max(0, at - w.back), all = w.text.repeat(n); if (splice(from, at, all)) at = from + all.length; }
    typing = null;
    leave();
    last = { ...cmd, typed: w };
  }

  const begin = (text, opt = {}) => { t = text; out = { changed: false }; half = opt.half ?? 12; locked = !!opt.locked; at = Math.min(at, t.length); anchor = Math.min(anchor, t.length); };
  const doing = {
    w: ['save'], q: ['close'], 'q!': ['drop'], wq: ['saveClose'], x: ['saveClose'],
  };

  return {
    get mode() { return mode; },
    get at() { return at; },
    get pending() { return keys.map((k) => (k === ' ' ? 'Space' : k)).join(''); },
    /** What to mark in the text, or null. */
    get query() { return shown ? query : null; },

    /** Another file, or new text from outside: back to normal mode. */
    enter(place, text) { t = text; mode = 'normal'; keys = []; typing = asked = null; at = Math.min(place, t.length); settle(); want = column(); },
    /** The mouse, or keys that are not Vim's, chose something. */
    sync(from, to, text, backward = false) {
      t = text;
      if (mode === 'insert') { at = to; return; }
      keys = [];
      if (from === to) { mode = 'normal'; at = from; settle(); } else { mode = 'visual'; anchor = backward ? prev(t, to) : from; at = backward ? from : prev(t, to); }
      want = column();
    },
    /** opt: { half: rows of half a page, locked: no changes now, caret: in insert mode } */
    press(key, text, opt) {
      begin(text, opt);
      if (mode === 'insert') {
        if (key !== 'Escape') return null;
        at = opt?.caret ?? at;
        leave();
        return finish();
      }
      if (key === 'Escape') { if (!keys.length) mode = 'normal'; keys = []; return finish(); }
      if (key.length > 1 && !SAME[key] && !MOTIONS.has(key) && !COMMANDS.has(key) && [...key].length > 1) return null;
      keys.push(key);
      const cmd = parse(keys, visual());
      if (cmd === MORE) return finish();
      keys = [];
      if (cmd === BAD) return finish();
      if (visual() && cmd.cmd === 'o') { [anchor, at] = [at, anchor]; want = column(); return finish(); }
      attempt(cmd);
      return finish();
    },
    /** The line that was asked for: something to search, or a command. */
    answer(line, text, opt) {
      begin(text, opt);
      const a = asked;
      asked = null;
      if (!a) return finish();
      if (a.ask !== ':') {
        if (line) query = { text: line, word: false, by: a.by }; else if (query) query = { ...query, by: a.by };
        attempt({ ...a, ask: undefined, move: 'n' });
        return finish();
      }
      const c = line.trim().replace(/^:+\s*/, '');
      if (/^\d+$/.test(c) || c === '$') { at = first(t, startOf(t, c === '$' ? Infinity : Math.max(0, +c - 1))); want = column(); } else if (/^noh(l|lsearch)?$/.test(c)) shown = false;
      else if (Object.hasOwn(doing, c)) [out.act] = doing[c];
      else if (c) out.say = `":${c.slice(0, 40)}" is not a command here. Try :w, :q or a line number.`;
      return finish();
    },
    cancel() { asked = null; },
  };
}
