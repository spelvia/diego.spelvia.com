<script>
  // IDE mode: the look of the open photo as code. See code.js.
  import { onMount } from 'svelte';
  import { MAX_TEXT, UNTITLED, cleanPath, loadFiles, storeFiles } from './code.js';
  import { EXAMPLES } from './examples.js';
  import { download } from './exporter.js';
  import Editor from './Editor.svelte';
  import Slider from './Slider.svelte';

  // ran: what runCode() says about text. stale: the sliders moved while it had mistakes.
  let { file, text, ran, values, facts, stale, files = $bindable(), onchange, onvalue, oncommit, onopen, onfresh, onundo, onredo, onnotice, onerror } = $props();

  let editor, fileInput;
  let name = $state('');
  $effect(() => { name = file; });
  const shelf = $derived([...new Set([...Object.keys(files), ...Object.keys(EXAMPLES)])].filter((p) => p !== file).sort());
  const known = $derived(Object.entries(facts).filter(([, v]) => v !== null));
  const show = (k, v) => (typeof v !== 'number' ? String(v) : k === 'shutter' && v < 0.5 ? `1/${Math.round(1 / v)}` : String(+v.toFixed(2)));

  onMount(() => {
    // Another tab may have changed them.
    const sync = (e) => { if (e.key === 'pandora.files') files = loadFiles(localStorage); };
    addEventListener('storage', sync);
    return () => removeEventListener('storage', sync);
  });

  function store(next) {
    const why = storeFiles(localStorage, next);
    if (why) { onerror(why); return false; }
    files = next;
    return true;
  }
  function save() {
    const path = cleanPath(name);
    if (!path || path === UNTITLED) { onnotice('Give the file a name first, then save it.'); document.getElementById('code-name')?.select(); return; }
    if (path !== file && Object.hasOwn(files, path) && files[path] !== text && !confirm(`Replace your file "${path}"?`)) return;
    if (!store({ ...files, [path]: text })) return;
    onchange(text, { file: path });
    oncommit();
    onnotice(`Saved ${path} in this browser.`);
  }
  function remove() {
    if (!confirm(`Delete the file "${file}"? This photo keeps its look.`)) return;
    const { [file]: _, ...rest } = files;
    if (store(rest)) onnotice(`Deleted ${file}.`);
  }
  async function load(e) {
    const f = e.currentTarget.files[0];
    e.currentTarget.value = '';
    if (f) await onopen(f);
  }
  const step = (d) => { const span = d.max - d.min; return span > 20 ? 1 : span > 2 ? 0.1 : 0.01; };
</script>

<input bind:this={fileInput} class="visually-hidden" type="file" accept=".yaml,.yml" onchange={load} tabindex="-1" aria-hidden="true" />

<div class="ide">
  <div class="bar">
    <select aria-label="Open a file" value="" onchange={(e) => { const p = e.currentTarget.value; e.currentTarget.value = ''; onopen(p); }}>
      <option value="" disabled>Open…</option>
      {#if shelf.some((p) => Object.hasOwn(files, p))}<optgroup label="Your files">{#each shelf.filter((p) => Object.hasOwn(files, p)) as p (p)}<option>{p}</option>{/each}</optgroup>{/if}
      <optgroup label="Examples">{#each shelf.filter((p) => !Object.hasOwn(files, p)) as p (p)}<option>{p}</option>{/each}</optgroup>
    </select>
    <input id="code-name" type="text" bind:value={name} maxlength="100" aria-label="File name" autocomplete="off" autocapitalize="off" spellcheck="false" onkeydown={(e) => { if (e.key === 'Enter') save(); }} />
    <button class="pill" onclick={save} title="Save in this browser (Cmd/Ctrl+S)">Save</button>
  </div>
  <div class="links">
    <button class="link" onclick={() => fileInput.click()}>Import</button>
    <button class="link" onclick={() => download(new Blob([text], { type: 'application/yaml' }), (cleanPath(name) ?? UNTITLED).split('/').at(-1))}>Download</button>
    <button class="link" disabled={!Object.hasOwn(files, file)} onclick={remove}>Delete</button>
    <a href="https://github.com/jovanfrandika/pandorabox/blob/main/docs/language.md" target="_blank" rel="noopener noreferrer">The language</a>
  </div>

  {#if ran.defs.length}
    <div class="values" role="group" aria-label="Values">
      {#each ran.defs as d (d.key)}
        {@const v = values[d.key] ?? d.default}{@const label = d.label || d.key}
        {#if d.type === 'number'}
          <Slider id={`value-${d.key}`} {label} min={d.min} max={d.max} step={step(d)} zero={d.default} bind:value={() => v, (x) => onvalue(d.key, x)} {oncommit} />
        {:else if d.type === 'yes/no'}
          <label class="check"><input id={`value-${d.key}`} type="checkbox" checked={v} onchange={(e) => { onvalue(d.key, e.currentTarget.checked); oncommit(); }} /><span>{label}</span></label>
        {:else if d.type === 'choice'}
          <div class="field"><span>{label}</span><div class="chips">{#each d.options as o (o)}<button class={['chip', { on: v === o }]} aria-pressed={v === o} onclick={() => { onvalue(d.key, o); oncommit(); }}>{o}</button>{/each}</div></div>
        {:else}
          <label class="field"><span>{label}</span><input id={`value-${d.key}`} type="text" value={v} maxlength="200" oninput={(e) => onvalue(d.key, e.currentTarget.value)} onchange={oncommit} /></label>
        {/if}
      {/each}
    </div>
  {/if}

  <div class="code"><Editor bind:this={editor} value={text} errors={ran.errors.filter((e) => e.file === file)} values={ran.defs} files={shelf} {onchange} {oncommit} {onundo} {onredo} onsave={save} /></div>

  <div id="code-problems" class="problems" role="log" aria-label="Problems">
    {#if stale}
      <p>The sliders changed while this code had mistakes, so it no longer matches the photo. <button class="link" onclick={onfresh}>Write new code from the sliders</button></p>
    {/if}
    {#each ran.errors.slice(0, 20) as e, i (i)}
      <button onclick={() => { if (e.file === file && e.line) editor.goTo(e.line, e.column); }}><span class="mono">{e.file && e.file !== file ? `${e.file} ` : ''}{e.line ? `${e.line}:${e.column}` : ''}</span> {e.message}</button>
    {:else}<p class="fine">No problems.{text.length > MAX_TEXT * 0.9 ? ' This file is close to the size limit.' : ''}</p>{/each}
  </div>
  <p class="fine facts" title="What formulas can ask about this photo">{#each known as [k, v] (k)}<span><b>photo.{k}</b> {show(k, v)}</span>{/each}</p>
</div>

<style>
  .ide { display: grid; grid-template-rows: auto auto auto minmax(0, 1fr) auto auto; height: 100%; min-height: 0; }
  .ide > * { grid-column: 1; min-width: 0; }
  .bar { display: flex; gap: 0.4rem; padding: 0.7rem 1rem 0.35rem; }
  .bar input { flex: 1; font-family: var(--mono); }
  .bar select { width: 5.6rem; font: inherit; font-size: 0.85rem; color: var(--ink); border: 1px solid var(--rule); border-radius: 0; background: transparent; padding: 0 0.3rem; }
  .links { display: flex; flex-wrap: wrap; gap: 0.2rem 1rem; padding: 0 1rem 0.6rem; font-size: 0.8rem; }
  .links a { margin-left: auto; }
  .values { grid-row: 3; display: grid; gap: 0.45rem; max-height: 30vh; overflow-y: auto; padding: 0.6rem 1rem 0.7rem; border-top: 1px solid var(--rule); }
  .code { grid-row: 4; min-height: 0; border-block: 1px solid var(--ink); }
  .problems { grid-row: 5; max-height: 7.5rem; overflow-y: auto; padding: 0.4rem 1rem; font-size: 0.82rem; line-height: 1.45; }
  .problems p { margin: 0; }
  .problems > button { display: block; width: 100%; padding: 0.1rem 0; border: 0; background: none; text-align: left; color: #8a1c12; cursor: pointer; }
  .facts { grid-row: 6; display: flex; flex-wrap: wrap; gap: 0 0.9rem; margin: 0; padding: 0.35rem 1rem 0.5rem; border-top: 1px solid var(--rule); font-family: var(--mono); font-size: 0.72rem; line-height: 1.5; user-select: text; -webkit-user-select: text; }
  .facts b { font-weight: 400; color: #1c5088; }
  @media (max-width: 820px) {
    .bar { padding: 0.5rem 0.8rem 0.3rem; }
    .bar select { font-size: 16px; }
    .links { padding: 0 0.8rem 0.4rem; }
    .code { min-height: 11rem; }
    .ide { height: auto; min-height: 100%; }
    .values { max-height: none; }
  }
</style>
