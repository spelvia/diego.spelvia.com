<script>
  // The sliders a Pandora file defines under `values`.
  import Slider from './Slider.svelte';
  let { defs, values, onvalue, oncommit } = $props();
  const step = (d) => { const span = d.max - d.min; return span > 20 ? 1 : span > 2 ? 0.1 : 0.01; };
</script>

<div class="values" role="group" aria-label="Values">
  {#each defs as d (d.key)}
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

<style>
  .values { display: grid; gap: 0.45rem; max-height: 30vh; overflow-y: auto; padding: 0.6rem 1rem 0.7rem; border-top: 1px solid var(--rule); }
  @media (max-width: 820px) { .values { max-height: none; } }
</style>
