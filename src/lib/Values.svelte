<script>
  // The sliders that the photo's Aureliano files define under `values`.
  import Slider from './Slider.svelte';
  let { files, onvalue, oncommit } = $props();
  const some = $derived(files.filter((f) => f.defs.length));
  const step = (d) => { const span = d.max - d.min; return span > 20 ? 1 : span > 2 ? 0.1 : 0.01; };
</script>

<div class="values" role="group" aria-label="Values">
  {#each some as f, n (f.file)}
    {#if some.length > 1}<p class="kicker">{f.name}</p>{/if}
  {#each f.defs as d (d.key)}
    {@const v = Object.hasOwn(f.values, d.key) ? f.values[d.key] : d.default}{@const label = d.label || d.key}{@const id = `value-${n ? `${n}-` : ''}${d.key}`}
    {#if d.type === 'number'}
      <Slider {id} {label} min={d.min} max={d.max} step={step(d)} zero={d.default} bind:value={() => v, (x) => onvalue(f.file, d.key, x)} {oncommit} />
    {:else if d.type === 'yes/no'}
      <label class="check"><input {id} type="checkbox" checked={v} onchange={(e) => { onvalue(f.file, d.key, e.currentTarget.checked); oncommit(); }} /><span>{label}</span></label>
    {:else if d.type === 'choice'}
      <div class="field"><span>{label}</span><div class="chips">{#each d.options as o (o)}<button class={['chip', { on: v === o }]} aria-pressed={v === o} onclick={() => { onvalue(f.file, d.key, o); oncommit(); }}>{o}</button>{/each}</div></div>
    {:else}
      <label class="field"><span>{label}</span><input {id} type="text" value={v} maxlength="200" oninput={(e) => onvalue(f.file, d.key, e.currentTarget.value)} onchange={oncommit} /></label>
    {/if}
  {/each}
  {/each}
</div>

<style>
  .kicker { margin: 0.3rem 0 0; }
  .values { display: grid; gap: 0.45rem; max-height: 30vh; overflow-y: auto; padding: 0.6rem 1rem 0.7rem; border-top: 1px solid var(--rule); }
  @media (max-width: 820px) { .values { max-height: none; } }
</style>
