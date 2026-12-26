<script>
  import { ZONES } from './colour.js';
  import Slider from './Slider.svelte';
  let { adj = $bindable(), oncommit } = $props();
  let zone = $state('Shadows');
  let dragging = false;
  const hue = $derived(adj[`grade${zone}Hue`]), sat = $derived(adj[`grade${zone}Sat`]);
  const x = $derived(50 + Math.sin(hue * Math.PI / 180) * sat / 2), y = $derived(50 - Math.cos(hue * Math.PI / 180) * sat / 2);
  const changed = (z) => adj[`grade${z}Sat`] || adj[`grade${z}Lum`];

  function move(e) {
    if (!dragging) return;
    const b = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - b.left) / b.width * 2 - 1, dy = (e.clientY - b.top) / b.height * 2 - 1;
    adj[`grade${zone}Sat`] = Math.round(Math.min(1, Math.hypot(dx, dy)) * 100);
    adj[`grade${zone}Hue`] = Math.round((Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360);
  }
  function up() { if (dragging) { dragging = false; oncommit(); } }
</script>

<div class="chips" role="group" aria-label="Part of the photo to tint">
  {#each ZONES as [z, label] (z)}
    <button class={['chip', { on: zone === z }]} aria-pressed={zone === z} onclick={() => (zone = z)}>{label}{changed(z) ? ' *' : ''}</button>
  {/each}
</div>
{#key zone}
  <div class="both">
    <!-- For the pointer only: the Hue and Strength sliders do the same by keyboard. -->
    <div class="wheel" aria-hidden="true"
      onpointerdown={(e) => { if (e.button) return; dragging = true; e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onpointermove={move} onpointerup={up} onpointercancel={up}>
      <span class="knob" style:left={`${x}%`} style:top={`${y}%`}></span>
    </div>
    <div class="sliders">
      <Slider id={`grade${zone}Hue`} label="Hue" min={0} max={360} bind:value={adj[`grade${zone}Hue`]} {oncommit} />
      <Slider id={`grade${zone}Sat`} label="Strength" min={0} max={100} bind:value={adj[`grade${zone}Sat`]} {oncommit} />
      <Slider id={`grade${zone}Lum`} label="Brightness" bind:value={adj[`grade${zone}Lum`]} {oncommit} />
    </div>
  </div>
{/key}
<Slider id="gradeBalance" label="Balance: shadows or highlights" bind:value={adj.gradeBalance} {oncommit} />

<style>
  .both { display: grid; grid-template-columns: 7rem 1fr; gap: 0.9rem; align-items: center; }
  .wheel {
    position: relative; aspect-ratio: 1; border-radius: 50%; border: 1px solid var(--ink); touch-action: none; cursor: crosshair;
    background: radial-gradient(circle closest-side, var(--paper), transparent), conic-gradient(#e33, #ee3, #3e3, #3ee, #33e, #e3e, #e33);
  }
  .knob { position: absolute; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; border: 2px solid var(--ink); background: var(--paper); pointer-events: none; }
</style>
