<script>
  import { onMount } from 'svelte';
  import { BUILT_IN, NEUTRAL_LOOK, cleanLook, cleanName, loadPresets, mergePresets, presetFile, readPresetFile, sameLook, storePresets } from './presets.js';
  import { download } from './exporter.js';
  import Slider from './Slider.svelte';

  // applied: { id, look, amount } while the picture still matches a preset.
  let { look, applied, draw, onapply, onamount, oncommit, onhover, onnotice, onerror } = $props();

  let mine = $state.raw([]);
  let group = $state('Classic');
  let naming = $state(false);
  let name = $state('');
  let fileInput;

  onMount(() => {
    mine = loadPresets(localStorage);
    // Another tab may have changed them.
    const sync = (e) => { if (e.key === 'pandora.presets') mine = loadPresets(localStorage); };
    addEventListener('storage', sync);
    return () => removeEventListener('storage', sync);
  });

  const items = $derived(group === 'Yours'
    ? mine.map((p) => ({ id: `Yours/${p.name}`, ...p }))
    : BUILT_IN.find(([g]) => g === group)[1]);
  const neutral = $derived(sameLook(look, NEUTRAL_LOOK));
  const current = $derived(applied?.id.startsWith('Yours/') ? applied.id.slice(6) : null);

  function keep(list) {
    mine = list;
    const stored = storePresets(localStorage, list);
    if (!stored) onerror('This browser would not save the preset. It lasts until you close the page.');
    return stored;
  }

  function save(e) {
    e.preventDefault();
    const n = cleanName(name);
    if (!n) return;
    const l = cleanLook($state.snapshot(look));
    const replaced = mine.some((p) => p.name === n);
    const stored = keep(mergePresets(mine, [{ name: n, look: l }]));
    naming = false; name = ''; group = 'Yours';
    onapply({ id: `Yours/${n}`, look: l });
    if (stored) onnotice(replaced ? `Preset "${n}" updated.` : `Preset "${n}" saved on this device.`);
  }

  function remove() {
    if (!confirm(`Delete the preset "${current}"?`)) return;
    keep(mine.filter((p) => p.name !== current));
  }

  async function load(e) {
    const files = [...e.currentTarget.files];
    e.currentTarget.value = '';
    const added = [], skipped = new Set(), failed = [];
    for (const f of files) {
      try {
        const r = await readPresetFile(f);
        added.push(...r.presets);
        r.skipped.forEach((s) => skipped.add(s));
      } catch (err) { failed.push(`${f.name}: ${err.message}`); }
    }
    if (added.length) {
      const stored = keep(mergePresets(mine, added));
      group = 'Yours';
      if (stored) onnotice(`Added ${added.length} preset${added.length === 1 ? '' : 's'}.${skipped.size ? ` Not supported here, so left out: ${[...skipped].join(', ')}.` : ''}`);
    }
    if (failed.length) onerror(failed.join(' '));
  }

  const hover = (e, p) => { if (e.pointerType === 'mouse') onhover(p); };
</script>

<input bind:this={fileInput} class="visually-hidden" type="file" accept=".json,.xmp,application/json" multiple onchange={load} tabindex="-1" aria-hidden="true" />

<div class="tabs" role="group" aria-label="Preset groups">
  {#each [...BUILT_IN.map(([g]) => g), 'Yours'] as g (g)}
    <button class={{ on: group === g }} aria-pressed={group === g} onclick={() => (group = g)}>{g}</button>
  {/each}
</div>

{#snippet preview(l)}<canvas aria-hidden="true" {@attach (el) => draw(el, l)}></canvas>{/snippet}

<div class="grid" role="group" aria-label={`${group} presets`} onpointerleave={() => onhover(null)}>
  <button class={['preset', { on: neutral }]} aria-pressed={neutral} onclick={() => onapply(null)}>{@render preview(NEUTRAL_LOOK)}<span>None</span></button>
  {#each items as p (p.id)}
    <button
      class={['preset', { on: applied?.id === p.id }]} aria-pressed={applied?.id === p.id}
      onpointerenter={(e) => hover(e, p.look)}
      onclick={() => { onhover(null); onapply(p); }}
    >{@render preview(p.look)}<span>{p.name}</span></button>
  {/each}
</div>

{#if applied}
  <Slider id="amount" label="Amount" min={0} max={200} zero={100} bind:value={() => applied?.amount ?? 100, onamount} {oncommit} />
{/if}

{#if group === 'Yours'}
  {#if !mine.length}<p class="fine">Save your current edits as a preset, or import a Lightroom .xmp file.</p>{/if}
  <div class="links">
    <button class="link" onclick={() => fileInput.click()}>Import</button>
    <button class="link" disabled={!mine.length} onclick={() => download(new Blob([presetFile(mine)], { type: 'application/json' }), 'pandora-presets.json')}>Export all</button>
    <button class="link" disabled={!mine.some((p) => p.name === current)} onclick={remove}>Delete selected</button>
  </div>
{/if}

{#if naming}
  <form class="name" onsubmit={save}>
    <input type="text" bind:value={name} maxlength="40" placeholder="Preset name" aria-label="Preset name" {@attach (el) => el.focus()} autocomplete="off" />
    <button class="pill solid" disabled={!cleanName(name)}>Save</button>
    <button class="pill ghost" type="button" onclick={() => (naming = false)}>Cancel</button>
  </form>
{:else}
  <button class="pill ghost" disabled={neutral} onclick={() => { name = current ?? ''; naming = true; }}>Save as preset</button>
{/if}

<style>
  .tabs { display: flex; gap: 0.8rem; border-bottom: 1px solid var(--rule); overflow-x: auto; }
  .tabs button { border: 0; background: none; padding: 0.2rem 0; font-size: 0.82rem; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; white-space: nowrap; }
  .tabs button.on { color: var(--ink); border-color: var(--ink); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 0.4rem; }
  .preset { display: grid; min-width: 0; padding: 0; border: 1px solid var(--rule); background: none; font-size: 0.76rem; line-height: 1.3; cursor: pointer; }
  .preset canvas { display: block; width: 100%; aspect-ratio: 1; background: var(--paper-deep); }
  .preset span { padding: 0.15rem 0.3rem 0.2rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .preset.on { border-color: var(--ink); background: var(--ink); color: var(--paper); }
  @media (hover: hover) { .preset:hover { border-color: var(--ink); } }
  .links { display: flex; gap: 0.9rem; flex-wrap: wrap; }
  .name { display: flex; gap: 0.3rem; flex-wrap: wrap; }
  .name input { flex: 1 1 100%; }
</style>
