<script>
  // The before/after divider. at: 0..1 across the visible photo.
  let { at = $bindable(0.5) } = $props();
  let line, dragging = false;
  const clamp = (v) => Math.min(1, Math.max(0, v));
  function move(e) {
    if (!dragging) return;
    const b = line.parentElement.getBoundingClientRect();
    at = clamp((e.clientX - b.left) / b.width);
  }
  function key(e) {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); at = clamp(at + d * (e.shiftKey ? 0.1 : 0.02)); }
  }
</script>

<span class="badge">Before</span>
<span class="badge after">After</span>
<div
  bind:this={line} class="line" data-own-pointer style:left={`${at * 100}%`}
  role="slider" tabindex="0" aria-label="Before and after divider" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(at * 100)}
  onpointerdown={(e) => { dragging = true; e.currentTarget.setPointerCapture(e.pointerId); }}
  onpointermove={move} onpointerup={() => (dragging = false)} onpointercancel={() => (dragging = false)} onkeydown={key}
></div>

<style>
  .after { left: auto; right: 0.6rem; }
  .line { position: absolute; top: 0; bottom: 0; width: 32px; margin-left: -16px; cursor: ew-resize; touch-action: none; }
  .line::before { content: ''; position: absolute; left: 15px; top: 0; bottom: 0; width: 2px; background: var(--paper); box-shadow: 0 0 0 1px var(--ink); }
  .line::after { content: ''; position: absolute; left: 6px; top: 50%; width: 20px; height: 20px; margin-top: -10px; border-radius: 50%; background: var(--paper); border: 2px solid var(--ink); }
  .line:focus-visible { outline: 2px solid var(--ink); }
</style>
