<script>
  // All photos: a strip under the stage, or a grid over it.
  import { picture } from './picture.js';
  import { FLAGS, SORTS } from './library.js';
  import Marks from './Marks.svelte';
  // photos: those that pass the filter, in order; total: how many there are.
  let { photos, total, current, marked, grid = false, adding, busy, canclose = true, filter, sort, onfilter, onsort, onmark, selected, onselect, onpick, onremove, ongrid } = $props();
  const filtered = $derived(filter.flag !== 'all' || filter.stars > 0);
  const all = () => onfilter({ flag: 'all', stars: 0 });
  const said = (p) => [p.stars && `${p.stars} ${p.stars === 1 ? 'star' : 'stars'}`, p.flag === 1 && 'picked', p.flag === -1 && 'rejected', p.edited && 'edited'].filter(Boolean).join(', ');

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
    if (e.key === ' ') { e.preventDefault(); onselect(p.id, e.shiftKey); return; }
    const all = [...el.querySelectorAll('.pic')], i = all.indexOf(e.currentTarget);
    const columns = Math.max(1, all.findIndex((b) => b.getBoundingClientRect().top > all[0].getBoundingClientRect().top + 1)) || all.length;
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key];
    if (!d) return;
    e.preventDefault();
    all[i + d]?.focus();
  }
</script>

{#snippet pic(p)}
  <button class={['pic', { out: p.flag === -1 }]} data-id={p.id} disabled={busy} aria-label={p.name} aria-description={said(p) || undefined} title={p.name} aria-current={p.id === current ? 'true' : undefined}
    onclick={(e) => (grid && (e.shiftKey || e.metaKey || e.ctrlKey) ? onselect(p.id, e.shiftKey) : onpick(p.id))} onkeydown={grid ? (e) => key(e, p) : undefined}
    onkeyup={grid ? (e) => { if (e.key === ' ') e.preventDefault(); } : undefined}>
    {#if p.thumb}<img alt="" loading="lazy" decoding="async" draggable="false" {@attach picture(p.thumb)} />
    {:else}<span class="mono">{p.name.split('.').pop().slice(0, 5)}</span>{/if}
    {#if p.edited}<span class="mark"></span>{/if}
    {#if p.stars || p.flag}<span class="tag" aria-hidden="true">
      {#if p.flag}<svg viewBox="0 0 24 24"><path d={p.flag === 1 ? 'M6 21V4h12l-3 4.5 3 4.5H6' : 'M6 6l12 12M18 6 6 18'} class={{ fill: p.flag === 1 }} /></svg>{/if}
      {#if p.stars}{p.stars}<svg viewBox="0 0 24 24"><path class="fill" d="m12 3.5 2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 17l-5.4 3 1.2-6-4.5-4.2 6.1-.7z" /></svg>{/if}
    </span>{/if}
  </button>
{/snippet}

{#if grid}
  <div class="gallery" data-own-pointer bind:this={el} role="region" aria-label="All photos">
    <div class="top">
      <h2>{filtered ? `${photos.length} of ${total}` : total} {total === 1 ? 'photo' : 'photos'}{#if adding}<span class="fine"> adding {adding.total - adding.done} more</span>{/if}</h2>
      {#if canclose}<button class="pill" onclick={ongrid}>Done</button>{/if}
      <div class="find">
        <select aria-label="Show" value={filter.flag} onchange={(e) => onfilter({ ...filter, flag: e.currentTarget.value })}>
          {#each FLAGS as [k, label] (k)}<option value={k}>{label}</option>{/each}
        </select>
        <select aria-label="Stars" value={String(filter.stars)} onchange={(e) => onfilter({ ...filter, stars: +e.currentTarget.value })}>
          <option value="0">Any stars</option>
          {#each [1, 2, 3, 4, 5] as n (n)}<option value={String(n)}>{n}{n < 5 ? ' or more' : ''} ★</option>{/each}
        </select>
        <select aria-label="Sort" value={sort} onchange={(e) => onsort(e.currentTarget.value)}>
          {#each SORTS as [k, label] (k)}<option value={k}>{label}</option>{/each}
        </select>
        {#if filtered}<button class="link" onclick={all}>Show all</button>{/if}
      </div>
    </div>
    {#if !photos.length}<p class="none">No photos match.</p>{/if}
    <ul>
      {#each photos as p (p.id)}
        <li class={{ chosen: selected.has(p.id) }}>
          {@render pic(p)}
          <label class="box"><input type="checkbox" disabled={busy} checked={selected.has(p.id)} onclick={(e) => onselect(p.id, e.shiftKey)} aria-label={`Select ${p.name}`} /></label>
          <span class="name">{p.name}</span>
          <button class="x" disabled={busy} onclick={() => onremove(p.id)} aria-label={`Remove ${p.name}`} title="Remove from the library">&times;</button>
        </li>
      {/each}
    </ul>
  </div>
{:else}
  <section class="shelf" aria-label="Photos">
    <div class="bar">
      {#if marked}<Marks stars={marked.stars} flag={marked.flag} {onmark} />{/if}
      {#if filtered}<p class="fine">{photos.length} of {total} <button class="link" onclick={all}>Show all</button></p>{/if}
    </div>
    <div class="strip" bind:this={el}>
      <button class="every" onclick={ongrid} aria-label="All photos" title="All photos, filter and sort (G)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg>
      </button>
      {#each photos as p (p.id)}{@render pic(p)}{:else}<p class="none">No photos match.</p>{/each}
    </div>
  </section>
{/if}

<style>
  .shelf { min-width: 0; background: var(--paper); border-top: 1px solid var(--ink); }
  .bar { display: flex; align-items: center; justify-content: space-between; padding: 0 0.6rem 0 5px; border-bottom: 1px solid var(--rule); }
  .bar .fine { margin: 0; }
  .none { margin: 0; align-self: center; padding: 0.5rem 1rem; font-size: 0.85rem; color: var(--muted); }
  .strip { display: flex; gap: 4px; padding: 5px; overflow-x: auto; overscroll-behavior: contain; scrollbar-width: thin; }
  .out img { opacity: 0.35; }
  .tag { position: absolute; left: 3px; bottom: 3px; display: flex; align-items: center; gap: 1px; padding: 0 3px; font-size: 0.7rem; line-height: 1.35; background: var(--paper); color: var(--ink); }
  .tag svg { width: 11px; height: 11px; stroke-width: 2.4; }
  .fill { fill: currentColor; }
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
  .find { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 0.4rem; }
  select { font: inherit; font-size: 0.8rem; color: var(--ink); padding: 0.25rem 0.3rem; border: 1px solid var(--rule); border-radius: 0; background: var(--paper); min-width: 0; }
  select:focus-visible { outline: 2px solid var(--ink); }
  .top { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; justify-content: space-between; padding: 0.6rem 1rem; background: var(--paper); border-bottom: 1px solid var(--rule); }
  h2 { margin: 0; font-family: var(--serif); font-weight: 400; font-size: 1.6rem; line-height: 1.1; }
  h2 .fine { font-family: var(--sans); }
  ul { list-style: none; margin: 0; padding: 1rem; display: grid; grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr)); gap: 1rem; }
  li { position: relative; min-width: 0; }
  .gallery .pic { width: 100%; aspect-ratio: 1; }
  .gallery .pic img { object-fit: contain; min-height: 0; }
  .box { position: absolute; top: 4px; left: 4px; width: 1.7rem; height: 1.7rem; display: grid; place-items: center; border: 1px solid var(--rule); background: var(--paper); cursor: pointer; }
  .box input { width: 1rem; height: 1rem; margin: 0; accent-color: var(--ink); cursor: pointer; }
  .chosen .pic { background: var(--ink); }
  .chosen .name { color: var(--ink); }
  .name { display: block; margin-top: 0.2rem; font-size: 0.75rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .x { position: absolute; top: 4px; right: 4px; width: 1.7rem; height: 1.7rem; padding: 0; display: grid; place-items: center; line-height: 1; border: 1px solid var(--rule); background: var(--paper); cursor: pointer; }
  @media (max-width: 820px) {
    .strip .pic, .every { height: 3rem; }
    .strip .pic { width: 3.6rem; }
    select { font-size: 16px; flex: 1 1 30%; }
    ul { grid-template-columns: repeat(3, 1fr); gap: 0.5rem; padding: 0.5rem; }
  }
</style>
