<script>
  // Stars and pick or reject for one photo. Pressing the current one again clears it.
  let { stars, flag, onmark } = $props();
</script>

<div role="group" aria-label="Stars and flag">
  <button class={{ on: flag === 1 }} aria-pressed={flag === 1} aria-label="Pick" title="Pick (P)" onclick={() => onmark({ flag: flag === 1 ? 0 : 1 })}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4h12l-3 4.5 3 4.5H6" /></svg>
  </button>
  <button class={{ on: flag === -1 }} aria-pressed={flag === -1} aria-label="Reject" title="Reject (X)" onclick={() => onmark({ flag: flag === -1 ? 0 : -1 })}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
  </button>
  <span></span>
  {#each [1, 2, 3, 4, 5] as n (n)}
    <button class={{ star: stars >= n }} aria-pressed={stars === n} aria-label={`${n} ${n === 1 ? 'star' : 'stars'}`} title={`${n} ${n === 1 ? 'star' : 'stars'} (${n})`} onclick={() => onmark({ stars: stars === n ? 0 : n })}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 17l-5.4 3 1.2-6-4.5-4.2 6.1-.7z" /></svg>
    </button>
  {/each}
</div>

<style>
  div { display: flex; align-items: center; }
  button { display: grid; place-items: center; width: 1.9rem; height: 1.9rem; padding: 0; border: 0; background: none; cursor: pointer; }
  span { width: 0.5rem; }
  svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; }
  .on { background: var(--ink); color: var(--paper); }
  .on path, .star path { fill: currentColor; }
  @media (max-width: 820px) { button { width: 2.15rem; height: 2.15rem; } }
</style>
