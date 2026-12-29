<script>
  // The menu bar. menus: [[name, [{ label, note, run, href, off, on } or null for a line]]]
  import { tick } from 'svelte';
  let { menus, onpicked } = $props();
  let open = $state(-1), bar;

  const items = () => [...bar.querySelectorAll('[role=menu] > :not(:disabled):not(hr)')];
  async function show(i, focus = false) { open = i; await tick(); (focus ? items()[0] : bar.querySelectorAll('.top')[i])?.focus(); }
  function close(back) { const i = open; open = -1; if (back) bar.querySelectorAll('.top')[i]?.focus(); }
  function pick(o) { close(); o.run?.(); onpicked?.(); }
  function key(e) {
    if (e.key === 'Tab') { close(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.stopPropagation(); // the app has single-letter shortcuts
    const n = menus.length, side = { ArrowRight: 1, ArrowLeft: -1 }[e.key], down = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === 'Escape') { if (open >= 0) { e.preventDefault(); close(true); } } else if (side) {
      e.preventDefault();
      const tops = [...bar.querySelectorAll('.top')], at = open >= 0 ? open : tops.indexOf(document.activeElement), to = (at + side + n) % n;
      if (open >= 0) show(to, true); else tops[to].focus();
    } else if (down) {
      e.preventDefault();
      if (open < 0) { show([...bar.querySelectorAll('.top')].indexOf(document.activeElement), true); return; }
      const all = items(), at = all.indexOf(document.activeElement);
      all[at < 0 ? (down > 0 ? 0 : all.length - 1) : (at + down + all.length) % all.length]?.focus();
    }
  }
</script>

<svelte:window onpointerdowncapture={(e) => { if (open >= 0 && !bar.contains(e.target)) close(); }} onblur={() => close()} />

<!-- svelte-ignore a11y_interactive_supports_focus -->
<div class="menus" role="menubar" aria-label="Menu" bind:this={bar} onkeydown={key}>
  {#each menus as [name, list], i (name)}
    <div class="menu">
      <button class={['top', { on: open === i }]} role="menuitem" aria-haspopup="menu" aria-expanded={open === i} onclick={() => (open === i ? close() : show(i))} onpointerenter={(e) => { if (open >= 0 && e.pointerType === 'mouse') show(i); }}>{name}</button>
      {#if open === i}
        <div class="list" role="menu" aria-label={name}>
          {#each list as o, k (k)}
            {#if !o}<hr />
            {:else if o.href}<a role="menuitem" href={o.href} target="_blank" rel="noopener noreferrer" onclick={() => close()}><span>{o.label}</span></a>
            {:else}<button role={o.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={o.on} disabled={o.off} onclick={() => pick(o)}><i aria-hidden="true">{o.on ? '✓' : ''}</i><span>{o.label}</span><small>{o.note ?? ''}</small></button>{/if}
          {/each}
        </div>
      {/if}
    </div>
  {/each}
</div>

<style>
  .menus { display: flex; align-self: stretch; }
  .menu { position: relative; display: flex; }
  .top { padding: 0 0.6rem; border: 0; background: none; font-size: 0.82rem; cursor: pointer; }
  .top:hover, .top.on { background: color-mix(in srgb, var(--ink) 10%, transparent); }
  .top:focus-visible { outline-offset: -2px; }
  .list { position: absolute; z-index: 20; top: 100%; left: 0; min-width: 15.5rem; padding: 0.3rem 0; background: var(--paper); border: 1px solid var(--ink); box-shadow: 0 8px 24px rgba(17, 17, 16, 0.18); }
  .list > button, .list > a { display: flex; align-items: center; width: 100%; padding: 0.22rem 0.9rem 0.22rem 1.8rem; border: 0; background: none; color: inherit; font-size: 0.82rem; line-height: 1.5; text-align: left; text-decoration: none; cursor: pointer; }
  .list span { flex: 1; }
  .list i { width: 1rem; margin-left: -1rem; font-style: normal; font-size: 0.75rem; }
  .list small { margin-left: 1.5rem; color: var(--muted); font-size: 0.74rem; }
  .list > :not(:disabled):not(hr):hover, .list > :focus-visible { background: var(--ink); color: var(--paper); outline: 0; }
  .list > :not(:disabled):hover small, .list > :focus-visible small { color: inherit; }
  .list > :disabled { opacity: 0.4; cursor: default; }
  hr { margin: 0.3rem 0; border: 0; border-top: 1px solid var(--rule); }
</style>
