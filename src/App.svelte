<script>
  import { onMount } from 'svelte';
  import { loadImage, outputName, ImageError, RAW_EXTENSIONS } from './lib/image.js';
  import { createRenderer, maxTextureSize, ADJUSTMENTS } from './lib/renderer.js';
  import { NEUTRAL_LOOK, loadCopied, sameLook, scaleLook, storeCopied } from './lib/presets.js';
  import { buildExif, describe, embedExif } from './lib/metadata.js';
  import { FULL, MAX_ANGLE, fitCrop, frameRatio, freshGeo, limitCrop, sourceMap, orientedSize, outputSize, rotateCW, rotateCCW, flipH, flipV } from './lib/geometry.js';
  import { FORMATS, exportImage, download } from './lib/exporter.js';
  import { autosaveOn, clearSession, loadSession, markRestoring, restoreCrashed, saveSession, setAutosave } from './lib/session.js';
  import { closeScale, fitScale, pan, photoBox, subCrop, visible, zoomTo } from './lib/view.js';
  import { createProxy } from './lib/proxy.js';
  import { neutralise } from './lib/white.js';
  import { gestures } from './lib/gestures.js';
  import { MAX_SPOTS, radiusOf, sizeOf } from './lib/heal.js';
  import Heal from './lib/Heal.svelte';
  import Spots from './lib/Spots.svelte';
  import { isFlat, isFull, newMask, photoSpace, strokeFull } from './lib/masks.js';
  import Masks from './lib/Masks.svelte';
  import MaskShape from './lib/MaskShape.svelte';
  import Slider from './lib/Slider.svelte';
  import Crop from './lib/Crop.svelte';
  import Mixer from './lib/Mixer.svelte';
  import Grading from './lib/Grading.svelte';
  import Histogram from './lib/Histogram.svelte';
  import Curves from './lib/Curves.svelte';
  import Presets from './lib/Presets.svelte';
  import Split from './lib/Split.svelte';
  import Shortcuts from './lib/Shortcuts.svelte';

  const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp,image/heic,image/heif,' +
    RAW_EXTENSIONS.map((e) => '.' + e).join(',');
  const ASPECTS = [['Free', null], ['Original', 'orig'], ['1:1', 1], ['4:5', 4 / 5], ['3:2', 3 / 2], ['16:9', 16 / 9], ['9:16', 9 / 16]];
  const META = [['strip', 'Remove'], ['noloc', 'Keep, no location'], ['all', 'Keep all']];
  const SCALES = [1, 0.75, 0.5, 0.25];
  const TABS = [['presets', 'Presets'], ['edit', 'Edit'], ['heal', 'Heal'], ['masks', 'Masks'], ['crop', 'Crop'], ['export', 'Export']];
  const SECTIONS = ADJUSTMENTS.flatMap((g) => (g.group === 'Light' ? [g, { group: 'Curves' }] : [g]));

  let img = $state.raw(null); // see loadImage()
  let proxy = $state.raw(null); // small copy for previews, see proxy.js
  let adj = $state({ ...NEUTRAL_LOOK }); // sliders and curves
  let applied = $state.raw(null); // { id, look, amount } of the preset in use
  let hovered = $state.raw(null); // preset look under the mouse
  let geo = $state(freshGeo());
  let masks = $state.raw([]); // see masks.js; replaced, never changed in place
  let maskId = $state(null); // the selected one
  let brush = $state({ size: 30, soft: 60, erase: false });
  let showArea = $state(false);
  let spots = $state.raw([]); // see heal.js; replaced, never changed in place
  let spotId = $state(null);
  let spotSize = $state(20);
  let spotLive = $state(false); // one is being dragged
  let tried = []; // sources already offered for the selected spot
  let pointer = $state.raw(null); // the mouse over the stage, for the brush outline

  let tab = $state('edit');
  const mode = $derived(tab === 'crop' ? 'crop' : 'adjust');
  // Desktop: every section, each can be folded. Phone: one at a time.
  let narrow = $state(false);
  let folded = $state({ Mixer: true, Grading: true });
  let section = $state('Light');
  let help = $state(false);
  let cropDraft = $state({ ...FULL });
  let angleDraft = $state(0);
  let cropBase = { ...FULL }; // the box as last set by hand; turning the angle back restores it
  let aspect = $state(null);
  let comparing = $state(false);
  let zoom = $state.raw(null); // see view.js
  let dpr = $state(1);
  let split = $state(false); // before/after side by side
  let splitAt = $state(0.5);
  let clip = $state(false); // paint lost highlights and shadows
  let histogram = $state.raw(null);
  let picking = $state(false); // waiting for a tap on something grey
  let copied = $state.raw(null); // copied settings

  let past = $state.raw([]);
  let future = $state.raw([]);
  let committed = snapshot();

  let format = $state('jpeg');
  let quality = $state(90);
  let scale = $state(1);
  let metaMode = $state('strip'); // 'strip' | 'noloc' | 'all'
  let outName = $state('');
  let offline = $state(false);

  // Autosave. session: { id, file } of the open photo.
  let session = null;
  let autosave = $state(autosaveOn());
  let unsaved = $state(false); // edits that no export or autosave holds yet
  let edited = $state(false);  // edits since opening or the last export
  let lastPhoto = $state.raw(null); // a saved photo that was not reopened by itself

  let busy = $state(false);
  let error = $state('');
  let notice = $state('');
  let dragging = $state(false);

  let canvas = $state();
  let fileInput;
  let stageW = $state(0);
  let stageH = $state(0);
  let renderer = null;
  let maxTex = 0;
  let glError = $state('');

  onMount(() => {
    const mq = matchMedia('(max-width: 820px)');
    const onWidth = () => (narrow = mq.matches);
    onWidth();
    const onDpr = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 3);
      matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', onDpr, { once: true });
    };
    onDpr();
    mq.addEventListener('change', onWidth);
    maxTex = maxTextureSize();
    try {
      const m = localStorage.getItem('pandora.metadata');
      if (META.some(([k]) => k === m)) metaMode = m;
    } catch { /* storage blocked */ }
    copied = loadCopied(localStorage);
    // Resolves once the offline copy is saved (see main.js).
    navigator.serviceWorker?.ready.then(() => (offline = true));
    if (!maxTex) glError = 'This browser has no WebGL 2, which Pandora needs. Try a current Safari, Firefox or Chrome.';
    reopenLast();
    return () => { mq.removeEventListener('change', onWidth); renderer?.destroy(); proxy?.destroy(); img?.bitmap.close(); };
  });

  // ---- history -------------------------------------------------------------

  function snapshot() {
    return JSON.stringify({ adj: $state.snapshot(adj), geo: $state.snapshot(geo), masks, spots, applied });
  }
  function restore(s) {
    const v = JSON.parse(s);
    adj = v.adj;
    geo = v.geo;
    masks = v.masks;
    spots = v.spots;
    applied = v.applied;
    committed = s;
  }
  function commit() {
    // Once edited by hand, the picture is no longer "that preset".
    if (applied && !sameLook(adj, scaleLook(applied.look, applied.amount / 100))) applied = null;
    const now = snapshot();
    if (now === committed) return;
    past = [...past.slice(-99), committed];
    future = [];
    committed = now;
    changed();
  }
  function undo() {
    if (!past.length || mode === 'crop') return;
    future = [snapshot(), ...future];
    restore(past.at(-1));
    past = past.slice(0, -1);
    changed();
  }
  function redo() {
    if (!future.length || mode === 'crop') return;
    past = [...past, snapshot()];
    restore(future[0]);
    future = future.slice(1);
    changed();
  }

  // ---- autosave --------------------------------------------------------------

  let saveTimer = 0;
  function changed() {
    if (!img) return;
    edited = true;
    unsaved = true;
    queueSave();
  }
  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }

  async function saveNow() {
    clearTimeout(saveTimer);
    if (!session || !autosave) return;
    const { adj, geo, masks, spots, applied } = JSON.parse(committed);
    const mine = session, at = committed;
    try {
      await saveSession({ ...mine, edits: { adj, geo, masks, spots, applied, outName } });
      if (session === mine && committed === at) unsaved = false;
    } catch {
      // Private window, storage full or blocked. Closing the page then asks first.
      if (session !== mine) return;
      autosave = false;
      if (!error) notice = 'This browser would not keep a copy of the photo, so your edits last until you close the page.';
    }
  }

  async function reopenLast() {
    if (!autosave || glError) return;
    busy = true;
    const saved = await loadSession().catch(() => null);
    busy = false;
    if (!saved || img) return;
    if (restoreCrashed()) lastPhoto = saved; // it may have crashed the page: ask
    else await reopen(saved);
  }

  async function reopen(saved) {
    markRestoring(true);
    await open(saved.file, saved);
    markRestoring(false);
    lastPhoto = null;
  }

  function toggleAutosave(on) {
    autosave = on;
    setAutosave(on);
    if (on) return saveNow();
    clearSession().catch(() => {});
    if (edited) unsaved = true;
  }

  /** Close the photo and delete the copy kept in this browser. */
  async function clearSaved() {
    if (edited && !confirm('Close this photo and delete the copy kept in this browser? Edits you have not exported will be lost.')) return;
    clearTimeout(saveTimer);
    session = lastPhoto = null;
    img?.bitmap.close();
    renderer?.destroy();
    renderer = null;
    img = null;
    proxy?.destroy();
    proxy = null;
    applied = hovered = maskId = spotId = null;
    masks = [];
    spots = [];
    past = [];
    future = [];
    edited = unsaved = false;
    tab = 'edit';
    try { await clearSession(); notice = 'Photo closed. Its saved copy was deleted.'; } catch { error = 'The saved copy could not be deleted. Clear this site\'s data in your browser settings.'; }
  }

  // Edits that nothing holds: ask before the page closes.
  function beforeUnload(e) { if (img && unsaved) e.preventDefault(); }
  // A phone may drop a background page without closing it properly.
  function onHide() { if (document.visibilityState === 'hidden' && unsaved) saveNow(); }

  // ---- loading -------------------------------------------------------------

  /** saved: { id, edits } when reopening the photo kept by autosave. */
  async function open(file, saved = null) {
    if (!file || busy) return;
    if (glError) return;
    if (edited && !confirm('Open another photo? Edits to this one that you have not exported will be lost.')) return;
    error = '';
    notice = `Opening ${file.name}…`;
    busy = true;
    try {
      const loaded = await loadImage(file, maxTex);
      const small = await createProxy(loaded.bitmap).catch(() => null); // previews only
      img?.bitmap.close();
      proxy?.destroy();
      img = loaded;
      proxy = small;
      outName = saved?.edits.outName || `${loaded.name}-pandora`;
      applied = saved?.edits.applied ?? null;
      hovered = null;
      zoom = null;
      picking = false;
      split = false;
      adj = saved?.edits.adj ?? { ...NEUTRAL_LOOK };
      geo = saved?.edits.geo ?? freshGeo();
      masks = saved?.edits.masks ?? [];
      spots = saved?.edits.spots ?? [];
      maskId = spotId = null;
      if (geo.angle) geo.crop = fitCrop(geo.crop, geo.angle, frameRatio(geo, img.bitmap.width, img.bitmap.height));
      tab = 'edit';
      past = [];
      future = [];
      committed = snapshot();
      session = { id: saved?.id ?? crypto.randomUUID(), file };
      edited = !!saved && !(sameLook(adj, NEUTRAL_LOOK) && JSON.stringify(geo) === JSON.stringify(freshGeo()) && !masks.length && !spots.length);
      unsaved = false;
      lastPhoto = null;
      if (!saved) saveNow();
      notice = saved ? 'Picked up where you left off.' : loaded.note ?? '';
      if (loaded.downscaled && !saved) {
        notice += `${notice && ' '}Large image (${loaded.original.w}×${loaded.original.h}) scaled to ${loaded.bitmap.width}×${loaded.bitmap.height} to fit this device.`;
      }
    } catch (e) {
      notice = '';
      error = e instanceof ImageError ? e.message : 'The image could not be opened.';
    } finally {
      busy = false;
    }
  }

  function onPick(e) {
    open(e.currentTarget.files?.[0]);
    e.currentTarget.value = '';
  }

  function onDrop(e) {
    e.preventDefault();
    dragging = false;
    const file = [...(e.dataTransfer?.files ?? [])][0];
    if (file) open(file);
  }

  function onPaste(e) {
    const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
    if (file) { e.preventDefault(); open(file); }
  }

  // ---- preview -------------------------------------------------------------

  const size = $derived(img ? outputSize(geo, img.bitmap.width, img.bitmap.height, mode === 'crop' ? FULL : geo.crop) : null);

  const stage = $derived({ w: stageW, h: stageH });
  // Room for the view buttons below the photo; on a phone they lie on top of it.
  const pad = $derived(narrow ? { x: 14, top: 14, bottom: 14 } : { x: 32, top: 32, bottom: 52 });
  const shown = $derived(mode === 'crop' ? null : zoom);
  const box = $derived(size && stageW && stageH ? photoBox(size, stage, pad, shown, dpr) : null);
  const vis = $derived(box && visible(box, stage, dpr));

  function zoomBy(factor, x = stageW / 2, y = stageH / 2) {
    if (box) zoom = zoomTo(box, stage, box.s * factor, x, y, fitScale(size, stage, pad), dpr);
  }
  function toggleZoom(x = stageW / 2, y = stageH / 2) {
    if (!box) return;
    const fit = fitScale(size, stage, pad);
    zoom = zoom ? null : zoomTo(box, stage, closeScale(fit, dpr), x, y, fit, dpr);
  }
  const stageGestures = (el) => gestures(el, {
    enabled: () => !!img && mode !== 'crop',
    onpan: (dx, dy) => { zoom = pan(zoom, box, stage, dx, dy); },
    onzoom: zoomBy,
    ontoggle: toggleZoom,
    ontap: (x, y) => pickWhite(x, y) || tapSpot(x, y),
    onhold: (on) => (comparing = on),
    tool: () => painting,
    ondraw: paintOn,
  });

  // ---- masks -----------------------------------------------------------------

  const mask = $derived(masks.find((m) => m.id === maskId));
  const space = $derived(img && box ? photoSpace(sourceMap($state.snapshot(geo), geo.crop, { w: img.bitmap.width, h: img.bitmap.height }), box, img.bitmap.width, img.bitmap.height) : null);
  const painting = $derived(tab === 'masks' && mask?.type === 'brush');
  // Until a mask changes something, its area is the only thing to see.
  const showing = $derived(tab === 'masks' && mask && (showArea || isFlat(mask)) ? mask.id : null);
  const brushRadius = $derived(3 + (brush.size / 100) ** 1.5 * 150); // CSS pixels

  function patchMask(patch) { masks = masks.map((m) => (m.id === maskId ? { ...m, ...patch } : m)); }
  function addMask(type) {
    if (!space) return;
    const m = newMask(type, space, vis);
    masks = [...masks, m];
    maskId = m.id;
    brush.erase = false;
    commit();
  }
  function removeMask() {
    masks = masks.filter((m) => m.id !== maskId);
    maskId = null;
    commit();
  }

  // ---- spots -----------------------------------------------------------------

  const spot = $derived(spots.find((s) => s.id === spotId));
  const inPhoto = (x, y) => { const { width: w, height: h } = img.bitmap, S = Math.max(w, h); return [Math.min(w / S, Math.max(0, x)), Math.min(h / S, Math.max(0, y))]; };

  function tapSpot(x, y) {
    if (tab !== 'heal' || !space || !renderer) return false;
    const u = (x - box.x) / box.w, v = (y - box.y) / box.h;
    if (u < 0 || v < 0 || u > 1 || v > 1) { spotId = null; return true; }
    const [px, py] = space.fromStage(x, y), hit = spots.findLast((s) => Math.hypot(s.x - px, s.y - py) < s.r);
    if (hit) { spotId = hit.id; spotSize = sizeOf(hit.r); tried = []; return true; }
    if (spots.length >= MAX_SPOTS) { notice = `A photo can have ${MAX_SPOTS} spots.`; return true; }
    const r = radiusOf(spotSize), from = renderer.findSource(px, py, r);
    if (!from) { notice = 'There is no room beside this spot to copy from. Try a smaller size.'; return true; }
    const s = { id: crypto.randomUUID(), x: px, y: py, r, sx: from[0], sy: from[1], clone: false };
    tried = [from];
    spots = [...spots, s];
    spotId = s.id;
    commit();
    return true;
  }
  function patchSpot(patch) { spots = spots.map((s) => (s.id === spotId ? { ...s, ...patch } : s)); }
  function moveSpot(what, x, y) {
    if (!spot) return;
    if (what === 'source') { const [sx, sy] = inPhoto(x, y); return patchSpot({ sx, sy }); }
    // The source comes along.
    const [nx, ny] = inPhoto(x, y), [sx, sy] = inPhoto(spot.sx + nx - spot.x, spot.sy + ny - spot.y);
    patchSpot({ x: nx, y: ny, sx, sy });
  }
  function setSpotSize(size) {
    spotSize = size;
    if (spot) patchSpot({ r: radiusOf(size) });
  }
  function otherSource() {
    const own = [spot.sx, spot.sy];
    let from = renderer?.findSource(spot.x, spot.y, spot.r, [...tried, own]);
    if (!from) { tried = []; from = renderer?.findSource(spot.x, spot.y, spot.r, [own]); } // seen them all: start over
    if (!from) { notice = 'There is no other place to copy from nearby.'; return; }
    tried = [...tried, own];
    patchSpot({ sx: from[0], sy: from[1] });
    commit();
  }
  function removeSpot() {
    spots = spots.filter((s) => s.id !== spotId);
    spotId = null;
    commit();
  }

  let before = null; // the mask's strokes while a new one is being painted
  function paintOn(phase, at) {
    if (phase === 'start') {
      if (isFull(mask)) { notice = 'This mask has as many strokes as it can hold. Add another brush.'; before = null; return; }
      before = mask.strokes;
      const stroke = { r: Math.min(1, Math.max(0.0002, brushRadius * space.unit)), soft: brush.soft, erase: brush.erase, pts: space.fromStage(at[0].x, at[0].y) };
      patchMask({ strokes: [...before, stroke] });
    } else if (!before || !mask?.strokes) before = null;
    else if (phase === 'move') {
      const stroke = mask.strokes.at(-1), pts = stroke.pts.slice(), step = Math.max(stroke.r * 0.1, 0.0005);
      for (const p of at) {
        const [x, y] = space.fromStage(p.x, p.y), n = pts.length;
        if (Math.hypot(x - pts[n - 2], y - pts[n - 1]) >= step) pts.push(x, y);
      }
      if (pts.length === stroke.pts.length || strokeFull(stroke)) return;
      patchMask({ strokes: [...mask.strokes.slice(0, -1), { ...stroke, pts }] });
    } else {
      if (phase === 'cancel') patchMask({ strokes: before });
      else commit();
      before = null;
    }
  }

  function pickWhite(x, y) {
    if (!picking || !box || !proxy) return false;
    const u = (x - box.x) / box.w, v = (y - box.y) / box.h;
    if (u < 0 || v < 0 || u > 1 || v > 1) return true;
    const wb = neutralise(proxy.sample($state.snapshot(geo), u, v));
    if (!wb) { notice = 'That spot is pure white or black. Pick something grey.'; return true; }
    picking = false;
    adj.temperature = wb.temperature;
    adj.tint = wb.tint;
    commit();
    notice = wb.limited ? 'White balance set as far as the sliders go.' : 'White balance set.';
    return true;
  }

  // The histogram is only counted while it is on screen.
  let counting = 0;
  $effect(() => {
    if (!proxy || tab !== 'edit' || (narrow && section !== 'Light')) return;
    const look = { ...$state.snapshot(adj), masks, spots }, g = $state.snapshot(geo), from = proxy;
    cancelAnimationFrame(counting);
    counting = requestAnimationFrame(() => { if (from === proxy) histogram = from.histogram(g, look); });
  });

  // Phones may take the GPU away from a background page and give it back later.
  let revived = $state(0);
  const keepContext = (el) => {
    el.addEventListener('webglcontextlost', (e) => e.preventDefault());
    el.addEventListener('webglcontextrestored', async () => {
      renderer = null;
      revived++;
      const of = img, small = of && await createProxy(of.bitmap).catch(() => null);
      if (small && img === of) { proxy?.destroy(); proxy = small; } else small?.destroy();
    });
  };

  let frame = 0;
  $effect(() => {
    revived;
    if (!img || !canvas || !vis || !size) return;
    const a = comparing ? NEUTRAL_LOOK : { ...(hovered ?? $state.snapshot(adj)), masks, spots };
    const g = { ...$state.snapshot(geo), ...(mode === 'crop' && { angle: angleDraft }) };
    const { px: w, py: h, part } = vis;
    const map = sourceMap(g, subCrop(mode === 'crop' ? FULL : g.crop, part), { w: img.bitmap.width, h: img.bitmap.height });
    const opts = { part, size, before: split && !comparing && mode !== 'crop' ? splitAt : 0, clip: clip && !comparing && mode !== 'crop', edges: mode === 'crop', show: comparing ? null : showing, live: spotLive };
    const bitmap = img.bitmap;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      try {
        if (renderer && renderer.canvas !== canvas) { renderer.destroy(); renderer = null; }
        if (!renderer) { renderer = createRenderer(canvas); renderer.canvas = canvas; }
        if (renderer.bitmap !== bitmap) { renderer.upload(bitmap); renderer.bitmap = bitmap; }
        renderer.draw(w, h, map, a, opts);
      } catch (e) {
        glError = 'The preview could not be drawn: ' + (e?.message ?? 'WebGL error');
      }
    });
  });

  // ---- actions -------------------------------------------------------------

  // Reads the photo and its crop, so previews follow both.
  function drawPreview(el, look) {
    try { proxy?.square(el, $state.snapshot(geo), { ...look, masks, spots }, Math.round(92 * Math.min(dpr, 2))); } catch { /* the name still works */ }
  }

  function applyPreset(p) {
    applied = p && { id: p.id, look: p.look, amount: 100 };
    adj = p ? scaleLook(p.look, 1) : { ...NEUTRAL_LOOK };
    commit();
  }
  function setAmount(amount) {
    if (!applied) return;
    applied = { ...applied, amount };
    adj = scaleLook(applied.look, amount / 100);
  }

  function setMetaMode(m) {
    metaMode = m;
    try { localStorage.setItem('pandora.metadata', m); } catch { /* storage blocked */ }
  }

  function transform(fn) {
    const g = $state.snapshot(geo);
    geo = fn(mode === 'crop' ? { ...g, angle: angleDraft, crop: { ...cropDraft } } : g);
    // A turned 4:5 box is a 5:4 box.
    if (geo.rot !== g.rot && aspect !== 1) aspect = null;
    startDraft();
    commit();
  }

  function copyLook() {
    copied = $state.snapshot(adj);
    storeCopied(localStorage, copied);
    notice = 'Settings copied. Open another photo and paste them there.';
  }
  function pasteLook() {
    applied = null;
    adj = { ...copied };
    commit();
  }

  function resetAll() {
    applied = null;
    adj = { ...NEUTRAL_LOOK };
    geo = freshGeo();
    masks = [];
    spots = [];
    commit();
  }

  function setTab(t) {
    if (t === tab) return;
    picking = false;
    hovered = null;
    if (tab === 'crop') keepCrop(); // leaving keeps the crop; Cancel does not
    if (t === 'crop') { startDraft(); aspect = null; }
    tab = t;
  }
  function startDraft() {
    cropDraft = { ...geo.crop };
    cropBase = { ...geo.crop };
    angleDraft = geo.angle;
  }
  function setAngle(a) {
    angleDraft = a;
    cropDraft = fitCrop(cropBase, a, photoRatio);
  }
  function keepCrop() {
    if (JSON.stringify(geo.crop) !== JSON.stringify(cropDraft)) zoom = null;
    geo = { ...$state.snapshot(geo), angle: angleDraft, crop: { ...cropDraft } };
    commit();
  }
  const applyCrop = () => setTab('edit');
  function cancelCrop() {
    startDraft();
    setTab('edit');
  }

  const isOpen = (g) => (narrow ? section === g.group : !folded[g.group]);
  const changedIn = (g) => (g.items ? g.items.some(([k]) => adj[k] !== 0) : !!adj.curves);
  function resetSection(g) {
    if (g.items) for (const [k] of g.items) adj[k] = 0;
    else adj.curves = null;
    commit();
  }

  const photoRatio = $derived(img ? frameRatio(geo, img.bitmap.width, img.bitmap.height) : 1);

  // Aspect in normalised units for the crop box.
  const ratio = $derived.by(() => {
    if (!img || aspect === null) return null;
    const o = orientedSize(geo, img.bitmap.width, img.bitmap.height);
    const px = aspect === 'orig' ? o.w / o.h : aspect;
    return px * (o.h / o.w);
  });

  function setAspect(a) {
    aspect = a;
    if (!img || a === null) return;
    const o = orientedSize(geo, img.bitmap.width, img.bitmap.height);
    const r = (a === 'orig' ? o.w / o.h : a) * (o.h / o.w);
    // Largest box of that ratio, centred on the current draft.
    let w = 1, h = 1 / r;
    if (h > 1) { h = 1; w = r; }
    const cx = cropDraft.x + cropDraft.w / 2, cy = cropDraft.y + cropDraft.h / 2;
    cropBase = {
      x: Math.min(1 - w, Math.max(0, cx - w / 2)),
      y: Math.min(1 - h, Math.max(0, cy - h / 2)),
      w, h,
    };
    cropDraft = fitCrop(cropBase, angleDraft, photoRatio);
  }

  const exportSize = $derived(img ? outputSize(geo, img.bitmap.width, img.bitmap.height) : null);

  const metaNote = $derived.by(() => {
    if (!img) return '';
    if (!img.meta) return 'This photo has no metadata.';
    const d = describe(img.meta);
    const has = [d.camera, d.date].filter(Boolean).join(', ');
    if (metaMode === 'strip') return `The export carries no camera, date or location details.${d.location ? ' The original has a location.' : ''}`;
    const place = !d.location ? '' : metaMode === 'all' ? 'The file will show where this was taken.' : 'Location removed.';
    return `Keeps ${has || 'camera settings'}. ${place}`;
  });

  // Web Share with a file opens the system share sheet. On iPhone and iPad
  // that offers "Save Image" (to Photos); a download only reaches Files.
  const canShareFiles = typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.jpg', { type: 'image/jpeg' })] });
  let pendingShare = $state.raw(null); // encoded File waiting for a second tap

  // Any edit makes a prepared share file stale.
  $effect(() => {
    $state.snapshot(adj); $state.snapshot(geo); masks; spots; format; quality; scale; img; metaMode; outName;
    pendingShare = null;
  });

  async function shareFile(file) {
    try {
      await navigator.share({ files: [file] });
      edited = unsaved = false;
      pendingShare = null;
    } catch (e) {
      if (e?.name === 'AbortError') { pendingShare = null; return; } // closed the sheet
      if (e?.name === 'NotAllowedError') {
        // Encoding took long enough that the tap no longer counts. Keep the
        // file ready; the next tap shares it straight away.
        pendingShare = file;
        notice = 'Image ready. Tap "Share" once more.';
        return;
      }
      error = 'Sharing failed. Use Export instead.';
    }
  }

  async function share() {
    if (pendingShare) return shareFile(pendingShare);
    const out = await save({ share: true });
    if (out) await shareFile(out);
  }

  async function save({ share = false } = {}) {
    if (!img || busy) return;
    busy = true;
    error = notice = '';
    try {
      const g = $state.snapshot(geo);
      const { blob: encoded, ext, w, h } = await exportImage({
        bitmap: img.bitmap,
        map: sourceMap(g, g.crop, { w: img.bitmap.width, h: img.bitmap.height }),
        size: outputSize(g, img.bitmap.width, img.bitmap.height),
        adj: { ...$state.snapshot(adj), masks, spots },
        format,
        quality: quality / 100,
        scale,
      });
      let blob = encoded, kept = '';
      if (metaMode !== 'strip') {
        const exif = buildExif(img.meta, { location: metaMode === 'all', w, h });
        if (exif && metaMode === 'all' && describe(img.meta).location) kept = ' It includes the location.';
        if (exif) blob = new Blob([embedExif(new Uint8Array(await encoded.arrayBuffer()), ext, exif, w, h)], { type: encoded.type });
        else kept = ' This photo had no metadata to keep.';
      }
      const filename = `${outputName(outName) || `${img.name}-pandora`}.${ext}`;
      if (share) return new File([blob], filename, { type: blob.type });
      download(blob, filename);
      edited = unsaved = false;
      notice = `Saved ${filename}.${kept}`;
    } catch (e) {
      error = e?.message || 'Export failed.';
    } finally {
      busy = false;
    }
  }

  function onKey(e) {
    if (help) return;
    const mod = e.metaKey || e.ctrlKey;
    // Text fields keep their own undo and typing keys.
    if (e.target instanceof HTMLInputElement && e.target.type === 'text' && !(mod && ['s', 'o'].includes(e.key.toLowerCase()))) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); fileInput?.click(); }
    else if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (tab === 'export') save(); else if (img) setTab('export');
    }
    else if (!mod && e.key === '\\' && img) comparing = true;
    else if (e.key === '?') help = true;
    else if (mod || e.altKey) return;
    else if (img && { p: 1, e: 1, h: 1, m: 1, c: 1 }[e.key.toLowerCase()]) setTab({ p: 'presets', e: 'edit', h: 'heal', m: 'masks', c: 'crop' }[e.key.toLowerCase()]);
    else if (img && mode !== 'crop' && e.key.toLowerCase() === 'z') toggleZoom();
    else if (img && mode !== 'crop' && (e.key === '+' || e.key === '=')) zoomBy(1.5);
    else if (img && mode !== 'crop' && e.key === '-') zoomBy(1 / 1.5);
    else if (img && mode !== 'crop' && e.key.toLowerCase() === 'y') split = !split;
    else if (img && mode !== 'crop' && e.key.toLowerCase() === 'j') clip = !clip;
    else if (img && e.key.toLowerCase() === 'w') { setTab('edit'); picking = !picking; }
    else if (picking && e.key === 'Escape') picking = false;
    else if (tab === 'masks' && mask && e.key.toLowerCase() === 'o') showArea = !showArea;
    else if (tab === 'masks' && mask && e.key === 'Escape') maskId = null;
    else if (tab === 'heal' && spot && e.key === 'Escape') spotId = null;
    else if (tab === 'heal' && spot && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); removeSpot(); }
    else if (tab === 'heal' && (e.key === '[' || e.key === ']')) { setSpotSize(Math.min(100, Math.max(1, spotSize + (e.key === ']' ? 3 : -3)))); commit(); }
    else if (painting && e.key.toLowerCase() === 'x') brush.erase = !brush.erase;
    else if (painting && (e.key === '[' || e.key === ']')) brush.size = Math.min(100, Math.max(1, brush.size + (e.key === ']' ? 5 : -5)));
    else if (mode === 'crop' && e.key === 'Enter' && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement)) applyCrop();
    else if (mode === 'crop' && e.key === 'Escape') cancelCrop();
  }
  // Messages go away by themselves; errors stay until dismissed.
  $effect(() => {
    if (!notice || busy) return;
    const t = setTimeout(() => (notice = ''), 8000);
    return () => clearTimeout(t);
  });

  function onKeyUp(e) { if (e.key === '\\') comparing = false; }
</script>

<svelte:window
  onkeydown={onKey}
  onkeyup={onKeyUp}
  onpaste={onPaste}
  onstorage={(e) => { if (e.key === 'pandora.copied') copied = loadCopied(localStorage); }}
  onbeforeunload={beforeUnload}
  ondragover={(e) => { e.preventDefault(); dragging = true; }}
  ondragleave={(e) => { if (!e.relatedTarget) dragging = false; }}
  ondrop={onDrop}
  onblur={() => (comparing = false)}
/>

<svelte:document onvisibilitychange={onHide} />

<input bind:this={fileInput} class="visually-hidden" type="file" accept={ACCEPT} onchange={onPick} tabindex="-1" aria-hidden="true" />

<div class={['app', { open: img }]}>
  <header>
    <div class="brand">
      <span class="wordmark">Pandora</span>
      <span class="kicker">Photo editor &middot; nothing leaves this device</span>
    </div>
    <nav aria-label="File">
      <button class="pill" onclick={() => fileInput.click()} disabled={busy}>Open</button>
      <button class="pill ghost" onclick={undo} disabled={!past.length || mode === 'crop'} title="Undo (Cmd/Ctrl+Z)">Undo</button>
      <button class="pill ghost" onclick={redo} disabled={!future.length || mode === 'crop'} title="Redo (Shift+Cmd/Ctrl+Z)">Redo</button>
      <button class="pill solid wide-only" onclick={() => setTab('export')} disabled={!img || busy} title="Export settings (Cmd/Ctrl+S)">Export</button>
    </nav>
  </header>

  <main>
    <section class={['stage', { zoomed: shown, picking, painting: painting || tab === 'heal' }]} {@attach stageGestures}
      onpointermove={(e) => { const b = e.currentTarget.getBoundingClientRect(); pointer = (painting || tab === 'heal') && e.pointerType === 'mouse' ? { x: e.clientX - b.left, y: e.clientY - b.top } : null; }} onpointerleave={() => (pointer = null)}
      bind:clientWidth={stageW} bind:clientHeight={stageH} aria-label="Preview">
      {#if glError}
        <div class="empty"><p class="lede">{glError}</p></div>
      {:else if !img}
        <div class="empty">
          <p class="kicker">Drop, paste or choose</p>
          <h1>Open the box.<br />Nothing gets out.</h1>
          <p class="lede">Edit photos right in your browser. Your image is never uploaded: there is no server to send it to, and the page is not allowed to make network requests.</p>
          <button class="pill solid big" onclick={() => fileInput.click()} disabled={busy}>{busy ? 'Opening…' : 'Choose an image'}</button>
          {#if lastPhoto}
            <div class="last">
              <p class="fine">Your last photo did not finish opening. It may be too large for this device.</p>
              <button class="pill" onclick={() => reopen(lastPhoto)} disabled={busy}>Try again</button>
              <button class="pill ghost" onclick={clearSaved} disabled={busy}>Clear saved photo</button>
            </div>
          {/if}
          <p class="fine">JPEG, PNG, WebP, AVIF, GIF, BMP, HEIC (Safari) and camera RAW. Location and camera details are removed on export unless you choose to keep them.</p>
        </div>
      {:else}
        <div class="frame" style:left={`${vis?.x ?? 0}px`} style:top={`${vis?.y ?? 0}px`} style:width={`${vis?.w ?? 0}px`} style:height={`${vis?.h ?? 0}px`}>
          <canvas bind:this={canvas} {@attach keepContext} aria-label="Edited image"></canvas>
          {#if mode === 'crop'}
            <Crop bind:rect={cropDraft} {ratio} limit={(from, to) => limitCrop(from, to, angleDraft, photoRatio)} onchange={() => (cropBase = { ...cropDraft })} />
          {/if}
          {#if comparing}<span class="badge">Original</span>
          {:else if split && mode !== 'crop'}<Split bind:at={splitAt} />{/if}
        </div>
        {#if tab === 'heal' && space && !comparing}
          <Spots {spots} selected={spotId} {space} onselect={(id) => { spotId = id; spotSize = sizeOf(spots.find((s) => s.id === id).r); tried = []; }}
            onmove={(...a) => { spotLive = true; moveSpot(...a); }} oncommit={() => { spotLive = false; commit(); }} />
          {#if pointer && !spot}<div class="cursor" style:left={`${pointer.x}px`} style:top={`${pointer.y}px`} style:width={`${radiusOf(spotSize) * 2 / space.unit}px`}></div>{/if}
        {/if}
        {#if tab === 'masks' && mask && space && !comparing}
          {#if mask.type !== 'brush'}<MaskShape {mask} {space} onchange={patchMask} oncommit={commit} />
          {:else if pointer}<div class={['cursor', { erase: brush.erase }]} style:left={`${pointer.x}px`} style:top={`${pointer.y}px`} style:width={`${brushRadius * 2}px`}></div>{/if}
        {/if}
        {#if mode !== 'crop'}
          <div class="view" data-own-pointer role="group" aria-label="View">
            <button onclick={() => zoomBy(1 / 1.5)} disabled={!zoom} aria-label="Zoom out" title="Zoom out (-)">&minus;</button>
            <button class="mono amount" onclick={() => toggleZoom()} aria-label={zoom ? 'Fit the photo on screen' : 'Zoom to 100%'} title={zoom ? 'Fit (Z)' : 'Zoom to 100% (Z)'}>{zoom ? `${Math.round(zoom.s * dpr * 100)}%` : 'Fit'}</button>
            <button onclick={() => zoomBy(1.5)} aria-label="Zoom in" title="Zoom in (+)">+</button>
            <button class={{ on: split }} aria-pressed={split} onclick={() => (split = !split)} aria-label="Before and after" title="Before and after (Y). Or press and hold the photo.">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM12 2v20" /><path d="M12 5h8v14h-8z" class="fill" /></svg>
            </button>
          </div>
        {/if}
      {/if}
      {#if dragging && !glError}<div class="drop" aria-hidden="true"><span>Drop to open</span></div>{/if}
    </section>

    <aside class="panel" aria-label="Edit controls">
      {#if img}
        <div class="tabbar" role="tablist" aria-label="Tools">
          {#each TABS as [k, label] (k)}
            <button role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="tool" class={{ on: tab === k }} onclick={() => setTab(k)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {#if k === 'presets'}<path d="M4 4h12v12H4z" /><path d="M8 20h12V8" />
                {:else if k === 'edit'}<path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="2.4" /><circle cx="15" cy="17" r="2.4" />
                {:else if k === 'heal'}<circle cx="8.5" cy="14.5" r="5" /><path d="M18 4v7M14.5 7.5h7" />
                {:else if k === 'masks'}<path d="M3 5h18v14H3z" /><circle cx="12" cy="12" r="4" />
                {:else if k === 'crop'}<path d="M7 2v15h15M2 7h15v15" />
                {:else}<path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M4 13v7h16v-7" />{/if}
              </svg>
              <span>{label}</span>
            </button>
          {/each}
        </div>
      {/if}
      <div class="tool-body" id="tool" role={img ? 'tabpanel' : undefined} aria-labelledby={img ? `tab-${tab}` : undefined}>
      {#if !img}
        <div class="block muted-block">
          <p class="kicker">How it works</p>
          <ol class="howto">
            <li>Open a photo. It is decoded by your browser, on this device.</li>
            <li>Adjust light and colour, crop, rotate.</li>
            <li>Export. The new file is made here and saved to your downloads.</li>
          </ol>
          {#if offline}<p class="fine">Ready offline: this page now opens without a connection.</p>{/if}
          <p class="fine"><a href="/licenses.txt">Open-source licences</a></p>
        </div>
      {:else if tab === 'presets'}
        <div class="block">
          <Presets
            look={adj} {applied} draw={drawPreview}
            onapply={applyPreset} onamount={setAmount} oncommit={commit}
            onhover={(look) => (hovered = look)}
            onnotice={(m) => { notice = m; error = ''; }} onerror={(m) => (error = m)}
          />
        </div>
      {:else if tab === 'crop'}
        <div class="block">
          <div class="tools">
            <button class="tool" onclick={() => transform(rotateCCW)} aria-label="Rotate left" title="Rotate left">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v6h6" /><path d="M4.5 10A8 8 0 1 1 6 16" /></svg>
            </button>
            <button class="tool" onclick={() => transform(rotateCW)} aria-label="Rotate right" title="Rotate right">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4v6h-6" /><path d="M19.5 10A8 8 0 1 0 18 16" /></svg>
            </button>
            <button class="tool" onclick={() => transform(flipH)} aria-label="Flip horizontal" title="Flip horizontal">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18" /><path d="M9 7 3 17h6z" /><path d="m15 7 6 10h-6z" class="fill" /></svg>
            </button>
            <button class="tool" onclick={() => transform(flipV)} aria-label="Flip vertical" title="Flip vertical">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18" /><path d="M7 9 17 3v6z" /><path d="m7 15 10 6v-6z" class="fill" /></svg>
            </button>
          </div>
          <Slider id="angle" label="Straighten" min={-MAX_ANGLE} max={MAX_ANGLE} step={0.1} bind:value={() => angleDraft, setAngle} />
          <div class="chips">
            {#each ASPECTS as [label, a] (label)}
              <button class={['chip', { on: aspect === a }]} onclick={() => setAspect(a)}>{label}</button>
            {/each}
          </div>
          <p class="fine">Drag the box or its corners.{narrow ? '' : ' Arrow keys move it. Enter applies, Esc cancels.'}</p>
          <div class="row">
            <button class="pill ghost" onclick={() => { cropDraft = { ...FULL }; cropBase = { ...FULL }; angleDraft = 0; aspect = null; }}>Reset</button>
            <button class="pill ghost" onclick={cancelCrop}>Cancel</button>
            <button class="pill solid" onclick={applyCrop}>Apply</button>
          </div>
        </div>
      {:else if tab === 'heal'}
        <div class="block">
          <Heal count={spots.length} {spot} size={spotSize} onsize={setSpotSize} oncommit={commit}
            onclone={(clone) => { patchSpot({ clone }); commit(); }} onother={otherSource} onremove={removeSpot}
            onclear={() => { spots = []; spotId = null; commit(); }} />
        </div>
      {:else if tab === 'masks'}
        <Masks {masks} selected={maskId} bind:brush bind:show={showArea}
          onadd={addMask} onselect={(id) => (maskId = id)} onpatch={patchMask} onremove={removeMask} oncommit={commit} />
      {:else if tab === 'edit'}
        {#if !narrow}<div class="block top"><Histogram data={histogram} {clip} onclip={() => (clip = !clip)} /></div>{/if}
        {#if narrow}
          <div class="picker" role="group" aria-label="Adjustments">
            {#each SECTIONS as g (g.group)}
              <button class={{ on: section === g.group }} aria-pressed={section === g.group} onclick={() => (section = g.group)}>{g.group}{#if changedIn(g)}<span class="dot" title="Changed"></span>{/if}</button>
            {/each}
          </div>
        {/if}
        {#each SECTIONS as g (g.group)}
          {#if isOpen(g) || !narrow}
            <div class="block">
              {#if !narrow || changedIn(g)}
                <div class="head">
                  {#if !narrow}
                    <button class="fold kicker" aria-expanded={isOpen(g)} onclick={() => (folded[g.group] = isOpen(g))}>{g.group}{#if !isOpen(g) && changedIn(g)}<span class="dot" title="Changed"></span>{/if}</button>
                  {/if}
                  {#if changedIn(g)}<button class="link" aria-label={`Reset ${g.group}`} onclick={() => resetSection(g)}>Reset</button>{/if}
                </div>
              {/if}
              {#if isOpen(g)}
                {#if g.group === 'Curves'}
                  <Curves curves={adj.curves} onchange={(c) => (adj.curves = c)} oncommit={commit} />
                {:else if g.group === 'Mixer'}
                  <Mixer bind:adj oncommit={commit} />
                {:else if g.group === 'Grading'}
                  <Grading bind:adj oncommit={commit} />
                {:else}
                  {#if narrow && g.group === 'Light'}<Histogram data={histogram} {clip} onclip={() => (clip = !clip)} />{/if}
                  {#if g.group === 'Colour'}
                    <button class={['pill', picking ? 'solid' : 'ghost']} aria-pressed={picking} onclick={() => (picking = !picking)} title="White balance picker (W)">{picking ? 'Tap something grey…' : 'Pick white balance'}</button>
                  {/if}
                  <div class="sliders">
                    {#each g.items as [key, label, min = -100, max = 100] (key)}
                      <Slider id={key} {label} {min} {max} bind:value={adj[key]} oncommit={commit} />
                    {/each}
                  </div>
                {/if}
              {/if}
            </div>
          {/if}
        {/each}
        <div class="block">
          <div class="row">
            <button class="pill ghost" onclick={copyLook} disabled={sameLook(adj, NEUTRAL_LOOK)} aria-label="Copy settings" title="Copy these settings (not the crop)">Copy</button>
            <button class="pill ghost" onclick={pasteLook} disabled={!copied} aria-label="Paste settings" title="Use the copied settings on this photo">Paste</button>
            <button class="pill ghost" onclick={resetAll}>Reset all</button>
          </div>
        </div>
      {:else}
        <div class="block">
          <label class="field">
            <span>File name</span>
            <span class="suffixed">
              <input type="text" bind:value={outName} oninput={queueSave} maxlength="120" placeholder={`${img.name}-pandora`} autocomplete="off" autocapitalize="off" spellcheck="false" />
              <span class="mono">.{FORMATS[format].ext}</span>
            </span>
          </label>
          <div class="chips">
            {#each Object.entries(FORMATS) as [key, f] (key)}
              <button class={['chip', { on: format === key }]} onclick={() => (format = key)}>{f.label}</button>
            {/each}
          </div>
          {#if FORMATS[format].lossy}
            <Slider id="quality" label="Quality" min={40} max={100} zero={90} bind:value={quality} />
          {/if}
          <div class="chips">
            {#each SCALES as s (s)}
              <button class={['chip', { on: scale === s }]} onclick={() => (scale = s)}>{s * 100}%</button>
            {/each}
          </div>
          {#if exportSize}
            <p class="fine mono">{Math.round(exportSize.w * scale)} × {Math.round(exportSize.h * scale)} px</p>
          {/if}
          <div class="field">
            <span>Metadata</span>
            <div class="chips">
              {#each META as [k, label] (k)}
                <button class={['chip', { on: metaMode === k }]} aria-pressed={metaMode === k} disabled={!img.meta && k !== 'strip'} onclick={() => setMetaMode(k)}>{label}</button>
              {/each}
            </div>
            <p class="fine">{metaNote}</p>
          </div>
          <button class="pill solid wide" onclick={() => save()} disabled={busy}>{busy ? 'Working…' : 'Export image'}</button>
          {#if canShareFiles}
            <button class="pill wide" onclick={share} disabled={busy}>{pendingShare ? 'Share (ready)' : 'Share or save to Photos'}</button>
          {/if}
        </div>

        <div class="block">
          <p class="kicker">This device</p>
          <label class="check">
            <input type="checkbox" checked={autosave} onchange={(e) => toggleAutosave(e.currentTarget.checked)} />
            <span>Keep my last photo and its edits</span>
          </label>
          <p class="fine">{autosave
            ? 'A copy of the original stays in this browser, so you can close the page and carry on later. Anyone using this browser can see it.'
            : 'Nothing is kept. Edits are lost when the page closes.'}</p>
          <button class="pill ghost" onclick={clearSaved} disabled={busy}>Clear saved photo</button>
        </div>
      {/if}
      </div>
    </aside>
  </main>

  <footer class={{ quiet: !error && !notice }}>
    <span class="mono">
      {#if img}{img.name}.{img.ext ?? img.format} &middot; {img.bitmap.width}×{img.bitmap.height}{:else}No image{/if}
    </span>
    <span role="status" aria-live="polite" class={{ err: error }}>{error || notice}</span>
    {#if error}<button class="link" onclick={() => (error = '')}>Dismiss</button>{/if}
    <button class="link wide-only" onclick={() => (help = true)}>Shortcuts</button>
    <span class="fine">{offline ? 'Ready offline. ' : ''}No uploads, no tracking.</span>
  </footer>
</div>

{#if help}<Shortcuts onclose={() => (help = false)} />{/if}
