<script>
  // One step of a tour, see tour.js. The page stays usable: the shade lets every click through.
  // trying: the step is being done, so shade and card make way for the photo.
  import { placeCard } from './tour.js';
  let { steps, at, trying, narrow, busy, onnext, onback, onsample, onend } = $props();
  const step = $derived(steps[at]), last = $derived(at === steps.length - 1);

  let card = $state(), w = $state(0), h = $state(0), view = $state.raw({ w: innerWidth, h: innerHeight });
  let lit = $state.raw(null); // the lit part, or null while it is not on screen
  const PAD = 6;
  const place = $derived(placeCard(lit, { w, h }, view, step.side));

  function find(selectors) {
    for (const s of selectors) for (const el of document.querySelectorAll(s)) if (el.checkVisibility() && el.getBoundingClientRect().width) return el;
  }
  // The part can move: panels scroll, photos open, windows change size.
  $effect(() => {
    let frame = 0, shown = null;
    const { at: where } = step;
    const look = () => {
      frame = requestAnimationFrame(look);
      const el = find(where), W = innerWidth, H = innerHeight;
      if (el && el !== shown) el.scrollIntoView({ block: 'nearest' });
      shown = el;
      const r = el?.getBoundingClientRect();
      const x = r && Math.max(0, r.left - PAD), y = r && Math.max(0, r.top - PAD);
      const next = r && { x, y, w: Math.min(W, r.right + PAD) - x, h: Math.min(H, r.bottom + PAD) - y };
      if (JSON.stringify(next ?? null) !== JSON.stringify(lit)) lit = next ?? null;
      if (W !== view.w || H !== view.h) view = { w: W, h: H };
    };
    look();
    return () => cancelAnimationFrame(frame);
  });

  function key(e) {
    if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
    // Escape in a field, a menu or on a tool is about that.
    if (!card.contains(e.target) && e.target !== document.body) return;
    e.preventDefault();
    e.stopPropagation();
    onend();
  }
</script>

<svelte:window onkeydowncapture={key} />

{#if lit}<div class={['shade', { away: trying }]} style:left={`${lit.x}px`} style:top={`${lit.y}px`} style:width={`${lit.w}px`} style:height={`${lit.h}px`}></div>
{:else}<div class="shade all"></div>{/if}

<div class={['tour', { away: trying }]} role="dialog" aria-labelledby="tour-title" aria-describedby="tour-text" tabindex="-1" bind:this={card} {@attach (el) => el.focus({ preventScroll: true })}
  bind:offsetWidth={w} bind:offsetHeight={h} style:left={`${place.x}px`} style:top={`${place.y}px`}>
  <p class="kicker">Step {at + 1} of {steps.length}</p>
  <div aria-live="polite">
    <h2 id="tour-title">{step.title}</h2>
    <p id="tour-text">{(narrow && step.phone) || step.text}</p>
  </div>
  <div class="ways">
    <button class="link" onclick={onend}>{last ? 'Close' : 'Skip the tour'}</button>
    {#if step.id === 'open'}<button class="pill solid" onclick={onsample} disabled={busy}>{busy ? 'Opening…' : 'Use a sample photo'}</button>
    {:else if !lit}<button class="pill solid" onclick={onback}>Show me where</button>
    {:else if last}<button class="pill solid" onclick={onend}>Done</button>
    {:else}<button class={['pill', { solid: !step.todo }]} onclick={onnext}>Next</button>{/if}
  </div>
</div>

<style>
  .shade { position: fixed; z-index: 30; pointer-events: none; outline: 2px solid var(--lit); box-shadow: 0 0 0 200vmax rgba(17, 17, 16, 0.6); }
  .shade { transition: opacity 0.2s, left 0.25s, top 0.25s, width 0.25s, height 0.25s; }
  .tour { transition: opacity 0.2s; }
  .away { opacity: 0; pointer-events: none; }
  .shade.all { left: 50%; top: 0; width: 0; height: 0; outline: 0; }
  .tour { position: fixed; z-index: 31; width: min(20rem, calc(100vw - 24px)); padding: 0.9rem 1.1rem 1rem; background: var(--paper); color: var(--ink); border: 2px solid var(--ink); outline: 0; box-shadow: 0 0 0 1px var(--paper), 0 10px 30px rgba(17, 17, 16, 0.35); }
  h2 { margin: 0.35rem 0 0.4rem; font-family: var(--serif); font-weight: 400; font-size: 1.7rem; line-height: 1; }
  p { margin: 0; font-size: 0.9rem; line-height: 1.5; }
  .kicker { font-size: 0.72rem; }
  .ways { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-top: 0.9rem; }
</style>
