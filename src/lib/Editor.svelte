<script>
  // A plain text field over a coloured copy of its text. The browser does the
  // typing, selecting and reading aloud; this adds colours, suggestions and a
  // few keys. No outside code, and nothing the CSP would have to allow.
  import { onMount, tick } from 'svelte';
  import { MAX_TEXT } from './code.js';
  import { changedAt, colour, complete, indentLines, newLine } from './editor.js';

  let { value, errors = [], values = [], files = [], locked = false, place, onplace, oncaret, onchange, oncommit, onundo, onredo } = $props();

  let field, popup = $state.raw(null); // { from, items, row, column }
  let chosen = $state(0);
  let row = $state(1); // the line the caret is on
  const lines = $derived(value.split('\n'));
  const bad = $derived(new Map(errors.map((e) => [e.line, e.message])));

  // Text that changed elsewhere (undo, a slider): the caret goes to the change.
  $effect(() => {
    if (!field || field.value === value) return;
    const at = changedAt(field.value, value);
    field.value = value;
    popup = null;
    if (document.activeElement === field) field.setSelectionRange(at, at);
  });

  /** Where the caret is, for the status bar, and for coming back to this file. */
  function moved() {
    const at = field.selectionEnd, before = field.value.slice(0, at).split('\n');
    row = before.length;
    oncaret({ line: row, column: before.at(-1).length + 1 });
    onplace({ at, top: field.closest('.editor').scrollTop });
  }
  onMount(() => {
    if (place) { field.setSelectionRange(place.at, place.at); field.closest('.editor').scrollTop = place.top; } else field.setSelectionRange(0, 0);
    moved();
  });

  function put(from, to, insert, caret = from + insert.length, end = caret) {
    if (field.value.length - (to - from) + insert.length > MAX_TEXT) return;
    field.setRangeText(insert, from, to, 'end');
    field.setSelectionRange(caret, end);
    onchange(field.value);
    showCaret();
  }
  /** Browsers scroll to the caret by themselves, but not always by the whole line. */
  async function showCaret() {
    await tick();
    if (!field) return;
    const row = field.value.slice(0, field.selectionEnd).split('\n').length;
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
    else if (e.ctrlKey && k === ' ') { e.preventDefault(); suggest(true); }
    else if (mod || e.altKey) return;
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

  export function focus() { field.focus(); }
  export function goTo(line, column) {
    const at = value.split('\n').slice(0, line - 1).reduce((n, l) => n + l.length + 1, 0) + column - 1;
    field.focus();
    field.setSelectionRange(at, at);
    field.closest('.editor').querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'nearest' });
    moved();
  }
  const keepInView = (on) => (el) => { if (on) el.scrollIntoView({ block: 'nearest' }); };
</script>

<div class="editor">
  <div class="gutter" aria-hidden="true">{#each lines as _, i (i)}<div class={{ bad: bad.has(i + 1), here: row === i + 1 }} data-line={i + 1} title={bad.get(i + 1)}>{i + 1}</div>{/each}</div>
  <div class="paper">
    <pre aria-hidden="true">{#each lines as line, i (i)}<div class={{ bad: bad.has(i + 1), here: row === i + 1 }}>{#each colour(line) as [kind, text], k (k)}<span class={k === 0 && !text.trim() ? 'indent' : kind}>{text}</span>{/each}{'\n'}</div>{/each}</pre>
    <textarea bind:this={field} maxlength={MAX_TEXT} readonly={locked} aria-label="Code" aria-invalid={errors.length > 0} aria-describedby="code-problems" aria-autocomplete="list" aria-controls={popup ? 'code-suggestions' : undefined} aria-activedescendant={popup ? `code-suggestion-${chosen}` : undefined}
      wrap="off" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" {@attach (el) => { el.value = value; }}
      oninput={() => { onchange(field.value); showCaret(); suggest(); }} onkeydown={key} onkeyup={(e) => { e.stopPropagation(); moved(); }} onpointerup={moved} onpointerdown={() => (popup = null)} onblur={() => { popup = null; leaving = false; oncommit(); }}></textarea>
    {#if popup}
      <ul id="code-suggestions" role="listbox" aria-label="Suggestions" style:top={`calc(${popup.row} * var(--line) + 0.5rem)`} style:left={`${popup.column}ch`}>
        {#each popup.items as item, i (item.label)}
          <li id={`code-suggestion-${i}`} role="option" aria-selected={i === chosen} class={{ on: i === chosen }} {@attach keepInView(i === chosen)} onmousedown={(e) => e.preventDefault()} onclick={() => accept(item)}><span>{item.label}</span><small>{item.note}</small></li>
        {/each}
      </ul>
    {/if}
  </div>
</div>

<style>
  .editor { --line: 20px; display: grid; grid-template-columns: auto minmax(0, 1fr); overflow: auto; height: 100%; font: 13px/20px var(--mono); background: #fbfaf7; overscroll-behavior: contain; }
  .gutter { position: sticky; left: 0; z-index: 1; padding: 0.5rem 0.5rem 0.5rem 0.7rem; text-align: right; color: var(--muted); background: #fbfaf7; user-select: none; -webkit-user-select: none; }
  .gutter .bad { color: var(--paper); background: #8a1c12; margin: 0 -0.5rem 0 -0.7rem; padding: 0 0.5rem 0 0.7rem; }
  .paper { position: relative; display: grid; width: max-content; min-width: 100%; }
  pre, textarea { grid-area: 1 / 1; margin: 0; padding: 0.5rem 0; border: 0; font: inherit; letter-spacing: 0; tab-size: 2; white-space: pre; }
  pre { color: var(--ink); pointer-events: none; padding-bottom: 3rem; }
  pre div { height: var(--line); padding: 0 1.5rem 0 0.6rem; }
  pre .here { background: rgba(17, 17, 16, 0.045); }
  .gutter .here:not(.bad) { color: var(--ink); }
  .indent { background: repeating-linear-gradient(90deg, var(--rule) 0 1px, transparent 1px 2ch); }
  pre .bad { background: rgba(138, 28, 18, 0.09); }
  textarea { position: absolute; inset: 0; width: 100%; height: 100%; padding-left: 0.6rem; resize: none; overflow: hidden; background: none; color: transparent; caret-color: var(--ink); outline: none; }
  textarea::selection { background: rgba(17, 17, 16, 0.18); }
  .key { -webkit-text-stroke: 0.35px currentColor; } /* bold letters could be wider than the ones being typed */
  .note { color: #77756e; font-style: italic; }
  .num { color: #9a4310; }
  .text { color: #3d6b2f; }
  .name { color: #6b2f7a; }
  .ref { color: #1c5088; }
  .op { color: #55534d; }
  ul { position: absolute; z-index: 2; margin: 0 0 0 0.4rem; padding: 0; list-style: none; min-width: 13rem; max-height: calc(8 * 1.6rem); overflow-y: auto; background: var(--paper); border: 1px solid var(--ink); }
  li { display: flex; justify-content: space-between; gap: 1rem; padding: 0.15rem 0.5rem; cursor: pointer; line-height: 1.3rem; }
  li small { color: var(--muted); font-size: 0.72rem; }
  li.on { background: var(--ink); color: var(--paper); }
  li.on small { color: inherit; }
  @media (max-width: 820px) { .editor { font-size: 16px; --line: 24px; line-height: 24px; } }
</style>
