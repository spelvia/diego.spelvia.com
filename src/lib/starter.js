// The files to start with, and the farewell to the old examples. No page, no state.
import { compile, resolvePath } from '../engine/index.js';
import { nameFor } from './code.js';

const VALUES = [
  ['Light', [['exposure', 'Exposure'], ['brightness', 'Brightness'], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'], ['whites', 'Whites'], ['blacks', 'Blacks'], ['fade', 'Fade', 0]]],
  ['Colour', [['temperature', 'Temperature'], ['tint', 'Tint'], ['saturation', 'Saturation'], ['vibrance', 'Vibrance'], ['hue', 'Hue']]],
  ['Effects', [['texture', 'Texture'], ['clarity', 'Clarity'], ['dehaze', 'Dehaze'], ['vignette', 'Vignette'], ['grain', 'Grain', 0]]],
  ['Detail', [['sharpen', 'Sharpen', 0], ['noise', 'Noise reduction', 0], ['noiseColour', 'Colour noise', 0]]],
];
const groups = (line) => VALUES.map(([title, list]) => `    # ${title}\n${list.map((v) => `    ${line(...v)}\n`).join('')}`).join('\n');
const head = (path, description) => `apiVersion: aureliano/v1\nkind: Preset\nmetadata:\n  name: ${nameFor(path)}\n  description: ${description}\nspec:\n`;

/**
 * { path: text } of three files that build on each other: values, look, main.
 * With their defaults the photo does not change. In a folder of their own when
 * one of the paths is taken, so nothing is overwritten. main: the one to apply.
 */
export function starterFiles(taken = () => false) {
  const own = ['values/defaults.yaml', 'looks/everyday.yaml', 'main.yaml'];
  let paths = own;
  for (let i = 1; paths.some(taken); i++) paths = own.map((p) => `starter${i > 1 ? `-${i}` : ''}/${p}`);
  const [values, look, main] = paths;
  return { main, files: {
    [values]: `${head(values, 'The basic sliders and where they start.')}  values:\n${groups((key, label, min = -100) => `${key}: { default: 0, min: ${min}, max: 100, label: ${label} }`).trimEnd()}\n`,
    [look]: `${head(look, 'What the sliders do to the photo.')}  extends: ../values/defaults.yaml

  look:
${groups((key) => `${key}: = values.${key}`)}
    # Remove the "# " before a line to use it.
    # curves:
    #   rgb: [[0, 0], [0.25, 0.22], [0.75, 0.78], [1, 1]]
    # mixer:
    #   blue: { hue: 0, saturation: 10, brightness: -10 }
    # grading:
    #   shadows: { hue: 220, strength: 10 }
    #   highlights: { hue: 40, strength: 10 }
`,
    [main]: `${head(main, 'The file to apply to a photo.')}  extends: ./looks/everyday.yaml

  # Other defaults, without the "# ":
  # values:
  #   contrast: 10
  #   vibrance: 15
`,
  } };
}

/** The paths a file extends, also while it has mistakes. */
function parents(path, text) {
  const out = new Set();
  try { compile(text, { file: path, load: (p) => { out.add(p); return null; } }); } catch { /* not an Aureliano file */ }
  const typed = /^\s*extends:\s*(?:"([^"\n]*)"|'([^'\n]*)'|([^\s#]+))/m.exec(text), p = typed && resolvePath(path, typed[1] ?? typed[2] ?? typed[3]);
  return p ? out.add(p) : out;
}

/**
 * Examples that are in use and that the person has no file for: { path: text }.
 * used: lists of { path, text }, what is on photos and in drafts. files: your files.
 */
export function usedExamples(examples, files, used) {
  const out = {}, queue = [...Object.entries(files), ...used.map((f) => [f.path, f.text])];
  const want = (p) => { if (Object.hasOwn(examples, p) && !Object.hasOwn(files, p) && !Object.hasOwn(out, p)) { out[p] = examples[p]; queue.push([p, examples[p]]); } };
  for (const f of used) if (f.applied) want(f.path);
  for (let i = 0; i < queue.length; i++) for (const p of parents(...queue[i])) want(p);
  return out;
}
