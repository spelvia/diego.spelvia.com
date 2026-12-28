<script>
  import Slider from './Slider.svelte';
  import { MASK_NAMES, MASK_SLIDERS, MAX_MASKS, isFlat, noAdj } from './masks.js';
  // brush: { size, soft, erase }, how the next stroke is painted.
  let { masks, selected, brush = $bindable(), show = $bindable(), onadd, onselect, onpatch, onremove, oncommit } = $props();
  const mask = $derived(masks.find((m) => m.id === selected));
  const names = $derived.by(() => {
    const n = {};
    return masks.map((m) => m.file ? m.name : `${MASK_NAMES[m.type]} ${(n[m.type] = (n[m.type] ?? 0) + 1)}`);
  });
  const now = (patch) => { onpatch(patch); oncommit(); };
</script>

<div class="block">
  <p class="kicker">Add a mask</p>
  <div class="row add">
    {#each Object.entries(MASK_NAMES) as [type, name] (type)}
      <button class="pill ghost" onclick={() => onadd(type)} disabled={masks.length >= MAX_MASKS} aria-label={`Add ${name.toLowerCase()} mask`}>{name}</button>
    {/each}
  </div>
  {#if !masks.length}
    <p class="fine">Change a part of the photo only: paint it with a brush, fade across it with a linear mask (skies), or draw an ellipse with a radial one (faces).</p>
  {:else}
    <div class="chips" role="group" aria-label="Masks">
      {#each masks as m, i (m.id)}
        <button class={['chip', { on: m.id === selected, off: !m.on }]} aria-pressed={m.id === selected} onclick={() => onselect(m.id === selected ? null : m.id)}>{names[i]}</button>
      {/each}
    </div>
  {/if}
</div>

{#if mask}
  <div class="block">
    <div class="chips">
      <button class={['chip', { on: show }]} aria-pressed={show} onclick={() => (show = !show)} title="Show the area in red (O)">Show area</button>
      <button class={['chip', { on: mask.invert }]} aria-pressed={mask.invert} onclick={() => now({ invert: !mask.invert })}>Invert</button>
      <button class={['chip', { on: !mask.on }]} aria-pressed={!mask.on} onclick={() => now({ on: !mask.on })}>Turn off</button>
      <button class="chip" onclick={onremove}>Delete</button>
    </div>
    {#if mask.file}<p class="fine">This mask is the file {mask.file}. What you change here is written there.</p>{/if}
    {#if mask.type === 'brush'}
      <div class="chips" role="group" aria-label="Brush">
        <button class={['chip', { on: !brush.erase }]} aria-pressed={!brush.erase} onclick={() => (brush.erase = false)}>Paint</button>
        <button class={['chip', { on: brush.erase }]} aria-pressed={brush.erase} onclick={() => (brush.erase = true)}>Erase</button>
      </div>
      <div class="sliders">
        <Slider id="brush-size" label="Size" min={1} max={100} zero={30} bind:value={brush.size} />
        <Slider id="brush-soft" label="Softness" min={0} max={100} zero={60} bind:value={brush.soft} />
      </div>
      <p class="fine">{mask.strokes.length ? 'Zoom in for a finer brush: its size stays the same on screen.' : 'Paint on the photo. The area shows in red until you move a slider.'}</p>
    {:else if mask.type === 'radial'}
      <Slider id="mask-feather" label="Feather" min={0} max={100} zero={50} bind:value={() => mask.feather, (feather) => onpatch({ feather })} {oncommit} />
    {:else}
      <p class="fine">Full effect at one line, none at the other. Drag the dots on the photo.</p>
    {/if}
  </div>
  <div class="block">
    <div class="head">
      <span class="kicker">In this area</span>
      {#if !isFlat(mask)}<button class="link" aria-label="Reset mask sliders" onclick={() => now({ adj: noAdj() })}>Reset</button>{/if}
    </div>
    <div class="sliders">
      {#each MASK_SLIDERS as [key, label] (key)}
        <Slider id={`mask-${key}`} {label} bind:value={() => mask.adj[key], (v) => onpatch({ adj: { ...mask.adj, [key]: v } })} {oncommit} />
      {/each}
    </div>
    <p class="fine">These add to the sliders in Edit.</p>
  </div>
{/if}

<style>
  .add .pill { padding-inline: 0.4rem; white-space: nowrap; }
  .off { text-decoration: line-through; }
</style>
