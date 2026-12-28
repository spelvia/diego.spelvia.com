// What IDE mode keeps besides the photo's own code: open tabs, text that is not
// saved yet, and helpers for the file tree and search.
import { cleanFiles, cleanPath } from './code.js';

export const TABS_KEY = 'pandora.tabs';
const KEY = TABS_KEY, MAX_TABS = 30, MAX_FOUND = 200;

// While the page is open, by path: undo steps, and where the caret was.
export const histories = new Map(), places = new Map();

/** { open: [path], drafts: { path: text } } */
export function cleanWork(v) {
  const open = Array.isArray(v?.open) ? v.open.filter((p) => typeof p === 'string' && cleanPath(p) === p) : [];
  return { open: [...new Set(open)].slice(0, MAX_TABS), drafts: cleanFiles(v?.drafts) };
}
export function loadWork(storage) {
  try { return cleanWork(JSON.parse(storage.getItem(KEY))); } catch { return cleanWork(null); }
}
/** false when the browser would not keep it. */
export function storeWork(storage, work) {
  try { storage.setItem(KEY, JSON.stringify({ open: work.open, drafts: work.drafts })); return true; } catch { return false; }
}

/** Paths as the rows of a tree: folders first, each once. [{ path, name, depth, folder }] */
export function tree(paths) {
  const root = new Map();
  for (const p of paths) {
    let at = root;
    const parts = p.split('/'), name = parts.pop();
    for (const d of parts) { if (!at.has(`${d}/`)) at.set(`${d}/`, new Map()); at = at.get(`${d}/`); }
    at.set(name, p);
  }
  const out = [];
  const walk = (map, depth, before) => {
    const byName = ([a, x], [b, y]) => (x instanceof Map ? 0 : 1) - (y instanceof Map ? 0 : 1) || a.localeCompare(b);
    for (const [name, v] of [...map].sort(byName)) {
      if (v instanceof Map) { out.push({ path: before + name, name: name.slice(0, -1), depth, folder: true }); walk(v, depth + 1, before + name); } else out.push({ path: v, name, depth, folder: false });
    }
  };
  walk(root, 0, '');
  return out;
}

/** Lines that contain the words. files: { path: text }. */
export function search(files, words) {
  const w = words.toLowerCase(), out = [];
  if (!w.trim()) return out;
  for (const path of Object.keys(files).sort()) {
    const lines = files[path].split('\n');
    for (let i = 0; i < lines.length; i++) {
      const at = lines[i].toLowerCase().indexOf(w);
      if (at < 0) continue;
      out.push({ path, line: i + 1, column: at + 1, text: lines[i].trim().slice(0, 120) });
      if (out.length >= MAX_FOUND) return out;
    }
  }
  return out;
}
