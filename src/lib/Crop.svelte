<script>
  // Crop box over the preview. rect is normalised (0..1) to the oriented image.
  // ratio is the locked aspect in normalised units (w/h), or null for free.
  // limit(from, to) returns how far the box may go; a tilted photo has less room.
  let { rect = $bindable(), ratio = null, limit = (from, to) => to, onchange } = $props();

  let box;
  let drag = null;
  const MIN = 0.03;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function start(e, mode) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const b = box.getBoundingClientRect();
    drag = { mode, b, start: { ...rect }, px: e.clientX, py: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function put(to) {
    let r = limit(rect, to);
    // Stopped by one side: still slide along the other.
    if (!ratio || (to.w === rect.w && to.h === rect.h)) {
      r = limit(r, { ...r, x: to.x, w: to.w });
      r = limit(r, { ...r, y: to.y, h: to.h });
    }
    rect = r;
    onchange?.();
  }

  function move(e) {
    if (!drag) return;
    const { mode, b, start: s } = drag;
    const dx = (e.clientX - drag.px) / b.width;
    const dy = (e.clientY - drag.py) / b.height;

    if (mode === 'move') {
      put({ ...s, x: clamp(s.x + dx, 0, 1 - s.w), y: clamp(s.y + dy, 0, 1 - s.h) });
      return;
    }

    // Resize from the anchor (the opposite corner/edge).
    let x0 = s.x, y0 = s.y, x1 = s.x + s.w, y1 = s.y + s.h;
    if (mode.includes('w')) x0 = clamp(s.x + dx, 0, x1 - MIN);
    if (mode.includes('e')) x1 = clamp(s.x + s.w + dx, x0 + MIN, 1);
    if (mode.includes('n')) y0 = clamp(s.y + dy, 0, y1 - MIN);
    if (mode.includes('s')) y1 = clamp(s.y + s.h + dy, y0 + MIN, 1);

    if (ratio) {
      // Corners only. Keep the anchor fixed and fit the ratio inside the bounds.
      const ax = mode.includes('w') ? s.x + s.w : s.x;
      const ay = mode.includes('n') ? s.y + s.h : s.y;
      const maxW = mode.includes('w') ? ax : 1 - ax;
      const maxH = mode.includes('n') ? ay : 1 - ay;
      let w = x1 - x0, h = y1 - y0;
      if (w / h > ratio) h = w / ratio; else w = h * ratio;
      if (w > maxW) { w = maxW; h = w / ratio; }
      if (h > maxH) { h = maxH; w = h * ratio; }
      w = Math.max(w, MIN); h = w / ratio;
      x0 = mode.includes('w') ? ax - w : ax;
      y0 = mode.includes('n') ? ay - h : ay;
      x1 = x0 + w; y1 = y0 + h;
    }
    put({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }

  const end = () => (drag = null);

  function key(e) {
    const step = e.shiftKey ? 0.05 : 0.01;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    put({ ...rect, x: clamp(rect.x + d[0], 0, 1 - rect.w), y: clamp(rect.y + d[1], 0, 1 - rect.h) });
  }

  const handles = $derived(ratio ? ['nw', 'ne', 'sw', 'se'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
</script>

<div class="crop" bind:this={box}>
  <div class="shade" style:clip-path={`polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${rect.x * 100}% ${rect.y * 100}%, ${(rect.x + rect.w) * 100}% ${rect.y * 100}%, ${(rect.x + rect.w) * 100}% ${(rect.y + rect.h) * 100}%, ${rect.x * 100}% ${(rect.y + rect.h) * 100}%, ${rect.x * 100}% ${rect.y * 100}%)`}></div>
  <div
    class="rect"
    role="slider"
    tabindex="0"
    aria-label="Crop area. Drag or use arrow keys to move."
    aria-valuenow={Math.round(rect.x * 100)}
    style:left={`${rect.x * 100}%`}
    style:top={`${rect.y * 100}%`}
    style:width={`${rect.w * 100}%`}
    style:height={`${rect.h * 100}%`}
    onpointerdown={(e) => start(e, 'move')}
    onpointermove={move}
    onpointerup={end}
    onpointercancel={end}
    onkeydown={key}
  >
    <span class="third v1"></span><span class="third v2"></span>
    <span class="third h1"></span><span class="third h2"></span>
    {#each handles as h (h)}
      <span
        class="handle {h}"
        role="presentation"
        onpointerdown={(e) => start(e, h)}
        onpointermove={move}
        onpointerup={end}
        onpointercancel={end}
      ></span>
    {/each}
  </div>
</div>

<style>
  .crop { position: absolute; inset: 0; touch-action: none; }
  .shade { position: absolute; inset: 0; background: rgba(17, 17, 16, 0.55); pointer-events: none; }
  .rect {
    position: absolute;
    outline: 1px solid var(--paper);
    box-shadow: 0 0 0 1px var(--ink);
    cursor: move;
  }
  .rect:focus-visible { outline: 2px solid var(--paper); }
  .third { position: absolute; background: rgba(243, 242, 238, 0.45); pointer-events: none; }
  .v1, .v2 { top: 0; bottom: 0; width: 1px; }
  .h1, .h2 { left: 0; right: 0; height: 1px; }
  .v1 { left: 33.333%; } .v2 { left: 66.666%; }
  .h1 { top: 33.333%; } .h2 { top: 66.666%; }
  .handle {
    position: absolute;
    width: 22px; height: 22px;
    margin: -11px 0 0 -11px;
  }
  .handle::after {
    content: '';
    position: absolute;
    inset: 6px;
    background: var(--paper);
    border: 2px solid var(--ink);
  }
  .nw { left: 0; top: 0; cursor: nwse-resize; }
  .ne { left: 100%; top: 0; cursor: nesw-resize; }
  .sw { left: 0; top: 100%; cursor: nesw-resize; }
  .se { left: 100%; top: 100%; cursor: nwse-resize; }
  .n { left: 50%; top: 0; cursor: ns-resize; }
  .s { left: 50%; top: 100%; cursor: ns-resize; }
  .e { left: 100%; top: 50%; cursor: ew-resize; }
  .w { left: 0; top: 50%; cursor: ew-resize; }
</style>
