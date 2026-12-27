<script>
  // What can be done with the photos selected in the grid.
  import Marks from './Marks.svelte';
  let { chosen, count, source, what = $bindable(), task, busy, ready, canShare, output, onall, onclear, onmark, onapply, onexport, onshare, onremove, oncancel } = $props();
  const n = $derived(chosen.length), many = $derived(`${n} ${n === 1 ? 'photo' : 'photos'}`);
  const same = (key) => (chosen.every((p) => p[key] === chosen[0][key]) ? chosen[0][key] : 0);
  const PARTS = [['look', 'Light and colour'], ['crop', 'Crop, rotation and perspective'], ['lens', 'Lens fixes'], ['masks', 'Masks'], ['spots', 'Spots']];
  const others = $derived(chosen.filter((p) => p.id !== source?.id).length);
</script>

{#if task}
  <div class="block">
    <p class="kicker">{task.name}</p>
    <progress max={task.total} value={task.done} aria-label={task.name}></progress>
    <p class="fine mono">{Math.min(task.done + 1, task.total)} of {task.total}</p>
    <button class="pill" onclick={oncancel} disabled={task.stopping}>{task.stopping ? 'Stopping after this one…' : 'Cancel'}</button>
  </div>
{:else}
  <div class="block">
    <p class="kicker">{many} selected</p>
    <Marks stars={same('stars')} flag={same('flag')} {onmark} />
    <div class="row">
      {#if n < count}<button class="pill ghost" onclick={onall}>Select all {count}</button>{/if}
      <button class="pill ghost" onclick={onclear}>Select none</button>
    </div>
  </div>
  <div class="block">
    <p class="kicker">Copy edits</p>
    {#if source && others}
      <p class="fine">From the open photo, {source.name}, to {others === n ? many : others === 1 ? 'the other one' : `the other ${others}`}. This replaces what {others === 1 ? 'it has' : 'they have'}.</p>
      {#each PARTS as [key, label] (key)}
        <label class="check"><input type="checkbox" bind:checked={what[key]} /><span>{label}</span></label>
      {/each}
      <button class="pill solid wide" onclick={onapply} disabled={busy || !PARTS.some(([k]) => what[k])}>Apply to {others} {others === 1 ? 'photo' : 'photos'}</button>
    {:else}<p class="fine">Open the photo to copy from, then select the others here.</p>{/if}
  </div>
  <div class="block">
    <p class="kicker">Export</p>
    {@render output()}
    <button class="pill solid wide" onclick={onexport} disabled={busy}>Export {many}{n > 1 ? ' as ZIP' : ''}</button>
    {#if canShare}<button class="pill wide" onclick={onshare} disabled={busy}>{ready ? `Share ${many} (ready)` : 'Share or save to Photos'}</button>{/if}
  </div>
  <div class="block"><button class="pill ghost" onclick={onremove} disabled={busy}>Remove {many}</button></div>
{/if}

<style>
  progress { width: 100%; height: 6px; accent-color: var(--ink); }
</style>
