<script>
  // IDE mode: files on the left, tabs and code in the middle, the photo on the
  // right (App draws that). See code.js and workspace.js.
  //
  // The first tab is the code of the open photo. Other tabs are files: they
  // change the photo when it extends them and they are saved, or when put on it.
  import { tick } from 'svelte';
  import { MAX_TEXT, UNTITLED, cleanPath, loadFiles, mark, runCode, storeFiles } from './code.js';
  import { EXAMPLES } from './examples.js';
  import { download } from './exporter.js';
  import { pathAt } from './editor.js';
  import { histories, loadWork, places, search, storeWork, tree } from './workspace.js';
  import Editor from './Editor.svelte';
  import Palette from './Palette.svelte';
  import Values from './Values.svelte';

  // ran: what runCode() says about the photo's code. stale: the sliders moved while it had mistakes.
  // known: see code.js. locked: another photo is opening.
  let { file, text, known: seen, ran, values, facts, stale, narrow, locked, files = $bindable(), work = $bindable(), bar = $bindable(), palette = $bindable(), commands,
    onchange, onvalue, oncommit, onimport, onuse, onknown, onsaved, onfresh, onundo, onredo, onnotice, onerror } = $props();

  let editor = $state(), fileInput;
  // work: { open, drafts, active, unkept }. active: the file in front, null for the
  // photo's own. unkept: the browser would not store the drafts.
  let side = $state('files'); // 'files' | 'search' | ''
  let low = $state('problems'); // 'problems' | 'photo'
  let naming = $state.raw(null); // { what: 'new' | 'save', value }
  let words = $state('');
  let caret = $state.raw({ line: 1, column: 1 });

  const all = $derived({ ...EXAMPLES, ...files });
  const exists = (p) => Object.hasOwn(all, p) || Object.hasOwn(work.drafts, p);
  const textOf = (p) => (p === file ? text : work.drafts[p] ?? all[p] ?? '');
  const current = $derived(work.active && exists(work.active) ? work.active : file);
  const onPhoto = $derived(current === file);
  const now = $derived(textOf(current));
  const said = $derived(onPhoto ? ran : runCode({ file: current, text: now, values: {} }, facts, all));
  const tabs = $derived([...new Set([file, ...work.open.filter(exists)])]);
  const shelf = $derived([...new Set([...Object.keys(all), ...Object.keys(work.drafts)])].sort());
  const dirty = (p) => (p === file ? file !== UNTITLED && all[p] !== text : Object.hasOwn(work.drafts, p) && work.drafts[p] !== all[p]);
  const short = (p) => { const n = p.split('/').at(-1); return tabs.filter((t) => t.split('/').at(-1) === n).length > 1 ? p : n; };
  const found = $derived(side === 'search' ? search(Object.fromEntries([...new Set([...shelf, file])].map((p) => [p, textOf(p)])), words) : []);
  const crumbs = $derived.by(() => { const lines = now.split('\n'), row = Math.min(caret.line, lines.length) - 1, own = /^\s*(\w+)\s*:/.exec(lines[row])?.[1]; return [...pathAt(lines, row), ...(own ? [own] : [])]; });
  const known = $derived(Object.entries(facts).filter(([, v]) => v !== null));
  const show = (k, v) => (typeof v !== 'number' ? String(v) : k === 'shutter' && v < 0.5 ? `1/${Math.round(1 / v)}` : String(+v.toFixed(2)));
  $effect(() => {
    now; // a file's steps change with its text
    const h = onPhoto ? null : histories.get(current);
    bar = { ...caret, problems: said.errors.length, file: !onPhoto, past: !!h?.past.length, future: !!h?.future.length };
  });
  // The photo took this file, or another photo that has it came up.
  $effect(() => { if (work.active === file) work = { ...work, active: null }; });

  $effect(() => { side = narrow ? '' : 'files'; }); // on a phone the files cover the code

  /** Nothing has the focus, so letters would be shortcuts of the app: back to the code. */
  export async function refocus() {
    await tick();
    const at = document.activeElement;
    if (!narrow && (!at || at === document.body || at.disabled)) editor?.focus();
  }

  /** Drafts as stored now: another browser tab may just have added some. */
  const drafts = () => (work.unkept ? work.drafts : loadWork(localStorage).drafts);
  function setWork(patch) {
    work = { ...work, drafts: drafts(), ...patch };
    const kept = storeWork(localStorage, work);
    if (!kept && patch.drafts) onerror('This browser would not keep unsaved text. Save the file or download it.');
    work = { ...work, unkept: !kept && Object.keys(work.drafts).length > 0 };
  }
  /** One draft, or undefined for none. */
  function setDraft(path, v, patch = {}) {
    const rest = without(drafts(), path);
    setWork({ ...patch, drafts: v === undefined ? rest : { ...rest, [path]: v } });
  }
  const front = (path) => { work = { ...work, active: path === file ? null : path }; };
  function without(o, k) { const { [k]: _, ...rest } = o; return rest; }

  async function go(path, line, column) {
    if (path !== file && !work.open.includes(path)) setWork({ open: [...work.open, path] });
    front(path);
    if (narrow) side = '';
    await tick();
    if (line) editor.goTo(line, column ?? 1); else if (!narrow) editor.focus();
  }
  function close(path) {
    if (path === file || (dirty(path) && !confirm(`Close "${path}" without saving? Your changes to it are lost.`))) return;
    const i = tabs.indexOf(path);
    if (path === current) front(tabs[i + 1] ?? tabs[i - 1]);
    histories.delete(path); places.delete(path);
    setDraft(path, undefined, { open: work.open.filter((p) => p !== path) });
    refocus();
  }

  // ---- typing in a file that is not the photo's: it has its own undo -------------
  const history = () => { if (!histories.has(current)) histories.set(current, { past: [], future: [], at: 0 }); return histories.get(current); };
  function edit(v) {
    if (onPhoto) { onchange(v); return; }
    const h = history(), t = Date.now();
    if (t - h.at > 600) h.past = [...h.past.slice(-99), now];
    h.at = t; h.future = [];
    setDraft(current, v);
  }
  function turn(from, to) {
    const h = history(), v = h[from].pop();
    if (v === undefined) return;
    h[to].push(now); h.at = 0;
    setDraft(current, v);
  }
  // Undo can bring another file to the front, with a new text field.
  const keeping = (run) => () => { const typing = document.activeElement?.matches('.editor textarea'); run(); if (typing) refocus(); };
  const undo = keeping(() => (onPhoto ? onundo() : turn('past', 'future'))), redo = keeping(() => (onPhoto ? onredo() : turn('future', 'past')));

  // ---- files ---------------------------------------------------------------------
  /** changes: { path: text, or null to delete }. On top of what is stored now: another browser tab may have saved too. */
  function store(changes) {
    const next = Object.fromEntries(Object.entries({ ...loadFiles(localStorage), ...changes }).filter(([, t]) => t !== null));
    const why = storeFiles(localStorage, next);
    if (why) { onerror(why); return false; }
    files = next;
    return true;
  }
  function save() {
    if (onPhoto && file === UNTITLED) { ask('save'); return; }
    const path = current;
    if (onPhoto) {
      const newer = (t) => t !== undefined && t !== now && !seen.includes(mark(t));
      if ((newer(all[path]) || newer(work.drafts[path])) && !confirm(`"${path}" was changed since this photo took it. Replace it with the code of this photo?`)) return;
    }
    if (!store({ [path]: now })) return;
    setDraft(path);
    if (onPhoto) onknown([mark(now)]);
    const used = !onPhoto && ran.uses.includes(path);
    if (used) onsaved();
    onnotice(`Saved ${path} in this browser.${used ? ' This photo uses it, so it follows.' : ''}`);
    refocus();
  }
  async function ask(what) {
    if (what === 'save' && naming?.what === 'save' && document.activeElement?.id === 'code-name') { named(); return; }
    side = 'files';
    naming = { what, value: what === 'save' && current !== UNTITLED ? current : '' };
    await tick();
    document.getElementById('code-name')?.select();
  }
  function named() {
    const path = cleanPath(naming.value), { what } = naming, taken = path && exists(path);
    if (!path || path === UNTITLED) { onnotice('Type another name for the file.'); return; }
    if (what === 'new' && taken) { onnotice(`There is already a file "${path}".`); return; }
    if (what === 'save' && taken && (all[path] !== now || (path !== current && dirty(path))) && !confirm(`Replace the file "${path}"?`)) return;
    const body = what === 'new' ? `pandora: 1\nname: ${path.split('/').at(-1).replace(/\.ya?ml$/i, '').replace(/[^\p{L}\p{N} -]/gu, ' ').trim().slice(0, 40) || 'My look'}\n\nlook:\n  contrast: 0\n` : now;
    if (!store({ [path]: body })) return;
    naming = null;
    setDraft(path);
    if (what === 'save' && onPhoto) { onchange(body, { file: path, known: [mark(body)] }); oncommit(); refocus(); } else {
      if (ran.uses.includes(path)) onsaved();
      go(path);
    }
    onnotice(`Saved ${path} in this browser.`);
  }
  function remove() {
    const path = current, back = Object.hasOwn(EXAMPLES, path);
    if (!confirm(back ? `Throw away your copy of "${path}"? The example it came from stays.` : `Delete the file "${path}"?${onPhoto ? ' This photo keeps its look.' : ''}`)) return;
    if (!store({ [path]: null })) return;
    if (!onPhoto && !back) front(file);
    setDraft(path, undefined, back ? {} : { open: work.open.filter((p) => p !== path) });
    if (ran.uses.includes(path)) onsaved();
    onnotice(`Deleted ${back ? 'your copy of ' : ''}${path}.`);
    refocus();
  }
  function use() {
    if (onPhoto || locked) return;
    const path = current, body = now;
    // Undo puts the last file back, so its tab stays, and so does unsaved text of this one.
    if (exists(file)) setWork({ open: [...new Set([...work.open, file])] });
    onuse(path, body, [body, all[path] ?? body].map(mark));
    front(null);
    refocus();
    onnotice(`This photo now uses ${path}. Undo brings the last look back.`);
  }
  async function load(e) {
    const f = e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (f) { front(null); await onimport(f); }
  }
  const saveCopy = () => download(new Blob([now], { type: 'application/yaml' }), current.split('/').at(-1));

  const mac = /Mac|iP/.test(navigator.platform), mod = mac ? 'Cmd' : 'Ctrl';
  const entries = $derived([
    ...[...new Set([file, ...shelf])].map((p) => ({ label: p, note: p === file ? 'on this photo' : Object.hasOwn(files, p) ? 'your file' : 'example', run: () => go(p) })),
    ...(onPhoto ? [] : [{ label: '> Use on this photo', note: `${mod}+Enter`, run: use }]),
    ...(Object.hasOwn(files, current) ? [{ label: '> Delete this file', note: '', run: remove }] : []),
    ...commands,
  ]);
  const ACTS = { new: () => ask('new'), save, saveAs: () => ask('save'), import: () => fileInput.click(), download: saveCopy, find, undo, redo, side: () => (side = side ? '' : 'files') };
  /** For the menu bar. */
  export function act(name) { ACTS[name]?.(); refocus(); }
  async function find() { side = 'search'; await tick(); document.getElementById('code-search')?.select(); }

  function key(e) {
    if (document.querySelector('dialog[open]')) return;
    const k = e.key.toLowerCase(), main = mac ? e.metaKey : e.ctrlKey;
    const run = k === 'f1' || (main && k === 'p') ? () => (palette = true)
      : main && k === 's' ? (e.shiftKey ? () => ask('save') : save)
        : main && k === 'b' ? () => (side = side ? '' : 'files')
          : main && e.shiftKey && k === 'f' ? find
            : main && k === 'enter' ? use
              : main && !onPhoto && (k === 'z' || k === 'y') && !(e.target instanceof HTMLInputElement && e.target.type === 'text') ? (e.shiftKey || k === 'y' ? redo : undo) : null;
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  }
  const fieldKeys = (done, stop) => (e) => { e.stopPropagation(); if (e.key === 'Enter') done?.(); else if (e.key === 'Escape') { stop(); refocus(); } };
</script>

<svelte:window onkeydowncapture={key} />
<input bind:this={fileInput} class="visually-hidden" type="file" accept=".yaml,.yml" onchange={load} tabindex="-1" aria-hidden="true" />

{#snippet row(p, name, depth = 0)}
  <button class={['file', { on: p === current }]} style:padding-left={`${0.9 + depth * 0.8}rem`} aria-current={p === current ? 'true' : undefined} data-path={p} title={p} onclick={() => go(p)}>
    <i aria-hidden="true">!</i><span class="name">{name}</span>{#if p !== file && ran.uses.includes(p)}<small>used</small>{/if}{#if dirty(p)}<b class="dot" title="Not saved"></b>{/if}
  </button>
{/snippet}
{#snippet branch(paths)}
  {#each tree(paths) as r (r.path)}
    {#if r.folder}<p class="folder" style:padding-left={`${0.9 + r.depth * 0.8}rem`}>{r.name}</p>{:else}{@render row(r.path, r.name, r.depth)}{/if}
  {/each}
{/snippet}

<div class={['ide', { shut: !side }]}>
  <div class="activity" role="group" aria-label="Side bar">
    <button class={{ on: side === 'files' }} aria-pressed={side === 'files'} aria-label="Files" title={`Files (${mod}+B)`} onclick={() => (side = side === 'files' ? '' : 'files')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h7l5 5v9H8zM15 3v5h5" /><path d="M8 7H4v14h11v-4" /></svg></button>
    <button class={{ on: side === 'search' }} aria-pressed={side === 'search'} aria-label="Search in files" title={`Search in files (Shift+${mod}+F)`} onclick={() => (side === 'search' ? (side = '') : find())}><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="14" cy="10" r="6" /><path d="m9.5 14.5-6 6" /></svg></button>
    <a href="https://github.com/jovanfrandika/pandorabox/blob/main/docs/language.md" target="_blank" rel="noopener noreferrer" aria-label="The Pandora language" title="The Pandora language"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6c-2-1.6-5-2-8-2v14c3 0 6 .4 8 2 2-1.6 5-2 8-2V4c-3 0-6 .4-8 2zM12 6v14" /></svg></a>
  </div>

  {#if side}
    <div class="side">
      {#if side === 'files'}
        <p class="title kicker"><span>Explorer</span>
          <button class="link" onclick={() => ask('new')}>New</button><button class="link" onclick={() => fileInput.click()}>Import</button></p>
        {#if naming}
          <label class="naming"><span class="fine">{naming.what === 'new' ? 'Name of the new file' : 'Save as'}</span>
            <input id="code-name" type="text" value={naming.value} oninput={(e) => (naming = { ...naming, value: e.currentTarget.value })} maxlength="100" placeholder="looks/evening.yaml" autocomplete="off" autocapitalize="off" spellcheck="false" onkeydown={fieldKeys(named, () => (naming = null))} />
            <span class="links"><button class="link" onclick={named}>{naming.what === 'new' ? 'Create' : 'Save file'}</button><button class="link" onclick={() => { naming = null; refocus(); }}>Cancel</button></span></label>
        {/if}
        <div class="list">
          <p class="group">On this photo</p>
          {@render row(file, file)}
          <p class="group">Your files</p>
          {@render branch(shelf.filter((p) => Object.hasOwn(files, p) || !Object.hasOwn(EXAMPLES, p)))}
          {#if !Object.keys(files).length}<p class="fine none">None yet. Save this one, or start a new file.</p>{/if}
          <p class="group">Examples</p>
          {@render branch(shelf.filter((p) => !Object.hasOwn(files, p) && Object.hasOwn(EXAMPLES, p)))}
        </div>
        <p class="links foot"><button class="link" onclick={() => ask('save')}>Save as</button><button class="link" onclick={saveCopy}>Download</button><button class="link" disabled={!Object.hasOwn(files, current)} onclick={remove}>Delete</button></p>
      {:else}
        <p class="title kicker"><span>Search</span></p>
        <div class="naming"><input id="code-search" type="text" bind:value={words} maxlength="100" placeholder="Search in files" aria-label="Search in files" autocomplete="off" autocapitalize="off" spellcheck="false" onkeydown={fieldKeys(null, () => (side = 'files'))} /></div>
        <div class="list" role="log" aria-label="Found">
          {#each found as f, i (i)}
            {#if f.path !== found[i - 1]?.path}<p class="folder">{f.path}</p>{/if}
            <button class="file hit" onclick={() => go(f.path, f.line, f.column)}><small>{f.line}</small><span class="name">{f.text}</span></button>
          {:else}{#if words.trim()}<p class="fine none">Nothing found.</p>{/if}{/each}
        </div>
      {/if}
    </div>
  {/if}

  <div class="group-of-tabs">
    <div class="tabs">
      {#if narrow}<button class="files" aria-pressed={!!side} onclick={() => (side = side ? '' : 'files')}>Files</button>{/if}
      <div class="scroll" role="group" aria-label="Open files">
        {#each tabs as p (p)}
          <div class={['tab', { on: p === current }]} {@attach (el) => { if (tabs.length && p === current) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}>
            <button class="open" aria-pressed={p === current} title={p === file ? `${p}, on this photo` : p} onclick={() => go(p)} onauxclick={(e) => { if (e.button === 1) close(p); }}><i aria-hidden="true">!</i><span>{short(p)}</span>{#if p === file}<small>photo</small>{/if}</button>
            {#if dirty(p)}<b class="dot" title="Not saved"></b>{/if}
            {#if p !== file}<button class="close" aria-label={`Close ${p}`} title="Close" onclick={() => close(p)}>&times;</button>{/if}
          </div>
        {/each}
      </div>
      <button class="act" onclick={save} disabled={!dirty(current) && current !== UNTITLED} title={`Save in this browser (${mod}+S)`}>Save</button>
    </div>
    <div class={['where', { other: !onPhoto }]}>
      <p class="crumbs" aria-hidden="true">{#each [...current.split('/'), ...crumbs] as c, i (i)}<span>{c}</span>{/each}</p>
      {#if !onPhoto}<button class="act" onclick={use} title={`Give this photo the look of this file (${mod}+Enter)`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z" /></svg>Use on this photo</button>{/if}
    </div>

    {#if narrow && ran.defs.length && onPhoto}<Values defs={ran.defs} {values} {onvalue} {oncommit} />{/if}

    <div class="code">
      {#key current}
        <Editor bind:this={editor} value={now} locked={locked && onPhoto} errors={said.errors.filter((e) => e.file === current)} values={said.defs} files={shelf.filter((p) => p !== current)} place={places.get(current)}
          onplace={(p) => places.set(current, p)} oncaret={(c) => (caret = c)} onchange={edit} {oncommit} onundo={undo} onredo={redo} />
      {/key}
    </div>

    <div class="low">
      <div class="picks" role="group" aria-label="Panel">
        <button class={{ on: low === 'problems' }} aria-pressed={low === 'problems'} onclick={() => (low = 'problems')}>Problems{#if said.errors.length}<b class="count">{said.errors.length}</b>{/if}</button>
        <button class={{ on: low === 'photo' }} aria-pressed={low === 'photo'} onclick={() => (low = 'photo')} title="What formulas can ask about this photo">Photo facts</button>
      </div>
      <div id="code-problems" class="problems" role="log" aria-label="Problems" hidden={low !== 'problems'}>
        {#if stale && onPhoto}
          <p>The sliders changed while this code had mistakes, so it no longer matches the photo. <button class="link" onclick={onfresh}>Write new code from the sliders</button></p>
        {/if}
        {#each said.errors.slice(0, 20) as e, i (i)}
          <button onclick={() => { if (e.line) go(e.file ?? current, e.line, e.column); }}><span class="mono">{e.file && e.file !== current ? `${e.file} ` : ''}{e.line ? `${e.line}:${e.column}` : ''}</span> {e.message}</button>
        {:else}<p class="fine">No problems.{now.length > MAX_TEXT * 0.9 ? ' This file is close to the size limit.' : ''}</p>{/each}
      </div>
      <p class="facts" hidden={low !== 'photo'}>{#each known as [k, v] (k)}<span><b>photo.{k}</b> {show(k, v)}</span>{/each}</p>
    </div>
  </div>
</div>

{#if palette}<Palette items={entries} onclose={() => { palette = false; refocus(); }} />{/if}

<style>
  .ide { display: grid; grid-template: minmax(0, 1fr) / 2.9rem 13.5rem minmax(0, 1fr); height: 100%; min-height: 0; font-size: 0.84rem; line-height: 1.5; }
  .ide.shut { grid-template-columns: 2.9rem minmax(0, 1fr); }
  svg { width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; }
  p { margin: 0; }
  i { font: 700 0.85em/1 var(--mono); color: #6b2f7a; }

  .activity { display: flex; flex-direction: column; background: var(--ink); }
  .activity button, .activity a { display: grid; place-items: center; height: 2.9rem; border: 0; border-left: 2px solid transparent; background: none; color: rgba(243, 242, 238, 0.55); cursor: pointer; }
  .activity .on, .activity :hover { color: var(--paper); }
  .activity .on { border-color: var(--paper); }
  .activity a { margin-top: auto; }
  .activity :focus-visible { outline: 2px solid var(--paper); outline-offset: -4px; }

  .side { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--paper-deep); border-right: 1px solid var(--rule); }
  .title { display: flex; align-items: center; gap: 0.7rem; height: 2.2rem; padding: 0 0.9rem; }
  .title span { flex: 1; }
  .title .link { letter-spacing: 0; text-transform: none; color: var(--ink); }
  .naming { display: grid; gap: 0.25rem; padding: 0.1rem 0.9rem 0.6rem; }
  .naming .fine { margin: 0; }
  .naming input { background: #fbfaf7; font-family: var(--mono); font-size: 0.78rem; }
  .links { display: flex; gap: 0.9rem; }
  .foot { padding: 0.45rem 0.9rem; border-top: 1px solid var(--rule); }
  .list { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 0.6rem; }
  .group { padding: 0.5rem 0.9rem 0.15rem; font-weight: 600; font-size: 0.74rem; }
  .folder { padding: 0.1rem 0.9rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; }
  .none { padding: 0 0.9rem; }
  .file { display: flex; align-items: center; gap: 0.45rem; width: 100%; padding: 0.12rem 0.9rem; border: 0; background: none; text-align: left; cursor: pointer; }
  .file .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file small { color: var(--muted); font-size: 0.7rem; }
  .file:hover { background: rgba(17, 17, 16, 0.05); }
  .file.on { background: rgba(17, 17, 16, 0.12); }
  .file:focus-visible, .open:focus-visible, .close:focus-visible, .act:focus-visible, .picks button:focus-visible { outline-offset: -2px; }
  .hit .name { font: 0.75rem/1.5 var(--mono); }
  .hit small { min-width: 1.4rem; text-align: right; }

  .group-of-tabs { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .tabs { flex: none; display: flex; height: 2.2rem; background: var(--paper-deep); border-bottom: 1px solid var(--rule); }
  .scroll { flex: 1; min-width: 0; display: flex; overflow-x: auto; scrollbar-width: none; }
  .tab { flex: none; display: flex; align-items: center; border-right: 1px solid var(--rule); border-top: 2px solid transparent; color: var(--muted); }
  .tab.on { background: #fbfaf7; color: var(--ink); border-top-color: var(--ink); }
  .open { display: flex; align-items: center; gap: 0.45rem; height: 100%; padding: 0 0.8rem; border: 0; background: none; white-space: nowrap; cursor: pointer; }
  .open span { max-width: 13rem; overflow: hidden; text-overflow: ellipsis; }
  .open small { padding: 0 0.35rem; border: 1px solid var(--rule); font-size: 0.66rem; line-height: 1.4; color: var(--muted); }
  .tab .dot { margin: 0 0.6rem 0 -0.2rem; }
  .dot { flex: none; width: 7px; height: 7px; }
  .close { width: 1.4rem; height: 1.4rem; margin: 0 0.35rem 0 -0.45rem; padding: 0; border: 0; background: none; font-size: 1.05rem; line-height: 1; cursor: pointer; }
  .close:hover { background: rgba(17, 17, 16, 0.1); }
  .act, .files { flex: none; display: flex; align-items: center; gap: 0.3rem; padding: 0 0.8rem; border: 0; border-left: 1px solid var(--rule); background: none; white-space: nowrap; cursor: pointer; }
  .act:not(:disabled):hover { background: var(--ink); color: var(--paper); }
  .act:disabled { opacity: 0.35; cursor: default; }
  .act svg { width: 13px; height: 13px; fill: currentColor; }
  .files { border: 0; border-right: 1px solid var(--rule); }
  .files[aria-pressed='true'] { background: var(--ink); color: var(--paper); }
  .where { flex: none; display: flex; height: 1.8rem; background: #fbfaf7; }
  .where .act { margin: 0.2rem 0.5rem 0.1rem; padding: 0 0.6rem; border: 1px solid var(--ink); font-size: 0.78rem; }
  .crumbs { flex: 1; min-width: 0; display: flex; align-items: center; padding: 0 0.9rem; color: var(--muted); font-size: 0.76rem; white-space: nowrap; overflow: hidden; }
  .crumbs span + span::before { content: '›'; margin: 0 0.45rem; }

  .code { flex: 1; min-height: 0; }
  .low { flex: none; display: flex; flex-direction: column; height: 9rem; border-top: 1px solid var(--ink); }
  .picks { flex: none; display: flex; gap: 1.3rem; padding: 0 0.9rem; }
  .picks button { padding: 0.35rem 0 0.2rem; border: 0; border-bottom: 1px solid transparent; background: none; color: var(--muted); font-size: 0.78rem; cursor: pointer; }
  .picks .on { color: var(--ink); border-color: var(--ink); }
  .count { margin-left: 0.4rem; padding: 0 0.4rem; border-radius: 999px; background: #8a1c12; color: var(--paper); font-weight: 400; font-size: 0.7rem; }
  .problems, .facts { flex: 1; min-height: 0; overflow-y: auto; padding: 0.4rem 0.9rem; font-size: 0.82rem; }
  .problems .fine { margin: 0; }
  .problems > button { display: block; width: 100%; padding: 0.1rem 0; border: 0; background: none; text-align: left; color: #8a1c12; cursor: pointer; }
  .facts { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 0.1rem 1.1rem; font-family: var(--mono); font-size: 0.75rem; user-select: text; -webkit-user-select: text; }
  .facts b { font-weight: 400; color: #1c5088; }
  [hidden] { display: none; }

  @media (max-width: 820px) {
    .ide, .ide.shut { display: flex; flex-direction: column; height: auto; min-height: 100%; }
    .activity, .where:not(.other) { display: none; }
    .where { height: 2.4rem; }
    .side { order: 1; max-height: 18rem; border-right: 0; border-bottom: 1px solid var(--ink); }
    .naming input { font-size: 16px; }
    .file { padding-block: 0.4rem; }
    .group-of-tabs { flex: 1; order: 2; }
    .tabs { height: 2.6rem; }
    .code { flex: 1 0 11rem; height: 11rem; }
    .low { height: auto; max-height: 9rem; }
  }
</style>
