<script>
  // A pipeline as boxes and lines, in place of the photo while its file is in front.
  // Everything done here changes the text of the file, which stays beside it.
  import { untrack } from 'svelte';
  import { LIMITS, compile } from '../engine/index.js';
  import { BOX, arrange, canFollow, changeJob, createPipe, exportPipe, freeName, loadPlaces, pathFrom, readPipe, storePlaces } from './pipeline.js';
  import { cleanPath, kindOf } from './code.js';
  import { needsOf } from './opening.js';
  import Values from './Values.svelte';

  // photo: { bitmap, meta }. onchange(text, how): as in Ide. onfile(path): show that file. onsave({ blob, ext }, name): download it. onneed(files, path): files for what it lacks.
  let { text, file, shelf, photo, facts, narrow, busy = $bindable(), onchange, onfile, onsave, onneed, onnotice, onerror } = $props();

  let good = $state.raw(null); // the last { text, pipeline } without mistakes
  let shown = $state.raw({}); // by name of a job, 'photo' for the photo: { size, canvas, runs, errors }
  let picked = $state('photo'), scale = $state(1), broken = $state(''), tries = $state(0);
  let places = $state.raw({}), drag = $state.raw(null), wire = $state.raw(null), area = $state();

  const read = $derived(readPipe(text, file, shelf));
  $effect(() => { if (read.pipeline) good = { text, file, pipeline: read.pipeline }; });
  // Props change with every letter typed; these only when there is something else to show.
  const here = $derived(file), bitmap = $derived(photo.bitmap);
  $effect(() => { places = loadPlaces(localStorage, here); picked = 'photo'; });
  const pipeline = $derived(good?.file === file ? good.pipeline : null), stale = $derived(!read.pipeline);
  const missing = $derived(stale ? needsOf(text, file, shelf).missing : []); // files that it uses and you do not have
  let needInput = $state(), needed = null;
  const boxes = $derived(pipeline ? arrange(pipeline, places) : []);
  const box = $derived(boxes.find((b) => b.id === picked) ?? boxes[0]);
  const width = $derived(Math.max(0, ...boxes.map((b) => b.x + b.w)) + 16), height = $derived(Math.max(0, ...boxes.map((b) => b.y + b.h)) + 16);
  const lit = $derived.by(() => { const out = new Set(); const go = (id) => { const b = boxes.find((o) => o.id === id); if (!b || out.has(id)) return; out.add(id); go(b.from); go(b.top); }; go(box?.id); return out; });
  /** Where the line from the box before it ends; a blend has two such places, the picture on top is the upper one. */
  const portOf = (b, top) => b.y + b.h * (b.top ? (top ? 0.36 : 0.76) : 0.5);
  const lines = $derived(boxes.flatMap((b) => ['from', 'top'].filter((k) => b[k]).map((k) => { const a = boxes.find((o) => o.id === b[k]); return { id: `${b.id} ${k}`, d: curve(a.x + a.w, a.y + a.h / 2, b.x, portOf(b, k === 'top')), on: lit.has(b.id) }; })));
  const resultOf = (b) => shown[b.kind === 'job' ? b.name : b.kind === 'out' ? b.output.from : 'photo'];
  const uses = $derived(box?.kind === 'job' ? box.job.use.map((u, i) => ({ file: String(i), name: u.file, defs: compile(shelf[u.file] ?? '', { file: u.file, load: (p) => shelf[p] ?? null }).preset?.values ?? [], values: u.values })) : []);
  const says = (o) => [o.format === 'png' ? 'PNG' : `JPEG ${o.quality}`, o.longSide ? `${o.longSide} px` : ''].filter(Boolean).join(', ');

  function curve(x1, y1, x2, y2) { const k = Math.max(24, Math.abs(x2 - x1) / 2); return `M${x1} ${y1}C${x1 + k} ${y1} ${x2 - k} ${y2} ${x2} ${y2}`; }

  // ---- drawing: one run at a time, the last text wins -------------------------------
  let pipe = null, running = false, wanted = null;
  $effect(() => {
    const known = facts;
    tries;
    let mine;
    try { mine = createPipe({ bitmap, original: untrack(() => photo.original) }, known, bitmap.space && bitmap.space !== 'srgb' && matchMedia('(color-gamut: p3)').matches ? 'p3' : 'srgb'); broken = ''; } catch (e) { broken = e.message; }
    pipe = mine;
    shown = {};
    return () => { pipe = null; mine?.destroy(); };
  });
  $effect(() => { bitmap; facts; tries; wanted = good && good.file === file ? { ...good, shelf } : null; go(); });
  async function go() {
    if (running) return;
    running = true;
    try {
      while (wanted && pipe) {
        const w = wanted, next = {};
        wanted = null;
        await new Promise((r) => requestAnimationFrame(r));
        if (!pipe) break;
        await pipe.run(w.text, w.file, w.shelf, w.pipeline.jobs, (name, r) => { next[name ?? 'photo'] = r; shown = { ...shown, [name ?? 'photo']: r }; }, () => wanted !== null);
        if (!wanted && pipe) shown = next;
      }
    } catch (e) { if (pipe) broken = `The jobs could not be drawn: ${e.message}`; } finally { running = false; }
    if (wanted && pipe) go();
  }
  /** Shows a canvas that was drawn before, at the size of the element. */
  const paint = (from) => (el) => {
    if (!from) return;
    el.width = from.width; el.height = from.height;
    el.getContext('2d', { colorSpace: from.getContext('2d').getContextAttributes?.().colorSpace ?? 'srgb' }).drawImage(from, 0, 0);
  };

  // ---- changes ----------------------------------------------------------------------
  function change(name, changes, how = 'step') {
    if (stale || busy) { onnotice('Fix the mistakes in the file first, see Problems.'); return; }
    const next = changeJob(text, file, shelf, name, changes);
    if (next === null) onnotice('That change does not fit in this file. Make it in the code.'); else if (next !== text) onchange(next, how);
  }
  const bare = (p) => p.split('/').at(-1).replace(/\.ya?ml$/, '');
  const mixOf = ({ amount, with: name, mask }) => `${amount}% of ${name ?? 'the photo'}${mask ? `, ${bare(mask.file)}` : ''}`;
  // What a job can use: your files, except pipelines.
  const usable = $derived(Object.keys(shelf).filter((p) => p !== file && ['Preset', 'Mask', 'Geometry'].includes(kindOf(shelf[p]))).sort());
  const masks = $derived(usable.filter((p) => kindOf(shelf[p]) === 'Mask'));
  /** A change that makes or takes away a box, then shows `next`. */
  function build(name, changes, next, why) {
    if (stale || busy) { change(name, changes); return; }
    const made = changeJob(text, file, shelf, name, changes);
    if (made === null) { onnotice(why); return; }
    onchange(made, 'step');
    picked = next;
  }
  function add(path) {
    const from = box.kind === 'job' ? box.name : null, name = freeName(pipeline.jobs, path);
    build(name, { add: { from, file: pathFrom(file, path) } }, `job-${name}`, pipeline.jobs.length >= LIMITS.jobs ? `A pipeline has at most ${LIMITS.jobs} jobs.` : `${path} does not fit here. Look at it in the code first.`);
  }
  /** A new job with the picture of `name` on this box. */
  function mix(name) {
    const from = box.kind === 'job' ? box.name : null, job = freeName(pipeline.jobs, 'blend');
    const full = pipeline.jobs.length >= LIMITS.jobs ? `A pipeline has at most ${LIMITS.jobs} jobs.` : pipeline.jobs.filter((j) => j.blend).length >= LIMITS.blends ? `A pipeline has at most ${LIMITS.blends} blends.` : 'These two do not fit together here. Make it in the code.';
    build(job, { add: { from, with: name, amount: 50 } }, `job-${job}`, full);
  }
  function remove() {
    // What is on top of it moves to what is before it, and a blend needs two different pictures.
    const next = (n) => (n === box.name ? box.job.from : n), lone = pipeline.jobs.find((j) => j.blend && j.name !== box.name && next(j.from) === next(j.blend.with));
    build(box.name, { remove: true }, box.from, lone ? `Then "${lone.name}" has only one picture left. Remove that one first.` : 'This job makes the only picture, so it has to stay.');
  }
  const addOutput = () => { const name = freeName(pipeline.outputs, box.name); build(box.name, { output: name }, `out-${name}`, 'This picture could not be added. Make it in the code.'); };
  const removeOutput = () => build(box.output.from, { removeOutput: box.name }, box.from, 'A pipeline needs at least one picture.');
  const written = $derived(!!good && /^\s+["']?outputs["']?\s*:/m.test(good.text)); // else every last job is a picture
  let sliding = false;
  const setValue = (i, k, v) => { change(box.name, { use: +i, values: { [k]: v } }, sliding ? 'join' : 'step'); sliding = true; };
  /** key: 'from', or 'with' for the picture on top of a blend. The one it has already makes the two swap. */
  function follow(name, from, key = 'from') {
    const { blend, from: under } = pipeline.jobs.find((j) => j.name === name), other = key === 'from' ? blend?.with : under;
    if (blend && from === other) change(name, { from: blend.with, with: under });
    else if (canFollow(pipeline.jobs, name, from)) change(name, { [key]: from });
    else onnotice(from === name ? 'A job cannot build on itself.' : `"${from}" already builds on "${name}".`);
  }

  const point = (e) => { const r = area.getBoundingClientRect(); return [(e.clientX - r.left + area.scrollLeft) / scale, (e.clientY - r.top + area.scrollTop) / scale]; };
  const over = ([x, y]) => boxes.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  function down(e, b) {
    if (e.button !== 0) return;
    const [x, y] = point(e);
    drag = { id: b.id, dx: x - b.x, dy: y - b.y, x, y, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (wire) { wire = { ...wire, to: point(e) }; return; }
    if (!drag) return;
    const [x, y] = point(e);
    if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) < 4) return;
    drag = { ...drag, moved: true };
    places = { ...places, [drag.id]: [Math.max(0, Math.round(x - drag.dx)), Math.max(0, Math.round(y - drag.dy))] };
  }
  function up() {
    if (drag?.moved) storePlaces(localStorage, file, places);
    drag = null;
  }
  function pull(e, b, key = 'from') {
    e.stopPropagation();
    wire = { box: b, key, to: point(e) };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function drop(e) {
    const { box: b, key } = wire, on = over(point(e));
    wire = null;
    if (on && on.id !== b.id && on.id !== (key === 'from' ? b.from : b.top) && on.kind !== 'out') follow(b.name, on.kind === 'photo' ? null : on.name, key === 'top' ? 'with' : 'from');
  }
  const arrow = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
  function nudge(e, b) {
    const by = arrow[e.key];
    if (!by || e.metaKey || e.ctrlKey) return;
    e.preventDefault(); e.stopPropagation();
    places = { ...places, [b.id]: [Math.max(0, b.x + by[0]), Math.max(0, b.y + by[1])] };
    storePlaces(localStorage, file, places);
  }
  const tidy = () => { places = {}; storePlaces(localStorage, file, places); fit(); };
  const fit = () => { if (area) scale = Math.min(1, Math.max(0.3, Math.min(area.clientWidth / width, area.clientHeight / height))); };
  let fitted = '';
  $effect(() => { if (area?.clientWidth && boxes.length && fitted !== file) { fitted = file; fit(); } });

  // ---- files ------------------------------------------------------------------------
  async function save(outputs) {
    if (stale || busy) return;
    busy = true;
    onnotice('Making the pictures…');
    let n = 0;
    try {
      await exportPipe(photo, { text, file, shelf, facts, pipeline, outputs }, (o, made) => { n++; onsave(made, o.name); });
      const deep = outputs.some((o) => o.bits === 16);
      onnotice(`Saved ${n} ${n === 1 ? 'picture' : 'pictures'}.${deep ? ' Browsers write PNG with 8 bits per colour; the command line writes 16.' : ''}`);
    } catch (e) { onerror(`The pictures could not be made: ${e.message}`); } finally { busy = false; }
  }
</script>

{#snippet picture(b)}{@const r = resultOf(b)}{#if r?.canvas}<canvas {@attach paint(r.canvas)} aria-hidden="true"></canvas>{/if}{/snippet}
{#snippet adding()}
  <label class="add">Add a job <select value="" disabled={stale || busy || !usable.length} onchange={(e) => { const p = e.currentTarget.value; e.currentTarget.value = ''; if (p) add(p); }}>
    <option value="">{usable.length ? 'pick a file' : 'no files yet'}</option>{#each usable as p (p)}<option value={p}>{p}</option>{/each}</select></label>
  {@const others = [...(box.kind === 'job' ? [null] : []), ...pipeline.jobs.map((j) => j.name).filter((n) => n !== box.name || box.kind !== 'job')]}
  {#if others.length}<label class="add">Blend with <select value="" disabled={stale || busy} onchange={(e) => { const i = e.currentTarget.value; e.currentTarget.value = ''; if (i !== '') mix(others[i]); }}>
    <option value="">pick a picture</option>{#each others as n, i (i)}<option value={i}>{n ?? 'the photo'}</option>{/each}</select></label>{/if}
{/snippet}
{#snippet start(label, key, now)}
  <label>{label} <select value={now ?? ''} disabled={stale || busy} onchange={(e) => { const v = e.currentTarget.value; e.currentTarget.value = now ?? ''; follow(box.name, v || null, key); }}>
    <option value="">the photo</option>{#each pipeline.jobs.filter((j) => canFollow(pipeline.jobs, box.name, j.name)) as j (j.name)}<option value={j.name}>{j.name}</option>{/each}</select></label>
{/snippet}
{#snippet card(b)}
  <span class="head"><b>{b.name}</b><small>{b.kind === 'out' ? 'file' : b.kind === 'photo' ? '' : shown[b.name]?.errors.length ? 'mistake' : shown[b.name]?.runs === false ? 'off' : b.job.blend ? 'blend' : 'job'}</small></span>
  {#if b.kind !== 'out'}<span class="small">{@render picture(b)}</span>{/if}
  <span class="note">{b.kind === 'out' ? says(b.output) : b.kind === 'photo' ? `${photo.original.w} × ${photo.original.h}` : b.job.blend ? mixOf(b.job.blend) : b.job.use.map((u) => bare(u.file)).join(', ')}</span>
{/snippet}

<div class={['pipe', { narrow }]} data-own-pointer>
  {#if broken}<p class="stale" role="alert">{broken} <button class="link" onclick={() => tries++}>Try again</button></p>
  {:else if !pipeline && !missing.length}<p class="says">{read.errors[0]?.message ?? ''}</p>{/if}
  {#if missing.length}
    <section class="needs" aria-label="Files it needs">
      <p>This pipeline needs {missing.length === 1 ? 'a file that is' : `${missing.length} files that are`} not in your files. Choose {missing.length === 1 ? 'it' : 'them'}, or drop {missing.length === 1 ? 'it' : 'all of them'} here.</p>
      <ul>{#each missing as p (p)}<li><code>{p}</code>{#if cleanPath(p) === p}<button class="pill small-pill" aria-label={`Choose ${p}`} disabled={busy} onclick={() => { needed = p; needInput.click(); }}>Choose…</button>{:else}<span class="fine">This browser cannot keep a file with this name.</span>{/if}</li>{/each}</ul>
      <input bind:this={needInput} class="visually-hidden" type="file" multiple accept=".yaml,.yml" tabindex="-1" aria-hidden="true" onchange={(e) => { const list = [...e.currentTarget.files]; e.currentTarget.value = ''; if (list.length) onneed(list, needed); }} />
    </section>
  {/if}
  {#if stale && pipeline}<p class="stale" role="status">The file has a mistake. This is how it was before.</p>{/if}

  {#if narrow}
    {#if pipeline}<ul class="list">
      {#each boxes as b (b.id)}
        <li style:padding-left={`${b.depth * 1.1}rem`}><button class={['card', b.kind, { on: b.id === box.id, off: shown[b.name]?.runs === false && b.kind === 'job' }]} aria-pressed={b.id === box.id} onclick={() => { sliding = false; picked = b.id; }}>{@render card(b)}</button>{#if b.id === box.id}{@render inspect()}{/if}</li>
      {/each}
    </ul>{/if}
  {:else}
    <div class="board" bind:this={area} role="group" aria-label="Pipeline view">
      <div class="room" style:width={`${width * scale}px`} style:height={`${height * scale}px`}>
        <div class="sheet" style:width={`${width}px`} style:height={`${height}px`} style:transform={`scale(${scale})`}>
          <svg {width} {height} aria-hidden="true">
            {#each lines as l (l.id)}<path d={l.d} class={{ on: l.on }} />{/each}
            {#if wire}<path d={curve(...wire.to, wire.box.x, portOf(wire.box, wire.key === 'top'))} class="on loose" />{/if}
          </svg>
          {#each boxes as b (b.id)}
            <div class={['card', b.kind, { on: b.id === box.id, off: shown[b.name]?.runs === false && b.kind === 'job' }]} style:left={`${b.x}px`} style:top={`${b.y}px`} style:width={`${b.w}px`} style:height={`${b.h}px`}>
              <button class="body" data-box={b.id} aria-pressed={b.id === box.id} title="Click to look at it, drag to move it" onclick={() => { sliding = false; picked = b.id; }} onpointerdown={(e) => down(e, b)} onpointermove={move} onpointerup={up} onpointercancel={up} onkeydown={(e) => nudge(e, b)}>{@render card(b)}</button>
              {#if b.kind === 'job'}{#each b.top ? ['top', 'from'] : ['from'] as key (key)}<span class="port" style:top={`${portOf(b, key === 'top') - b.y - 9}px`} role="presentation" title={key === 'top' ? 'Drag to the picture that goes on top' : b.top ? 'Drag to the picture below' : 'Drag to the box it should build on'} onpointerdown={(e) => pull(e, b, key)} onpointermove={move} onpointerup={drop} onpointercancel={() => (wire = null)}></span>{/each}{/if}
            </div>
          {/each}
        </div>
      </div>
    </div>
    <div class="sizes" role="group" aria-label="Size of the boxes">
      <button onclick={() => (scale = Math.max(0.3, scale / 1.25))} aria-label="Smaller boxes">&minus;</button><button onclick={fit}>Fit</button><button onclick={() => (scale = Math.min(2, scale * 1.25))} aria-label="Larger boxes">+</button>
      <button onclick={tidy} disabled={!Object.keys(places).length}>Tidy up</button>
    </div>
  {/if}

  {#if box && !narrow}{@render inspect()}{/if}
</div>

{#snippet inspect()}
    {@const r = resultOf(box)}
    <section class="inspect" aria-label="Selected box">
      <div class="large">{@render picture(box)}</div>
      <div class="about">
        <p class="top"><b>{box.name}</b>{#if r}<small class="mono">{r.size.w} × {r.size.h}</small>{/if}</p>
        {#if box.kind === 'job'}
          <div class="row">
            {@render start(box.job.blend ? 'Below' : 'From', 'from', box.job.from)}
            {#if box.job.blend}{@render start('On top', 'with', box.job.blend.with)}{/if}
            <button class="pill small-pill" aria-pressed={!box.job.off} disabled={stale || busy} onclick={() => change(box.name, { off: !box.job.off })}>{box.job.off ? 'Switch on' : 'Switch off'}</button>
            <button class="pill small-pill" disabled={stale || busy} onclick={remove}>Remove</button>
          </div>
          {#if shown[box.name]?.runs === false && !box.job.off && !shown[box.name].errors.length}<p class="fine">Off for this photo: its "when" says no.</p>{/if}
          {#each shown[box.name]?.errors ?? [] as e, i (i)}<p class="bad">{e.message}</p>{/each}
          {#if box.job.blend}{@const mask = box.job.blend.mask?.file ?? ''}
            <label class="amount">Amount <input type="range" min="0" max="100" value={box.job.blend.amount} disabled={stale || busy} oninput={(e) => { change(box.name, { amount: +e.currentTarget.value }, sliding ? 'join' : 'step'); sliding = true; }} onchange={() => (sliding = false)} /><output>{box.job.blend.amount}%</output></label>
            <div class="row"><label>Mask <select value={mask} disabled={stale || busy} onchange={(e) => { const p = e.currentTarget.value; e.currentTarget.value = mask; change(box.name, { mask: p ? pathFrom(file, p) : null }); }}>
              <option value="">none, everywhere</option>{#each masks as p (p)}<option value={p}>{p}</option>{/each}</select></label>{#if mask}<button class="link" onclick={() => onfile(mask)}>Show the file</button>{/if}</div>
            {#if mask}<p class="fine">Only the shape of the mask counts, not its look.</p>{/if}
          {/if}
          {#if uses.some((u) => u.defs.length)}{#key box.id}<Values files={uses} onvalue={setValue} oncommit={() => (sliding = false)} />{/key}{/if}
          <p class="fine row">{#each uses as u (u.file)}<button class="link" onclick={() => onfile(u.name)}>{u.name}</button>{/each}</p>
          <div class="row">{@render adding()}{#if written}<button class="link" disabled={stale || busy} onclick={addOutput}>Export from here</button>{/if}</div>
        {:else if box.kind === 'out'}
          <p class="fine">{says(box.output)}, from {box.output.from}</p>
          <div class="row"><button class="pill solid" disabled={stale || busy} onclick={() => save([box.output])}>Export this one</button>
            {#if pipeline.outputs.length > 1}<button class="pill" disabled={stale || busy} onclick={() => save(pipeline.outputs)}>Export all {pipeline.outputs.length}</button>{/if}
            {#if written}<button class="link" disabled={stale || busy} onclick={removeOutput}>Remove</button>{/if}</div>
        {:else}
          <p class="fine">Every job starts from the original photo, or from another job. Edits made with the sliders are not in it.</p>
          <div class="row">{@render adding()}</div>
          <div class="row"><button class="pill solid" disabled={stale || busy} onclick={() => save(pipeline.outputs)}>Export {pipeline.outputs.length === 1 ? 'the picture' : `all ${pipeline.outputs.length}`}</button></div>
        {/if}
      </div>
    </section>
{/snippet}

<style>
  .pipe { position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; background: var(--paper-deep); color: var(--ink); font-size: 0.84rem; cursor: default; text-align: left; }
  p { margin: 0; }
  .says { padding: 2rem 1rem; }
  .stale .link { color: inherit; }
  .needs { flex: none; max-height: 60%; overflow-y: auto; padding: 1rem 0.9rem; border-bottom: 1px solid var(--rule); background: var(--paper); }
  .needs ul { margin: 0.6rem 0 0; padding: 0; list-style: none; display: grid; gap: 0.4rem; }
  .needs li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.3rem 0.7rem; }
  .needs code { overflow-wrap: anywhere; }
  .stale { padding: 0.35rem 0.9rem; background: var(--bad); color: var(--paper); }
  .board { flex: 1; min-height: 0; overflow: auto; background-image: radial-gradient(circle at center, color-mix(in srgb, var(--ink) 22%, transparent) 1.1px, transparent 1.7px); background-size: 14px 14px; }
  .sheet { position: relative; transform-origin: 0 0; }
  svg { position: absolute; inset: 0; overflow: visible; }
  path { fill: none; stroke: color-mix(in srgb, var(--ink) 45%, transparent); stroke-width: 1.5; }
  path.on { stroke: var(--ink); stroke-width: 2.5; }
  .loose { stroke-dasharray: 5 4; }
  .card { box-sizing: border-box; border: 1px solid var(--ink); background: var(--field); color: var(--ink); }
  .board .card { position: absolute; }
  .card.on { box-shadow: 0 0 0 2px var(--ink); }
  .card.off { border-style: dashed; }
  .card.off .small { opacity: 0.4; }
  .body { display: flex; flex-direction: column; width: 100%; height: 100%; padding: 0; border: 0; background: none; color: inherit; text-align: left; cursor: grab; touch-action: none; }
  .head { display: flex; justify-content: space-between; align-items: baseline; gap: 0.4rem; padding: 0.1rem 0.5rem; border-bottom: 1px solid var(--rule); }
  .head b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .head small { font-size: 0.7rem; }
  .on .head { background: var(--ink); color: var(--paper); }
  .out .head { background: var(--paper-deep); }
  .out.on .head { background: var(--ink); }
  .small { display: block; flex: 1; min-height: 0; overflow: hidden; }
  .small canvas, .large canvas { display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; object-fit: contain; }
  .note { padding: 0.1rem 0.5rem; color: var(--muted); font: 0.7rem/1.5 var(--mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .port { position: absolute; left: -9px; width: 18px; height: 18px; cursor: crosshair; touch-action: none; }
  .port::after { content: ''; position: absolute; inset: 4px; border: 1.5px solid var(--ink); border-radius: 50%; background: var(--field); }
  .sizes { flex: none; display: flex; border-top: 1px solid var(--rule); background: var(--paper); }
  .sizes button { padding: 0.2rem 0.8rem; border: 0; border-right: 1px solid var(--rule); background: none; color: inherit; cursor: pointer; }
  .sizes button:disabled { opacity: 0.4; }
  .inspect { flex: none; display: flex; gap: 0.9rem; height: 42%; min-height: 0; padding: 0.7rem 0.9rem; border-top: 1px solid var(--ink); background: var(--paper); }
  .large { flex: 1.1; min-width: 0; min-height: 0; }
  .about { flex: 1; min-width: 12rem; overflow-y: auto; display: flex; flex-direction: column; gap: 0.5rem; }
  .top { display: flex; justify-content: space-between; align-items: baseline; gap: 0.6rem; }
  .top b { font-size: 1rem; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.6rem; }
  select { max-width: 9rem; padding: 0.2rem 0.3rem; border: 1px solid var(--ink); background: var(--field); color: inherit; font: inherit; }
  .amount { display: flex; align-items: center; gap: 0.6rem; }
  .amount input { flex: 1; min-width: 0; accent-color: var(--ink); }
  .amount output { flex: none; width: 3.2em; text-align: right; font-family: var(--mono); }
  .small-pill { flex: none; width: auto; padding: 0.15rem 0.7rem; white-space: nowrap; }
  .bad { color: var(--bad); }
  .fine { margin: 0; }
  .about :global(.values) { max-height: none; padding: 0; border: 0; overflow: visible; }

  .pipe.narrow { overflow-y: auto; display: block; }
  .list { margin: 0; padding: 0.6rem 0.9rem; list-style: none; display: grid; gap: 0.4rem; }
  .list .card { display: grid; grid-template-columns: 4rem minmax(0, 1fr); width: 100%; min-height: 44px; padding: 0; text-align: left; }
  .list .head, .list .note { grid-column: 2; border: 0; }
  .list .head { align-self: end; }
  .list .small { grid-area: 1 / 1 / 3 / 2; height: 3rem; }
  .narrow .inspect { height: auto; flex-direction: column; }
  .narrow .large { flex: none; height: 30vh; }
  .narrow .inspect { border: 1px solid var(--ink); border-top: 0; }
  .narrow select, .narrow .pill, .narrow .link, .narrow .amount { min-height: 44px; }
</style>
