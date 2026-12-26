<script>
  // The selected mask's outline and handles, drawn over the stage.
  // space: see photoSpace(). onchange(shape) while dragging, oncommit() after.
  let { mask, space, onchange, oncommit } = $props();
  const line = (pts) => pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');

  const view = $derived.by(() => {
    if (mask.type === 'linear') {
      const a = space.toStage(mask.x0, mask.y0), b = space.toStage(mask.x1, mask.y1), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const d = [b[0] - a[0], b[1] - a[1]], len = Math.hypot(...d) || 1, n = [-d[1] / len * 4000, d[0] / len * 4000];
      const across = (p) => line([[p[0] - n[0], p[1] - n[1]], [p[0] + n[0], p[1] + n[1]]]);
      return { lines: [across(a), across(b)], faint: [across(mid)], handles: [['move', mid, 'Move the gradient'], ['a', a, 'Full effect'], ['b', b, 'No effect']] };
    }
    const c = Math.cos(mask.turn), s = Math.sin(mask.turn);
    const at = (x, y) => space.toStage(mask.cx + c * x * mask.rx - s * y * mask.ry, mask.cy + s * x * mask.rx + c * y * mask.ry);
    const ring = (k) => line(Array.from({ length: 73 }, (_, i) => at(Math.cos(i * Math.PI / 36) * k, Math.sin(i * Math.PI / 36) * k)));
    return { lines: [ring(1)], faint: mask.feather ? [ring(1 - mask.feather / 100)] : [], handles: [['move', at(0, 0), 'Move the ellipse'], ['a', at(1, 0), 'Width and angle'], ['b', at(0, 1), 'Height']] };
  });

  let el, drag = null;
  function put(what, x, y) {
    const [px, py] = space.fromStage(x, y);
    if (mask.type === 'linear') {
      if (what === 'a') onchange({ x0: px, y0: py });
      else if (what === 'b') onchange({ x1: px, y1: py });
      else { const dx = px - (mask.x0 + mask.x1) / 2, dy = py - (mask.y0 + mask.y1) / 2; onchange({ x0: mask.x0 + dx, y0: mask.y0 + dy, x1: mask.x1 + dx, y1: mask.y1 + dy }); }
      return;
    }
    const dx = px - mask.cx, dy = py - mask.cy, r = Math.max(0.004, Math.hypot(dx, dy));
    if (what === 'move') onchange({ cx: px, cy: py });
    else if (what === 'a') onchange({ rx: r, turn: Math.atan2(dy, dx) });
    else onchange({ ry: r });
  }
  function start(e, what, p) {
    if (e.button !== 0) return;
    const b = el.getBoundingClientRect();
    drag = { what, dx: p[0] - (e.clientX - b.left), dy: p[1] - (e.clientY - b.top) };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag) return;
    const b = el.getBoundingClientRect();
    put(drag.what, e.clientX - b.left + drag.dx, e.clientY - b.top + drag.dy);
  }
  function end() { if (drag) { drag = null; oncommit(); } }
  function key(e, what, p) {
    const n = e.shiftKey ? 20 : 4, d = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
    if (!d) return;
    e.preventDefault();
    put(what, p[0] + d[0], p[1] + d[1]);
    oncommit();
  }
</script>

<div class="shape" bind:this={el}>
  <svg aria-hidden="true">
    {#each [...view.faint.map((p) => [p, 'faint']), ...view.lines.map((p) => [p, ''])] as [p, kind], i (i)}
      <polyline class="under" points={p} /><polyline class={kind} points={p} />
    {/each}
  </svg>
  {#each view.handles as [what, p, name] (what)}
    <button
      data-own-pointer class={what} aria-label={name} title={name} style:left={`${p[0]}px`} style:top={`${p[1]}px`}
      onpointerdown={(e) => start(e, what, p)} onpointermove={move} onpointerup={end} onpointercancel={end} onkeydown={(e) => key(e, what, p)}
    ></button>
  {/each}
</div>

<style>
  .shape { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  polyline { fill: none; stroke: #fff; stroke-width: 1.25; }
  .under { stroke: rgba(17, 17, 16, 0.55); stroke-width: 3; }
  .faint { stroke-dasharray: 5 5; }
  /* A large area to grab, with a small dot in it. */
  button { position: absolute; width: 36px; height: 36px; margin: -18px 0 0 -18px; padding: 0; border: 0; background: none; pointer-events: auto; touch-action: none; cursor: grab; }
  button:active { cursor: grabbing; }
  button::after { content: ''; position: absolute; inset: 11px; border-radius: 50%; background: var(--paper); border: 2px solid var(--ink); }
  .move::after { inset: 10px; background: var(--ink); border-color: var(--paper); box-shadow: 0 0 0 1px var(--ink); }
</style>
