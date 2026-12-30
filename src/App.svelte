<script>
  import { onMount, tick, untrack } from 'svelte';
  import { dateOf, inspect, loadImage, outputName, ImageError, RAW_EXTENSIONS, SMALL_PIXELS, staySmall } from './lib/image.js';
  import { createRenderer, graphics, ADJUSTMENTS } from './lib/renderer.js';
  import { KELVIN, cleanKelvin } from './lib/kelvin.js';
  import { NEUTRAL_LOOK, drawnWith, loadCopied, sameLook, scaleLook, storeCopied } from './lib/presets.js';
  import { describe, takenAt } from './lib/metadata.js';
  import { FULL, LENS, MAX_ANGLE, coverage, fitCrop, followFlat, scaleWith, freshGeo, limitCrop, readyGeo, sourceMap, orientedSize, outputSize, rotateCW, rotateCCW, flipH, flipV } from './lib/geometry.js';
  import { FORMATS, exportPhoto, download, fileSize } from './lib/exporter.js';
  import { SORTS, askToStay, autosaveOn, bytes, cleanEdits, clearLibrary, freeSpace, isEdited, lastOpen, listPhotos, markPhoto, markRestoring, matches, newEdits, readPhoto, removePhotos, restoreCrashed, savePhoto, setAutosave, setLastOpen, sortPhotos, storedCode } from './lib/library.js';
  import { exportEach, exportZips, thumbWith, withParts } from './lib/batch.js';
  import Batch from './lib/Batch.svelte';
  import Canvas from './lib/Canvas.svelte';
  import Library from './lib/Library.svelte';
  import { picture } from './lib/picture.js';
  import { closeScale, fitScale, pan, photoBox, subCrop, visible, zoomTo } from './lib/view.js';
  import { createProxy } from './lib/proxy.js';
  import { gestures } from './lib/gestures.js';
  import { MAX_SPOTS, radiusOf, sizeOf } from './lib/heal.js';
  import Heal from './lib/Heal.svelte';
  import Spots from './lib/Spots.svelte';
  import { MAX_MASKS, mostMasks, isFlat, isFull, newMask, photoSpace, strokeFull } from './lib/masks.js';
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
  import Settings from './lib/Settings.svelte';
  import { FIRST, LOOK_KEYS, loadUi, night, showUi, storeUi, themeFor } from './lib/settings.js';
  import Tour from './lib/Tour.svelte';
  import { IDE_STEPS, STEPS, tourEnded, tourStarted, wantsIdeTour, wantsTour } from './lib/tour.js';
  import { samplePhoto } from './lib/sample.js';
  import { MAX_MANIFEST, STORE, isManifest, manifestFor, manifestOf, openManifest, sha256 } from './lib/manifest.js';
  import { fillFiles, needsOf, placeFiles, reproduce } from './lib/opening.js';
  import Ide from './lib/Ide.svelte';
  import Menus from './lib/Menus.svelte';
  import Palette from './lib/Palette.svelte';
  import Values from './lib/Values.svelte';
  import { TABS_KEY, loadWork, storeWork } from './lib/workspace.js';
  import { EXAMPLES } from './lib/examples.js';
  import { usedExamples } from './lib/starter.js';
  import { MAX_TEXT, UNTITLED, applyFile, cleanPath, codeFor, factsOf, followMasks, followSliders, freshCode, isGeometry, isLook, isMask, isPipeline, joinMasks, loadFiles, ofFiles, refit, replaceLook, runCode, sameMasks, storeFiles } from './lib/code.js';

  const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp,image/heic,image/heif,' +
    RAW_EXTENSIONS.map((e) => '.' + e).join(',') + ',.yaml,.yml';
  const ASPECTS = [['Free', null], ['Original', 'orig'], ['1:1', 1], ['4:5', 4 / 5], ['3:2', 3 / 2], ['16:9', 16 / 9], ['9:16', 9 / 16]];
  const META = [['strip', 'Remove'], ['noloc', 'Keep, no location'], ['all', 'Keep all']];
  const META_MANY = { strip: 'The files carry no camera, date or location details.', noloc: 'Keeps camera details and dates. Locations are removed.', all: 'Keeps camera details, dates and, where a photo has one, the location.' };
  const SCALES = [1, 0.75, 0.5, 0.25];
  const TABS = [['presets', 'Presets'], ['edit', 'Edit'], ['heal', 'Heal'], ['masks', 'Masks'], ['crop', 'Crop'], ['export', 'Export']];
  const SECTIONS = ADJUSTMENTS.flatMap((g) => (g.group === 'Light' ? [g, { group: 'Curves' }] : [g])).concat({ group: 'Lens', lens: LENS });

  let img = $state.raw(null); // see loadImage()
  let proxy = $state.raw(null); // small copy for previews, see proxy.js
  let adj = $state({ ...NEUTRAL_LOOK }); // sliders and curves, and process: how the photo is drawn, see process2.js
  const mine = (look) => drawnWith(adj.process, look); // a look for this photo
  let develop = $state(2); // how a RAW photo starts, see light.js; it stays when the look is replaced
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
  // This address stays as it is for a while: the app goes on at diego.spelvia.com.
  let moved = $state(true);
  try { moved = localStorage.getItem('pandora.moved') !== 'closed'; } catch { /* storage blocked */ }
  function closeMoved() {
    moved = false;
    try { localStorage.setItem('pandora.moved', 'closed'); } catch { /* storage blocked: it comes back next time */ }
  }
  let code = $state.raw(null); // the Pandora files behind the sliders, see code.js; replaced, never changed in place
  let facts = $state.raw({}); // what formulas can ask about this photo
  let files = $state.raw({}); // your Pandora files: { path: text }
  let work = $state.raw({ open: [], drafts: {}, active: null, unkept: false }); // open tabs and unsaved text of IDE mode, see workspace.js
  let bar = $state.raw(null); // what IDE mode says in the status bar
  let previewW = $state(38); // width of the photo in IDE mode, in %
  let vim = $state(false); // Vim keys in the editor of IDE mode
  let ide = $state(false); // IDE mode, instead of the sliders ("Manual")
  let pointer = $state.raw(null); // the mouse over the stage, for the brush outline

  let tab = $state('edit');
  const mode = $derived(tab === 'crop' ? 'crop' : 'adjust');
  // Desktop: every section, each can be folded. Phone: one at a time.
  let narrow = $state(false);
  const FOLDED = { Mixer: true, Grading: true };
  let folded = $state({ ...FOLDED });
  let section = $state('Light');
  let help = $state(false);
  let options = $state(false); // the settings page
  let ui = $state.raw({ ...FIRST }); // see settings.js
  let isNight = $state(night().matches);
  const dark = $derived(themeFor(ui.theme, isNight) === 'ink');
  let tour = $state.raw(null); // { steps, at, ide } while one runs, see tour.js
  let cropDraft = $state({ ...FULL });
  let draft = $state.raw({ angle: 0, tilt: { v: 0, h: 0 }, fill: true }); // turned and tilted, until applied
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
  let colours = $state('photo'); // or 'srgb'
  let metaMode = $state('strip'); // 'strip' | 'noloc' | 'all'
  let storing = $state(false); // also put the manifest in the exported photo
  let outName = $state('');
  let offline = $state(false);

  // The library: { id, name, size, mod, added, rev, thumb, edited, kept, stars, flag, taken }, and for
  // photos the browser does not keep also { file, edits, unsaved }. See library.js.
  let photos = $state.raw([]);
  let current = $state(null); // id of the open photo
  let wanted = $state(null);  // id of the one asked for, while it opens
  let opening = $state(false);
  let grid = $state(false);   // all photos at once
  let sort = $state('added');
  let filter = $state.raw({ flag: 'all', stars: 0 });
  const order = $derived(sortPhotos(photos, sort));
  const listed = $derived(order.filter((p) => matches(p, filter)));
  let adding = $state.raw(null); // { done, total } while files are added
  let full = $state(false);   // the browser has no room, or keeps nothing
  const histories = new Map(); // undo steps of photos opened before
  let session = null; // { id, file } of the open photo
  let autosave = $state(autosaveOn());
  let unsaved = $state(false); // edits that no export or autosave holds yet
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
  let deep = $state(false); // can save 16 bits per colour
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
    const gpu = graphics();
    maxTex = gpu.maxTexture;
    // Phones and tablets have too little memory for it.
    deep = gpu.deep && !matchMedia('(pointer: coarse)').matches;
    const evening = night(), onNight = () => (isNight = evening.matches);
    evening.addEventListener('change', onNight);
    const fresh = maxTex && hasStorage() && wantsTour(localStorage); // before anything is stored
    if (hasStorage()) ui = loadUi(localStorage);
    try {
      const m = localStorage.getItem('pandora.metadata');
      if (META.some(([k]) => k === m)) metaMode = m;
      storing = localStorage.getItem('pandora.manifest') === 'on';
      const s = localStorage.getItem('pandora.sort');
      if (SORTS.some(([k]) => k === s)) sort = s;
    } catch { /* storage blocked */ }
    try { ide = localStorage.getItem('pandora.mode') === 'ide'; vim = localStorage.getItem('pandora.vim') === 'on'; } catch { /* storage blocked */ }
    files = loadFiles(localStorage);
    work = { ...work, ...loadWork(localStorage) };
    copied = loadCopied(localStorage);
    // Resolves once the offline copy is saved (see main.js).
    navigator.serviceWorker?.ready.then(() => (offline = true));
    if (!maxTex) glError = 'This browser has no WebGL 2, which Pandora needs. Try a current Safari, Firefox or Chrome.';
    openLibrary().then(() => { if (fresh && !glError) startTour(false); });
    measure();
    return () => { mq.removeEventListener('change', onWidth); evening.removeEventListener('change', onNight); renderer?.destroy(); proxy?.destroy(); img?.bitmap.close(); };
  });

  // ---- history -------------------------------------------------------------

  function snapshot() {
    return JSON.stringify({ adj: $state.snapshot(adj), develop, geo: $state.snapshot(geo), masks, spots, applied, code });
  }
  function restore(s) {
    const v = JSON.parse(s);
    adj = v.adj;
    develop = v.develop;
    geo = v.geo;
    masks = v.masks;
    spots = v.spots;
    applied = v.applied;
    // What is saved on the shelf does not go back with undo, so neither does what the photo knows of it.
    code = v.code && { ...v.code, files: v.code.files.map((f) => ({ ...f, known: (code?.files.find((o) => o.file === f.file) ?? f).known })) };
    committed = snapshot();
  }
  function commit() {
    clearTimeout(typing);
    typing = 0;
    // Sliders or masks moved: the same change in the code. Not possible while it has mistakes.
    if (code && !sameLook(adj, code.look)) code = followSliders(code, $state.snapshot(adj), facts, shelf) ?? code;
    if (code && !sameMasks(masks, code.masks, facts)) {
      const next = followMasks(code, masks, facts, shelf);
      if (next) { code = next; masks = joinMasks(masks, next.masks); }
    }
    // Once edited by hand, the picture is no longer "that preset".
    if (applied && !sameLook(adj, mine(scaleLook(applied.look, applied.amount / 100)))) applied = null;
    const now = snapshot();
    if (now === committed) return;
    if (!joins) past = [...past.slice(-99), committed]; // else it is more of the last step
    joins = false;
    future = [];
    committed = now;
    changed();
  }
  function undo() {
    if (mode === 'crop') return;
    if (typing) commit(); // what was typed just now is the step to take back
    if (!past.length) return;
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

  // ---- library ---------------------------------------------------------------

  const patchPhoto = (id, patch) => { photos = photos.map((p) => (p.id === id ? { ...p, ...patch } : p)); };
  const findPhoto = (id) => photos.find((p) => p.id === id);

  let saveTimer = 0, saving = Promise.resolve();
  function changed() {
    if (!img) return;
    unsaved = true;
    queueSave();
  }
  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }
  /** Saves run one after the other, each with the edits of that moment. */
  function saveNow(picture = true) {
    clearTimeout(saveTimer);
    return (saving = saving.then(() => saveOnce(picture)));
  }

  async function saveOnce(picture) {
    if (!session) return;
    const mine = session, at = committed, edits = { ...JSON.parse(at), outName }, { adj, geo, masks, spots } = edits;
    let thumb = null, base = null;
    if (picture) {
      try {
        thumb = await proxy?.thumb(finished, { ...adj, masks, spots });
        const from = proxy; // another one when RAW was decoded in another way
        if (mine.based !== from) { base = await from?.thumb(freshGeo(), drawnWith(adj.process, NEUTRAL_LOOK)); mine.based = from; }
      } catch { /* keeps the ones it had */ }
    }
    if (!findPhoto(mine.id)) return; // removed meanwhile
    // Until it is stored, this page holds the photo itself.
    patchPhoto(mine.id, { edited: isEdited(edits), ...(thumb && { thumb }), ...(base && { base }), ...(!findPhoto(mine.id).kept && { file: mine.file, edits }) });
    if (await store(mine.id, edits, mine.file) && session === mine && committed === at && outName === edits.outName) unsaved = false;
  }

  /** Write one photo to the browser's storage. False if it is not kept there. */
  async function store(id, edits, file) {
    const p = findPhoto(id);
    if (!p || !autosave || (full && !p.kept)) return false;
    try {
      await savePhoto(p, edits, file);
      patchPhoto(id, { kept: true, file: undefined, edits: undefined, unsaved: false });
      const now = findPhoto(id); // marked while it was being written
      if (now && (now.stars !== p.stars || now.flag !== p.flag)) await markPhoto(id, { stars: now.stars, flag: now.flag });
      return true;
    } catch {
      // Private window, storage full or blocked. Closing the page then asks first.
      patchPhoto(id, { kept: false, file, edits });
      full = true;
      if (!error) notice = 'This browser would not keep a copy of the photo, so your edits last until you close the page.';
      return false;
    }
  }

  async function openLibrary() {
    if (glError) return;
    busy = true;
    const moved = await keepExamples();
    if (!autosave) busy = false; else await openLast();
    if (moved && !error) notice = moved;
  }
  async function openLast() {
    busy = true;
    photos = await listPhotos().catch(() => []);
    busy = false;
    findDates();
    if (!photos.length || img) return;
    const crashed = restoreCrashed(), last = findPhoto(crashed) ?? findPhoto(lastOpen()) ?? photos.at(-1);
    if (crashed !== null) lastPhoto = last; // it may have crashed the page: ask
    else await show(last.id);
  }

  /** Once: examples that a file or a photo is built on become your files. The app no longer has them. */
  async function keepExamples() {
    const KEY = 'pandora.examples';
    let said = '';
    try {
      if (localStorage.getItem(KEY)) return '';
      const onPhotos = await storedCode().catch(() => null), mine = loadFiles(localStorage), drafts = Object.entries(loadWork(localStorage).drafts);
      const kept = usedExamples(EXAMPLES, mine, [...(onPhotos ?? []).map((f) => ({ path: f.file, text: f.text, applied: true })), ...drafts.map(([path, text]) => ({ path, text }))]), n = Object.keys(kept).length;
      if (n) {
        files = { ...mine, ...kept };
        const why = storeFiles(localStorage, files);
        if (why) { error = why; return ''; }
        said = `The examples are gone from the list. You use ${n === 1 ? 'one' : n} of them, so ${n === 1 ? 'it is' : 'they are'} now in Your files.`;
      }
      if (onPhotos) localStorage.setItem(KEY, 'kept');
    } catch { /* storage blocked; next time */ }
    return said;
  }

  /** Another tab may have added, edited or removed photos. */
  async function refresh() {
    if (!autosave || busy || adding) return;
    const stored = await listPhotos().catch(() => null);
    if (!stored || busy || adding) return;
    const here = new Map(photos.map((p) => [p.id, p])), ids = new Set(stored.map((p) => p.id));
    const list = stored.map((p) => { const old = here.get(p.id); return !old ? p : p.id === current ? { ...old, stars: p.stars, flag: p.flag, taken: p.taken } : old.rev === p.rev ? old : p; });
    for (const p of photos) if (!ids.has(p.id) && (!p.kept || p.id === current)) list.push(p.kept ? { ...p, kept: false, file: session.file, edits: { ...JSON.parse(committed), outName } } : p);
    photos = list.sort((a, b) => a.added - b.added);
  }

  async function toggleAutosave(box) {
    const on = box.checked, others = photos.filter((p) => p.kept && p.id !== current).length;
    if (!on && others && !confirm(`Stop keeping photos? The copies in this browser are deleted, and ${others === 1 ? 'the other photo leaves' : `the other ${others} photos leave`} the library. Your original files are not touched.`)) { box.checked = true; return; }
    autosave = on;
    setAutosave(on);
    full = false;
    if (on) {
      await saveNow();
      for (const p of photos) if (!p.kept && p.id !== current) await store(p.id, p.edits, p.file);
    } else {
      photos = photos.filter((p) => !p.kept || p.id === current);
      if (session) patchPhoto(current, { kept: false, file: session.file, edits: { ...JSON.parse(committed), outName } });
      await saving;
      await clearLibrary().catch(() => {});
      if (session && isEdited(JSON.parse(committed))) unsaved = true;
    }
    measure();
  }

  let room = $state.raw(null); // free storage in bytes, if the browser says
  async function measure() { room = await freeSpace(); }

  /** Remove a photo from the library, with its copy in this browser. */
  async function remove(id) {
    const p = findPhoto(id);
    if (!p || busy) return;
    const now = id === current && img ? isEdited(JSON.parse(committed)) : p.edited;
    if (now && !confirm(`Remove ${p.name} and its edits? Your original file is not touched.`)) return;
    const next = beside(id, 1) ?? beside(id, -1) ?? photos.find((q) => q.id !== id), was = id === current;
    if (was) closePhoto();
    if (lastPhoto?.id === id) { lastPhoto = null; markRestoring(null); }
    photos = photos.filter((q) => q.id !== id);
    histories.delete(id);
    full = false;
    if (!await deleted(removePhotos([id]))) return;
    if (was && next) await show(next.id, grid);
    if (!photos.length) grid = false;
    if (!error) notice = `Removed ${p.name}.`;
  }
  const rejected = $derived(photos.filter((p) => p.flag === -1));
  const removeRejected = () => removeMany(rejected, rejected.length === 1 ? 'the rejected photo' : `the ${rejected.length} rejected photos`);
  async function removeMany(list, called) {
    const n = list.length, ids = new Set(list.map((p) => p.id)), was = ids.has(current);
    if (busy || !n || !confirm(`Remove ${called} and any edits? Your original files are not touched.`)) return;
    if (was) closePhoto();
    if (ids.has(lastPhoto?.id)) { lastPhoto = null; markRestoring(null); }
    photos = photos.filter((p) => !ids.has(p.id));
    for (const id of ids) histories.delete(id);
    full = false;
    if (!photos.length) grid = false;
    if (!listed.length) filter = { flag: 'all', stars: 0 };
    if (!await deleted(removePhotos([...ids]))) return;
    if (was && photos.length) await show((listed[0] ?? order[0]).id, grid);
    if (!error) notice = `Removed ${plural(n)}.`;
  }
  async function removeAll() {
    if (busy || !confirm(`Remove all ${photos.length} photos and their edits? Your original files are not touched.`)) return;
    queue.length = 0;
    emptied++;
    closePhoto();
    lastPhoto = null;
    markRestoring(null);
    photos = [];
    histories.clear();
    grid = full = false;
    if (await deleted(clearLibrary())) notice = 'The library is empty. The copies were deleted.';
  }
  async function deleted(work) {
    busy = true; // nothing else opens until the copy is gone
    try { await saving; await work; measure(); return true; } catch { error = 'The saved copy could not be deleted. Clear this site\'s data in your browser settings.'; return false; }
    finally { busy = false; }
  }

  function closePhoto() {
    clearTimeout(saveTimer);
    session = null;
    current = wanted = null;
    img?.bitmap.close();
    renderer?.destroy();
    renderer = null;
    img = null;
    proxy?.destroy();
    proxy = null;
    applied = hovered = maskId = spotId = code = null;
    masks = [];
    spots = [];
    past = [];
    future = [];
    unsaved = false;
    tab = 'edit';
  }

  // Edits that nothing holds: ask before the page closes.
  function beforeUnload(e) { if (task || work.unkept || (img && unsaved) || photos.some((p) => p.unsaved)) e.preventDefault(); }
  // A phone may drop a background page without closing it properly.
  function onHide() {
    if (document.visibilityState === 'visible') refresh();
    else if (unsaved) { if (typing) commit(); saveNow(false); }
  }

  // ---- loading -------------------------------------------------------------

  /** Set the open photo aside: its edits are saved, its undo steps kept for a while. */
  async function leave() {
    if (!session) return;
    if (tab === 'crop') setTab('edit');
    commit();
    await saveNow();
    patchPhoto(session.id, { unsaved });
    histories.delete(session.id);
    histories.set(session.id, { past, future, at: committed });
    if (histories.size > 5) histories.delete(histories.keys().next().value);
  }

  /** Put a decoded photo on the stage. edits: null for a new one. */
  async function settle(loaded, id, file, edits) {
    const small = await createProxy(loaded.bitmap).catch(() => null); // previews only
    const known = await factsOf(file, { loaded }).catch(() => ({}));
    await leave();
    img?.bitmap.close();
    proxy?.destroy();
    img = loaded;
    proxy = small;
    outName = edits?.outName || `${loaded.name}-pandora`;
    applied = edits?.applied ?? null;
    code = edits?.code ?? null;
    facts = known;
    hovered = null;
    zoom = null;
    picking = false;
    split = false;
    adj = !edits || (loaded.format !== 'raw' && !isEdited(edits)) ? drawnWith(2, NEUTRAL_LOOK) : edits.adj; // an old photo that nothing was done to looks the same, or has more colours
    develop = edits?.develop ?? 2;
    geo = edits?.geo ?? freshGeo();
    masks = edits?.masks ?? [];
    spots = edits?.spots ?? [];
    maskId = spotId = null;
    if (!edits) tab = 'edit';
    committed = snapshot();
    const h = histories.get(id), same = h && JSON.stringify(cleanEdits(JSON.parse(h.at))) === JSON.stringify(cleanEdits(JSON.parse(committed)));
    past = same ? h.past : [];
    future = same ? h.future : [];
    session = { id, file };
    current = id;
    setLastOpen(id);
    markRestoring(null);
    lastPhoto = null;
    unsaved = !!findPhoto(id)?.unsaved;
  }

  /** Open a photo of the library. Only the last one asked for is shown. */
  async function show(id, stay = false) {
    if (glError || (busy && !opening) || !findPhoto(id)) return;
    wanted = id;
    if (!stay) grid = false;
    if (opening) return;
    opening = busy = true;
    error = '';
    try {
      while (wanted !== current) {
        const p = findPhoto(wanted);
        notice = `Opening ${p.name}…`;
        markRestoring(p.id);
        const saved = p.kept ? await readPhoto(p.id) : { file: p.file, edits: cleanEdits(p.edits) };
        if (!saved) throw new ImageError(`${p.name} is no longer in this browser's storage.`);
        const loaded = await loadImage(saved.file, maxTex, { process: saved.edits.adj.process, develop: saved.edits.develop });
        if (wanted !== p.id) { loaded.bitmap.close(); continue; }
        await settle(loaded, p.id, saved.file, saved.edits);
        if (!p.thumb) queueSave();
        notice = loaded.note ?? '';
      }
      if (notice.startsWith('Opening')) notice = '';
    } catch (e) {
      notice = '';
      wanted = current;
      error = e instanceof ImageError ? e.message : 'The photo could not be opened.';
    } finally {
      markRestoring(null);
      opening = busy = false;
    }
  }
  /** The next (1) or previous (-1) photo that passes the filter, also from one that does not. */
  function beside(id, by) {
    for (let i = order.findIndex((p) => p.id === id) + by; i >= 0 && i < order.length; i += by) if (matches(order[i], filter)) return order[i];
  }
  function step(by) {
    const next = beside(wanted, by);
    if (next) show(next.id);
  }

  // ---- many at once --------------------------------------------------------------

  let selected = $state.raw(new Set()); // ids
  const chosen = $derived(listed.filter((p) => selected.has(p.id))); // never a photo the filter hides
  let what = $state({ look: true, crop: false, lens: false, masks: false, spots: false }); // the parts to copy
  let task = $state.raw(null); // { name, done, total, stopping } while one runs
  let undone = $state.raw(null); // what the last copying replaced: [{ id, before, after, thumb }]
  let readyFiles = $state.raw(null); // exported Files waiting for a second tap on Share

  const now = (e) => { const { outName: _, ...rest } = cleanEdits(e); return JSON.stringify(rest); };
  const openEdits = () => ({ ...JSON.parse(committed), outName });
  const readAny = async (p) => (p.id === current && session ? { file: session.file, edits: cleanEdits(openEdits()) }
    : p.kept ? readPhoto(p.id) : { file: p.file, edits: cleanEdits(p.edits) });

  /** Give a photo that is not open other edits. */
  async function putEdits(p, edits, thumb, base) {
    const patch = { thumb, ...(base && { base }), edited: isEdited(edits) };
    histories.delete(p.id);
    if (p.kept) { await markPhoto(p.id, { edits, thumb, ...(base && { base }) }); patchPhoto(p.id, patch); } else patchPhoto(p.id, { ...patch, edits, unsaved: true });
  }

  async function run(name, list, each) {
    task = { name, done: 0, total: list.length };
    busy = true;
    error = notice = '';
    const failed = [];
    for (const [i, p] of list.entries()) {
      if (task.stopping) break;
      task = { ...task, done: i };
      try { await each(p); } catch (e) { failed.push([p.name, e?.message || 'It could not be changed.']); }
    }
    const stopped = task.stopping;
    task = null;
    busy = false;
    return { failed, stopped };
  }
  const problems = (failed, did) => { if (failed.length) error = `${plural(failed.length)} could not be ${did}. ${failed[0][0]}: ${failed[0][1]}`; };

  async function applyToChosen() {
    if (!session || busy) return;
    commit();
    const from = openEdits(), parts = { ...what }, before = [];
    const { failed, stopped } = await run('Copying edits', chosen.filter((p) => p.id !== current), async (p) => {
      const saved = await readAny(p);
      if (!saved) throw new Error('It is no longer in this browser\'s storage.');
      const copy = withParts(saved.edits, from, parts), after = parts.look || parts.masks || parts.crop ? await refit(copy, saved.file, shelf, maxTex, facts) : copy, { thumb, base } = await thumbWith(p.base, saved.file, after, maxTex);
      await putEdits(p, after, thumb, base);
      before.push({ id: p.id, before: saved.edits, after: now(after), thumb: p.thumb });
    });
    if (before.length) undone = before;
    notice = failed.length ? '' : `${stopped ? 'Stopped. ' : ''}Edits copied to ${plural(before.length)}. Undo takes it back.`;
    problems(failed, 'changed');
  }

  async function undoBatch() {
    if (!undone || busy) return;
    const list = undone.filter((u) => findPhoto(u.id));
    undone = null;
    let changedSince = 0;
    const { failed } = await run('Undoing', list.map((u) => ({ ...findPhoto(u.id), u })), async ({ u, ...p }) => {
      const saved = await readAny(p);
      if (!saved || now(saved.edits) !== u.after) { changedSince++; return; }
      if (p.id === current) { past = [...past.slice(-99), committed]; future = []; restore(now(u.before)); changed(); } else await putEdits(p, u.before, u.thumb);
    });
    notice = failed.length ? '' : `Undone for ${plural(list.length - changedSince)}.${changedSince ? ` ${plural(changedSince)} edited since kept ${changedSince === 1 ? 'its' : 'their'} edits.` : ''}`;
    problems(failed, 'changed back');
  }

  const settings = () => ({ format, quality: quality / 100, scale, metaMode, colours, store: storing });
  async function exportChosen(share = false) {
    if (busy || !chosen.length) return;
    if (share && readyFiles) return shareFiles(readyFiles);
    commit();
    const list = chosen, files = [];
    task = { name: 'Exporting', done: 0, total: list.length };
    busy = true;
    error = notice = '';
    let failed = [], zips = 0, smaller = 0;
    const how = { get: readAny, settings: settings(), maxTex, onprogress: (done) => (task = { ...task, done }), stopped: () => !!task.stopping, onsmaller: () => { smaller++; } };
    try {
      if (share || list.length === 1) failed = await exportEach(list, { ...how, keep: (stem, ext, blob) => { files.push(new File([blob], `${stem}.${ext}`, { type: blob.type })); } });
      else ({ failed, zips } = await exportZips(list, { ...how, limit: (narrow ? 200 : 800) * 1e6, onzip: (blob, n) => download(blob, n === 1 ? 'pandora-photos.zip' : `pandora-photos-${n}.zip`) }));
    } catch (e) { failed = [['Export', e?.message || 'It failed.']]; }
    const stopped = task.stopping;
    task = null;
    busy = false;
    if (stopped) { notice = zips ? 'Stopped. The first ZIP file was saved.' : 'Export stopped.'; return; }
    problems(failed, 'exported');
    if (share) { if (files.length) await shareFiles(files); return; }
    if (files.length) download(files[0], files[0].name);
    const done = list.length - failed.length, bad = new Set(failed.map(([name]) => name));
    if (list.some((p) => p.id === current) && !failed.length) unsaved = false;
    photos = photos.map((p) => (p.unsaved && list.some((q) => q.id === p.id) && !bad.has(p.name) ? { ...p, unsaved: false } : p));
    if (!failed.length) notice = `Saved ${plural(done)}${zips > 1 ? ` in ${zips} ZIP files` : ''}.${smaller ? ` ${smaller === 1 ? 'One is' : `${smaller} are`} smaller than the original, to fit this device.` : ''}`;
  }
  async function shareFiles(files) {
    try { await navigator.share({ files }); readyFiles = null; notice = ''; } catch (e) {
      readyFiles = null;
      if (e?.name === 'AbortError') return;
      if (e?.name === 'NotAllowedError') { readyFiles = files; if (!error) notice = 'Photos ready. Tap "Share" once more.'; return; }
      error = 'Sharing failed. Use Export instead.';
    }
  }
  // Any change makes prepared files stale.
  $effect(() => { chosen; format; quality; scale; metaMode; colours; storing; readyFiles = null; });

  let anchor = null; // the last one selected, for Shift
  function select(id, range = false) {
    const next = new Set(selected), a = listed.findIndex((p) => p.id === anchor), b = listed.findIndex((p) => p.id === id);
    if (range && a >= 0 && selected.has(anchor)) for (const p of listed.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(p.id);
    else if (!next.delete(id)) next.add(id);
    selected = next;
    anchor = id;
  }
  const selectAll = () => (selected = new Set(listed.map((p) => p.id)));
  const selectNone = () => (selected = new Set());

  // ---- stars, flags, order -----------------------------------------------------

  function mark(id, marks) {
    if (!findPhoto(id)) return;
    patchPhoto(id, marks);
    if (findPhoto(id).kept) saving = saving.then(() => markPhoto(id, marks)).catch(() => { notice = 'This browser would not keep that mark.'; });
    else if (id === current) unsaved = true;
    else patchPhoto(id, { unsaved: true });
  }

  /** 0 to 5, P, X and U; with Shift also on to the next photo. In the grid: the photo in focus. */
  function markKey(e) {
    const n = /^(?:Digit|Numpad)([0-5])$/.exec(e.code)?.[1], k = e.key.toLowerCase();
    const marks = n ? { stars: +n } : { p: { flag: 1 }, x: { flag: -1 }, u: { flag: 0 } }[k];
    if (!marks || !photos.length || (k === 'x' && painting && !grid)) return false;
    const id = (grid && e.target.closest?.('.pic')?.dataset.id) || wanted;
    if (!id) return false;
    e.preventDefault();
    const next = beside(id, 1) ?? beside(id, -1);
    if (grid && selected.has(id) && chosen.length > 1) { for (const p of chosen) mark(p.id, marks); return true; }
    mark(id, marks);
    if (!grid) { if (e.shiftKey && mode !== 'crop' && beside(id, 1)) show(beside(id, 1).id); return true; }
    // Stay in the grid, also when the photo no longer passes the filter.
    tick().then(() => { const to = e.shiftKey || !listed.some((p) => p.id === id) ? next?.id : id; document.querySelector(`.gallery .pic[data-id="${to}"]`)?.focus(); });
    return true;
  }

  function setSort(by) {
    sort = by;
    try { localStorage.setItem('pandora.sort', by); } catch { /* storage blocked */ }
    findDates();
  }
  // Photos added before dates were noted.
  let finding = false;
  async function findDates() {
    if (sort !== 'taken' || finding) return;
    finding = true;
    for (let p; sort === 'taken' && (p = photos.find((q) => q.taken === null));) {
      const file = p.file ?? (await readPhoto(p.id).catch(() => null))?.file;
      mark(p.id, { taken: file ? await dateOf(file) : 0 });
    }
    finding = false;
  }

  const entry = (file) => ({ id: crypto.randomUUID(), name: file.name || 'image', size: file.size, mod: file.lastModified, added: Math.max(Date.now(), (photos.at(-1)?.added ?? 0) + 1), rev: 0, thumb: null, base: null, edited: false, kept: false, stars: 0, flag: 0, taken: null });
  const already = (file) => photos.find((p) => p.name === file.name && p.size === file.size && p.mod === file.lastModified);

  /** Open a file that is not in the library yet and add it. Returns what went wrong, or ''. */
  async function openNew(file) {
    notice = `Opening ${file.name}…`;
    busy = true;
    try {
      const loaded = await loadImage(file, maxTex, { process: 2, develop: 2 }), p = { ...entry(file), taken: takenAt(loaded.meta), file, edits: null };
      await settle(loaded, p.id, file, null);
      wanted = p.id;
      photos = [...photos, p];
      saveNow();
      notice = loaded.note ?? '';
      if (loaded.manifest) notice += `${notice && ' '}This photo holds a manifest of how it was made. You can use it under Export.`;
      if (loaded.downscaled) notice += `${notice && ' '}Large image (${loaded.original.w}×${loaded.original.h}) scaled to ${loaded.bitmap.width}×${loaded.bitmap.height} to fit this device.`;
      return '';
    } catch (e) {
      notice = '';
      return e instanceof ImageError ? e.message : 'The image could not be opened.';
    } finally {
      busy = false;
    }
  }

  const queue = []; // files waiting to be added
  let emptied = 0; // counts 'Remove all', so a file being read then is not added after it
  async function add(list) {
    const scripts = [...list].filter(isCode), files = [...list].filter((f) => !isCode(f));
    if (scripts.length && !busy && await addCode(scripts, files)) return;
    if (!files.length || glError || busy) return;
    error = '';
    if (files.length === 1) {
      const old = already(files[0]);
      if (old) { await show(old.id); if (!error) notice = `${old.name} is already in the library.`; return; }
    } else {
      await measure();
      const need = files.reduce((s, f) => s + (already(f) ? 0 : f.size), 0);
      if (autosave && room !== null && need > room * 0.95 &&
        !confirm(`These photos take ${bytes(need)}, and this browser has room for about ${bytes(room)}. Those that do not fit stay only until you close the page. Add them anyway?`)) return;
      askToStay();
    }
    filter = { flag: 'all', stars: 0 }; // or the new ones could be hidden
    const refused = [];
    let rest = files.filter((f) => !already(f)), at = 0;
    // The first good one opens; the others follow while it can be edited.
    if (!adding) while (at < rest.length) {
      const why = await openNew(rest[at++]);
      if (!why) break;
      refused.push([rest[at - 1].name, why]);
    }
    rest = rest.slice(at);
    if (files.length === 1) { error = refused[0]?.[1] ?? ''; return; }
    queue.push(...rest);
    if (adding) { adding = { ...adding, total: adding.total + rest.length }; return; }
    const all = files.length;
    adding = { done: at, total: at + rest.length };
    let added = at - refused.length;
    while (queue.length) {
      const file = queue.shift(), before = emptied;
      try {
        const seen = await inspect(file), p = { ...entry(file), ...seen, base: seen.thumb, file, edits: newEdits() };
        if (before === emptied && !already(file)) { photos = [...photos, p]; added++; await store(p.id, p.edits, file); }
      } catch (e) { refused.push([file.name, e instanceof ImageError ? e.message : 'The image could not be opened.']); }
      adding = { ...adding, done: adding.done + 1 };
    }
    const total = adding.total;
    adding = null;
    measure();
    if (refused.length) error = `${refused.length} of ${total} files ${refused.length === 1 ? 'was' : 'were'} not added. ${refused[0][0]}: ${refused[0][1]}`;
    else if (!full) notice = added ? `Added ${added} photos.` : `${all === 2 ? 'Both' : `All ${all}`} photos are already in the library.`;
  }

  function onPick(e) {
    add(e.currentTarget.files ?? []);
    e.currentTarget.value = '';
  }

  function onDrop(e) {
    e.preventDefault();
    dragging = false;
    add(e.dataTransfer?.files ?? []);
  }

  function onPaste(e) {
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); add(files); }
  }

  // ---- preview -------------------------------------------------------------

  // The photo as it is shown and saved; see readyGeo().
  const shape = $derived(img ? readyGeo({ ...$state.snapshot(geo), ...(mode === 'crop' && { ...draft, fill: false, crop: FULL }) }, img.bitmap.width, img.bitmap.height) : null);
  const finished = $derived(img && mode === 'crop' ? readyGeo($state.snapshot(geo), img.bitmap.width, img.bitmap.height) : shape); // without unapplied crop changes
  const size = $derived(img ? outputSize(shape, img.bitmap.width, img.bitmap.height) : null);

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
    enabled: () => !!img && mode !== 'crop' && !grid,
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
  const space = $derived(img && box ? photoSpace(sourceMap(shape, shape.crop, { w: img.bitmap.width, h: img.bitmap.height }), box, img.bitmap.width, img.bitmap.height) : null);
  const painting = $derived(tab === 'masks' && mask?.type === 'brush');
  // Until a mask changes something, its area is the only thing to see.
  // In IDE mode, the mask whose file is in front.
  const shaped = $derived(ide ? masks.find((m) => m.file && m.file === bar?.layer) : tab === 'masks' ? mask : undefined);
  const showing = $derived(shaped && ((!ide && showArea) || isFlat(shaped)) ? shaped.id : null);
  const brushRadius = $derived(3 + (brush.size / 100) ** 1.5 * 150); // CSS pixels

  let shaping = $state(false); // a handle is being dragged: its file follows when it is let go
  function patchMask(patch, id = maskId) { masks = masks.map((m) => (m.id === id ? { ...m, ...patch } : m)); }
  function addMask(type) {
    if (!space) return;
    const m = newMask(type, space, vis);
    masks = [...masks, m];
    maskId = m.id;
    brush.erase = false;
    commit();
  }
  function removeMask() {
    if (mask?.file) { moveCode(mask.file, null); maskId = null; return; }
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
      const pts = space.fromStage(at[0].x, at[0].y);
      const stroke = { r: Math.min(1, Math.max(0.0002, brushRadius * space.unitAt(...pts))), soft: brush.soft, erase: brush.erase, pts };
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

  function setKelvin(v) { if (cleanKelvin(v)) adj.kelvin = v; else delete adj.kelvin; }
  function pickWhite(x, y) {
    if (!picking || !box || !proxy) return false;
    const u = (x - box.x) / box.w, v = (y - box.y) / box.h;
    if (u < 0 || v < 0 || u > 1 || v > 1) return true;
    const wb = proxy.white(shape, u, v, adj.process);
    if (!wb) { notice = 'That spot is pure white or black. Pick something grey.'; return true; }
    picking = false;
    adj.temperature = wb.temperature;
    adj.tint = wb.tint;
    setKelvin(KELVIN.rest); // the sliders do all of it
    commit();
    notice = wb.limited ? 'White balance set as far as the sliders go.' : 'White balance set.';
    return true;
  }

  // The histogram is only counted while it is on screen.
  let counting = 0;
  $effect(() => {
    if (!proxy || ide || tab !== 'edit' || (narrow && section !== 'Light')) return;
    const look = { ...$state.snapshot(adj), masks, spots }, g = shape, from = proxy;
    cancelAnimationFrame(counting);
    counting = requestAnimationFrame(() => { if (from === proxy) histogram = from.histogram(g, look); });
  });

  // Phones may take the GPU away from a background page and give it back later.
  let revived = $state(0);
  const keepContext = (el) => {
    // In plain sight, it is more likely that a large photo did not fit.
    el.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (document.visibilityState === 'visible') openSmaller(); });
    el.addEventListener('webglcontextrestored', async () => {
      renderer = null;
      revived++;
      const of = img, small = of && await createProxy(of.bitmap).catch(() => null);
      if (small && img === of) { proxy?.destroy(); proxy = small; } else small?.destroy();
    });
  };

  /** Decode the open photo again. False if it did not work or another one is open by then. */
  async function reopen(of, from) {
    const loaded = await loadImage(from.file, maxTex, { process: adj.process, develop }).catch(() => null);
    const next = loaded && await createProxy(loaded.bitmap).catch(() => null);
    if (!loaded || img !== of) { loaded?.bitmap.close(); next?.destroy(); return false; }
    img = loaded;
    of.bitmap.close();
    proxy?.destroy();
    proxy = next;
    return true;
  }
  // RAW is decoded in another way for each process, and for each way to start.
  $effect(() => {
    const of = img, wide = adj.process === 2, how = wide ? develop : 1;
    if (!of?.bitmap.data || ((of.bitmap.space === 'wide') === wide && of.bitmap.develop === how) || busy) return;
    untrack(async () => {
      const said = notice; // why it has to be, such as that a manifest is on the photo now
      busy = true;
      notice = 'Opening the RAW file again…';
      const done = await reopen(of, session);
      busy = false;
      notice = done ? said : '';
      if (!done && img === of) error = 'The RAW file could not be opened again.';
    });
  });
  // A pipeline starts from the photo as it is, so a RAW photo always in the new way, whatever its own edits do.
  let anew = $state.raw(null); // { of, photo }: `of` decoded that way, when it is not; photo is null when that failed
  const forPipe = $derived(!img?.bitmap.data || img.bitmap.develop === 2 ? img : anew?.of === img ? anew.photo : null);
  $effect(() => {
    const of = img;
    if (!pipe || !of?.bitmap.data || of.bitmap.develop === 2) { if (untrack(() => anew)) anew = null; return; } // it is as large as the photo
    if (anew?.of === of || busy || !session) return;
    untrack(async () => {
      const said = notice, wait = 'Opening the RAW file for the pipeline…', { file } = session;
      anew = null;
      busy = true;
      notice = wait;
      const photo = await loadImage(file, maxTex, { process: 2, develop: 2 }).catch(() => null);
      busy = false;
      if (img !== of) { photo?.bitmap.close(); return; }
      if (notice === wait) notice = photo ? said : ''; // else it has something new to say, such as which files were added
      anew = { of, photo };
      if (!photo) error = 'The RAW file could not be opened for the pipeline. Close other tabs and open the photo again.';
    });
  });
  function useNewProcess() {
    adj = drawnWith(2, $state.snapshot(adj));
    develop = 2;
    commit();
    notice = 'This photo now uses the new processing. Undo takes it back.';
  }

  /** Graphics memory ran out: open the same photo at the size phones use, and stay there. */
  async function openSmaller() {
    const of = img, from = session;
    if (!of || of.bitmap.width * of.bitmap.height <= SMALL_PIXELS) return;
    staySmall();
    if (await reopen(of, from)) notice = 'This device is short of graphics memory, so photos are kept at 16.7 megapixels until you reload the page.';
  }

  let frame = 0;
  $effect(() => {
    revived;
    if (!img || !canvas || !vis || !size) return;
    const a = comparing ? mine(NEUTRAL_LOOK) : { ...(hovered ? mine(hovered) : $state.snapshot(adj)), masks, spots };
    const { px: w, py: h, part } = vis;
    const map = sourceMap(shape, subCrop(shape.crop, part), { w: img.bitmap.width, h: img.bitmap.height });
    const opts = { part, size, before: split && !comparing && mode !== 'crop' ? splitAt : 0, clip: clip && !comparing && mode !== 'crop', plain: comparing, show: comparing ? null : showing, live: spotLive, colours: matchMedia('(color-gamut: p3)').matches ? null : 'srgb' };
    const bitmap = img.bitmap;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (img?.bitmap !== bitmap) return; // closed meanwhile
      try {
        if (renderer && renderer.canvas !== canvas) { renderer.destroy(); renderer = null; }
        if (!renderer) { renderer = createRenderer(canvas); renderer.canvas = canvas; }
        if (renderer.bitmap !== bitmap) {
          renderer.upload(bitmap);
          renderer.bitmap = bitmap;
          if (renderer.full()) openSmaller();
        }
        renderer.draw(w, h, map, a, opts);
      } catch (e) {
        glError = 'The preview could not be drawn: ' + (e?.message ?? 'WebGL error');
      }
    });
  });

  // ---- actions -------------------------------------------------------------

  // Reads the photo and its crop, so previews follow both.
  function drawPreview(el, look) {
    try { proxy?.square(el, shape, { ...mine(look), masks, spots }, Math.round(92 * Math.min(dpr, 2))); } catch { /* the name still works */ }
  }

  // ---- code --------------------------------------------------------------------

  const shelf = $derived(files); // where `extends` looks
  const codeFiles = $derived(code?.files ?? (ide && img ? [{ file: UNTITLED, text: codeFor($state.snapshot(adj), applied?.id.split('/').at(-1)), values: {}, known: [] }] : []));
  const spare = $derived(MAX_MASKS - (masks.length - ofFiles(masks).length)); // for masks of files, with process 1
  const ran = $derived(ide && img ? runCode(codeFiles, facts, shelf, spare) : null);
  const stale = $derived(!!code && (!sameLook(adj, code.look) || !sameMasks(masks, code.masks, facts)));

  function setIde(on) {
    if (task || on === ide) return;
    const first = on && img && !tour && hasStorage() && wantsIdeTour(localStorage);
    if (on) { setTab('edit'); grid = false; } else commit();
    ide = on;
    if (first) startTour(true);
    try { localStorage.setItem('pandora.mode', on ? 'ide' : 'manual'); } catch { /* storage blocked */ }
  }

  let typing = 0, joins = false;
  /** Other files, text or values. The photo follows at once; undo gets a step after a pause. */
  function setCode(files, how) {
    if (how === 'step') commit();
    if (how !== 'join') joins = false; else if (!typing) joins = past.length > 0;
    const r = runCode(files, facts, shelf, spare), next = { files, look: code?.look ?? $state.snapshot(adj), masks: code?.masks ?? [], geometry: code?.geometry ?? {} };
    if (r.look) {
      geo = followFlat($state.snapshot(geo), next.geometry, r.geometry);
      if (!sameLook(adj, r.look)) applied = null;
      Object.assign(next, { look: r.look, masks: r.masks, geometry: r.geometry });
      adj = files.length ? structuredClone(r.look) : mine(structuredClone(r.look)); // the files say how it is drawn
      masks = joinMasks(masks, r.masks);
    } else {
      // A file that is gone takes its mask along, also while another one has mistakes.
      const here = (m) => !m.file || files.some((f) => f.file === m.file);
      masks = masks.filter(here);
      next.masks = next.masks.filter(here);
    }
    code = files.length ? next : null;
    unsaved = true;
    clearTimeout(typing);
    typing = setTimeout(commit, 600);
  }
  /** Changes one of the photo's files. */
  const editCode = (file, patch, how) => setCode(codeFiles.map((f) => (f.file === file ? { ...f, ...patch } : f)), how);
  const setValue = (file, k, v) => editCode(file, { values: { ...codeFiles.find((f) => f.file === file)?.values, [k]: v } });
  /** by: places to move a preset, a later one wins. null takes the file off the photo. */
  function moveCode(file, by) {
    commit();
    const all = [isLook, isGeometry, isMask].flatMap((is) => codeFiles.filter(is)), at = all.findIndex((f) => f.file === file), [it] = all.splice(at, 1);
    if (by !== null) all.splice(Math.max(0, at + by), 0, it);
    setCode(all);
    commit();
  }
  /** Pandora files from outside, maybe with photos: those open first. False when only the photos are left to open. */
  async function addCode(scripts, photos) {
    const front = pipe, given = []; // front: the pipeline on screen, before anything opens
    if (scripts.length > MAX_GIVEN) { error = `Open at most ${MAX_GIVEN} Pandora files at a time.`; return true; }
    let manifest = null;
    for (const f of scripts) {
      const text = f.size <= (manifest ? MAX_TEXT * 4 : MAX_MANIFEST) ? await f.text() : '';
      if (text && isManifest(text)) manifest ??= f; else given.push({ name: f.name, text, from: f });
    }
    const main = given.find(isPipeline), fills = front && !main && !manifest && !photos.length ? fillFiles(given, needsOf(front.text, front.file, files).missing) : {};
    if (photos.length) {
      if (!manifest && !main) return false;
      await add(photos);
      if (error) return true;
    }
    if (manifest) await openCode(manifest);
    else if (main) await openPipeline([main, ...given.filter((f) => f !== main)]);
    else if (Object.keys(fills).length) await fillPipeline(front.file, fills);
    else for (const f of scripts) { error = ''; await openCode(f); if (error) break; }
    return true;
  }
  /** Puts files with Your files. They are new: the caller looked. */
  function keepFiles(set) {
    const next = { ...loadFiles(localStorage), ...set }, why = storeFiles(localStorage, next);
    if (why) { error = why; return false; }
    files = next;
    return true;
  }
  /** Shows one of your files in IDE mode, or as soon as there is a photo. */
  async function showFile(path) {
    setIde(true);
    grid = false;
    if (img) { await tick(); workbench?.open(path); return; }
    work = { ...work, open: [...new Set([...work.open, path])], active: path };
    storeWork(localStorage, work);
  }
  const some = (l) => (l.length > 4 ? `${l.slice(0, 3).join(', ')} and ${l.length - 3} more` : l.join(', '));
  /** A pipeline from outside, first in `given`, with the files that came along, see placeFiles(). */
  async function openPipeline(given, said = '', inFolder = false) {
    const big = given.find((f) => !f.text || f.text.length > MAX_TEXT);
    if (big) { error = `${big.name} is ${big.text || big.from?.size ? 'too large for a Pandora file' : 'empty'}.`; return; }
    const stored = loadFiles(localStorage), drafts = { ...loadWork(localStorage).drafts, ...work.drafts }; // another browser tab may have added some
    const at = placeFiles(given, stored, (p) => Object.hasOwn(drafts, p) || codeFiles.some((f) => f.file === p), inFolder);
    if (!at) { error = `There is no place for ${given[0].name}. Give it a shorter name.`; return; }
    const added = Object.keys(at.add);
    if (added.length && !keepFiles(at.add)) return;
    await showFile(at.main);
    const { missing } = needsOf(given[0].text, at.main, files);
    error = '';
    notice = [said, added.length ? `Added ${added.length > 1 ? `${at.main} and ${added.length - 1} more` : at.main} to your files.` : `${at.main} is already in your files.`,
      missing.length && `It needs ${missing.length === 1 ? 'a file' : `${missing.length} files`} you do not have here: ${some(missing)}.`, !img && 'Open a photo to see it. Any photo will do.'].filter(Boolean).join(' ');
  }
  async function fillPipeline(path, set) {
    if (Object.values(set).some((t) => !t || t.length > MAX_TEXT)) { error = 'A Pandora file is text of at most 64 KB.'; return; }
    const stored = loadFiles(localStorage), fresh = Object.fromEntries(Object.entries(set).filter(([p]) => !Object.hasOwn(stored, p)));
    if (!keepFiles(fresh)) return;
    await showFile(path);
    error = '';
    notice = `Added ${some(Object.keys(fresh)) || 'nothing new'} to your files.`;
  }
  /** Files chosen for a place that the pipeline in front looks in. */
  async function fillFrom(list, to) {
    const { file, text } = pipe, given = [];
    for (const f of [...list].slice(0, MAX_GIVEN)) given.push({ name: f.name, text: f.size <= MAX_TEXT * 4 ? await f.text() : '' });
    if (given.some((f) => isPipeline(f) || isManifest(f.text))) { error = 'A job uses presets, masks and geometries, not another pipeline or a manifest.'; return; }
    const set = fillFiles(given, needsOf(text, file, files).missing, to);
    if (Object.keys(set).length) await fillPipeline(file, set); else error = 'None of these has the name of a file that the pipeline needs. Choose them one by one.';
  }
  /** A Pandora file from outside goes on the open photo. */
  async function openCode(from) {
    const long = from.size > MAX_TEXT * 4;
    if (from.size <= MAX_MANIFEST) { const text = await from.text(); if (isManifest(text)) return useManifest(from.name, text); }
    if (long) { error = `${from.name} is too large for a Pandora file.`; return; }
    const path = cleanPath(from.name) ?? UNTITLED, text = await from.text();
    if (isPipeline({ text })) await openPipeline([{ name: from.name, text }]); else useCode(path, text);
  }
  /** A manifest goes on the photo it was made for: the open one, or one of the library with its name. */
  async function useManifest(name, text, inPhoto = false) {
    error = notice = '';
    let m;
    try { m = openManifest(text, name); } catch (e) { error = e.message; return; }
    if (busy) return;
    const same = async (file) => !!file && await sha256(await file.arrayBuffer()) === m.photo.sha256;
    let id = null;
    busy = true;
    notice = `Looking for ${m.photo.file}…`;
    const named = photos.filter((p) => p.name === m.photo.file && p.id !== current);
    try {
      if (session && await same(session.file)) id = current;
      else for (const p of named) if (await same(p.file ?? (await readPhoto(p.id).catch(() => null))?.file)) { id = p.id; break; }
    } finally { busy = false; notice = ''; }
    if (!id) {
      const other = named.length || findPhoto(current)?.name === m.photo.file;
      error = other ? `This manifest is for another version of ${m.photo.file}. It needs the same file, not one that was saved again.` : `This manifest is for ${m.photo.file}. Open that photo first.`;
      return;
    }
    if (id !== current) { await show(id); if (current !== id) return; }
    // Only the manifest says how a RAW photo starts. A pipeline has no place for that, so it is never another picture in silence.
    if (m.pipeline && img.bitmap.data && m.develop !== 2) { error = `${name} is from when RAW photos started with another brightness. A pipeline always starts them the new way, so its picture would not be the same. A terminal can make it again: ${reproduce(name, m.photo.file)}`; return; }
    if (m.pipeline) { await openPipeline(m.pipeline, `${m.photo.file} is open, with the pipeline ${inPhoto ? 'stored in' : 'from'} ${name}.`, true); return; }
    commit();
    setIde(false);
    setTab('edit');
    grid = false;
    const { w, h } = img.original, how = m.settings(w, h);
    let next;
    try { next = m.edits(w, h); } catch (e) { error = e.message; return; }
    applied = code = maskId = spotId = zoom = null;
    ({ adj, develop, geo, masks, spots } = next);
    ({ scale, colours } = how);
    format = how.format === 'tiff' && !deep ? 'png' : how.format;
    quality = how.quality ?? quality;
    setMetaMode(img.meta ? how.metaMode : 'strip');
    commit();
    notice = inPhoto ? `The edits from ${name} are on ${m.photo.file} now. Undo takes them back.` : `${name} is on the photo now. Undo takes it back.`;
  }
  async function saveManifest() {
    if (!img || busy) return;
    if (mode === 'crop') keepCrop();
    commit();
    busy = true;
    error = notice = '';
    try {
      const { file } = session, { w, h } = img.original, stem = outputName(outName) || `${img.name}-pandora`;
      const photo = { name: file.name || 'photo', bytes: await file.arrayBuffer(), format: img.format, w, h, wide: (img.bitmap.space ?? 'srgb') !== 'srgb', facts };
      const { text, left } = await manifestOf({ adj: $state.snapshot(adj), develop, geo: $state.snapshot(geo), masks, spots, code }, photo, settings(), stem);
      download(new Blob([text], { type: 'application/yaml' }), `${stem}.yaml`);
      notice = `Saved ${stem}.yaml.${left.map((l) => ` ${l}`).join('')}`;
    } catch (e) { error = e?.message || 'The manifest could not be written.'; } finally { busy = false; }
  }
  function useCode(path, text, known = []) {
    if (text.length > MAX_TEXT) { error = `${path} is too large for a Pandora file.`; return false; }
    if (!img) { notice = 'Open a photo first, then its code.'; return false; }
    commit();
    setIde(true);
    // Sliders moved by hand stay below the file; an untouched photo has nothing to keep.
    const before = code || !sameLook(adj, NEUTRAL_LOOK) ? codeFiles : [];
    const files = applyFile(before, { file: path, text: text.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, ''), values: {}, known }, shelf);
    if (!files) { error = 'This photo has as many files as it can take. Take one off first.'; return false; }
    if (files.filter(isMask).length > spare + mostMasks(adj.process) - MAX_MASKS) { error = `A photo can have ${mostMasks(adj.process)} masks. Take one off first.`; return false; }
    setCode(files);
    commit();
    return true;
  }
  /** One of the photo's files was saved: not an edit, so no undo step. */
  function setKnown(file, known) {
    commit();
    code = { ...code, files: code.files.map((f) => (f.file === file ? { ...f, known } : f)) };
    committed = snapshot();
    changed();
  }
  /** A file that the photo's files extend was saved. */
  function filesChanged() {
    if (!code || stale) return;
    setCode(code.files);
    commit();
  }

  /** The line between code and photo. */
  function drag(e) {
    const el = e.currentTarget, main = el.parentElement.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (m) => setPreviewW((main.right - m.clientX) / main.width * 100);
    el.onpointerup = el.onpointercancel = () => (el.onpointermove = null);
  }
  const setPreviewW = (v) => (previewW = Math.min(65, Math.max(22, Math.round(v * 10) / 10)));
  function dragKey(e) {
    const by = { ArrowLeft: 2, ArrowRight: -2 }[e.key];
    if (by) { e.preventDefault(); e.stopPropagation(); setPreviewW(previewW + by); }
  }
  function setVim(on) {
    vim = on;
    try { localStorage.setItem('pandora.vim', on ? 'on' : ''); } catch { /* storage blocked */ }
  }
  const MAX_GIVEN = 100; // as many as Your files can hold
  const isCode = (f) => /\.ya?ml$/i.test(f.name);

  function applyPreset(p) {
    code = replaceLook(code, mine(p ? p.look : NEUTRAL_LOOK), p?.id.split('/').at(-1)); // a preset replaces the whole look
    applied = p && { id: p.id, look: p.look, amount: 100 };
    adj = mine(p ? scaleLook(p.look, 1) : NEUTRAL_LOOK);
    commit();
  }
  function setAmount(amount) {
    if (!applied) return;
    applied = { ...applied, amount };
    adj = mine(scaleLook(applied.look, amount / 100));
  }

  function setStoring(on) {
    storing = on;
    try { localStorage.setItem('pandora.manifest', on ? 'on' : ''); } catch { /* storage blocked */ }
  }
  const useStored = () => useManifest(session.file.name, img.manifest, true);
  function setMetaMode(m) {
    metaMode = m;
    try { localStorage.setItem('pandora.metadata', m); } catch { /* storage blocked */ }
  }

  function transform(fn) {
    const g = $state.snapshot(geo);
    geo = fn(mode === 'crop' ? { ...g, ...draft, crop: { ...cropBase } } : g);
    // A turned 4:5 box is a 5:4 box.
    if (geo.rot !== g.rot && aspect !== 1) aspect = null;
    startDraft();
    commit();
  }

  function copyLook() {
    copied = $state.snapshot(adj);
    storeCopied(localStorage, copied);
    notice = 'Settings copied. Go to another photo and paste them there.';
  }
  function pasteLook() {
    applied = null;
    code = replaceLook(code, mine(copied));
    adj = mine(copied);
    commit();
  }

  function resetAll() {
    applied = code = null;
    adj = mine(NEUTRAL_LOOK);
    develop = 2; // nothing is left to keep the look of
    geo = freshGeo();
    masks = [];
    spots = [];
    commit();
  }

  function setTab(t) {
    if (task) return;
    grid = false;
    setIde(false);
    if (t === tab) return;
    picking = false;
    hovered = null;
    if (tab === 'crop') keepCrop(); // leaving keeps the crop; Cancel does not
    if (t === 'crop') { startDraft(); aspect = null; }
    tab = t;
  }
  function startDraft() {
    const { angle, tilt, fill, crop } = $state.snapshot(geo);
    draft = { angle, tilt, fill };
    cropBase = crop;
    fitDraft();
  }
  const covered = $derived(img ? coverage({ ...$state.snapshot(geo), ...draft }, img.bitmap.width, img.bitmap.height) : () => true);
  const fitDraft = () => (cropDraft = fitCrop(cropBase, covered));
  function setDraft(patch) {
    draft = { ...draft, ...patch };
    fitDraft();
  }
  function keepCrop() {
    const was = JSON.stringify(finished.crop);
    geo = { ...$state.snapshot(geo), ...draft, crop: { ...cropBase } }; // as it was set, not as it was fitted
    if (JSON.stringify(readyGeo($state.snapshot(geo), img.bitmap.width, img.bitmap.height).crop) !== was) zoom = null;
    commit();
  }
  const applyCrop = () => setTab('edit');
  function cancelCrop() {
    startDraft();
    setTab('edit');
  }

  const isOpen = (g) => (narrow ? section === g.group : !folded[g.group]);
  const changedIn = (g) => (g.items ? g.items.some(([k]) => adj[k] !== 0) || (g.group === 'Colour' && !!adj.kelvin) : g.lens ? g.lens.some(([k]) => geo.lens[k] !== 0) : !!adj.curves);
  function resetSection(g) {
    if (g.group === 'Colour') delete adj.kelvin;
    if (g.items) for (const [k] of g.items) adj[k] = 0;
    else if (g.lens) geo.lens = freshGeo().lens;
    else adj.curves = null;
    commit();
  }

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
    fitDraft();
  }

  const exportSize = $derived(size), exportScale = $derived(img ? scaleWith({ geo, code }, scale, img.bitmap.width, img.bitmap.height) : scale), limited = $derived(exportScale < scale);
  const exportAs = $derived(exportSize && fileSize(exportSize, exportScale, adj));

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
    $state.snapshot(adj); $state.snapshot(geo); masks; spots; format; quality; scale; img; metaMode; colours; storing; outName;
    pendingShare = null;
  });

  async function shareFile(file) {
    try {
      await navigator.share({ files: [file] });
      unsaved = false;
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
      const edits = { adj: $state.snapshot(adj), develop, geo: $state.snapshot(geo), masks, spots, code }, how = settings(), stem = outputName(outName) || `${img.name}-pandora`;
      const own = how.store ? await manifestFor(session.file, session.file.name, img, facts, edits, how, stem) : null;
      const { blob, ext, kept: held, smaller } = await exportPhoto(img, edits, { ...how, manifest: own?.text });
      const kept = ({ none: ' This photo had no metadata to keep.', location: ' It includes the location.' }[held] ?? '') + (own ? ` Its manifest is in it.${own.left.map((l) => ` ${l}`).join('')}` : '');
      const filename = `${stem}.${ext}`;
      if (share) return new File([blob], filename, { type: blob.type });
      download(blob, filename);
      await saveNow(); // an edit from just before may still wait for it
      unsaved = false;
      notice = `Saved ${filename}.${kept}${smaller ? ' It is smaller than the original, to fit this device.' : ''}`;
    } catch (e) {
      error = e?.message || 'Export failed.';
    } finally {
      busy = false;
    }
  }

  function onKey(e) {
    if (help || palette || options) return;
    if (task) { if (e.key === 'Escape') cancelTask(); if (!e.target.closest?.('button')) e.preventDefault(); return; }
    const mod = e.metaKey || e.ctrlKey;
    if (e.target instanceof HTMLTextAreaElement && !(mod && e.key.toLowerCase() === 'o')) return;
    // Text fields keep their own undo and typing keys.
    if (e.target instanceof HTMLInputElement && e.target.type === 'text' && !(mod && ['s', 'o'].includes(e.key.toLowerCase()))) return;
    if (e.target instanceof HTMLSelectElement && !mod) return; // typing picks an option there
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (grid) { if (!e.shiftKey) undoBatch(); } else e.shiftKey ? forward() : back(); }
    else if (mod && grid && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!grid) forward(); }
    else if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); palette = true; }
    else if (mod && e.key.toLowerCase() === 'o') { e.preventDefault(); fileInput?.click(); }
    else if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (tab === 'export') save(); else if (img) setTab('export');
    }
    else if (!mod && e.key === '\\' && img) comparing = true;
    else if (e.key === '?') help = true;
    else if (mod || e.altKey) return;
    else if (e.key.toLowerCase() === 'g' && photos.length) { if (mode === 'crop') setTab('edit'); grid = !grid || !img; }
    else if (markKey(e)) return;
    else if (grid) { if (e.key === 'Escape' && chosen.length) selectNone(); else if (e.key === 'Escape' && img) grid = false; else if (img && 'lehmc'.includes(e.key.toLowerCase())) setTab({ l: 'presets', e: 'edit', h: 'heal', m: 'masks', c: 'crop' }[e.key.toLowerCase()]); }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && mode !== 'crop' && !e.defaultPrevented && !e.target.closest?.('input, [role=slider], [role=application]')) step(e.key === 'ArrowRight' ? 1 : -1);
    else if (img && { l: 1, e: 1, h: 1, m: 1, c: 1 }[e.key.toLowerCase()]) setTab({ l: 'presets', e: 'edit', h: 'heal', m: 'masks', c: 'crop' }[e.key.toLowerCase()]);
    else if (img && e.key.toLowerCase() === 'i') setIde(!ide);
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

  const plural = (n) => `${n} ${n === 1 ? 'photo' : 'photos'}`;

  // Its small picture stands in while a photo opens, until the first full drawing.
  let arriving = $state.raw(null);
  $effect(() => {
    if (opening) { arriving = findPhoto(wanted); return; }
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!opening) arriving = null; }));
  });

  // ---- menus -------------------------------------------------------------------

  const MOD = /Mac|iP/.test(navigator.platform) ? 'Cmd' : 'Ctrl';
  let palette = $state(false);
  let workbench = $state(); // IDE mode, while it is on screen
  const editing = $derived(!!img && !grid && !busy);
  const inIde = $derived(ide && !!img && !grid);
  // With a file in front, undo is about that file.
  const inFile = $derived(inIde && !!bar?.file), pipe = $derived(inIde ? bar?.pipe ?? null : null);
  $effect(() => { if (pipe && !widened) { widened = true; previewW = Math.max(previewW, 54); } }); // boxes need room
  let widened = false;
  const back = () => (inFile ? workbench.act('undo') : grid ? undoBatch() : undo()), forward = () => (inFile ? workbench.act('redo') : redo());
  const canBack = $derived(inFile ? bar.past : grid ? !!undone && !busy : past.length > 0 && mode !== 'crop'), canForward = $derived(inFile ? bar.future : !grid && future.length > 0 && mode !== 'crop');
  const menus = $derived.by(() => {
    const no = !editing || mode === 'crop', act = (label, name, note, off = false) => ({ label, note, off, run: () => workbench?.act(name) });
    return [
      ['File', [
        { label: 'Open photos…', note: `${MOD}+O`, run: () => fileInput.click(), off: busy },
        { label: 'All photos', note: 'G', run: () => { if (mode === 'crop') setTab('edit'); grid = true; }, off: !photos.length || grid || busy },
        ...(inIde ? [null, act('New file', 'new'), act('Import a file…', 'import'), act('Add starter files', 'starter'), act('Save', 'save', `${MOD}+S`), act('Save as…', 'saveAs', `Shift+${MOD}+S`), act('Download this file', 'download')] : []),
        null, { label: 'Export the photo…', note: inIde ? '' : `${MOD}+S`, run: () => setTab('export'), off: !editing },
        { label: 'Save the manifest', run: saveManifest, off: !editing },
        ...(editing && img?.manifest ? [{ label: 'Use the manifest in this photo', run: useStored, off: busy }] : []),
      ]],
      ['Edit', [
        { label: 'Undo', note: `${MOD}+Z`, run: back, off: !canBack },
        { label: 'Redo', note: `Shift+${MOD}+Z`, run: forward, off: !canForward },
        null, { label: 'Copy settings', run: copyLook, off: no || sameLook(adj, NEUTRAL_LOOK) }, { label: 'Paste settings', run: pasteLook, off: no || !copied }, { label: 'Reset all', run: resetAll, off: no },
      ]],
      ['View', [
        { label: 'Manual', note: 'I', on: !ide, run: () => setIde(false), off: !editing }, { label: 'IDE', note: 'I', on: ide, run: () => setIde(true), off: !editing },
        ...(inIde ? [null, act('Side bar', 'side', `${MOD}+B`), ...(narrow ? [] : [{ label: 'Vim keys', on: vim, run: () => setVim(!vim) }])] : []),
        null, { label: 'Before and after', note: 'Y', on: split, run: () => (split = !split), off: no }, { label: 'Show clipping', note: 'J', on: clip, run: () => (clip = !clip), off: no },
        null, { label: 'Zoom in', note: '+', run: () => zoomBy(1.5), off: no }, { label: 'Zoom out', note: '-', run: () => zoomBy(1 / 1.5), off: no || !zoom }, { label: zoom ? 'Fit on screen' : 'Zoom to 100%', note: 'Z', run: () => toggleZoom(), off: no },
      ]],
      ['Go', [
        { label: 'Go to a file or command…', note: `${MOD}+P`, run: () => (palette = true) },
        ...(inIde ? [act('Search in files', 'find', `Shift+${MOD}+F`)] : []),
        null, { label: 'Previous photo', note: 'Left', run: () => step(-1), off: no || photos.length < 2 }, { label: 'Next photo', note: 'Right', run: () => step(1), off: no || photos.length < 2 },
        ...(inIde ? [] : [null, ...TABS.map(([k, label]) => ({ label, run: () => setTab(k), off: !editing }))]),
      ]],
      ['Help', [
        { label: 'Settings…', run: () => (options = true) }, { label: 'Shortcuts', note: '?', run: () => (help = true) }, { label: 'Show the tour', run: () => startTour(false), off: busy || !!task || !!glError }, null,
        { label: 'How to use Pandora', href: 'https://docs.pandora.spelvia.com/' }, { label: 'Pandora file reference', href: 'https://docs.pandora.spelvia.com/ide/reference' }, { label: 'Open-source licences', href: '/licenses.txt' },
      ]],
    ];
  });
  // Everything the menus can do now, for the palette.
  const commands = $derived(menus.flatMap(([, list]) => list).filter((o) => o?.run && !o.off && !/^Go to a file/.test(o.label)).map(({ label, note = '', run, on }) => ({ label: `> ${label.replace('…', '')}`, note: note || (on === undefined ? '' : on ? 'on' : 'off'), run })));

  // ---- settings and tours ------------------------------------------------------

  function hasStorage() { try { return !!localStorage; } catch { return false; } }
  function setUi(patch) {
    ui = { ...ui, ...patch };
    showUi(ui);
    if (hasStorage()) storeUi(localStorage, ui);
  }
  /** As at first. Not the photos, presets and files, nor whether photos are kept. */
  function resetSettings() {
    setUi(FIRST);
    setVim(false);
    setMetaMode('strip');
    setStoring(false);
    setSort('added');
    folded = { ...FOLDED };
    previewW = 38;
    format = 'jpeg';
    quality = 90;
    scale = 1;
    split = clip = false;
  }

  let start = $state(0), compared = $state(false); // what the steps wait for
  const trying = $derived({ slide: adj.shadows !== start, compare: compared }[tour?.steps[tour.at].id] ?? false);
  function startTour(code) {
    if (task || glError || (code && !img)) return;
    if (!code && hasStorage()) tourStarted(localStorage);
    tour = { ide: code, at: 0, steps: code ? IDE_STEPS : img ? STEPS.slice(1) : STEPS };
    prepare();
  }
  function endTour() {
    if (hasStorage()) tourEnded(localStorage, tour.ide);
    if (compared) split = false;
    compared = false;
    tour = null;
  }
  /** Bring what the step is about on screen. */
  function prepare() {
    if (compared) split = false;
    compared = false;
    if (!img) return;
    if (tour.ide) { grid = false; setIde(true); return; }
    setTab('edit');
    section = 'Light';
    folded.Light = false;
    start = adj.shadows;
  }
  function nextStep() {
    if (tour.at === tour.steps.length - 1) return endTour();
    tour = { ...tour, at: tour.at + 1 };
    prepare();
  }
  // Trying a thing is what moves the tour on, a moment later so the result can be seen.
  $effect(() => {
    const id = tour?.steps[tour.at].id;
    // Counted from when it is on screen: a slow computer may need longer than that to draw it.
    const soon = (ms) => {
      let t = 0, frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => { t = setTimeout(nextStep, ms); }); });
      return () => { cancelAnimationFrame(frame); clearTimeout(t); };
    };
    if (!id) return;
    if (id === 'open') { if (img && !busy) untrack(nextStep); return; }
    if (!img) { untrack(endTour); return; }
    if (id === 'slide' && adj.shadows !== start) return soon(1500);
    if (id === 'compare') {
      if (split || comparing) compared = true;
      if (compared && !comparing) return soon(2200);
    }
    if (id === 'export' && tab === 'export') untrack(endTour);
  });
  async function openSample() {
    try { await add([await samplePhoto()]); } catch { error = 'The sample photo could not be opened. Choose one of your own.'; }
  }

  const cancelTask = () => { if (task) task = { ...task, stopping: true }; };

  /** Another browser tab stored something. The open tabs are each window's own. */
  function onStorage(e) {
    if (LOOK_KEYS.includes(e.key)) { ui = loadUi(localStorage); showUi(ui); }
    else if (e.key === 'pandora.copied') copied = loadCopied(localStorage);
    else if (e.key === 'pandora.files') files = loadFiles(localStorage);
    else if (e.key === TABS_KEY && !work.unkept) work = { ...work, drafts: loadWork(localStorage).drafts };
  }

  function onKeyUp(e) { if (e.key === '\\') comparing = false; }
</script>

<svelte:window
  onkeydown={onKey}
  onkeyup={onKeyUp}
  onpaste={onPaste}
  onstorage={onStorage}
  onbeforeunload={beforeUnload}
  ondragover={(e) => { e.preventDefault(); dragging = true; }}
  ondragleave={(e) => { if (!e.relatedTarget) dragging = false; }}
  ondrop={onDrop}
  onblur={() => (comparing = false)}
/>

<svelte:document onvisibilitychange={onHide} />

{#snippet outputs()}
  <div class="chips">
    {#each Object.entries(FORMATS).filter(([, f]) => deep || !f.deep) as [key, f] (key)}
      <button class={['chip', { on: format === key }]} onclick={() => (format = key)}>{f.label}</button>
    {/each}
  </div>
  {#if FORMATS[format].lossy}
    <Slider id="quality" label="Quality" min={40} max={100} zero={90} bind:value={quality} />
  {/if}
  {#if FORMATS[format].deep}
    <p class="fine">{grid ? '16 bits per colour from RAW photos, for printing or more editing. Other photos hold only 8, so for them it adds size, not detail.'
      : img?.format === 'raw' ? '16 bits per colour, for printing or more editing.' : 'This photo holds 8 bits per colour, so TIFF adds size, not detail.'}{exportSize && !grid ? ` The file will be about ${bytes(exportAs.w * exportAs.h * 6)}.` : ''}</p>
  {/if}
  <div class="chips">
    {#each SCALES as s (s)}
      <button class={['chip', { on: scale === s }]} onclick={() => (scale = s)}>{s * 100}%</button>
    {/each}
  </div>
  {#if exportSize && !grid}
    <p class="fine mono">{exportAs.w} × {exportAs.h} px{limited ? ', as a file on this photo says' : ''}</p>
    {#if img.downscaled}<p class="fine">The original is larger ({img.original.w} × {img.original.h}). It was scaled down to fit this device.</p>{/if}
  {/if}
  {#if grid || (adj.process === 2 && (img?.bitmap.space ?? 'srgb') !== 'srgb')}
    <div class="field">
      <span>Colours</span>
      <div class="chips">
        <button class={['chip', { on: colours === 'photo' }]} aria-pressed={colours === 'photo'} onclick={() => (colours = 'photo')}>{grid ? 'As in the photo' : 'P3'}</button>
        <button class={['chip', { on: colours === 'srgb' }]} aria-pressed={colours === 'srgb'} onclick={() => (colours = 'srgb')}>sRGB</button>
      </div>
      <p class="fine">{colours === 'srgb' ? 'For old programs and some print shops. Colours that sRGB does not have are brought in gently.' : 'Keeps the richer colours that phones and RAW photos have.'}</p>
    </div>
  {/if}
  <div class="field">
    <span>Metadata</span>
    <div class="chips">
      {#each META as [k, label] (k)}
        <button class={['chip', { on: metaMode === k }]} aria-pressed={metaMode === k} disabled={!grid && !img?.meta && k !== 'strip'} onclick={() => setMetaMode(k)}>{label}</button>
      {/each}
    </div>
    <p class="fine">{grid ? META_MANY[metaMode] : metaNote}</p>
  </div>
  <div class="field">
    <label class="check"><input type="checkbox" checked={storing} onchange={(e) => setStoring(e.currentTarget.checked)} /><span>{STORE}</span></label>
    <p class="fine">Everyone who gets the file can then read your edits and the name of the original photo. To make the picture again, you still need that original.</p>
  </div>
{/snippet}

{#snippet device(tools = true)}
  <div class="block">
    <p class="kicker">This device</p>
    <label class="check keeps">
      <input type="checkbox" checked={autosave} onchange={(e) => toggleAutosave(e.currentTarget)} />
      <span>Keep my photos and their edits</span>
    </label>
    <p class="fine">{autosave
      ? 'Copies of the originals stay in this browser, so you can close the page and carry on later. Anyone using this browser can see them. This is not a backup: the browser may clear them, so keep your own files.'
      : 'Nothing is kept. Photos and edits are gone when the page closes.'}</p>
    {#if autosave}
      <p class="fine mono">{plural(photos.filter((p) => p.kept).length)} kept, {bytes(photos.reduce((s, p) => s + (p.kept ? p.size : 0), 0))}.{room === null ? '' : ` Room for about ${bytes(room)} more.`}</p>
      {#if photos.some((p) => !p.kept) && full}<p class="fine">{plural(photos.filter((p) => !p.kept).length)} could not be kept and will be gone when the page closes.</p>{/if}
    {/if}
    {#if tools}<div class="row">
      {#if img && !grid}<button class="pill ghost" onclick={() => remove(current)} disabled={busy}>Remove this photo</button>{/if}
      {#if rejected.length}<button class="pill ghost" onclick={removeRejected} disabled={busy}>Remove {rejected.length} rejected</button>{/if}
      {#if photos.length > 1}<button class="pill ghost" onclick={removeAll} disabled={busy}>Remove all {photos.length}</button>{/if}
    </div>{/if}
  </div>
{/snippet}

<input bind:this={fileInput} class="visually-hidden" type="file" multiple accept={ACCEPT} onchange={onPick} tabindex="-1" aria-hidden="true" />

<div class={['app', { open: img || grid, all: grid, ide: ide && img && !grid }]}>
  <div class="top">
  <header>
    <div class="brand">
      <span class="wordmark">Pandora</span>
      {#if !narrow}<Menus {menus} onpicked={() => workbench?.refocus()} />{/if}
    </div>
    <button class="command wide-only" onclick={() => (palette = true)} title={`Go to a file or command (${MOD}+P)`} aria-label="Go to a file or command">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6" /><path d="m14.5 14.5 6 6" /></svg>
      <span>{img && !grid ? `${img.name}.${img.ext ?? img.format}` : 'Pandora'}</span><small>{MOD}+P</small>
    </button>
    <nav aria-label="File">
      <button class="pill" onclick={() => fileInput.click()} disabled={busy} title={`Open photos (${MOD}+O)`}>Open</button>
      <button class="pill ghost icon" onclick={back} disabled={!canBack} aria-label="Undo" title="Undo (Cmd/Ctrl+Z)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5 3.5 9.5 8 14M4 9.5h10a5.5 5.5 0 0 1 0 11H9" /></svg></button>
      <button class="pill ghost icon" onclick={forward} disabled={!canForward} aria-label="Redo" title="Redo (Shift+Cmd/Ctrl+Z)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 5 4.5 4.5L16 14M20 9.5H10a5.5 5.5 0 0 0 0 11h5" /></svg></button>
      <button class="pill ghost icon" onclick={() => (options = true)} disabled={!!task} aria-label="Pandora settings" title="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h9M19 6h1M4 12h1M11 12h9M4 18h7M17 18h3" /><path d="M13 3.5h4v5h-4zM6 9.5h4v5H6zM12 15.5h4v5h-4z" /></svg></button>
      <div class="modes wide-only" role="group" aria-label="Mode">
        <button class={{ on: !ide }} aria-pressed={!ide} disabled={!img || grid} onclick={() => setIde(false)} title="Edit with sliders (I)">Manual</button>
        <button class={{ on: ide }} aria-pressed={ide} disabled={!img || grid} onclick={() => setIde(true)} title="Edit as code (I)">IDE</button>
      </div>
      <button class="pill solid wide-only" onclick={() => setTab('export')} disabled={!img || busy} title="Export settings">Export</button>
    </nav>
  </header>
  {#if moved}<div class="moved" role="note">
    <p>Pandora is now called Diego Studio, at <a href="https://diego.spelvia.com/" target="_blank" rel="noopener noreferrer">diego.spelvia.com</a>. Photos kept here stay here, so save the ones you want.</p>
    <button type="button" onclick={closeMoved} aria-label="Close this notice" title="Close">&times;</button>
  </div>{/if}
  </div>

  <main style:--preview={`${previewW}%`}>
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
          <button class="pill solid big" onclick={() => fileInput.click()} disabled={busy}>{busy ? 'Opening…' : 'Choose photos'}</button>
          {#if lastPhoto}
            <div class="last">
              <p class="fine">{lastPhoto.name} did not finish opening. It may be too large for this device.</p>
              <button class="pill" onclick={() => show(lastPhoto.id)} disabled={busy}>Try again</button>
              <button class="pill ghost" onclick={() => remove(lastPhoto.id)} disabled={busy}>Remove it</button>
            </div>
          {/if}
          <p class="fine">JPEG, PNG, WebP, AVIF, GIF, BMP, HEIC (Safari) and camera RAW. Location and camera details are removed on export unless you choose to keep them.</p>
        </div>
      {:else}
        <div class="frame" style:left={`${vis?.x ?? 0}px`} style:top={`${vis?.y ?? 0}px`} style:width={`${vis?.w ?? 0}px`} style:height={`${vis?.h ?? 0}px`}>
          <canvas bind:this={canvas} {@attach keepContext} aria-label="Edited image"></canvas>
          {#if mode === 'crop'}
            <Crop bind:rect={cropDraft} {ratio} limit={(from, to) => limitCrop(from, to, covered)} onchange={() => (cropBase = { ...cropDraft })} />
          {/if}
          {#if comparing}<span class="badge">Original</span>
          {:else if split && mode !== 'crop'}<Split bind:at={splitAt} />{/if}
        </div>
        {#if tab === 'heal' && space && !comparing}
          <Spots {spots} selected={spotId} {space} onselect={(id) => { spotId = id; spotSize = sizeOf(spots.find((s) => s.id === id).r); tried = []; }}
            onmove={(...a) => { spotLive = true; moveSpot(...a); }} oncommit={() => { spotLive = false; commit(); }} />
          {#if pointer && !spot}<div class="cursor" style:left={`${pointer.x}px`} style:top={`${pointer.y}px`} style:width={`${radiusOf(spotSize) * 2 / space.unitAt(...space.fromStage(pointer.x, pointer.y))}px`}></div>{/if}
        {/if}
        {#if shaped && space && !comparing && !grid}
          {#if shaped.type !== 'brush'}<MaskShape mask={shaped} {space} onchange={(patch) => { shaping = true; patchMask(patch, shaped.id); }} oncommit={() => { shaping = false; commit(); }} />
          {:else if pointer}<div class={['cursor', { erase: brush.erase }]} style:left={`${pointer.x}px`} style:top={`${pointer.y}px`} style:width={`${brushRadius * 2}px`}></div>{/if}
        {/if}
        {#if mode !== 'crop' && !grid}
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
      {#if pipe && !glError && !forPipe}<div class="arriving"></div>
      {:else if pipe && !glError}
        <Canvas text={pipe.text} file={pipe.file} shelf={files} photo={forPipe} {facts} {narrow} bind:busy onchange={(t, how) => workbench?.change(t, how)} onfile={(p) => workbench?.open(p)}
          onsave={(made, name) => download(made.blob, `${img.name}-${name}.${made.ext}`)} onnotice={(m) => { notice = m; error = ''; }} onerror={(m) => { notice = ''; error = m; }} onneed={fillFrom} />
      {/if}
      {#if arriving?.thumb && !grid}<div class="arriving"><img alt="" {@attach picture(arriving.thumb)} /></div>{/if}
      {#if grid}<Library grid photos={listed} total={photos.length} current={wanted} {adding} busy={busy && !opening} {filter} {sort} onfilter={(f) => (filter = f)} onsort={setSort} {selected} onselect={select} onpick={show} onremove={remove} ongrid={() => (grid = false)} canclose={!!img && !task} />{/if}
      {#if dragging && !glError}<div class="drop" aria-hidden="true"><span>Drop to open</span></div>{/if}
    </section>
    {#if ide && img && !grid && !narrow}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="divider" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Width of the photo" aria-valuemin="22" aria-valuemax="65" aria-valuenow={previewW} onpointerdown={drag} onkeydown={dragKey} ondblclick={() => (previewW = 38)}></div>
      {#if !pipe && ran.files.some((f) => f.defs.length)}<div class="under"><Values files={ran.files} onvalue={setValue} oncommit={commit} /></div>{/if}
    {/if}
    {#if !grid && (photos.length > 1 || (photos.length && !img))}
      <Library photos={listed} total={photos.length} current={wanted} marked={findPhoto(wanted)} {adding} busy={busy && !opening} {filter} onfilter={(f) => (filter = f)} onmark={(m) => mark(wanted, m)} onpick={show} ongrid={() => { if (mode === 'crop') setTab('edit'); grid = true; }} />
    {/if}

    <aside class="panel" aria-label="Edit controls">
      {#if img && (narrow || grid || !ide)}
        <div class="tabbar" role="tablist" aria-label="Tools">
          {#each TABS as [k, label] (k)}
            <button role="tab" id={`tab-${k}`} aria-selected={tab === k && !grid && !ide} aria-controls="tool" class={{ on: tab === k && !grid && !ide }} onclick={() => setTab(k)}>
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
          {#if narrow}
            <button role="tab" id="tab-ide" aria-selected={ide && !grid} aria-controls="tool" class={{ on: ide && !grid }} onclick={() => { grid = false; setIde(true); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 6-6 6 6 6M16 6l6 6-6 6" /></svg>
              <span>Code</span>
            </button>
          {/if}
        </div>
      {/if}
      <div class="tool-body" id="tool" role={img && (narrow || !ide) ? 'tabpanel' : undefined} aria-labelledby={img && (narrow || !ide) ? `tab-${ide ? 'ide' : tab}` : undefined}>
      {#if grid}
        {#if chosen.length || task}
          <Batch {chosen} count={listed.length} source={img ? findPhoto(current) : null} bind:what {task} {busy} ready={!!readyFiles} canShare={canShareFiles && chosen.length <= 20} output={outputs}
            onall={selectAll} onclear={selectNone} onmark={(m) => { for (const p of chosen) mark(p.id, m); }} onapply={applyToChosen} onexport={() => exportChosen()} onshare={() => exportChosen(true)}
            onremove={() => removeMany(chosen, chosen.length === 1 ? chosen[0].name : `these ${chosen.length} photos`)} oncancel={cancelTask} />
        {/if}
        {#if !task}{@render device()}{/if}
      {:else if !img}
        <div class="block muted-block">
          <p class="kicker">How it works</p>
          <ol class="howto">
            <li>Open one or many photos. They are decoded by your browser, on this device.</li>
            <li>Adjust light and colour, crop, rotate.</li>
            <li>Export. The new file is made here and saved to your downloads.</li>
          </ol>
          {#if offline}<p class="fine">Ready offline: this page now opens without a connection.</p>{/if}
          <p class="fine"><a href="https://docs.pandora.spelvia.com/" target="_blank" rel="noopener noreferrer">How to use Pandora</a></p>
          <p class="fine"><a href="/licenses.txt">Open-source licences</a> &middot; Pandora {__VERSION__}</p>
        </div>
      {:else if ide}
        <Ide bind:this={workbench} bind:palette applied={codeFiles} locked={busy} {ran} {facts} stale={stale && !shaping} {narrow} bind:files bind:work bind:bar
          {commands} {vim}
          onchange={editCode} onmove={moveCode} onvalue={setValue} oncommit={commit}
          onimport={add} onuse={useCode} onknown={setKnown} onsaved={filesChanged} onfresh={() => { code = freshCode($state.snapshot(adj), masks, facts); commit(); }} onundo={() => { commit(); undo(); }} onredo={redo}
          onnotice={(m) => { notice = m; error = ''; }} onerror={(m) => (error = m)} />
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
          <Slider id="angle" label="Straighten" min={-MAX_ANGLE} max={MAX_ANGLE} step={0.1} bind:value={() => draft.angle, (angle) => setDraft({ angle })} />
          <Slider id="tilt-v" label="Vertical perspective" bind:value={() => draft.tilt.v, (v) => setDraft({ tilt: { ...draft.tilt, v } })} />
          <Slider id="tilt-h" label="Horizontal perspective" bind:value={() => draft.tilt.h, (h) => setDraft({ tilt: { ...draft.tilt, h } })} />
          <label class="check"><input type="checkbox" checked={draft.fill} onchange={(e) => setDraft({ fill: e.currentTarget.checked })} /><span>Crop away empty edges</span></label>
          <div class="chips">
            {#each ASPECTS as [label, a] (label)}
              <button class={['chip', { on: aspect === a }]} onclick={() => setAspect(a)}>{label}</button>
            {/each}
          </div>
          <p class="fine">Drag the box or its corners.{narrow ? '' : ' Arrow keys move it. Enter applies, Esc cancels.'}</p>
          <div class="row">
            <button class="pill ghost" onclick={() => { cropBase = { ...FULL }; aspect = null; setDraft({ angle: 0, tilt: { v: 0, h: 0 }, fill: true }); }}>Reset</button>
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
        <Masks {masks} process={adj.process} selected={maskId} bind:brush bind:show={showArea}
          onadd={addMask} onselect={(id) => (maskId = id)} onpatch={patchMask} onremove={removeMask} oncommit={commit} />
      {:else if tab === 'edit'}
        {#if !narrow}<div class="block top"><Histogram data={histogram} {clip} {dark} onclip={() => (clip = !clip)} /></div>{/if}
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
                {:else if g.lens}
                  <div class="sliders">
                    {#each g.lens as [key, label, min = -100, max = 100] (key)}
                      <Slider id={`lens-${key}`} {label} {min} {max} bind:value={geo.lens[key]} oncommit={commit} />
                    {/each}
                  </div>
                {:else}
                  {#if narrow && g.group === 'Light'}<Histogram data={histogram} {clip} {dark} onclip={() => (clip = !clip)} />{/if}
                  {#if g.group === 'Colour'}
                    <button class={['pill', picking ? 'solid' : 'ghost']} aria-pressed={picking} onclick={() => (picking = !picking)} title="White balance picker (W)">{picking ? 'Tap something grey…' : 'Pick white balance'}</button>
                  {/if}
                  <div class="sliders">
                    {#if g.group === 'Colour' && adj.process === 2}
                      <Slider id="kelvin" label="Kelvin" min={KELVIN.min} max={KELVIN.max} step={50} zero={KELVIN.rest} bind:value={() => adj.kelvin ?? KELVIN.rest, setKelvin} oncommit={commit} />
                      <p class="fine">The light to make white. {KELVIN.rest} is the photo as it opened, not a number from your camera.</p>
                    {/if}
                    {#each g.items as [key, label, min = -100, max = 100] (key)}
                      <Slider id={key} {label} {min} {max} bind:value={adj[key]} oncommit={commit} />
                    {/each}
                  </div>
                {/if}
              {/if}
            </div>
          {/if}
        {/each}
        {#if adj.process !== 2}
          <div class="block">
            <p class="fine">This photo is drawn the way it was before the newer processing, so it keeps its look. The new one has softer highlights, truer colours and P3. Your settings stay, but the photo will look a little different.</p>
            {#if code}<p class="fine">To use it, write <span class="mono">process: 2</span> under <span class="mono">spec:</span> in one of its files.</p>
            {:else}<button class="pill ghost" onclick={useNewProcess} disabled={busy}>Use the new processing</button>{/if}
          </div>
        {/if}
        <div class="block">
          <div class="row">
            <button class="pill ghost" onclick={copyLook} disabled={sameLook(adj, NEUTRAL_LOOK)} aria-label="Copy settings" title="Copy these settings (not the crop or the lens fixes)">Copy</button>
            <button class="pill ghost" onclick={pasteLook} disabled={!copied} aria-label="Paste settings" title="Use the copied settings on this photo">Paste</button>
            <button class="pill ghost" onclick={resetAll}>Reset all</button>
          </div>
        </div>
      {:else}
        <div class="block">
          <label class="field">
            <span>File name</span>
            <span class="suffixed">
              <input type="text" bind:value={outName} oninput={changed} maxlength="120" placeholder={`${img.name}-pandora`} autocomplete="off" autocapitalize="off" spellcheck="false" />
              <span class="mono">.{FORMATS[format].ext}</span>
            </span>
          </label>
          {@render outputs()}
          <button class="pill solid wide" onclick={() => save()} disabled={busy}>{busy ? 'Working…' : 'Export image'}</button>
          {#if canShareFiles}
            <button class="pill wide" onclick={share} disabled={busy}>{pendingShare ? 'Share (ready)' : 'Share or save to Photos'}</button>
          {/if}
          <div class="field">
            <span>Manifest</span>
            <button class="pill wide" onclick={saveManifest} disabled={busy}>Save manifest</button>
            <p class="fine">A small text file with everything you did to this photo. Open it here to get your edits back, or make the picture in a terminal with Pandorabox. It needs the original photo.</p>
            {#if img.manifest}
              <button class="pill wide" onclick={useStored} disabled={busy}>Use the manifest in this photo</button>
              <p class="fine">This photo says how it was made. This opens the original from your library, with those edits on it. The original has to be in the library.</p>
            {/if}
          </div>
        </div>

        {@render device()}
      {/if}
      </div>
    </aside>
  </main>

  <footer class={{ quiet: !error && !notice && !adding }}>
    <span class="mono">
      {#if img}{img.name}.{img.ext ?? img.format} &middot; {img.bitmap.width}×{img.bitmap.height}{:else}No image{/if}
    </span>
    <span role="status" aria-live="polite" class={{ err: error }}>{error || notice || (adding ? `Adding ${Math.min(adding.done + 1, adding.total)} of ${adding.total}…` : '')}</span>
    {#if ide && img && !grid && bar}<span class="wide-only marks">{#if bar.vim}<span class="vim" aria-live="polite">{bar.vim.mode === 'lines' ? 'visual line' : bar.vim.mode}</span><span class="keys" aria-hidden="true">{bar.vim.keys}</span>{/if}<span>{bar.problems} {bar.problems === 1 ? 'problem' : 'problems'}</span><span>Ln {bar.line}, Col {bar.column}</span><span>pandora/v1</span></span>{/if}
    {#if error}<button class="link" onclick={() => (error = '')}>Dismiss</button>{/if}
    <button class="link wide-only" onclick={() => (help = true)}>Shortcuts</button>
    <span class="fine">{offline ? 'Ready offline. ' : ''}No uploads, no tracking.</span>
  </footer>
</div>

{#if palette && !inIde}<Palette items={commands} onclose={() => (palette = false)} />{/if}
{#snippet deviceOnly()}{@render device(false)}{/snippet}
{#if options}
  <Settings {ui} meta={META} {metaMode} metaNote={META_MANY[metaMode]} {vim} {narrow} hasPhoto={!!img} {busy} device={deviceOnly}
    onui={setUi} onmeta={setMetaMode} onvim={setVim} ontour={startTour} onreset={resetSettings} onclose={() => { options = false; workbench?.refocus(); }} />
{/if}
{#if tour}{#key tour.steps}<Tour steps={tour.steps} at={tour.at} {trying} {narrow} {busy} onnext={nextStep} onback={prepare} onsample={openSample} onend={endTour} />{/key}{/if}
{#if help}<Shortcuts onclose={() => { help = false; workbench?.refocus(); }} />{/if}
