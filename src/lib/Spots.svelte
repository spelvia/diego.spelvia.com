<script>
  // Circles of all spots over the stage; the selected one also shows its source.
  let { spots, selected, space, onselect, onmove, oncommit } = $props();
  const view = $derived(spots.map((s) => ({ s, at: space.toStage(s.x, s.y), r: s.r / space.unitAt(s.x, s.y) })));
  const now = $derived(view.find((v) => v.s.id === selected));
  const from = $derived(now && space.toStage(now.s.sx, now.s.sy));
  // The line between the circles, from rim to rim.
  const line = $derived.by(() => {
    if (!now) return null;
    const dx = from[0] - now.at[0], dy = from[1] - now.at[1], d = Math.hypot(dx, dy);
    if (d <= now.r * 2) return null;
    const k = now.r / d;
    return [now.at[0] + dx * k, now.at[1] + dy * k, from[0] - dx * k, from[1] - dy * k];
  });

  let el, drag = null;
  function start(e, what, id, at) {
    if (e.button !== 0) return;
    if (id !== selected) onselect(id);
    const b = el.getBoundingClientRect();
    drag = { what, moved: false, x: e.clientX, y: e.clientY, dx: at[0] - (e.clientX - b.left), dy: at[1] - (e.clientY - b.top) };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag || (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3)) return;
    drag.moved = true;
    const b = el.getBoundingClientRect();
    onmove(drag.what, ...space.fromStage(e.clientX - b.left + drag.dx, e.clientY - b.top + drag.dy));
  }
  function end() { if (drag?.moved) oncommit(); drag = null; }
  function key(e, what, id, at) {
    const n = e.shiftKey ? 20 : 2, d = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
    if (!d) return;
    e.preventDefault();
    if (id !== selected) onselect(id);
    onmove(what, ...space.fromStage(at[0] + d[0], at[1] + d[1]));
    oncommit();
  }
</script>

{#snippet ring(what, id, at, r, name)}
  <button
    data-own-pointer class={[what, { on: id === selected }]} aria-label={name} title={name}
    style:left={`${at[0]}px`} style:top={`${at[1]}px`} style:width={`${Math.max(r * 2, 24)}px`} style:--ring={`${r * 2}px`}
    onpointerdown={(e) => start(e, what, id, at)} onpointermove={move} onpointerup={end} onpointercancel={end}
    onclick={() => { if (id !== selected) onselect(id); }} onkeydown={(e) => key(e, what, id, at)}
  ></button>
{/snippet}

<div class="spots" bind:this={el}>
  {#if line}<svg aria-hidden="true"><line class="under" x1={line[0]} y1={line[1]} x2={line[2]} y2={line[3]} /><line x1={line[0]} y1={line[1]} x2={line[2]} y2={line[3]} /></svg>{/if}
  {#each view as { s, at, r }, i (s.id)}{@render ring('spot', s.id, at, r, `Spot ${i + 1}`)}{/each}
  {#if now}{@render ring('source', now.s.id, from, now.r, 'Source of this spot')}{/if}
</div>

<style>
  .spots { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  line { stroke: #fff; stroke-width: 1.25; }
  .under { stroke: rgba(17, 17, 16, 0.55); stroke-width: 3; }
  /* At least 24px to grab; the ring drawn in it has the spot's true size. */
  button { position: absolute; aspect-ratio: 1; padding: 0; border: 0; border-radius: 50%; background: none; transform: translate(-50%, -50%); pointer-events: auto; touch-action: none; cursor: grab; }
  button:active { cursor: grabbing; }
  button::after { content: ''; position: absolute; left: 50%; top: 50%; width: var(--ring); aspect-ratio: 1; transform: translate(-50%, -50%); border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.8); box-shadow: 0 0 0 1px rgba(17, 17, 16, 0.5); }
  .on::after { border: 2px solid #fff; box-shadow: 0 0 0 1px var(--ink), inset 0 0 0 1px rgba(17, 17, 16, 0.5); }
  .source::after { border-style: dashed; }
</style>
