import test from 'node:test';
import assert from 'node:assert/strict';
import { createVim, places } from '../src/lib/vim.js';

const NAMES = { '<Esc>': 'Escape', '<CR>': 'Enter', '<C-r>': 'C-r', '<C-d>': 'C-d', '<Left>': 'ArrowLeft', '<Down>': 'ArrowDown', '<BS>': 'Backspace' };
/** A text with | for the caret, and keys as in Vim's own help. Typing in insert mode is done here, as the browser would. */
function editor(start, opt) {
  const vim = createVim(opt), s = { text: start.replace('|', ''), acts: [], say: '', steps: 0 };
  let caret = start.indexOf('|');
  vim.enter(caret, s.text);
  const take = (r) => { if (r.changed) s.steps++; s.text = r.text; s.sel = r.sel; caret = vim.at; if (r.act) s.acts.push(r.act); if (r.say) s.say = r.say; s.prompt = r.prompt; };
  s.vim = vim;
  s.keys = (keys, more) => {
    for (const k of keys.match(/<[A-Za-z-]+>|[^]/gu)) {
      const key = NAMES[k] ?? k;
      if (s.prompt) { if (key === 'Enter') { const line = s.line ?? ''; s.line = ''; take(vim.answer(line, s.text, more)); } else s.line = (s.line ?? '') + key; continue; }
      const r = vim.press(key, s.text, { caret, half: 2, ...more });
      if (r) { take(r); continue; }
      const put = key === 'Enter' ? '\n' : key;
      if (key === 'Backspace') { s.text = s.text.slice(0, caret - 1) + s.text.slice(caret); caret--; } else { s.text = s.text.slice(0, caret) + put + s.text.slice(caret); caret += put.length; }
    }
    return s;
  };
  s.show = () => `${s.text.slice(0, caret)}|${s.text.slice(caret)}`;
  return s;
}
const check = (from, keys, to) => assert.equal(editor(from).keys(keys).show(), to, `${JSON.stringify(from)} ${keys}`);

test('moving about', () => {
  for (const [from, keys, to] of [
    ['|abc', 'l', 'a|bc'], ['|abc', '9l', 'ab|c'], ['ab|c', 'hh', '|abc'], ['|abc\nd', 'll l', 'ab|c\nd'],
    ['a|bc\nd\nefg', 'j', 'abc\n|d\nefg'], ['ab|c\nd\nefg', 'jj', 'abc\nd\nef|g'], ['ab|c\nd\nefgh', '$jj', 'abc\nd\nefg|h'], ['abc\n|d', 'k<Left>', '|abc\nd'],
    ['|grain: = values.grain', 'w', 'grain|: = values.grain'], ['|grain: = values.grain', '3w', 'grain: = |values.grain'], ['|grain: = values.grain', '2W', 'grain: = |values.grain'],
    ['a b|b', 'b', 'a |bb'], ['a |b', 'b', '|a b'], ['|ab cd', 'e', 'a|b cd'], ['a|b cd', 'e', 'ab c|d'], ['|a.b c', 'E', 'a.|b c'], ['a.b |c', 'B', '|a.b c'],
    ['a\n|\nb', 'w', 'a\n\n|b'], ['|a\n\nb', 'w', 'a\n|\nb'], ['a\n\n|b', 'b', 'a\n|\nb'],
    ['  a|b', '0', '|  ab'], ['  a|b', '^', '  |ab'], ['  |ab', '$', '  a|b'], ['|a\n  b\nc', 'j_', 'a\n  |b\nc'],
    ['|a\nb\n  c', 'G', 'a\nb\n  |c'], ['a\nb\n|c', 'gg', '|a\nb\nc'], ['|a\nb\nc', '2G', 'a\n|b\nc'], ['a\nb\n|c', '2gg', 'a\n|b\nc'],
    ['|a\nb\n\nc', '}', 'a\nb\n|\nc'], ['a\n\nb\n|c', '{', 'a\n|\nb\nc'], ['|a\nb', '}', 'a\n|b'],
    ['|a(b)c(d)', 'fc', 'a(b)|c(d)'], ['|a(b)c(d)', '2f(', 'a(b)c|(d)'], ['|a(b)c(d)', 't(;', 'a(b)|c(d)'], ['a(b)c(|d)', 'F(', 'a(b)c|(d)'], ['a(b)c(|d)', 'F(;', 'a|(b)c(d)'], ['a(b)c(|d)', 'F(;,', 'a(b)c|(d)'], ['abc|d', 'Tb', 'ab|cd'], ['|abc', 'fz', '|abc'],
    ['|= if(max(1, 2), 3)', '%', '= if(max(1, 2), 3|)'], ['= if(max(1, 2), 3|)', '%', '= if|(max(1, 2), 3)'],
    ['|1\n2\n3\n4\n5\n6', '<C-d>', '1\n2\n|3\n4\n5\n6'], ['|a\n  b', '<CR>', 'a\n  |b'], ['a|b', '<BS>', '|ab'],
    ['|😀b', 'l', '😀|b'], ['😀|b', 'h', '|😀b'],
  ]) check(from, keys, to);
});

test('insert, and what it leaves', () => {
  for (const [from, keys, to] of [
    ['a|b', 'iX<Esc>', 'a|Xb'], ['a|b', 'aX<Esc>', 'ab|X'], ['  a|b', 'IX<Esc>', '  |Xab'], ['|ab', 'AX<Esc>', 'ab|X'], ['|', 'aX<Esc>', '|X'],
    ['|ab', '3iX<Esc>', 'XX|Xab'], ['  |a: 1\nb', 'oc: 2<Esc>', '  a: 1\n  c: |2\nb'], ['|look:', 'oc: 2<Esc>', 'look:\n  c: |2'], ['x\n  |a', 'Ob<Esc>', 'x\n  |b\n  a'],
    ['a|b', 'i<Esc>', '|ab'], ['|a\nb', 'Ac<Esc>j', 'ac\n|b'],
  ]) check(from, keys, to);
});

test('d, c, y, > and < with motions, lines and text objects', () => {
  for (const [from, keys, to] of [
    ['|ab cd', 'dw', '|cd'], ['ab |cd\nef', 'dw', 'ab| \nef'], ['|a b c d', '2dw', '|c d'], ['|a b c d', 'd2w', '|c d'], ['|ab cd', 'cwx<Esc>', '|x cd'], ['a|b cd', 'cwx<Esc>', 'a|x cd'], ['|a bc', 'cwx<Esc>', '|x bc'], ['|a b c', '2cwx<Esc>', '|x c'],
    ['ab c|d', 'db', 'ab |d'], ['|ab cd', 'de', '| cd'], ['a|bcd', 'D', '|a'], ['a|bcd', 'Cx<Esc>', 'a|x'], ['ab|cd', 'd0', '|cd'], ['  ab|cd', 'd^', '  |cd'],
    ['a\n|b\nc', 'dd', 'a\n|c'], ['a\n|b', 'dd', '|a'], ['|a', 'dd', '|'], ['|a\nb\nc', '2dd', '|c'], ['|a\nb\nc', 'dj', '|c'], ['a\nb\n|c', 'dk', '|a'], ['a\n|b\nc', 'dG', '|a'], ['a\n|b\nc', 'dgg', '|c'], ['|a', 'dj', '|a'],
    ['  |a: 1\nb', 'ccx<Esc>', '  |x\nb'], ['  a|b', 'Sx<Esc>', '  |x'], ['|abc', 'x', '|bc'], ['|abc', '2x', '|c'], ['ab|c', 'x', 'a|b'], ['ab|c', 'X', 'a|c'], ['|abc', 'sx<Esc>', '|xbc'], ['|', 'x', '|'], ['|', 'sx<Esc>', '|x'],
    ['|a(b)c', 'df)', '|c'], ['|a(b)c', 'dt)', '|)c'], ['a(b|)c', 'dF(', 'a|)c'], ['a|(b)c', 'd%', 'a|c'],
    ['|a\nb\n\nc', 'd}', '|\nc'], ['a|a\nb\n\nc', 'd}', '|a\n\nc'],
    ['ab c|d ef', 'diw', 'ab | ef'], ['ab c|d ef', 'daw', 'ab |ef'], ['ab c|d', 'daw', 'a|b'], ['ab c|d ef', 'ciwx<Esc>', 'ab |x ef'],
    ['a: "x |y" # z', 'ci"q<Esc>', 'a: "|q" # z'], ['a: |b "x"', 'di"', 'a: b "|"'], ['a: "|x" b', 'da"', 'a: |b'], ["'a|b'", "di'", "'|'"],
    ['f(g(1), |2)', 'di(', 'f(|)'], ['f(g(|1), 2)', 'dib', 'f(g(|), 2)'], ['f(g(1|), 2)', 'da)', 'f(g|, 2)'], ['[0, |9]', 'ci[1<Esc>', '[|1]'], ['{ a: |1 }', 'di{', '{|}'], ['a |b', 'di(', 'a |b'], ['a |b (c)', 'di(', 'a b (|)'], ['a\n\n|b', 'dap', '|a'], ['  a|b', 'daw', ' | '],
    ['a\n\nb\n|c\n\nd', 'dip', 'a\n\n|\nd'], ['a\n\nb\n|c\n\nd', 'dap', 'a\n\n|d'],
    ['|a\nb', '>>', '  |a\nb'], ['|a\nb', '2>>', '  |a\n  b'], ['    |a', '<<', '  |a'], ['|a\nb', '>j', '  |a\n  b'], ['|a\n\nb', '>G', '  |a\n\n  b'],
    ['|ab cd', 'ywP', 'ab| ab cd'], ['|a\nb', 'yyp', 'a\n|a\nb'], ['|a\nb', 'yyjp', 'a\nb\n|a'], ['|a\nb', 'yyP', '|a\na\nb'], ['|a\nb', 'yy2p', 'a\n|a\na\nb'], ['|ab', 'xp', 'b|a'], ['a\n|b', 'ykP', '|a\nb\na\nb'], ['|ab', 'Yp', 'ab\n|ab'], ['|ab\n', 'yiwjp', 'ab\na|b'],
    ['|a\n  b', 'J', 'a| b'], ['|a\nb\nc', '3J', 'a b| c'], ['|a\n\nb', 'J', '|a\nb'],
    ['|abc', 'rx', '|xbc'], ['|abc', '2rx', 'x|xc'], ['|abc', '4rx', '|abc'], ['a|bc', 'r<CR>', 'a\n|c'], ['|abc', 'r<Esc>x', '|bc'],
  ]) check(from, keys, to);
});

test('selections', () => {
  for (const [from, keys, to] of [
    ['|abcd', 'vld', '|cd'], ['ab|cd', 'vhd', 'a|d'], ['|ab cd', 'vey$p', 'ab cda|b'], ['|a\nb\nc', 'Vjd', '|c'], ['|a\nb\nc', 'VGd', '|'], ['|a\nb', 'Vyjp', 'a\nb\n|a'],
    ['|ab cd', 'vecx<Esc>', '|x cd'], ['|ab cd ef', 'yiwwviwp', 'ab a|b ef'], ['|abc\ndef', 'vjrx', '|xxx\nxef'], ['|a\nb', 'Vj>', '  |a\n  b'], ['|a\nb\nc', 'VjJ', 'a| b\nc'],
    ['a (b |c)', 'vi(d', 'a (|)'], ['|abc', 'vl<Esc>x', 'a|c'], ['a|bcd', 'vlohd', '|d'], ['|abc', 'vvx', '|bc'], ['a|b\ncd', 'vVd', '|cd'], ['|a b\nc', 'vD', '|c'], ['|a\nb', 'Vcx<Esc>', '|x\nb'],
    ['|a\n\nb', 'Vj>', '  |a\n\nb'], ['a| b', 'vawd', '|a'], ['a\n|\nb', 'vipd', 'a\n|b'],
  ]) check(from, keys, to);
  const s = editor('|abc\nd').keys('vl');
  assert.deepEqual([s.sel, s.vim.mode], [[0, 2], 'visual']);
  assert.deepEqual(s.keys('V').sel, [0, 3]);
  s.vim.sync(1, 3, s.text); assert.equal(s.keys('d').text, 'a\nd');
  s.vim.sync(1, 1, s.text); assert.equal(s.vim.mode, 'normal');
});

test('. does the last change again', () => {
  for (const [from, keys, to] of [
    ['|a b c', 'dw.', '|c'], ['|abcdef', '2x.', '|ef'], ['|abcdef', 'x3.', '|ef'], ['|a\nb\nc', 'dd.', '|c'], ['|a b c', 'cwx<Esc>w.w.', 'x x |x'], ['|a\nb', 'A!<Esc>j.', 'a!\nb|!'], ['|a\nb', 'ix<Esc>j.', 'xa\n|xb'], ['|a', 'ob<Esc>.', 'a\nb\n|b'],
    ['|abcdef', 'vld.', '|ef'], ['|a\nb\nc\nd', 'Vjd.', '|'], ['|a\nb', '>>j.', '  a\n  |b'], ['|abc', 'xdfz.', '|c'], ['|ab ab', 'cwx<BS>y<Esc>w.', 'y |y'],
  ]) check(from, keys, to);
});

test('search: /, ?, n, N, *, and :noh', () => {
  const T = '|contrast: 1\nGrain: 2\ncontrast: 3\ncontrasts: 4';
  const at = (keys, from = T) => { const s = editor(from).keys(keys); return s.show().split('|')[0].split('\n').length; };
  assert.deepEqual(['/grain<CR>', '/contrast<CR>', '/contrast<CR>n', '/contrast<CR>nn', '/contrast<CR>N', '?contrast<CR>', '?contrast<CR>n', '*', '**', '/zzz<CR>'].map((k) => at(k)), [2, 3, 4, 1, 1, 4, 3, 3, 1, 1]);
  assert.equal(at('/Contrast<CR>'), 1, 'a capital only finds capitals');
  assert.equal(at('/Grain<CR>'), 2);
  check('|a b c b', 'd/b<CR>', '|b c b');
  check('|ab cd ab', 'v/cd<CR>d', '|d ab');
  const s = editor(T).keys('/contrast<CR>');
  assert.equal(places(s.text, s.vim.query).length, 3);
  assert.equal(s.keys(':noh<CR>').vim.query, null);
  assert.ok(s.keys('n').vim.query);
  assert.match(editor(T).keys('/zzz<CR>').say, /"zzz" is not in this file/);
  assert.match(editor(T).keys('n').say, /Nothing to search/);
  assert.deepEqual(places('a.b a.b', { text: '.' }), [1, 5], 'a dot is only a dot');
  assert.deepEqual(places('İx x', { text: 'x' }).length <= 2, true);
});

test('commands after a colon, undo and redo', () => {
  assert.deepEqual(editor('|a').keys(':w<CR>:q<CR>:wq<CR>:x<CR>:q!<CR>u<C-r>').acts, ['save', 'close', 'saveClose', 'saveClose', 'drop', 'undo', 'redo']);
  check('|a\nb\nc', ':2<CR>', 'a\n|b\nc'); check('|a\nb\nc', ':$<CR>', 'a\nb\n|c'); check('|a\nb', ':999<CR>', 'a\n|b');
  assert.match(editor('|a').keys(':!rm<CR>').say, /":!rm" is not a command here/);
  assert.equal(editor('|a').keys(':<CR>').say, '');
  assert.deepEqual(editor('|a').keys(':constructor<CR>').acts, []);
});

test('one command is one change; text from one file goes to another', () => {
  assert.equal(editor('|a b c d').keys('3dw').steps, 1);
  assert.equal(editor('|a b c d').keys('cwx<Esc>w.').steps, 2);
  const s = editor('|a\nb').keys('yy');
  s.vim.enter(0, 'other'); s.text = 'other'; assert.equal(s.keys('p').text, 'other\na');
});

test('no changes while locked, too much text is refused, keys that are not Vim\'s pass', () => {
  const s = editor('|abc').keys('x', { locked: true });
  assert.deepEqual([s.text, s.vim.mode], ['abc', 'normal']); assert.match(s.say, /Another photo/);
  assert.equal(editor('|abc').keys('i', { locked: true }).vim.mode, 'normal');
  assert.equal(editor('|abc').keys('yyl', { locked: true }).show(), 'a|bc');
  const full = editor('|abc', { max: 4 }).keys('yyp'); assert.equal(full.text, 'abc'); assert.match(full.say, /as long as it can be/);
  const vim = createVim(); vim.enter(0, 'abc');
  for (const k of ['Tab', 'F1', 'Shift', 'Dead', 'Process']) assert.equal(vim.press(k, 'abc'), null, k);
  assert.ok(vim.press('z', 'abc')); assert.equal(vim.pending, '');
  vim.press('2', 'abc'); vim.press('d', 'abc'); assert.equal(vim.pending, '2d'); vim.press('Escape', 'abc'); assert.equal(vim.pending, '');
});

test('any keys on any text: it never breaks', () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const KEYS = [...'hjklwbeWBE0^$gG{}fFtT;,%nN*#iaIAoOxXrsSCDdcyYpPJ><uvV."(23', 'Escape', 'Escape', 'Enter', 'C-d', 'C-u', 'ArrowUp', ' '];
  for (let round = 0; round < 400; round++) {
    let text = ['', '\n', 'a', 'a: (b "c")\n\n  d: [1, 2]\n', '😀 é\n\t晴\n\n'][round % 5];
    const vim = createVim({ max: 500 }); vim.enter(0, text);
    for (let i = 0; i < 60; i++) {
      const key = KEYS[rnd(KEYS.length)], r = vim.press(key, text);
      if (r) { text = r.text; assert.ok(r.sel[0] >= 0 && r.sel[0] <= r.sel[1] && r.sel[1] <= text.length, key); } else text = text.slice(0, vim.at) + text.slice(vim.at);
      assert.ok(vim.at >= 0 && vim.at <= text.length && Number.isInteger(vim.at)); assert.ok(text.length <= 500);
    }
  }
});
