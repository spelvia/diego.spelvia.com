// What the code editor knows: colours for each line, suggestions, and keys that
// write more than one character. No page, no state.
import { API_VERSION, CURVES, FUNCTIONS, KINDS, MASK_SETTINGS, MORE_SETTINGS, PHOTO, SETTINGS, SHAPES } from '../engine/index.js';

const FORMULA = /("[^"]*"?|'[^']*'?)|(\d+(?:\.\d+)?)|(\b(?:values|photo)\.\w*)|([A-Za-z_]\w*)|(\s+|.)/g;

/** A line as [kind, text] pairs that add up to exactly that line. */
export function colour(line) {
  const out = [];
  let rest = line;
  const take = (re, kind) => { const m = re.exec(rest); if (!m?.[0]) return false; out.push([kind, m[0]]); rest = rest.slice(m[0].length); return true; };
  take(/^\s+/, '');
  if (take(/^#.*/, 'note')) return out;
  while (take(/^-\s+/, '')) { /* a list in a list */ }
  if (take(/^(?:\w+|"[^"]*"|'[^']*')(?=\s*:(?:\s|$))/, 'key')) take(/^\s*:\s*/, '');
  while (rest) {
    const before = out.at(-1)?.[1] ?? '';
    if ((!before || /\s$/.test(before)) && take(/^#.*/, 'note')) break;
    if (/^['"]?=/.test(rest) && !/[\w)]$/.test(before)) {
      // Up to a comment; in a list also up to its comma.
      const inList = out.some(([, t]) => /[[{]/.test(t)), sign = /^['"]?=/.exec(rest)[0];
      out.push(['op', sign]);
      rest = rest.slice(sign.length);
      const end = rest.search(inList ? /\s#|[,\]}]/ : /\s#/), part = end < 0 ? rest : rest.slice(0, end);
      for (const [t, text, num, ref, name] of part.matchAll(FORMULA)) out.push([text ? 'text' : num ? 'num' : ref ? 'ref' : name ? 'name' : 'op', t]);
      rest = rest.slice(part.length);
      if (!part) take(/^[\s\S]/, '');
      continue;
    }
    if (take(/^(?:"[^"]*"?|'[^']*'?)/, 'text')) continue;
    if (take(/^\w+(?=\s*:\s)/, 'key')) continue;
    if (take(/^-?\d+(?:\.\d+)?%?(?![\w.])/, 'num')) continue;
    if (take(/^(?:true|false)\b/, 'num')) continue;
    if (take(/^[^\s[\]{},:#"'=]+/, '')) continue;
    take(/^(?:\s+|[\s\S])/, '');
  }
  return out;
}

const map = (o) => new Map(Object.entries(o));
const TOP = map({ apiVersion: API_VERSION, kind: KINDS[0], metadata: 'group', spec: 'group' });
/** What a Geometry can set: [path, name in the engine, note]. */
export const GEOMETRY = [
  [['lens', 'distortion'], 'lensDistortion', '-100 to 100'], [['lens', 'darkCorners'], 'lensDarkCorners', '-100 to 100'], [['lens', 'purpleFringes'], 'lensPurpleFringes', '0 to 100'], [['lens', 'greenFringes'], 'lensGreenFringes', '0 to 100'],
  [['turn'], 'turn', '0, 90, 180 or 270'], [['flip', 'horizontal'], 'flipHorizontal', 'true or false'], [['flip', 'vertical'], 'flipVertical', 'true or false'], [['straighten'], 'straighten', '-45 to 45'],
  [['perspective', 'vertical'], 'perspectiveVertical', '-100 to 100'], [['perspective', 'horizontal'], 'perspectiveHorizontal', '-100 to 100'], [['crop'], 'crop', 'group'], [['emptyEdges'], 'emptyEdges', 'true or false'], [['longSide'], 'longSide', 'pixels'],
];
const LIES = new Map([['extends', 'file'], ['values', 'group'], ...GEOMETRY.map(([p, , note]) => [p[0], p[1] ? 'group' : note])]);
const inLies = (name) => (name === 'crop' ? map({ from: 'like [10%, 0%]', to: 'like [90%, 100%]' }) : GEOMETRY.some(([p]) => p[0] === name && p[1]) ? new Map(GEOMETRY.filter(([p]) => p[0] === name).map(([p, , note]) => [p[1], note])) : null);
const METADATA = map({ name: 'text', description: 'text' }), SPEC = map({ extends: 'file', values: 'group', look: 'group' });
const MASK = map({ extends: 'file', values: 'group', linear: 'group', radial: 'group', invert: 'true or false', look: 'group' });
const IN_MASK = new Map(MASK_SETTINGS.map((s) => [s.key, `${s.min} to ${s.max}`]));
const parts = (type) => new Map(Object.entries(SHAPES[type]).map(([k, p]) => [k, p.one ? 'like 30%' : p.pair ? 'like [50%, 0%]' : `${p.min} to ${p.max}`]));
const groups = new Map([['', new Map()]]);
for (const s of [...SETTINGS, ...MORE_SETTINGS]) {
  s.path.forEach((name, i) => {
    const at = s.path.slice(0, i).join('.');
    if (!groups.has(at)) groups.set(at, new Map());
    groups.get(at).set(name, i === s.path.length - 1 ? `${s.min} to ${s.max}` : 'group');
  });
}
groups.get('').set('curves', 'group');
groups.set('curves', new Map(Object.keys(CURVES).map((k) => [k, 'points'])));
const DEFINITION = new Map([['default', ''], ['min', ''], ['max', ''], ['label', 'text'], ['options', 'list']]);

/** The names a line is inside of, from its indentation: ['look', 'mixer', 'red']. */
export function pathAt(lines, row) {
  const path = [];
  let indent = /^\s*/.exec(lines[row])[0].length;
  for (let i = row - 1; i >= 0 && indent > 0; i--) {
    const m = /^(\s*)(\w+)\s*:/.exec(lines[i]);
    if (m && m[1].length < indent) { path.unshift(m[2]); indent = m[1].length; }
  }
  return path;
}

/**
 * Suggestions for the caret: { from, items: [{ label, note, insert }] } or null.
 * asked: also without a letter typed (Ctrl+Space).
 */
export function complete(text, caret, { values = [], files = [], asked = false } = {}) {
  const lines = text.slice(0, caret).split('\n'), row = lines.length - 1, line = lines[row];
  if (/(^|\s)#/.test(line) || /^[\w.]/.test(text.slice(caret))) return null;
  const pick = (word, list) => {
    if (!word && !asked) return null;
    const w = word.toLowerCase(), at = (o) => o.label.toLowerCase().indexOf(w);
    const items = [...list.filter((o) => at(o) === 0), ...(w.length > 1 ? list.filter((o) => at(o) > 0) : [])].filter((o) => o.label !== word).slice(0, 40);
    return items.length ? { from: caret - word.length, items } : null;
  };

  const formula = /(?:^|[:\-,[\s])['"]?=(?!=)(.*)$/.exec(line)?.[1];
  if (formula !== undefined) {
    if (/["']/.test(formula.replace(/"[^"]*"|'[^']*'/g, ''))) return null; // inside a text
    const ref = /\b(values|photo)\.(\w*)$/.exec(formula);
    if (ref) {
      const list = ref[1] === 'photo' ? Object.entries(PHOTO).map(([label, note]) => ({ label, note, insert: label })) : values.map((d) => ({ label: d.key, note: d.type, insert: d.key }));
      return ref[2] ? pick(ref[2], list) : list.length ? { from: caret, items: list } : null;
    }
    return pick(/(?:[A-Za-z_]\w*)?$/.exec(formula)[0], [
      { label: 'values.', note: 'your sliders', insert: 'values.' }, { label: 'photo.', note: 'this photo', insert: 'photo.' },
      ...FUNCTIONS.map((label) => ({ label, note: 'function', insert: `${label}(` })),
    ]);
  }
  const ext = /^\s+extends:\s+(\S*)$/.exec(line);
  if (ext) return pick(ext[1], files.map((label) => ({ label, note: 'file', insert: label })));

  const kind = /^kind:\s+(\w*)$/.exec(line);
  if (kind) return pick(kind[1], KINDS.map((label) => ({ label, note: '', insert: label })));

  const m = /^(\s*)(\w*)$/.exec(line);
  if (!m) return null;
  const path = pathAt(lines, row), mask = /^kind:\s*['"]?Mask\b/m.test(text), lies = /^kind:\s*['"]?Geometry\b/m.test(text);
  let known = null;
  if (!path.length) known = m[1] ? null : TOP;
  else if (path.length === 1) known = { metadata: METADATA, spec: mask ? MASK : lies ? LIES : SPEC }[path[0]];
  else if (lies && path[0] === 'spec' && path.length === 2 && path[1] !== 'values') known = inLies(path[1]);
  else if (mask && path[0] === 'spec' && path.length === 2 && path[1] === 'look') known = IN_MASK;
  else if (mask && path[0] === 'spec' && path.length === 2 && Object.hasOwn(SHAPES, path[1])) known = parts(path[1]);
  else if (!mask && !lies && path[0] === 'spec' && path[1] === 'look') known = groups.get(path.slice(2).join('.'));
  else if (path[0] === 'spec' && path[1] === 'values' && path.length === 3) known = DEFINITION;
  if (!known) return null;
  // Not what this group already has.
  const all = text.split('\n'), used = new Set();
  for (const by of [-1, 1]) {
    for (let i = row + by; i >= 0 && i < all.length; i += by) {
      const n = /^(\s*)(\w+)\s*:/.exec(all[i]);
      if (!n) continue;
      if (n[1].length < m[1].length) break;
      if (n[1].length === m[1].length) used.add(n[2]);
    }
  }
  return pick(m[2], [...known].filter(([k]) => !used.has(k)).map(([label, note]) => ({
    label, note, insert: note === 'group' ? `${label}:\n${m[1]}  ` : `${label}: ${path.length ? '' : note}`,
  })));
}

/** Text for Enter: the same indentation, one step more inside a group. */
export function newLine(text, caret) {
  const line = text.slice(text.lastIndexOf('\n', caret - 1) + 1, caret), indent = /^\s*/.exec(line)[0];
  return `\n${indent}${/^\s*[\w"']+\s*:\s*(#.*)?$/.test(line) ? '  ' : ''}`;
}

/** Tab over lines: { from, to, insert } with every line two spaces further in or out. */
export function indentLines(text, start, end, out) {
  const from = start ? text.lastIndexOf('\n', start - 1) + 1 : 0, stop = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const n = text.indexOf('\n', stop), to = n < 0 ? text.length : n;
  return { from, to, insert: text.slice(from, to).split('\n').map((l) => (out ? l.replace(/^ {1,2}/, '') : l && `  ${l}`)).join('\n') };
}

/** The place in b just after its last difference with a. */
export function changedAt(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return b.length - i;
}
