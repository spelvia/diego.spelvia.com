<script>
  import { COLOURS, hueRgb } from './colour.js';
  import Slider from './Slider.svelte';
  let { adj = $bindable(), oncommit } = $props();
  let colour = $state('Red');
  const css = (h) => `rgb(${hueRgb(h).map((v) => Math.round(40 + v * 180)).join(' ')})`;
  const changed = (c) => adj[`hue${c}`] || adj[`sat${c}`] || adj[`lum${c}`];
</script>

<div class="swatches" role="group" aria-label="Colour to change">
  {#each COLOURS as [c, h] (c)}
    <button class={{ on: colour === c }} aria-pressed={colour === c} aria-label={c} title={c} onclick={() => (colour = c)}>
      <span class="swatch" style:background={css(h)}></span>{#if changed(c)}<span class="dot"></span>{/if}
    </button>
  {/each}
</div>
{#key colour}
  <div class="sliders">
    <Slider id={`hue${colour}`} label={`${colour}: hue`} bind:value={adj[`hue${colour}`]} {oncommit} />
    <Slider id={`sat${colour}`} label={`${colour}: saturation`} bind:value={adj[`sat${colour}`]} {oncommit} />
    <Slider id={`lum${colour}`} label={`${colour}: brightness`} bind:value={adj[`lum${colour}`]} {oncommit} />
  </div>
{/key}

<style>
  .swatches { display: grid; grid-template-columns: repeat(8, 1fr); }
  button { position: relative; display: grid; justify-items: center; padding: 0.35rem 0 0.6rem; border: 0; border-bottom: 2px solid transparent; background: none; cursor: pointer; }
  button.on { border-color: var(--ink); }
  .swatch { width: 22px; height: 22px; border-radius: 50%; border: 1px solid var(--ink); }
  .dot { position: absolute; bottom: 0.15rem; margin: 0; }
</style>
