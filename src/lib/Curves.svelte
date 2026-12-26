<script>
  import { CHANNELS, LINE, MAX_POINTS, MIN_GAP, cleanCurves, interpolator } from './curves.js';
  let { curves = null, onchange, oncommit } = $props();

  let channel = $state('rgb');
  let selected = $state(-1);
  let plot;
  let drag = null;
  let emitted;
  // Undo, presets and reset replace the curves: forget the selected point.
  $effect(() => { if (curves !== emitted && JSON.stringify(curves) !== JSON.stringify(emitted)) selected = -1; });
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  const points = $derived(curves?.[channel] ?? LINE());
  const path = $derived.by(() => {
    const f = interpolator(points);
    let d = '';
    for (let i = 0; i <= 100; i++) d += `${i ? 'L' : 'M'}${i} ${(100 - f(i / 100) * 100).toFixed(2)}`;
    return d;
  });
  const edited = (k) => !!curves && !!cleanCurves({ [k]: curves[k] });

  function set(list) {
    const all = Object.fromEntries(CHANNELS.map(([k]) => [k, k === channel ? list : curves?.[k] ?? LINE()]));
    emitted = cleanCurves(all);
    onchange(emitted);
  }

  function at(e) {
    const b = plot.getBoundingClientRect();
    return { x: (e.clientX - b.left) / b.width, y: 1 - (e.clientY - b.top) / b.height, px: b.width };
  }

  function down(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    const { x, y, px } = at(e);
    const reach = (e.pointerType === 'touch' ? 24 : 12) / px;
    let list = points.map((p) => [...p]);
    let i = -1, best = reach;
    list.forEach((p, k) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < best) { best = d; i = k; } });
    if (i < 0) {
      if (list.length >= MAX_POINTS) return;
      const nx = clamp(x, 0, 1);
      if (list.some((p) => Math.abs(p[0] - nx) < MIN_GAP)) return;
      i = list.findIndex((p) => p[0] > nx);
      if (i < 0) i = list.length;
      list.splice(i, 0, [nx, clamp(y, 0, 1)]);
      set(list);
    }
    selected = i;
    drag = { i, list };
    plot.focus({ preventScroll: true });
    plot.setPointerCapture(e.pointerId);
  }

  function place(list, i, x, y) {
    const lo = i ? list[i - 1][0] + MIN_GAP : 0;
    const hi = i < list.length - 1 ? list[i + 1][0] - MIN_GAP : 1;
    return list.map((p, k) => (k === i ? [clamp(x, lo, hi), clamp(y, 0, 1)] : p));
  }

  function move(e) {
    if (!drag) return;
    const { x, y } = at(e);
    const { i, list } = drag;
    // Dragging an inner point well outside the box removes it.
    const out = (x < -0.12 || x > 1.12 || y < -0.12 || y > 1.12) && i > 0 && i < list.length - 1;
    if (out) set(list.filter((_, k) => k !== i));
    else { drag.list = place(list, i, x, y); set(drag.list); }
    selected = out ? -1 : i;
  }

  function up() {
    if (!drag) return;
    drag = null;
    oncommit();
  }

  function remove(i) {
    if (i <= 0 || i >= points.length - 1) return;
    set(points.filter((_, k) => k !== i));
    selected = -1;
    oncommit();
  }

  function key(e) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (e.key === '[' || e.key === ']') {
      selected = clamp(selected + (e.key === ']' ? 1 : -1), 0, points.length - 1);
    } else if (d && points[selected]) {
      e.preventDefault();
      const s = e.shiftKey ? 0.05 : 0.01, p = points[selected];
      set(place(points, selected, p[0] + d[0] * s, p[1] + d[1] * s));
      oncommit();
    } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected); }
  }
</script>

<div class="curves">
  <div class="chips">
    {#each CHANNELS as [k, label] (k)}
      <button class={['chip', { on: channel === k }]} aria-pressed={channel === k} onclick={() => { channel = k; selected = -1; }}>{label}{edited(k) ? ' *' : ''}</button>
    {/each}
  </div>
  <!-- A custom widget: role=application with its own keys, described in the label. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <svg
    bind:this={plot}
    viewBox="0 0 100 100"
    role="application"
    tabindex="0"
    aria-label={`${channel} tone curve, ${points.length} points. Use [ and ] to pick a point, arrows to move it, Delete to remove it.`}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    ondblclick={() => remove(selected)}
    onkeydown={key}
  >
    <path class="grid" d="M25 0V100M50 0V100M75 0V100M0 25H100M0 50H100M0 75H100" />
    <path class="diagonal" d="M0 100L100 0" />
    <path class="line" d={path} />
    {#each points as p, i (i)}
      <circle class={{ on: i === selected }} cx={p[0] * 100} cy={100 - p[1] * 100} r="2.2" />
    {/each}
  </svg>
  <div class="foot">
    <span class="fine">{points[selected] ? `${Math.round(points[selected][0] * 255)} to ${Math.round(points[selected][1] * 255)}` : 'Click to add a point. Drag it out to remove it.'}</span>
    <button class="link" onclick={() => { set(LINE()); selected = -1; oncommit(); }} disabled={!edited(channel)}>Reset</button>
  </div>
</div>

<style>
  .curves { display: grid; gap: 0.6rem; }
  svg { width: 100%; aspect-ratio: 1; border: 1px solid var(--ink); background: var(--paper); touch-action: none; cursor: crosshair; overflow: visible; }
  /* On phones the preview stays on screen, so the box must fit below it. */
  @media (max-width: 820px) { svg { max-width: min(210px, 25dvh); justify-self: center; } }
  svg:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  path { fill: none; vector-effect: non-scaling-stroke; pointer-events: none; }
  .grid { stroke: var(--rule); stroke-width: 1; }
  .diagonal { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 3 3; }
  .line { stroke: var(--ink); stroke-width: 2; }
  circle { fill: var(--paper); stroke: var(--ink); stroke-width: 1.5; vector-effect: non-scaling-stroke; pointer-events: none; }
  circle.on { fill: var(--ink); }
  .foot { display: flex; justify-content: space-between; align-items: baseline; gap: 0.5rem; }
</style>
