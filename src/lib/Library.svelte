<script>
  // All photos: a strip under the stage, or a grid over it.
  import { picture } from './picture.js';
  let { photos, current, grid = false, adding, busy, canclose = true, onpick, onremove, ongrid } = $props();

  let el = $state();
  // Keep the open photo in sight.
  $effect(() => {
    current; photos.length;
    const b = el?.querySelector('[aria-current]');
    if (!b) return;
    const a = b.getBoundingClientRect(), c = el.getBoundingClientRect();
    if (grid) { if (a.top < c.top || a.bottom > c.bottom) el.scrollTop += a.top - c.top - c.height / 3; }
    else if (a.left < c.left + 60 || a.right > c.right) el.scrollLeft += a.left - c.left - c.width / 2;
  });

  function key(e, p) {
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onremove(p.id); return; }
    const all = [...el.querySelectorAll('.pic')], i = all.indexOf(e.currentTarget);
    const columns = Math.max(1, all.findIndex((b) => b.getBoundingClientRect().top > all[0].getBoundingClientRect().top + 1)) || all.length;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key];
    if (!d) return;
    e.preventDefault();
    all[i + d]?.focus();
  }
</script>

{#snippet pic(p)}
  <button class="pic" disabled={busy} aria-label={p.name} title={p.name} aria-current={p.id === current ? 'true' : undefined}
    onclick={() => onpick(p.id)} onkeydown={grid ? (e) => key(e, p) : undefined}>
    {#if p.thumb}<img alt="" loading="lazy" decoding="async" draggable="false" {@attach picture(p.thumb)} />
    {:else}<span class="mono">{p.name.split('.').pop().slice(0, 5)}</span>{/if}
    {#if p.edited}<span class="mark" title="Edited"></span>{/if}
  </button>
{/snippet}

{#if grid}
  <div class="gallery" data-own-pointer bind:this={el} role="region" aria-label="All photos">
    <div class="top">
      <h2>{photos.length} {photos.length === 1 ? 'photo' : 'photos'}{#if adding}<span class="fine"> adding {adding.total - adding.done} more</span>{/if}</h2>
      {#if canclose}<button class="pill" onclick={ongrid}>Done</button>{/if}
    </div>
    <ul>
      {#each photos as p (p.id)}
        <li>
          {@render pic(p)}
          <span class="name">{p.name}</span>
          <button class="x" disabled={busy} onclick={() => onremove(p.id)} aria-label={`Remove ${p.name}`} title="Remove from the library">&times;</button>
        </li>
      {/each}
    </ul>
  </div>
{:else}
  <section class="strip" bind:this={el} aria-label="Photos">
    <button class="every" onclick={ongrid} aria-label="All photos" title="All photos (G)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg>
    </button>
    {#each photos as p (p.id)}{@render pic(p)}{/each}
  </section>
{/if}

<style>
  .strip { display: flex; gap: 4px; padding: 5px; overflow-x: auto; overscroll-behavior: contain; background: var(--paper); border-top: 1px solid var(--ink); min-width: 0; scrollbar-width: thin; }
  .strip .pic, .every { flex: none; height: 3.6rem; }
  .strip .pic { width: 4.6rem; }
  .every { position: sticky; left: 0; z-index: 1; width: 2.6rem; display: grid; place-items: center; border: 1px solid var(--ink); background: var(--paper); cursor: pointer; }
  svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.6; }

  .pic { position: relative; display: grid; place-items: center; padding: 0; border: 1px solid transparent; background: var(--paper-deep); cursor: pointer; overflow: hidden; color: var(--muted); text-transform: uppercase; }
  .pic img { width: 100%; height: 100%; object-fit: cover; }
  .pic[aria-current] { border-color: var(--paper); outline: 2px solid var(--ink); outline-offset: 0; }
  .pic:focus-visible { outline: 3px solid var(--ink); }
  .mark { position: absolute; right: 4px; bottom: 4px; width: 8px; height: 8px; border-radius: 50%; background: var(--paper); border: 2px solid var(--ink); }

  .gallery { position: absolute; inset: 0; z-index: 2; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; background: var(--paper); cursor: default; }
  .top { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; padding: 0.6rem 1rem; background: var(--paper); border-bottom: 1px solid var(--rule); }
  h2 { margin: 0; font-family: var(--serif); font-weight: 400; font-size: 1.6rem; line-height: 1.1; }
  h2 .fine { font-family: var(--sans); }
  ul { list-style: none; margin: 0; padding: 1rem; display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: 1rem; }
  li { position: relative; min-width: 0; }
  .gallery .pic { width: 100%; aspect-ratio: 1; }
  .gallery .pic img { object-fit: contain; min-height: 0; }
  .name { display: block; margin-top: 0.2rem; font-size: 0.75rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .x { position: absolute; top: 4px; right: 4px; width: 1.7rem; height: 1.7rem; padding: 0; display: grid; place-items: center; line-height: 1; border: 1px solid var(--rule); background: var(--paper); cursor: pointer; }
  @media (max-width: 820px) {
    .strip .pic, .every { height: 3rem; }
    .strip .pic { width: 3.6rem; }
    ul { grid-template-columns: repeat(3, 1fr); gap: 0.5rem; padding: 0.5rem; }
  }
</style>
