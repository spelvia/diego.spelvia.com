<script>
  // IDE mode: files on the left, tabs and code in the middle, the photo on the
  // right (App draws that). See code.js and workspace.js.
  //
  // The first tabs are the files applied to the open photo, presets in order, then masks. Other tabs
  // change the photo when it extends them and they are saved, or when applied to it.
  import { tick } from 'svelte';
  import { MASK_SETTINGS, MORE_SETTINGS, SETTINGS, rename } from '../engine/index.js';
  import { MAX_TEXT, UNTITLED, blank, cleanPath, freeName, isGeometry, isLook, isMask, isPipeline, kindOf, loadFiles, mark, runCode, storeFiles } from './code.js';
  import { download } from './exporter.js';
  import { GEOMETRY, pathAt } from './editor.js';
  import { starterFiles } from './starter.js';
  import { readPipe } from './pipeline.js';
  import { createVim } from './vim.js';
  import { histories, loadWork, places, search, storeWork, tree } from './workspace.js';
  import Editor from './Editor.svelte';
  import Palette from './Palette.svelte';
  import Values from './Values.svelte';

  // applied: the photo's files, see code.js. ran: what runCode() says about them.
  // stale: the sliders moved while they had mistakes. locked: another photo is opening.
  let { applied, ran, facts, stale, narrow, locked, files = $bindable(), work = $bindable(), bar = $bindable(), palette = $bindable(), commands, vim: wanted,
    onchange, onmove, onvalue, oncommit, onimport, onuse, onknown, onsaved, onfresh, onundo, onredo, onnotice, onerror } = $props();

  let editor = $state(), fileInput;
  // work: { open, drafts, active, layer, unkept }. active: the file in front, null for
  // one of the photo's own: then layer says which. unkept: the browser would not store the drafts.
  let side = $state('files'); // 'files' | 'search' | ''
  let low = $state('problems'); // 'problems' | 'look' | 'photo'
  let naming = $state.raw(null); // { what: 'new' | 'save', value, kind }
  let words = $state('');
  let caret = $state.raw({ line: 1, column: 1 });
  const keys = createVim({ max: MAX_TEXT }), vim = $derived(wanted && !narrow ? keys : null); // one for all files: copied text goes along
  let vimming = $state.raw(null); // { mode, keys } for the status bar

  const exists = (p) => Object.hasOwn(files, p) || Object.hasOwn(work.drafts, p);
  const layers = $derived(applied.filter(isLook)), over = $derived(applied.filter(isMask)), lies = $derived(applied.filter(isGeometry));
  const own = $derived(new Map([...layers, ...lies, ...over].map((f) => [f.file, f])));
  const textOf = (p) => own.get(p)?.text ?? work.drafts[p] ?? files[p] ?? '';
  const current = $derived(work.active && exists(work.active) ? work.active : own.has(work.layer) ? work.layer : applied.at(-1).file);
  const onPhoto = $derived(own.has(current)), place = $derived(layers.findIndex((f) => f.file === current));
  const real = $derived(applied.length > 1 || applied[0].file !== UNTITLED);
  const now = $derived(textOf(current));
  const piping = $derived(!onPhoto && isPipeline({ text: now })); // a pipeline is in front: App shows its canvas
  const said = $derived.by(() => {
    if (onPhoto) return ran;
    if (!piping) return runCode([{ file: current, text: now }], facts, files);
    const { errors, skipped } = readPipe(now, current, files);
    return { errors: [...errors, ...skipped], files: [] };
  });
  const defs = $derived(said.files.find((f) => f.file === current)?.defs ?? []);
  const sets = $derived([...[...SETTINGS, ...MORE_SETTINGS].map((s) => [s.key, s.path.join('.')]), ...['rgb', 'r', 'g', 'b'].map((c, i) => [`curves.${c}`, `curves.${['rgb', 'red', 'green', 'blue'][i]}`])].filter(([id]) => Object.hasOwn(ran.from, id))
    .map(([id, name]) => ({ name, value: id.startsWith('curves.') ? '' : ran.look?.[id] ?? MORE_SETTINGS.find((s) => s.key === id)?.rest ?? '', file: applied[ran.from[id]].file }))
    .concat((ran.masks ?? []).flatMap((m) => [...MASK_SETTINGS, ...MORE_SETTINGS].filter(({ key }) => m.adj[key]).map(({ key }) => ({ name: `${m.name}: ${key}`, value: m.adj[key], file: m.file }))))
    .concat(GEOMETRY.filter(([, id]) => Object.hasOwn(ran.from, `geometry.${id}`)).map(([path, id]) => ({ name: path.join('.'), value: ran.geometry[id] ?? '', file: applied[ran.from[`geometry.${id}`]].file }))));
  const tabs = $derived([...new Set([...own.keys(), ...work.open.filter(exists)])]);
  const shelf = $derived([...new Set([...Object.keys(files), ...Object.keys(work.drafts)])].sort());
  const dirty = (p) => (own.has(p) ? p !== UNTITLED && files[p] !== own.get(p).text : Object.hasOwn(work.drafts, p) && work.drafts[p] !== files[p]);
  const short = (p) => { const n = p.split('/').at(-1); return tabs.filter((t) => t.split('/').at(-1) === n).length > 1 ? p : n; };
  const found = $derived(side === 'search' ? search(Object.fromEntries([...new Set([...shelf, ...own.keys()])].map((p) => [p, textOf(p)])), words) : []);
  const crumbs = $derived.by(() => { const lines = now.split('\n'), row = Math.min(caret.line, lines.length) - 1, own = /^\s*(\w+)\s*:/.exec(lines[row])?.[1]; return [...pathAt(lines, row), ...(own ? [own] : [])]; });
  const known = $derived(Object.entries(facts).filter(([, v]) => v !== null));
  const show = (k, v) => (typeof v !== 'number' ? String(v) : k === 'shutter' && v < 0.5 ? `1/${Math.round(1 / v)}` : String(+v.toFixed(2)));
  $effect(() => {
    now; // a file's steps change with its text
    const h = onPhoto ? null : histories.get(current);
    bar = { ...caret, layer: onPhoto ? current : null, problems: said.errors.length, file: !onPhoto, past: !!h?.past.length, future: !!h?.future.length, vim: vimming, pipe: piping ? { file: current, text: now } : null };
  });
  // The photo took this file, or another photo that has it came up.
  $effect(() => { if (own.has(work.active)) work = { ...work, active: null, layer: work.active }; });

  $effect(() => { side = narrow ? '' : 'files'; }); // on a phone the files cover the code

  /** Nothing has the focus, so letters would be shortcuts of the app: back to the code. Also when the
      code has it: after a dialog the browser may have its caret still in there, and drop what is typed. */
  export async function refocus() {
    await tick();
    const at = document.activeElement;
    if (!narrow && (!at || at === document.body || at.disabled || at.matches('.editor textarea'))) editor?.focus();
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
  const front = (path) => { work = own.has(path) ? { ...work, active: null, layer: path } : { ...work, active: path }; };
  function without(o, k) { const { [k]: _, ...rest } = o; return rest; }

  async function go(path, line, column) {
    if (!own.has(path) && !work.open.includes(path)) setWork({ open: [...work.open, path] });
    front(path);
    if (narrow) side = '';
    await tick();
    if (line) editor.goTo(line, column ?? 1); else if (!narrow) editor.focus();
  }
  function close(path, sure = false) {
    if (own.has(path) || (dirty(path) && !sure && !confirm(`Close "${path}" without saving? Your changes to it are lost.`))) return;
    const i = tabs.indexOf(path);
    if (path === current) front(tabs[i + 1] ?? tabs[i - 1]);
    histories.delete(path); places.delete(path);
    setDraft(path, undefined, { open: work.open.filter((p) => p !== path) });
    refocus();
  }

  // ---- typing in a file that is not the photo's: it has its own undo -------------
  const history = () => { if (!histories.has(current)) histories.set(current, { past: [], future: [], at: 0 }); return histories.get(current); };
  /** how: 'step' for one that undo takes back alone, 'join' for more of the one before. Else a pause decides. */
  function edit(v, how) {
    if (onPhoto) { onchange(current, { text: v }, how); return; }
    const h = history(), t = Date.now();
    if (how === 'step' || (how !== 'join' && t - h.at > 600)) h.past = [...h.past.slice(-99), now];
    h.at = t; h.future = [];
    setDraft(current, v);
  }
  /** From the canvas: a change to the pipeline in front, or another file to show. */
  export const change = (v, how) => { if (piping) edit(v, how); };
  export const open = (path) => go(path);
  /** A pipeline from outside: one of your files, not something for the photo. */
  export function add(path, text) {
    let p = path;
    for (let i = 2; exists(p); i++) p = path.replace(/(\.ya?ml)$/i, `-${i}$1`);
    if (!store({ [p]: text })) return;
    go(p);
    onnotice(`Added ${p} to your files.`);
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
    if (onPhoto && current === UNTITLED) { ask('save'); return; }
    const path = current;
    if (onPhoto) {
      const newer = (t) => t !== undefined && t !== now && !own.get(path).known.includes(mark(t));
      if ((newer(files[path]) || newer(work.drafts[path])) && !confirm(`"${path}" was changed since this photo took it. Replace it with the copy on this photo?`)) return;
    }
    if (!store({ [path]: now })) return;
    setDraft(path);
    if (onPhoto) onknown(path, [mark(now)]);
    const used = ran.uses.includes(path);
    if (used) onsaved();
    onnotice(`Saved ${path} in this browser.${used ? ' This photo uses it, so it follows.' : ''}`);
    refocus();
  }
  async function ask(what) {
    if (what === 'save' && naming?.what === 'save' && document.activeElement?.id === 'code-name') { named(); return; }
    side = 'files';
    naming = { what, kind: 'Preset', value: what === 'save' && current !== UNTITLED ? current : '' };
    await tick();
    document.getElementById('code-name')?.select();
  }
  const freeLook = () => { for (let i = 1; ; i++) { const p = i > 1 ? `look-${i}.yaml` : 'look.yaml'; if (!exists(p)) return p; } };
  function named() {
    const path = cleanPath(naming.value), { what } = naming, taken = path && exists(path);
    if (!path || path === UNTITLED) { onnotice('Type another name for the file.'); return; }
    if (what === 'new' && taken) { onnotice(`There is already a file "${path}".`); return; }
    if (what === 'save' && path !== current && own.has(path)) { onnotice(`"${path}" is already on this photo. Type another name.`); return; }
    if (what === 'save' && taken && (files[path] !== now || (path !== current && dirty(path))) && !confirm(`Replace the file "${path}"?`)) return;
    // A copy is another preset, so it gets a name of its own, from its path.
    const film = what === 'new' && naming.kind === 'Pipeline' ? shelf.find((p) => Object.hasOwn(files, p) && kindOf(files[p]) === 'Preset') : null, look = film ?? freeLook();
    const body = what === 'new' ? blank(path, naming.kind, ran?.look?.process, `${'../'.repeat(path.split('/').length - 1)}${look}`) : path === current ? now : rename(now, freeName(path, now, onPhoto ? applied.filter((f) => f.file !== current) : [], files)) ?? now;
    // A pipeline needs a file for its first job.
    if (!store({ [path]: body, ...(what === 'new' && naming.kind === 'Pipeline' && !film && { [look]: blank(look, 'Preset', 2) }) })) return;
    naming = null;
    setDraft(path);
    if (what === 'save' && onPhoto) { onchange(current, { text: body, file: path, known: [mark(body)] }); oncommit(); work = { ...work, active: null, layer: path }; refocus(); } else {
      if (ran.uses.includes(path)) onsaved();
      go(path);
    }
    onnotice(`Saved ${path} in this browser.`);
  }
  function remove() {
    const path = current;
    if (!confirm(`Delete the file "${path}"?${onPhoto ? ' This photo keeps its look.' : ''}`)) return;
    if (!store({ [path]: null })) return;
    if (!onPhoto) work = { ...work, active: null };
    setDraft(path, undefined, { open: work.open.filter((p) => p !== path) });
    if (ran.uses.includes(path)) onsaved();
    onnotice(`Deleted ${path}.`);
    refocus();
  }
  /** Three files that build on each other. In a folder of their own when a name is taken. */
  function starter() {
    const { files: set, main } = starterFiles((p) => exists(p) || own.has(p));
    if (!store(set)) return;
    if (!narrow) side = 'files';
    go(main);
    onnotice(`Added ${Object.keys(set).length} files. Apply ${main} to this photo to get their sliders.`);
  }
  function use() {
    if (onPhoto || piping || locked) return;
    const path = current, body = now, mine = said.files[0];
    const twin = real && mine.name ? ran.files.find((f) => f.kind === mine.kind && f.name === mine.name)?.file : null;
    // Undo takes it off again, so its tab stays, and so does its unsaved text.
    if (!work.open.includes(path)) setWork({ open: [...work.open, path] });
    if (!onuse(path, body, [body, files[path] ?? body].map(mark))) return;
    work = { ...work, active: null, layer: path };
    refocus();
    onnotice(twin ? `Applied ${path} in place of ${twin}, which has the same name, "${mine.name}".` : `Applied ${path} to this photo.`);
  }
  function takeOff() {
    if (!onPhoto || !real || locked) return;
    const path = current;
    onmove(path, null);
    work = { ...work, active: null, layer: null };
    refocus();
    onnotice(`${path} is off this photo. Undo puts it back.`);
  }
  const shift = (by) => { onmove(current, by); work = { ...work, active: null, layer: current }; };
  async function load(e) {
    const f = e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (f) { work = { ...work, active: null, layer: null }; await onimport(f); }
  }
  /** :w, :q and so on. */
  function vimAct(what) {
    if (what === 'save' || what === 'saveClose') save();
    if (what === 'save' || (what === 'saveClose' && (naming || dirty(current)))) return; // it asks for a name first, or was not saved
    if (onPhoto) onnotice(`${what === 'saveClose' ? 'Saved. ' : ''}${current} is on this photo, so its tab stays. Take off removes it.`); else close(current, what === 'drop');
  }
  const saveCopy = () => download(new Blob([now], { type: 'application/yaml' }), current.split('/').at(-1));

  const mac = /Mac|iP/.test(navigator.platform), mod = mac ? 'Cmd' : 'Ctrl';
  const entries = $derived([
    ...[...new Set([...own.keys(), ...shelf])].map((p) => ({ label: p, note: own.has(p) ? 'on this photo' : 'your file', run: () => go(p) })),
    ...(onPhoto ? real ? [{ label: '> Take this file off the photo', note: '', run: takeOff }] : [] : piping ? [] : [{ label: '> Apply to this photo', note: `${mod}+Enter`, run: use }]),
    ...(Object.hasOwn(files, current) ? [{ label: '> Delete this file', note: '', run: remove }] : []),
    ...commands,
  ]);
  const ACTS = { new: () => ask('new'), starter, save, saveAs: () => ask('save'), import: () => fileInput.click(), download: saveCopy, find, undo, redo, side: () => (side = side ? '' : 'files') };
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

{#snippet row(p, name, depth = 0, number = 0)}
  <button class={['file', { on: p === current }]} style:padding-left={`${0.9 + depth * 0.8}rem`} aria-current={p === current ? 'true' : undefined} data-path={p} title={p} onclick={() => go(p)}>
    {#if number}<small class="number">{number}</small>{:else}<i aria-hidden="true">!</i>{/if}<span class="name">{name}</span>{#if !own.has(p) && ran.uses.includes(p)}<small>used</small>{/if}{#if dirty(p)}<b class="dot" title="Not saved"></b>{/if}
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
    <a href="https://docs.pandora.spelvia.com/ide/reference" target="_blank" rel="noopener noreferrer" aria-label="Pandora file reference" title="Pandora file reference"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6c-2-1.6-5-2-8-2v14c3 0 6 .4 8 2 2-1.6 5-2 8-2V4c-3 0-6 .4-8 2zM12 6v14" /></svg></a>
  </div>

  {#if side}
    <div class="side">
      {#if side === 'files'}
        <p class="title kicker"><span>Explorer</span>
          <button class="link" onclick={() => ask('new')}>New</button><button class="link" onclick={() => fileInput.click()}>Import</button></p>
        {#if naming}
          <label class="naming"><span class="fine">{naming.what === 'new' ? 'Name of the new file' : 'Save as'}</span>
            <input id="code-name" type="text" value={naming.value} oninput={(e) => (naming = { ...naming, value: e.currentTarget.value })} maxlength="100" placeholder="looks/evening.yaml" autocomplete="off" autocapitalize="off" spellcheck="false" onkeydown={fieldKeys(named, () => (naming = null))} />
            {#if naming.what === 'new'}<span class="chips" role="group" aria-label="Kind of file">{#each ['Preset', 'Mask', 'Geometry', 'Pipeline'] as k (k)}<button class={['chip', { on: naming.kind === k }]} aria-pressed={naming.kind === k} onclick={() => { naming = { ...naming, kind: k }; document.getElementById('code-name').focus(); }}>{k}</button>{/each}</span>{/if}
            <span class="links"><button class="link" onclick={named}>{naming.what === 'new' ? 'Create' : 'Save file'}</button><button class="link" onclick={() => { naming = null; refocus(); }}>Cancel</button></span></label>
        {/if}
        <div class="list">
          {#if layers.length}
            <p class="group">On this photo{#if layers.length > 1}<small>the last one wins</small>{/if}</p>
            {#each layers as f, i (f.file)}{@render row(f.file, f.file, 0, layers.length > 1 ? i + 1 : 0)}{/each}
          {/if}
          {#if lies.length}
            <p class="group">Turned and cropped</p>
            {#each lies as f (f.file)}{@render row(f.file, f.file)}{/each}
          {/if}
          {#if over.length}
            <p class="group">Masks on top<small>they add up</small></p>
            {#each over as f (f.file)}{@render row(f.file, f.file)}{/each}
          {/if}
          <p class="group">Your files</p>
          {@render branch(shelf)}
          {#if !Object.keys(files).length}<p class="fine none">None yet. Save this one, start a new file, or begin with a set that has the basic sliders.</p>
            <p class="none"><button class="link" onclick={starter}>Add starter files</button></p>{/if}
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
            <button class="open" aria-pressed={p === current} title={own.has(p) ? `${p}, on this photo` : p} onclick={() => go(p)} onauxclick={(e) => { if (e.button === 1) close(p); }}><i aria-hidden="true">!</i><span>{short(p)}</span>{#if own.has(p)}<small>photo</small>{/if}</button>
            {#if dirty(p)}<b class="dot" title="Not saved"></b>{/if}
            {#if !own.has(p)}<button class="close" aria-label={`Close ${p}`} title="Close" onclick={() => close(p)}>&times;</button>{/if}
          </div>
        {/each}
      </div>
      <button class="act" onclick={save} disabled={!dirty(current) && current !== UNTITLED} title={`Save in this browser (${mod}+S)`}>Save</button>
    </div>
    <div class={['where', { other: !onPhoto || real }]}>
      <p class="crumbs" aria-hidden="true">{#each [...current.split('/'), ...crumbs] as c, i (i)}<span>{c}</span>{/each}</p>
      {#if piping}<span class="fine">Pipeline</span>
      {:else if !onPhoto}<button class="act" onclick={use} title={`Put this file on top of what the photo has (${mod}+Enter)`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l13-8z" /></svg>Apply to this photo</button>
      {:else if real}
        {#if layers.length > 1 && place >= 0}
          <button class="act" disabled={place === 0 || locked} onclick={() => shift(-1)} title="Apply this file earlier: later files win over it">Earlier</button>
          <button class="act" disabled={place === layers.length - 1 || locked} onclick={() => shift(1)} title="Apply this file later: it wins over the ones before">Later</button>
        {/if}
        <button class="act" disabled={locked} onclick={takeOff}>Take off</button>
      {/if}
    </div>

    {#if narrow && onPhoto && ran.files.some((f) => f.defs.length)}<Values files={ran.files} {onvalue} {oncommit} />{/if}

    <div class="code">
      {#key current}
        <Editor bind:this={editor} value={now} locked={locked && onPhoto} errors={said.errors.filter((e) => e.file === current)} values={defs} files={shelf.filter((p) => p !== current)} place={places.get(current)}
          onplace={(p) => places.set(current, p)} oncaret={(c) => (caret = c)} onchange={edit} {oncommit} onundo={undo} onredo={redo}
          {vim} onvim={(v) => (vimming = v)} onact={vimAct} onsay={onnotice} />
      {/key}
    </div>

    <div class="low">
      <div class="picks" role="group" aria-label="Panel">
        <button class={{ on: low === 'problems' }} aria-pressed={low === 'problems'} onclick={() => (low = 'problems')}>Problems{#if said.errors.length}<b class="count">{said.errors.length}</b>{/if}</button>
        <button class={{ on: low === 'look' }} aria-pressed={low === 'look'} onclick={() => (low = 'look')} title="What the photo gets, and from which file">Settings</button>
        <button class={{ on: low === 'photo' }} aria-pressed={low === 'photo'} onclick={() => (low = 'photo')} title="What formulas can ask about this photo">Photo facts</button>
      </div>
      <div id="code-problems" class="problems" role="log" aria-label="Problems" hidden={low !== 'problems'}>
        {#if stale && onPhoto}
          <p>The sliders or masks changed while this code had mistakes, so it no longer matches the photo. <button class="link" onclick={onfresh}>Write new code from the sliders</button></p>
        {/if}
        {#each said.errors.slice(0, 20) as e, i (i)}
          <button onclick={() => { if (e.line) go(e.file ?? current, e.line, e.column); }}><span class="mono">{e.file && e.file !== current ? `${e.file} ` : ''}{e.line ? `${e.line}:${e.column}` : ''}</span> {e.message}</button>
        {:else}<p class="fine">No problems.{now.length > MAX_TEXT * 0.9 ? ' This file is close to the size limit.' : ''}</p>{/each}
      </div>
      <div class="sets" hidden={low !== 'look'}>
        {#each sets as s (s.name)}
          <button onclick={() => go(s.file)}><b>{s.name}</b><span>{s.value}</span><small>{s.file}</small></button>
        {:else}<p class="fine">{ran.look ? 'Nothing is set yet.' : 'There is a mistake, see Problems.'}</p>{/each}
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
  i { font: 700 0.85em/1 var(--mono); color: var(--code-name); }

  .activity { display: flex; flex-direction: column; background: var(--bar); }
  .activity button, .activity a { display: grid; place-items: center; height: 2.9rem; border: 0; border-left: 2px solid transparent; background: none; color: color-mix(in srgb, var(--bar-ink) 55%, transparent); cursor: pointer; }
  .activity .on, .activity :hover { color: var(--bar-ink); }
  .activity .on { border-color: var(--bar-ink); }
  .activity a { margin-top: auto; }
  .activity :focus-visible { outline: 2px solid var(--bar-ink); outline-offset: -4px; }

  .side { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--paper-deep); border-right: 1px solid var(--rule); }
  .title { display: flex; align-items: center; gap: 0.7rem; height: 2.2rem; padding: 0 0.9rem; }
  .title span { flex: 1; }
  .title .link { letter-spacing: 0; text-transform: none; color: var(--ink); }
  .naming { display: grid; gap: 0.25rem; padding: 0.1rem 0.9rem 0.6rem; }
  .naming .fine { margin: 0; }
  .naming input { background: var(--field); font-family: var(--mono); font-size: 0.78rem; }
  .links { display: flex; gap: 0.9rem; }
  .foot { padding: 0.45rem 0.9rem; border-top: 1px solid var(--rule); }
  .list { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: 0.6rem; }
  .group { padding: 0.5rem 0.9rem 0.15rem; font-weight: 600; font-size: 0.74rem; }
  .folder { padding: 0.1rem 0.9rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; }
  .none { padding: 0 0.9rem; }
  .file { display: flex; align-items: center; gap: 0.45rem; width: 100%; padding: 0.12rem 0.9rem; border: 0; background: none; text-align: left; cursor: pointer; }
  .file .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file small { color: var(--muted); font-size: 0.7rem; }
  .file .number { min-width: 0.6rem; font-family: var(--mono); }
  .file:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
  .file.on { background: color-mix(in srgb, var(--ink) 12%, transparent); }
  .file:focus-visible, .open:focus-visible, .close:focus-visible, .act:focus-visible, .picks button:focus-visible { outline-offset: -2px; }
  .hit .name { font: 0.75rem/1.5 var(--mono); }
  .hit small { min-width: 1.4rem; text-align: right; }

  .group-of-tabs { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .tabs { flex: none; display: flex; height: 2.2rem; background: var(--paper-deep); border-bottom: 1px solid var(--rule); }
  .scroll { flex: 1; min-width: 0; display: flex; overflow-x: auto; scrollbar-width: none; }
  .tab { flex: none; display: flex; align-items: center; border-right: 1px solid var(--rule); border-top: 2px solid transparent; color: var(--muted); }
  .tab.on { background: var(--field); color: var(--ink); border-top-color: var(--ink); }
  .open { display: flex; align-items: center; gap: 0.45rem; height: 100%; padding: 0 0.8rem; border: 0; background: none; white-space: nowrap; cursor: pointer; }
  .open span { max-width: 13rem; overflow: hidden; text-overflow: ellipsis; }
  .open small { padding: 0 0.35rem; border: 1px solid var(--rule); font-size: 0.66rem; line-height: 1.4; color: var(--muted); }
  .tab .dot { margin: 0 0.6rem 0 -0.2rem; }
  .dot { flex: none; width: 7px; height: 7px; }
  .close { width: 1.4rem; height: 1.4rem; margin: 0 0.35rem 0 -0.45rem; padding: 0; border: 0; background: none; font-size: 1.05rem; line-height: 1; cursor: pointer; }
  .close:hover { background: color-mix(in srgb, var(--ink) 10%, transparent); }
  .act, .files { flex: none; display: flex; align-items: center; gap: 0.3rem; padding: 0 0.8rem; border: 0; border-left: 1px solid var(--rule); background: none; white-space: nowrap; cursor: pointer; }
  .act:not(:disabled):hover { background: var(--ink); color: var(--paper); }
  .act:disabled { opacity: 0.35; cursor: default; }
  .act svg { width: 13px; height: 13px; fill: currentColor; }
  .files { border: 0; border-right: 1px solid var(--rule); }
  .files[aria-pressed='true'] { background: var(--ink); color: var(--paper); }
  .where .fine { align-self: center; margin: 0 0.9rem 0 0; }
  .where { flex: none; display: flex; height: 1.8rem; background: var(--field); }
  .where .act + .act { margin-left: 0; }
  .where .act { margin: 0.2rem 0.5rem 0.1rem; padding: 0 0.6rem; border: 1px solid var(--ink); font-size: 0.78rem; }
  .crumbs { flex: 1; min-width: 0; display: flex; align-items: center; padding: 0 0.9rem; color: var(--muted); font-size: 0.76rem; white-space: nowrap; overflow: hidden; }
  .crumbs span + span::before { content: '›'; margin: 0 0.45rem; }

  .code { position: relative; flex: 1; min-height: 0; }
  .low { flex: none; display: flex; flex-direction: column; height: 9rem; border-top: 1px solid var(--ink); }
  .picks { flex: none; display: flex; gap: 1.3rem; padding: 0 0.9rem; }
  .picks button { padding: 0.35rem 0 0.2rem; border: 0; border-bottom: 1px solid transparent; background: none; color: var(--muted); font-size: 0.78rem; cursor: pointer; }
  .picks .on { color: var(--ink); border-color: var(--ink); }
  .count { margin-left: 0.4rem; padding: 0 0.4rem; border-radius: 999px; background: var(--bad); color: var(--paper); font-weight: 400; font-size: 0.7rem; }
  .problems, .facts { flex: 1; min-height: 0; overflow-y: auto; padding: 0.4rem 0.9rem; font-size: 0.82rem; }
  .problems .fine { margin: 0; }
  .problems > button { display: block; width: 100%; padding: 0.1rem 0; border: 0; background: none; text-align: left; color: var(--bad); cursor: pointer; }
  .facts { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 0.1rem 1.1rem; font-family: var(--mono); font-size: 0.75rem; user-select: text; -webkit-user-select: text; }
  .facts b, .sets b { font-weight: 400; color: var(--code-ref); }
  .sets { flex: 1; min-height: 0; overflow-y: auto; padding: 0.4rem 0.9rem; font-family: var(--mono); font-size: 0.75rem; }
  .sets button { display: grid; grid-template-columns: minmax(0, 13rem) 3rem minmax(0, 1fr); align-items: baseline; gap: 0.8rem; width: 100%; padding: 0.05rem 0; border: 0; background: none; text-align: left; font: inherit; cursor: pointer; }
  .sets button:hover { background: color-mix(in srgb, var(--ink) 5%, transparent); }
  .sets span { text-align: right; }
  .sets small { font-size: inherit; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
  .group small { margin-left: 0.5rem; font-weight: 400; color: var(--muted); }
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
