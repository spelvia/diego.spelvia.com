<script>
  let { onclose } = $props();
  const KEYS = [
    ['File', [['Cmd/Ctrl + O', 'Open photos'], ['Cmd/Ctrl + V', 'Paste a photo'], ['Left / Right', 'Previous or next photo'], ['G', 'All photos'], ['Cmd/Ctrl + S', 'Export settings, then export']]],
    ['Edit', [['Cmd/Ctrl + Z', 'Undo'], ['Shift + Cmd/Ctrl + Z', 'Redo'], ['L', 'Presets'], ['E', 'Edit'], ['H', 'Heal'], ['M', 'Masks'], ['C', 'Crop'], ['W', 'White balance picker'], ['I', 'Manual or IDE'], ['Enter / Esc', 'Apply or cancel the crop']]],
    ['Sorting', [['1 to 5, 0', 'Stars, or none'], ['P / X / U', 'Pick, reject, or no flag'], ['Shift + any of these', 'Mark it and go to the next']]],
    ['All photos', [['Space', 'Select or not'], ['Shift + click', 'Select up to here'], ['Cmd/Ctrl + A', 'Select all'], ['Cmd/Ctrl + Z', 'Undo copied edits']]],
    ['Masks', [['[ / ]', 'Smaller or larger brush or spot'], ['X', 'Paint or erase'], ['O', 'Show the area in red'], ['Two fingers, wheel', 'Move and zoom while painting']]],
    ['View', [['Z', 'Fit or 100%'], ['+ / -', 'Zoom in or out'], ['Y', 'Before and after'], ['J', 'Show clipping'], ['\\', 'Hold to see the original'], ['?', 'This list']]],
    ['Photo', [['Double-click', 'Fit or 100%'], ['Pinch, Ctrl + wheel', 'Zoom'], ['Drag', 'Move around when zoomed'], ['Press and hold', 'See the original']]],
    ['Code', [['Ctrl + Space', 'Suggestions'], ['Tab, Shift + Tab', 'Further in or out'], ['Cmd/Ctrl + S', 'Save the file'], ['Cmd/Ctrl + P', 'Go to a file or command'], ['Cmd/Ctrl + B', 'Show or hide the files'], ['Shift + Cmd/Ctrl + F', 'Search in files'], ['Cmd/Ctrl + Enter', 'Apply this file to the photo'], ['Esc, then Tab', 'Leave the editor'], ['View, Vim keys', 'Edit code with the keys of Vim']]],
    ['Sliders', [['Arrow keys', 'Change the value'], ['Enter', 'Type a value'], ['Double-click', 'Reset']]],
  ];
</script>

<dialog {@attach (el) => el.showModal()} {onclose} onclick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }} aria-label="Keyboard shortcuts">
  <div>
    <h2>Shortcuts</h2>
    {#each KEYS as [group, list] (group)}
      <p class="kicker">{group}</p>
      <dl>
        {#each list as [key, what] (key)}<dt class="mono">{key}</dt><dd>{what}</dd>{/each}
      </dl>
    {/each}
    <form method="dialog"><button class="pill">Close</button><span class="fine">Diego Studio {__VERSION__}</span></form>
  </div>
</dialog>

<style>
  dialog { padding: 0; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); width: min(26rem, calc(100vw - 2rem)); }
  dialog::backdrop { background: rgba(17, 17, 16, 0.45); }
  dialog > div { padding: 1.1rem 1.3rem; }
  h2 { font-family: var(--serif); font-weight: 400; font-size: 1.9rem; line-height: 1; margin: 0 0 1rem; }
  dl { display: grid; grid-template-columns: 11rem 1fr; gap: 0.15rem 0.75rem; margin: 0.25rem 0 0.9rem; font-size: 0.85rem; align-items: baseline; }
  dd { margin: 0; }
  form { display: flex; align-items: center; justify-content: space-between; }
  form .fine { margin: 0; }
</style>
