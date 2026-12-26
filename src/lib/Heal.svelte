<script>
  import Slider from './Slider.svelte';
  let { count, spot, size, onsize, oncommit, onclone, onother, onremove, onclear } = $props();
</script>

<Slider id="spot-size" label={spot ? 'Size of this spot' : 'Size'} min={1} max={100} zero={20} bind:value={() => size, onsize} {oncommit} />
{#if spot}
  <div class="chips" role="group" aria-label="Method">
    <button class={['chip', { on: !spot.clone }]} aria-pressed={!spot.clone} onclick={() => onclone(false)} title="Match the colours around the spot">Heal</button>
    <button class={['chip', { on: spot.clone }]} aria-pressed={spot.clone} onclick={() => onclone(true)} title="Copy as it is">Clone</button>
  </div>
  <div class="chips">
    <button class="chip" onclick={onother}>Try another source</button>
    <button class="chip" onclick={onremove}>Delete</button>
  </div>
  <p class="fine">Drag the solid circle to move the spot, the dashed one to choose what covers it.</p>
{:else}
  <p class="fine">Tap a dust spot or blemish, with a circle a little larger than it. Zoom in for small ones.</p>
{/if}
{#if count}
  <div class="row"><button class="pill ghost" onclick={onclear}>Remove all spots ({count})</button></div>
{/if}
