<script>
  // Go to a file or run a command by typing part of its name.
  let { items, onclose } = $props(); // items: [{ label, note, run }]
  let words = $state(''), chosen = $state(0), box;
  const found = $derived.by(() => {
    const w = words.trim().replace(/^>\s*/, '').toLowerCase().split(/\s+/);
    return items.filter((o) => w.every((x) => o.label.toLowerCase().includes(x))).slice(0, 60);
  });
  function pick(o) { box.close(); o?.run(); }
  function key(e) {
    e.stopPropagation();
    if (e.isComposing) return;
    const n = found.length;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) { e.preventDefault(); chosen = (chosen + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; }
    else if (e.key === 'Enter') { e.preventDefault(); if (n) pick(found[chosen]); }
  }
  const keepInView = (on) => (el) => { if (on) el.scrollIntoView({ block: 'nearest' }); };
</script>

<dialog bind:this={box} {@attach (el) => el.showModal()} {onclose} onclick={(e) => { if (e.target === box) box.close(); }} aria-label="Go to file or command">
  <!-- svelte-ignore a11y_autofocus -->
  <input type="text" autofocus bind:value={words} oninput={() => (chosen = 0)} onkeydown={key} placeholder="Go to a file or run a command" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={found.length ? `palette-${chosen}` : undefined} aria-label="File or command" autocomplete="off" autocapitalize="off" spellcheck="false" />
  <ul id="palette-list" role="listbox" aria-label="Results">
    {#each found as o, i (o.label)}
      <li id={`palette-${i}`} role="option" aria-selected={i === chosen} class={{ on: i === chosen }} {@attach keepInView(i === chosen)} onmousedown={(e) => e.preventDefault()} onclick={() => pick(o)}><span>{o.label}</span><small>{o.note}</small></li>
    {:else}<li class="none">Nothing with that name.</li>{/each}
  </ul>
</dialog>

<style>
  dialog { margin-top: 4.5rem; padding: 0.4rem; width: min(36rem, calc(100vw - 2rem)); border: 1px solid var(--ink); background: var(--paper); color: var(--ink); box-shadow: 0 10px 30px rgba(17, 17, 16, 0.2); }
  dialog::backdrop { background: rgba(17, 17, 16, 0.12); }
  ul { margin: 0.4rem 0 0; padding: 0; list-style: none; max-height: 50vh; overflow-y: auto; }
  li { display: flex; justify-content: space-between; gap: 1rem; padding: 0.2rem 0.5rem; font-size: 0.85rem; cursor: pointer; }
  li small { color: var(--muted); font-size: 0.75rem; }
  li.on { background: var(--ink); color: var(--paper); }
  li.on small { color: inherit; }
  .none { color: var(--muted); cursor: default; }
</style>
