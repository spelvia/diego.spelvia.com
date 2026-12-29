<script>
  // The settings page. Changes show at once and are kept in this browser.
  import { TEXTS, THEMES } from './settings.js';
  let { ui, meta, metaMode, metaNote, vim, narrow, hasPhoto, busy, device, onui, onmeta, onvim, ontour, onreset, onclose } = $props();
  let box, after = null; // what to do once the page is closed
  let sure = $state(false), said = $state('');
  const leave = (then) => { after = then; box.close(); };
  const tones = (theme) => (theme === 'device' ? ['paper', 'ink'] : [theme]);
</script>

<dialog bind:this={box} {@attach (el) => el.showModal()} onclose={() => { onclose(); after?.(); }} onclick={(e) => { if (e.target === box) box.close(); }} aria-labelledby="settings-title">
  <div class="page">
    <header><h2 id="settings-title">Settings</h2><button class="pill" onclick={() => box.close()}>Close</button></header>

    <section>
      <p class="kicker" id="theme-title">Theme</p>
      <div class="themes" role="radiogroup" aria-labelledby="theme-title">
        {#each THEMES as [k, label] (k)}
          <label class={{ on: ui.theme === k }}>
            <input class="visually-hidden" type="radio" name="theme" value={k} checked={ui.theme === k} onchange={() => onui({ theme: k })} />
            <span class="swatch" aria-hidden="true">{#each tones(k) as t (t)}<i data-theme={t}><b></b></i>{/each}</span>
            <span>{label}</span>
          </label>
        {/each}
      </div>
      <p class="fine">Grey has no tint of its own, which makes colours easier to judge. Exports are the same in every theme.</p>
    </section>

    <section>
      <p class="kicker">Screen</p>
      <div class="field"><span id="text-title">Text size</span>
        <div class="chips" role="group" aria-labelledby="text-title">{#each TEXTS as [k, label] (k)}<button class={['chip', { on: ui.text === k }]} aria-pressed={ui.text === k} onclick={() => onui({ text: k })}>{label}</button>{/each}</div></div>
      <label class="check"><input type="checkbox" checked={ui.dots} onchange={(e) => onui({ dots: e.currentTarget.checked })} /><span>Halftone dots around the photo</span></label>
      {#if !narrow}<label class="check"><input type="checkbox" checked={vim} onchange={(e) => onvim(e.currentTarget.checked)} /><span>Vim keys in IDE mode</span></label>{/if}
    </section>

    <section>
      <p class="kicker">Exports</p>
      <div class="field"><span id="meta-title">Camera details and location</span>
        <div class="chips" role="group" aria-labelledby="meta-title">{#each meta as [k, label] (k)}<button class={['chip', { on: metaMode === k }]} aria-pressed={metaMode === k} onclick={() => onmeta(k)}>{label}</button>{/each}</div></div>
      <p class="fine">{metaNote}</p>
    </section>

    {@render device()}

    <section>
      <p class="kicker">Tour</p>
      <div class="row">
        <button class="pill ghost" onclick={() => leave(() => ontour(false))} disabled={busy}>Show the tour again</button>
        <button class="pill ghost" onclick={() => leave(() => ontour(true))} disabled={busy || !hasPhoto} title={hasPhoto ? undefined : 'Open a photo first'}>Tour of IDE mode</button>
      </div>
      {#if !hasPhoto}<p class="fine">The tour of IDE mode needs an open photo.</p>{/if}
    </section>

    <section>
      <p class="kicker">Start over</p>
      <p class="fine">Puts the theme, screen, layout, sorting and export choices back as they were at first. Your photos, edits, presets and files stay, and so does the choice to keep photos.</p>
      <div class="row">
        {#if sure}
          <button class="pill ghost" onclick={() => (sure = false)}>Cancel</button>
          <button class="pill solid" onclick={() => { sure = false; onreset(); said = 'Settings are back as they were at first.'; }}>Yes, reset settings</button>
        {:else}<button class="pill ghost" onclick={() => { sure = true; said = ''; }}>Reset settings</button>{/if}
      </div>
      <p class="fine" role="log">{said}</p>
    </section>
  </div>
</dialog>

<style>
  dialog { padding: 0; width: min(34rem, calc(100vw - 2rem)); max-height: min(46rem, calc(100dvh - 2rem)); border: 2px solid var(--ink); background: var(--paper); color: var(--ink); overscroll-behavior: contain; }
  dialog::backdrop { background: rgba(17, 17, 16, 0.45); }
  header { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; justify-content: space-between; height: auto; padding: 0.8rem 1.1rem; background: var(--paper); border-bottom: 1px solid var(--ink); }
  h2 { margin: 0; font-family: var(--serif); font-weight: 400; font-size: 1.9rem; line-height: 1; }
  section { display: grid; gap: 0.6rem; padding: 0.9rem 1.1rem 1rem; border-bottom: 1px solid var(--rule); }
  section:last-child { border: 0; }
  .fine { margin: 0; }
  [role='log']:empty { display: none; }
  .themes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.5rem; }
  .themes label { display: grid; gap: 0.3rem; padding: 0.35rem; border: 1px solid var(--rule); font-size: 0.8rem; line-height: 1.3; cursor: pointer; }
  .themes .on { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
  .themes label:focus-within:has(:focus-visible) { outline: 2px solid var(--ink); outline-offset: 2px; }
  .swatch { display: flex; height: 3.4rem; border: 1px solid var(--rule); }
  .swatch i { flex: 1; display: grid; place-items: center; background: var(--dots) 0 0 / 8px 8px var(--paper-deep); }
  .swatch b { width: 55%; height: 45%; background: var(--paper); border: 1px solid var(--ink); }
  @media (max-width: 820px) {
    dialog { width: 100vw; max-width: none; height: 100dvh; max-height: none; border: 0; }
    .themes { grid-template-columns: repeat(2, 1fr); }
  }
</style>
