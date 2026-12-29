<script>
  // A plain text field over a coloured copy of its text. The browser does the
  // typing, selecting and reading aloud; this adds colours, suggestions and a
  // few keys. No outside code, and nothing the CSP would have to allow.
  import { onMount, tick } from 'svelte';
  import { MAX_TEXT } from './code.js';
  import { places } from './vim.js';
  import { changedAt, colour, complete, indentLines, newLine } from './editor.js';

  // vim: the state of the Vim keys (see vim.js), or null for plain typing. onact: 'save', 'close' ... from Vim.
  let { value, errors = [], values = [], files = [], locked = false, place, onplace, oncaret, onchange, oncommit, onundo, onredo, vim = null, onvim, onact, onsay } = $props();

  let field, popup = $state.raw(null); // { from, items, row, column }
  let chosen = $state(0);
  let row = $state(1); // the line the caret is on
  let still = $state(false); // Vim's normal and visual mode: keys are commands, not text
  let ask = $state.raw(null); // '/', '?' or ':', while Vim asks for a line
  let block = $state.raw(null), query = $state.raw(null); // Vim's caret: { left, top, width }; what to mark
  let fresh = true; // the next letter starts a new undo step
  let shown = [0, 0]; // the selection Vim made
  const lines = $derived(value.split('\n'));
  const bad = $derived(new Map(errors.map((e) => [e.line, e.message])));

  // Text that changed elsewhere (undo, a slider): the caret goes to the change.
  $effect(() => {
    if (!field || field.value === value) return;
    let at = changedAt(field.value, value);
    if (vim) { const was = field.value; at = 0; while (at < was.length && was[at] === value[at]) at++; }
    field.value = value;
    popup = null;
    fresh = true;
    if (vim) { vim.enter(at, value); report([vim.at, vim.at]); if (document.activeElement === field) moved(); } else if (document.activeElement === field) field.setSelectionRange(at, at);
  });

  /** Where the caret is, for the status bar, and for coming back to this file. */
  function moved() {
    if (still) follow();
    const at = caretAt(), before = field.value.slice(0, at).split('\n');
    row = before.length;
    oncaret({ line: row, column: before.at(-1).length + 1 });
    onplace({ at, top: field.closest('.editor').scrollTop });
  }
  const caretAt = () => (still ? vim.at : field.selectionEnd);
  onMount(() => {
    if (place) { field.setSelectionRange(place.at, place.at); field.closest('.editor').scrollTop = place.top; } else field.setSelectionRange(0, 0);
    if (vim) start();
    moved();
  });

  // ---- Vim keys ----------------------------------------------------------------------
  function start() { vim.enter(field.selectionEnd, field.value); fresh = true; report([vim.at, vim.at]); }
  function stop() { still = false; ask = block = query = null; onvim(null); }
  let was = null;
  $effect(() => { // turned on or off while a file is open
    if (vim === was) return;
    was = vim;
    if (!field) return;
    if (vim) { start(); moved(); } else stop();
  });
  /** Shows what Vim's state is now. */
  function report(sel) {
    still = vim.mode !== 'insert';
    field.setSelectionRange(...sel, vim.at === sel[0] ? 'backward' : 'forward');
    shown = sel;
    query = vim.query;
    onvim({ mode: vim.mode, keys: vim.pending });
  }
  /** The mouse or the browser changed the selection. */
  function follow() {
    const { selectionStart: a, selectionEnd: b } = field;
    if (a === shown[0] && b === shown[1]) return;
    vim.sync(a, b, field.value, field.selectionDirection === 'backward');
    if (a === b) report([vim.at, vim.at]); else { shown = [a, b]; onvim({ mode: vim.mode, keys: '' }); }
    draw();
  }
  function take(r) {
    if (r.changed) {
      field.value = r.text;
      onchange(r.text, fresh ? 'step' : 'join');
    }
    // What is typed after "cw" belongs to it; after "i" it is a step of its own.
    if (vim.mode === 'insert') fresh = !r.changed; else fresh = true;
    report(r.sel);
    if (r.prompt) ask = r.prompt;
    if (r.say) onsay(r.say);
    showCaret();
    if (r.act === 'undo' || r.act === 'redo') for (let i = 0; i < r.times; i++) (r.act === 'undo' ? onundo : onredo)();
    else if (r.act) onact(r.act);
  }
  const options = () => ({ caret: field.selectionEnd, locked, half: Math.max(1, Math.floor(field.closest('.editor').clientHeight / 40)) });
  /** A key as Vim calls it, or null when it is the browser's or the app's. */
  function named(e) {
    const mac = /Mac|iP/.test(navigator.platform), one = [...e.key].length === 1, typed = one && e.altKey && (mac || e.ctrlKey); // [ and { need Alt on some keyboards
    if (e.metaKey || (e.altKey && !typed)) return null;
    if (e.ctrlKey && !typed) return { '[': 'Escape', c: null, r: 'C-r', d: 'C-d', u: 'C-u' }[e.key.toLowerCase()] ?? null;
    if (e.shiftKey && /^(Arrow|Home|End)/.test(e.key)) return null; // selects, as everywhere
    return e.key;
  }
  /** true when the key was for Vim. */
  function vimKey(e) {
    const k = named(e);
    if (k === null || (vim.mode === 'insert' && k !== 'Escape')) return false;
    if (still) follow();
    const r = vim.press(k, field.value, options());
    if (!r) return false;
    e.preventDefault();
    popup = null;
    leaving = true; // Tab moves on
    take(r);
    return true;
  }
  /** The line Vim asked for. null: never mind. */
  function answer(line) {
    ask = null;
    field.focus();
    if (line === null) vim.cancel(); else take(vim.answer(line, field.value, options()));
  }
  function askKey(e) {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    const none = e.key === 'Backspace' && !e.currentTarget.value;
    if (e.key === 'Enter') { e.preventDefault(); answer(e.currentTarget.value); } else if (e.key === 'Escape' || none || (e.ctrlKey && e.key === '[')) { e.preventDefault(); answer(null); }
  }
  /** Text from the clipboard, in normal mode too. */
  function paste(e) {
    if (!still || locked) return;
    const text = e.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n');
    if (!text) return;
    e.preventDefault(); e.stopPropagation();
    const { selectionStart: a, selectionEnd: b } = field, v = field.value;
    if (v.length + text.length > MAX_TEXT) return;
    const now = v.slice(0, a) + text + v.slice(b);
    field.value = now;
    onchange(now, 'step');
    vim.enter(a + text.length - 1, now);
    report([vim.at, vim.at]);
    showCaret();
  }

  /** The place of some letters of a line on the screen: letters can be wider than others. */
  function rangeOf(from, to) {
    const all = field.value, a = all.lastIndexOf('\n', from - 1) + 1, line = field.parentElement.querySelector('pre').children[from ? all.slice(0, from).split('\n').length - 1 : 0];
    if (!line) return null;
    const range = document.createRange(), walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let left = (from ? a : 0), begun = false;
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const end = left + n.length;
      if (!begun && from < end) { range.setStart(n, from - left); begun = true; }
      if (begun && to <= end) { range.setEnd(n, to - left); return range; }
      left = end;
    }
    return null;
  }
  async function draw() {
    await tick();
    if (!field || !still) { block = null; return; }
    const at = vim.at, before = field.value.slice(0, at).split('\n'), wide = field.value.codePointAt(at) > 0xffff ? 2 : 1;
    const end = field.value[at] === '\n' || at >= field.value.length, column = before.at(-1).length;
    const box = end && !column ? null : rangeOf(end ? at - 1 : at, end ? at : at + wide)?.getBoundingClientRect(), paper = field.parentElement.getBoundingClientRect();
    block = { top: before.length - 1, left: box ? (end ? box.right : box.left) - paper.left : null, width: box && !end ? box.width : null };
  }
  // Found text is marked without touching the page's elements.
  $effect(() => {
    if (!query || !globalThis.CSS?.highlights) return;
    const marks = places(value, query).slice(0, 500).map((i) => rangeOf(i, i + query.text.length)).filter(Boolean);
    CSS.highlights.set('found', new Highlight(...marks));
    return () => CSS.highlights.delete('found');
  });

  function put(from, to, insert, caret = from + insert.length, end = caret) {
    if (field.value.length - (to - from) + insert.length > MAX_TEXT) return;
    field.setRangeText(insert, from, to, 'end');
    field.setSelectionRange(caret, end);
    changed();
    showCaret();
  }
  /** With Vim, all that is typed until Esc is one step for undo. */
  function changed() {
    onchange(field.value, vim ? (fresh ? 'step' : 'join') : undefined);
    fresh = false;
  }
  /** Browsers scroll to the caret by themselves, but not always by the whole line. */
  async function showCaret() {
    await tick();
    if (!field) return;
    draw();
    const row = field.value.slice(0, caretAt()).split('\n').length;
    field.closest('.editor').querySelector(`[data-line="${row}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    moved();
  }

  function suggest(asked = false) {
    const at = field.selectionStart, found = at === field.selectionEnd ? complete(field.value, at, { values, files, asked }) : null;
    chosen = 0;
    const before = field.value.slice(0, found?.from ?? 0).split('\n');
    popup = found && { ...found, row: before.length, column: before.at(-1).length };
  }
  async function accept(item) {
    put(popup.from, field.selectionStart, item.insert);
    popup = null;
    field.focus();
    if (/[.\n ]$/.test(item.insert) && !item.insert.endsWith(': ')) { await tick(); suggest(item.insert.endsWith('.') || item.insert.includes('\n')); }
  }

  let leaving = false; // after Esc, Tab moves on instead of indenting
  function key(e) {
    e.stopPropagation(); // the app has single-letter shortcuts
    if (vim && !e.isComposing && !(e.keyCode === 229 && !still) && vimKey(e)) return;
    if (e.isComposing || (locked && !(e.metaKey || e.ctrlKey || e.altKey))) return;
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), { selectionStart: a, selectionEnd: b } = field;
    if (popup) {
      const n = popup.items.length;
      if (k === 'arrowdown' || k === 'arrowup') { e.preventDefault(); chosen = (chosen + (k === 'arrowdown' ? 1 : n - 1)) % n; return; }
      if (k === 'enter' || k === 'tab') { e.preventDefault(); accept(popup.items[chosen]); return; }
      if (k === 'escape') { popup = null; return; }
    }
    if (mod && k === 'z') { e.preventDefault(); (e.shiftKey ? onredo : onundo)(); }
    else if (mod && k === 'y') { e.preventDefault(); onredo(); }
    else if (e.ctrlKey && k === ' ' && !still) { e.preventDefault(); suggest(true); }
    else if (mod || e.altKey || still) return;
    else if (k === 'escape') { leaving = true; return; }
    else if (k === 'enter') { e.preventDefault(); put(a, b, newLine(field.value, a)); }
    else if (k === 'tab' && !leaving) {
      e.preventDefault();
      if (a === b && !e.shiftKey) put(a, b, '  ');
      else {
        const r = indentLines(field.value, a, b, e.shiftKey), by = r.insert.length - (r.to - r.from);
        put(r.from, r.to, r.insert, a === b ? Math.max(r.from, a + by) : r.from, a === b ? undefined : r.from + r.insert.length);
      }
    }
    leaving = false;
  }

  export function focus() { field.focus(); field.setSelectionRange(field.selectionStart, field.selectionEnd, field.selectionDirection); }
  export function goTo(line, column) {
    const at = value.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1;
    field.focus();
    field.setSelectionRange(at, at);
    if (vim) start();
    draw();
    field.closest('.editor').querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'nearest' });
    moved();
  }
  const keepInView = (on) => (el) => { if (on) el.scrollIntoView({ block: 'nearest' }); };
</script>

<div class="editor">
  <div class="gutter" aria-hidden="true">{#each lines as _, i (i)}<div class={{ bad: bad.has(i + 1), here: row === i + 1 }} data-line={i + 1} title={bad.get(i + 1)}>{i + 1}</div>{/each}</div>
  <div class="paper">
    <pre aria-hidden="true">{#each lines as line, i (i)}<div class={{ bad: bad.has(i + 1), here: row === i + 1 }}>{#each colour(line) as [kind, text], k (k)}<span class={k === 0 && !text.trim() ? 'indent' : kind}>{text}</span>{/each}{'\n'}</div>{/each}</pre>
    <textarea bind:this={field} maxlength={MAX_TEXT} readonly={locked || still} aria-label="Code" aria-invalid={errors.length > 0} aria-describedby="code-problems" aria-autocomplete="list" aria-controls={popup ? 'code-suggestions' : undefined} aria-activedescendant={popup ? `code-suggestion-${chosen}` : undefined}
      wrap="off" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" {@attach (el) => { el.value = value; }}
      class={{ still }} onpaste={paste} oninput={() => { changed(); showCaret(); suggest(); }} onkeydown={key} onkeyup={(e) => { e.stopPropagation(); moved(); }} onpointerup={moved} onpointerdown={() => (popup = null)} onblur={() => { popup = null; leaving = false; fresh = true; oncommit(); }}></textarea>
    {#if block}<div class="vim-caret" aria-hidden="true" style:top={`calc(${block.top} * var(--line) + 0.5rem)`} style:left={block.left === null ? '0.6rem' : `${block.left}px`} style:width={block.width ? `${block.width}px` : '1ch'}></div>{/if}
    {#if popup}
      <ul id="code-suggestions" role="listbox" aria-label="Suggestions" style:top={`calc(${popup.row} * var(--line) + 0.5rem)`} style:left={`${popup.column}ch`}>
        {#each popup.items as item, i (item.label)}
          <li id={`code-suggestion-${i}`} role="option" aria-selected={i === chosen} class={{ on: i === chosen }} {@attach keepInView(i === chosen)} onmousedown={(e) => e.preventDefault()} onclick={() => accept(item)}><span>{item.label}</span><small>{item.note}</small></li>
        {/each}
      </ul>
    {/if}
  </div>
</div>
{#if ask}
  <label class="ask"><span aria-hidden="true">{ask}</span><input type="text" {@attach (el) => el.focus()} maxlength="200" aria-label={ask === ':' ? 'Vim command' : ask === '/' ? 'Search' : 'Search backwards'} autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" onkeydown={askKey} onblur={() => { if (ask) { ask = null; vim?.cancel(); } }} /></label>
{/if}

<style>
  .editor { --line: 20px; display: grid; grid-template-columns: auto minmax(0, 1fr); overflow: auto; height: 100%; font: 13px/20px var(--mono); background: var(--field); overscroll-behavior: contain; }
  .gutter { position: sticky; left: 0; z-index: 1; padding: 0.5rem 0.5rem 0.5rem 0.7rem; text-align: right; color: var(--muted); background: var(--field); user-select: none; -webkit-user-select: none; }
  .gutter .bad { color: var(--paper); background: var(--bad); margin: 0 -0.5rem 0 -0.7rem; padding: 0 0.5rem 0 0.7rem; }
  .paper { position: relative; display: grid; width: max-content; min-width: 100%; }
  pre, textarea { grid-area: 1 / 1; margin: 0; padding: 0.5rem 0; border: 0; font: inherit; letter-spacing: 0; tab-size: 2; white-space: pre; }
  pre { color: var(--ink); pointer-events: none; padding-bottom: 3rem; }
  pre div { height: var(--line); padding: 0 1.5rem 0 0.6rem; }
  pre .here { background: color-mix(in srgb, var(--ink) 4.5%, transparent); }
  .gutter .here:not(.bad) { color: var(--ink); }
  .indent { background: repeating-linear-gradient(90deg, var(--rule) 0 1px, transparent 1px 2ch); }
  pre .bad { background: color-mix(in srgb, var(--bad) 9%, transparent); }
  textarea { position: absolute; inset: 0; width: 100%; height: 100%; padding-left: 0.6rem; resize: none; overflow: hidden; background: none; color: transparent; caret-color: var(--ink); outline: none; }
  textarea.still { caret-color: transparent; }
  .vim-caret { position: absolute; height: var(--line); outline: 1px solid var(--ink); outline-offset: -1px; pointer-events: none; }
  textarea:focus ~ .vim-caret { background: color-mix(in srgb, var(--ink) 32%, transparent); }
  pre :global(::highlight(found)) { background: var(--found); }
  .ask { position: absolute; z-index: 3; left: 0; right: 0; bottom: 0; display: flex; align-items: center; gap: 0.3rem; padding: 0.15rem 0.9rem; border-top: 1px solid var(--ink); background: var(--paper); font: 13px/20px var(--mono); }
  .ask input { flex: 1; min-width: 0; padding: 0.1rem 0; border: 0; outline: 0; background: none; font: inherit; }
  textarea::selection { background: color-mix(in srgb, var(--ink) 18%, transparent); }
  .key { -webkit-text-stroke: 0.35px currentColor; } /* bold letters could be wider than the ones being typed */
  .note { color: var(--code-note); font-style: italic; }
  .num { color: var(--code-number); }
  .text { color: var(--code-text); }
  .name { color: var(--code-name); }
  .ref { color: var(--code-ref); }
  .op { color: var(--code-sign); }
  ul { position: absolute; z-index: 2; margin: 0 0 0 0.4rem; padding: 0; list-style: none; min-width: 13rem; max-height: calc(8 * 1.6rem); overflow-y: auto; background: var(--paper); border: 1px solid var(--ink); }
  li { display: flex; justify-content: space-between; gap: 1rem; padding: 0.15rem 0.5rem; cursor: pointer; line-height: 1.3rem; }
  li small { color: var(--muted); font-size: 0.72rem; }
  li.on { background: var(--ink); color: var(--paper); }
  li.on small { color: inherit; }
  :global([data-text='large']) .editor { font-size: 15px; --line: 23px; line-height: 23px; }
  @media (max-width: 820px) { .editor, :global([data-text='large']) .editor { font-size: 16px; --line: 24px; line-height: 24px; } }
</style>
