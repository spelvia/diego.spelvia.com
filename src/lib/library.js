// The library: photos and their edits, kept in this browser's IndexedDB so
// closing or reloading the page loses nothing. Never sent anywhere.
//   files:  id -> the original file, written once
//   photos: { id, name, size, mod, added, rev, thumb, base, edits, stars, flag, taken }, small, rewritten after each change
//           stars 0-5; flag 1 picked, -1 rejected; taken: ms, 0 not in the file, null not looked up yet
//           base: the small picture without edits
import { cleanCode } from './code.js';
import { NEUTRAL_LOOK, cleanLook, sameLook } from './presets.js';
import { cleanGeo, freshGeo } from './geometry.js';
import { cleanMasks } from './masks.js';
import { cleanSpots } from './heal.js';

const DB = 'pandora';
const OPEN = 'pandora.open';
const OFF = 'pandora.autosave';        // 'off' when the user turned it off
const TRYING = 'pandora.restoring';    // id of the saved photo being opened

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked */ } };

export const autosaveOn = () => read(OFF) !== 'off';
export const setAutosave = (on) => write(OFF, on ? null : 'off');

// If opening a saved photo crashes the tab (a phone out of memory), the mark
// is still there on the next visit, and the app asks instead of crashing again.
export const restoreCrashed = () => read(TRYING);
export const markRestoring = (id) => write(TRYING, id);

// The photo that was open, to come back to.
export const lastOpen = () => read(OPEN);
export const setLastOpen = (id) => write(OPEN, id);

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = ({ oldVersion }) => {
      const db = r.result, photos = db.createObjectStore('photos', { keyPath: 'id' }), files = db.createObjectStore('files');
      if (oldVersion !== 1) return;
      // Version 1 kept a single photo.
      const old = r.transaction.objectStore('session'), p = old.get('photo'), e = old.get('edits');
      e.onsuccess = () => {
        const { id, file } = p.result ?? {}, edits = e.result;
        if (typeof id === 'string' && file instanceof Blob && edits?.id === id) {
          files.put(file, id);
          photos.put({ id, name: file.name ?? 'image', size: file.size, mod: file.lastModified ?? 0, added: Date.now(), rev: 0, thumb: null, edits });
          setLastOpen(id);
        }
        db.deleteObjectStore('session');
      };
    };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); resolve(r.result); };
    r.onerror = () => reject(r.error);
  });
}

/** Run fn({ photos, files }, done) in one transaction; resolves once it is committed. */
async function transact(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(['photos', 'files'], mode);
      let out;
      t.oncomplete = () => resolve(out);
      t.onerror = t.onabort = () => reject(t.error ?? new Error('aborted'));
      fn({ photos: t.objectStore('photos'), files: t.objectStore('files') }, (v) => (out = v));
    });
  } finally { db.close(); }
}

/** What the filmstrip needs of every photo, oldest first; unreadable entries are left out. */
export async function listPhotos() {
  const all = await transact('readonly', ({ photos }, done) => { const r = photos.getAll(); r.onsuccess = () => done(r.result); });
  return all.map(cleanPhoto).filter(Boolean).sort((a, b) => a.added - b.added);
}

export function cleanPhoto(p) {
  if (typeof p?.id !== 'string' || !p.id) return null;
  const num = (v) => (Number.isFinite(v) && v >= 0 ? v : 0), edits = cleanEdits(p.edits);
  return {
    id: p.id, name: typeof p.name === 'string' && p.name ? p.name.slice(0, 255) : 'image',
    size: num(p.size), mod: num(p.mod), added: num(p.added), rev: num(p.rev),
    thumb: p.thumb instanceof Blob ? p.thumb : null, base: p.base instanceof Blob ? p.base : null, edited: isEdited(edits), kept: true, ...cleanMarks(p),
  };
}

/** The Aureliano files on all stored photos: [{ file, text }]. */
export async function storedCode() {
  const all = await transact('readonly', ({ photos }, done) => { const r = photos.getAll(); r.onsuccess = () => done(r.result); });
  return all.flatMap((p) => cleanEdits(p?.edits).code?.files ?? []);
}

const cleanMarks = (p) => ({
  stars: [1, 2, 3, 4, 5].includes(p.stars) ? p.stars : 0, flag: [1, -1].includes(p.flag) ? p.flag : 0,
  taken: Number.isFinite(p.taken) && p.taken >= 0 ? p.taken : null,
});

/** Change some fields of a stored photo, such as its stars, and nothing else of it. */
export const markPhoto = (id, marks) => transact('readwrite', ({ photos }) => {
  const r = photos.get(id);
  r.onsuccess = () => { if (r.result) photos.put({ ...r.result, ...marks, rev: Date.now() }); };
});

export const FLAGS = [['all', 'All photos'], ['picked', 'Picked'], ['open', 'Not rejected'], ['none', 'No flag'], ['rejected', 'Rejected']];
export const SORTS = [['added', 'As added'], ['taken', 'Date taken'], ['name', 'Name']];
export const matches = (p, { flag, stars }) => p.stars >= stars &&
  { all: true, picked: p.flag === 1, open: p.flag !== -1, none: p.flag === 0, rejected: p.flag === -1 }[flag];
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** A sorted copy. Photos without a date in the file go by the date of the file. */
export function sortPhotos(photos, by) {
  const when = (p) => p.taken || p.mod || p.added;
  return [...photos].sort((a, b) => (by === 'name' ? byName.compare(a.name, b.name) : by === 'taken' ? when(a) - when(b) : 0) || a.added - b.added);
}

/** The original file of a photo and its checked edits, or null. */
export async function readPhoto(id) {
  const { photo, file } = await transact('readonly', ({ photos, files }, done) => {
    const p = photos.get(id), f = files.get(id);
    f.onsuccess = () => done({ photo: p.result, file: f.result });
  });
  return photo && file instanceof Blob ? { file, edits: cleanEdits(photo.edits) } : null;
}

/**
 * Save a photo's entry. The file is written only when it is not there yet: the
 * first time, or after another tab removed it. Edits never stay without their photo.
 */
export function savePhoto({ id, name, size, mod, added, thumb, base = null, stars, flag, taken }, edits, file) {
  return transact('readwrite', ({ photos, files }) => {
    const key = files.getKey(id), old = photos.get(id);
    old.onsuccess = () => {
      if (key.result === undefined) files.put(file, id);
      // Marks already stored stay: another tab may have changed them.
      photos.put({ id, name, size, mod, added, rev: Date.now(), thumb, base, edits, ...cleanMarks(old.result ?? { stars, flag, taken }) });
    };
  });
}

export const removePhotos = (ids) => transact('readwrite', ({ photos, files }) => { for (const id of ids) { photos.delete(id); files.delete(id); } });
export const clearLibrary = () => transact('readwrite', ({ photos, files }) => { photos.clear(); files.clear(); });

/** Bytes this site may still store, by the browser's estimate, or null. */
export async function freeSpace() {
  try {
    const { quota, usage } = await navigator.storage.estimate();
    return quota > 0 ? Math.max(0, quota - usage) : null;
  } catch { return null; }
}
/** Ask the browser not to clear the library when the disk runs low. */
export const askToStay = () => { navigator.storage?.persist?.().catch(() => {}); };

export function bytes(n) {
  if (n < 1e6) return `${Math.max(1, Math.round(n / 1e3))} KB`;
  return n < 1e9 ? `${Math.round(n / 1e6)} MB` : `${(n / 1e9).toFixed(n < 1e10 ? 1 : 0)} GB`;
}

export const isEdited = ({ adj, geo, masks, spots, code }) =>
  !!code || !sameLook(adj, NEUTRAL_LOOK) || JSON.stringify(cleanGeo(geo)) !== JSON.stringify(cleanGeo(freshGeo())) || !!masks.length || !!spots.length;

/** The edits of a photo that is new here. */
export const newEdits = () => cleanEdits({ adj: { process: 2 }, develop: 2 });

/**
 * How a RAW photo starts in process 2, see light.js: 2, or 1 for edits from before there was
 * a choice. Those say nothing, and nobody saw them any other way. With process 1 there was
 * nothing to keep yet, so there it is 2: for when the photo is given process 2.
 */
export const developOf = (e) => ([1, 2].includes(e?.develop) ? e.develop : e?.adj?.process === 2 ? 1 : 2);

/** Stored data is checked like any other input. */
export function cleanEdits(e) {
  const a = e?.applied, code = cleanCode(e?.code), files = new Set(code?.files.map((f) => f.file));
  return {
    adj: cleanLook(e?.adj),
    develop: developOf(e),
    geo: cleanGeo(e?.geo),
    masks: cleanMasks(e?.masks).filter((m) => !m.file || files.has(m.file)),
    spots: cleanSpots(e?.spots),
    applied: a && typeof a.id === 'string' && Number.isFinite(a.amount)
      ? { id: a.id.slice(0, 80), look: cleanLook(a.look), amount: Math.min(200, Math.max(0, a.amount)) } : null,
    code,
    outName: typeof e?.outName === 'string' ? e.outName.slice(0, 120) : '',
  };
}
