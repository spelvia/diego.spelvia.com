// Autosave: the last photo and its edits, kept in this browser's IndexedDB so
// closing or reloading the page loses nothing. Never sent anywhere.
//   photo: { id, file }   the original file, written once per photo
//   edits: { id, ... }    small, rewritten after each change
import { cleanLook } from './presets.js';
import { cleanGeo } from './geometry.js';
import { cleanMasks } from './masks.js';
import { cleanSpots } from './heal.js';

const DB = 'pandora', STORE = 'session';
const OFF = 'pandora.autosave';        // 'off' when the user turned it off
const TRYING = 'pandora.restoring';    // set while a saved photo is being opened

const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* storage blocked */ } };

export const autosaveOn = () => read(OFF) !== 'off';
export const setAutosave = (on) => write(OFF, on ? null : 'off');

// If opening a saved photo crashes the tab (a phone out of memory), the mark
// is still there on the next visit, and the app asks instead of crashing again.
export const restoreCrashed = () => read(TRYING) !== null;
export const markRestoring = (on) => write(TRYING, on ? '1' : null);

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('blocked'));
  });
}

/** Run fn(store) in one transaction; resolves once it is committed. */
async function transact(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      let out;
      t.oncomplete = () => resolve(out);
      t.onerror = t.onabort = () => reject(t.error ?? new Error('aborted'));
      fn(t.objectStore(STORE), (v) => (out = v));
    });
  } finally { db.close(); }
}

/** Save edits; writes the photo too when the stored one is a different photo. */
export function saveSession({ id, file, edits }) {
  return transact('readwrite', (store) => {
    // Another tab may have saved its own photo since. The last edit wins, and
    // edits are never stored next to a photo they do not belong to.
    const key = store.getKey('photo'), last = store.get('edits');
    last.onsuccess = () => {
      if (key.result === undefined || last.result?.id !== id) store.put({ id, file }, 'photo');
      store.put({ ...edits, id }, 'edits');
    };
  });
}

/** The saved photo and its checked edits, or null. */
export async function loadSession() {
  const { photo, edits } = await transact('readonly', (store, done) => {
    const p = store.get('photo'), e = store.get('edits');
    e.onsuccess = () => done({ photo: p.result, edits: e.result });
  });
  if (!photo || !(photo.file instanceof Blob) || photo.id !== edits?.id) return null;
  return { id: photo.id, file: photo.file, edits: cleanEdits(edits) };
}

export const clearSession = () => transact('readwrite', (store) => { store.clear(); });

/** Stored data is checked like any other input. */
export function cleanEdits(e) {
  const a = e?.applied;
  return {
    adj: cleanLook(e?.adj),
    geo: cleanGeo(e?.geo),
    masks: cleanMasks(e?.masks),
    spots: cleanSpots(e?.spots),
    applied: a && typeof a.id === 'string' && Number.isFinite(a.amount)
      ? { id: a.id.slice(0, 80), look: cleanLook(a.look), amount: Math.min(200, Math.max(0, a.amount)) } : null,
    outName: typeof e?.outName === 'string' ? e.outName.slice(0, 120) : '',
  };
}
