// Looks: a full set of slider values plus curves. Presets are looks with a name.
import { NEUTRAL, RANGES } from './renderer.js';
import { COLOURS, ZONES, isAngle } from './colour.js';
import { cleanKelvin, scaleKelvin } from './kelvin.js';
import { cleanCurves, scaleCurves } from './curves.js';

export const NEUTRAL_LOOK = Object.freeze({ ...NEUTRAL, curves: null });

/** Turn anything (file, storage, partial preset) into a valid look. */
export function cleanLook(v) {
  const look = {};
  for (const k of Object.keys(NEUTRAL)) {
    const n = typeof v?.[k] === 'number' && Number.isFinite(v[k]) ? Math.round(v[k]) : 0;
    look[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], n));
  }
  // A tint of no strength has no hue.
  for (const [z] of ZONES) if (!look[`grade${z}Sat`]) look[`grade${z}Hue`] = 0;
  look.curves = cleanCurves(v?.curves);
  if (v?.process === 2) {
    look.process = 2; // how it is drawn, see process2.js
    const kelvin = cleanKelvin(v.kelvin);
    if (kelvin) look.kelvin = kelvin;
  }
  return look;
}

/** A preset at a given strength: 0 = no effect, 1 = as designed, up to 2. */
export function scaleLook(look, amount) {
  const out = Object.fromEntries(Object.keys(NEUTRAL).map((k) => [k, (look[k] ?? 0) * (isAngle(k) ? 1 : amount)]));
  return cleanLook({ ...out, curves: scaleCurves(look.curves, amount), kelvin: scaleKelvin(look.kelvin, amount), process: look.process });
}

const settings = (v) => JSON.stringify({ ...cleanLook(v), process: undefined });
/** Whether all settings are the same. */
export const sameLook = (a, b) => settings(a) === settings(b);
/** A look for a photo that is drawn with this process. */
export const drawnWith = (process, look) => { const { process: _, kelvin, ...rest } = look; return process !== 2 ? rest : { ...rest, process, ...(kelvin && { kelvin }) }; };

const rgb = (...p) => ({ rgb: p });
const S = [[0, 0], [0.25, 0.19], [0.75, 0.82], [1, 1]];
const MATTE = [[0, 0.09], [0.25, 0.25], [0.75, 0.79], [1, 0.95]];

export const BUILT_IN = [
  ['Classic', [
    ['Vivid', { contrast: 18, vibrance: 40, saturation: 10, sharpen: 15 }],
    ['Warm', { temperature: 35, tint: 6, vibrance: 10, highlights: -10 }],
    ['Cool', { temperature: -30, tint: -4, contrast: 8 }],
    ['Matte', { fade: 45, contrast: -12, saturation: -15, shadows: 15 }],
    ['Soft', { contrast: -18, highlights: -20, shadows: 25, vibrance: 12 }],
    ['Punch', { vibrance: 25, sharpen: 20, curves: rgb(...S) }],
  ]],
  ['Film', [
    ['Film', { fade: 25, temperature: 12, saturation: -12, grain: 30, vignette: 20 }],
    ['Portrait', { temperature: 8, tint: 4, contrast: -6, highlights: -15, vibrance: 14, grain: 10, curves: { rgb: MATTE, r: [[0, 0], [0.5, 0.52], [1, 1]] } }],
    ['Slide', { saturation: 18, contrast: 12, vignette: 12, grain: 8, curves: { rgb: S, b: [[0, 0.02], [0.5, 0.48], [1, 0.98]] } }],
    ['Cross', { saturation: 8, grain: 14, curves: { r: [[0, 0], [0.25, 0.18], [0.75, 0.84], [1, 1]], g: [[0, 0], [0.3, 0.27], [0.75, 0.8], [1, 1]], b: [[0, 0.12], [1, 0.86]] } }],
    ['Faded', { saturation: -22, temperature: 10, grain: 22, curves: { rgb: [[0, 0.14], [0.5, 0.5], [1, 0.9]], b: [[0, 0.05], [1, 0.94]] } }],
  ]],
  ['Cinema', [
    ['Teal', { contrast: 10, vibrance: 12, curves: { r: [[0, 0], [0.3, 0.24], [0.7, 0.75], [1, 1]], b: [[0, 0.06], [0.35, 0.38], [0.75, 0.7], [1, 0.95]] } }],
    ['Dusk', { exposure: -12, temperature: -18, tint: 12, contrast: 14, vignette: 28, curves: { b: [[0, 0.06], [1, 1]] } }],
    ['Golden', { temperature: 42, highlights: -18, shadows: 18, vibrance: 18, vignette: 10 }],
    ['Bleach', { saturation: -48, contrast: 30, sharpen: 18, curves: rgb(...S) }],
  ]],
  ['B&W', [
    ['Mono', { saturation: -100, contrast: 15 }],
    ['Noir', { saturation: -100, contrast: 55, shadows: -25, vignette: 40, grain: 20 }],
    ['Silver', { saturation: -100, contrast: 8, shadows: 18, highlights: -12, sharpen: 25, grain: 12 }],
    ['Paper', { saturation: -100, grain: 18, curves: rgb(...MATTE) }],
    ['Sepia', { saturation: -100, curves: { rgb: MATTE, r: [[0, 0], [0.5, 0.56], [1, 1]], b: [[0, 0], [0.5, 0.42], [1, 0.9]] } }],
  ]],
].map(([group, items]) => [group, items.map(([name, look]) => ({ id: `${group}/${name}`, name, look: cleanLook(look) }))]);

// ---- your presets ---------------------------------------------------------

const KEY = 'pandora.presets';
export const MAX_PRESETS = 200;
export const cleanName = (v) => String(v ?? '').normalize('NFKC').replace(/[\p{C}]/gu, '').trim().slice(0, 40);

function cleanList(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_PRESETS).map((p) => ({ name: cleanName(p?.name), look: cleanLook(p?.look) })).filter((p) => p.name);
}

export function loadPresets(storage) {
  try { return cleanList(JSON.parse(storage.getItem(KEY))); } catch { return []; }
}

/** Returns false when the browser refuses to store (private mode, full). */
export function storePresets(storage, list) {
  try { storage.setItem(KEY, JSON.stringify(cleanList(list))); return true; } catch { return false; }
}

/** Add presets, replacing any with the same name. */
export function mergePresets(list, added) {
  const names = new Set(added.map((p) => p.name));
  return [...list.filter((p) => !names.has(p.name)), ...added].slice(-MAX_PRESETS);
}

// Copied settings: a look without a name, for pasting onto another photo.
const COPIED = 'pandora.copied';
export function loadCopied(storage) {
  try { const v = JSON.parse(storage.getItem(COPIED)); return v ? cleanLook(v) : null; } catch { return null; }
}
export function storeCopied(storage, look) {
  try { storage.setItem(COPIED, JSON.stringify(cleanLook(look))); } catch { /* still works on this page */ }
}

export const presetFile = (list) => JSON.stringify({ app: 'pandora', version: 1, presets: cleanList(list) }, null, 2);

// ---- import: Pandora .json and Lightroom .xmp -------------------------------

// Lightroom setting -> our slider. The scales are close, not identical.
const LIGHTROOM = {
  Exposure2012: ['exposure', 50], Contrast2012: ['contrast', 1], Highlights2012: ['highlights', 1],
  Shadows2012: ['shadows', 1], Whites2012: ['whites', 1], Blacks2012: ['blacks', 1], IncrementalTemperature: ['temperature', 1], IncrementalTint: ['tint', 1],
  Vibrance: ['vibrance', 1], Saturation: ['saturation', 1], Sharpness: ['sharpen', 2 / 3],
  Texture: ['texture', 1], Clarity2012: ['clarity', 1], Dehaze: ['dehaze', 1],
  LuminanceSmoothing: ['noise', 1], ColorNoiseReduction: ['noiseColour', 1],
  GrainAmount: ['grain', 1], PostCropVignetteAmount: ['vignette', -1],
  ...Object.fromEntries(COLOURS.flatMap(([c]) => [
    [`HueAdjustment${c}`, [`hue${c}`, 1]], [`SaturationAdjustment${c}`, [`sat${c}`, 1]], [`LuminanceAdjustment${c}`, [`lum${c}`, 1]],
  ])),
  // Lightroom kept the old split toning names for shadows and highlights.
  SplitToningShadowHue: ['gradeShadowsHue', 1], SplitToningShadowSaturation: ['gradeShadowsSat', 1], ColorGradeShadowLum: ['gradeShadowsLum', 1],
  SplitToningHighlightHue: ['gradeHighlightsHue', 1], SplitToningHighlightSaturation: ['gradeHighlightsSat', 1], ColorGradeHighlightLum: ['gradeHighlightsLum', 1],
  ColorGradeMidtoneHue: ['gradeMidtonesHue', 1], ColorGradeMidtoneSat: ['gradeMidtonesSat', 1], ColorGradeMidtoneLum: ['gradeMidtonesLum', 1],
  ColorGradeGlobalHue: ['gradeGlobalHue', 1], ColorGradeGlobalSat: ['gradeGlobalSat', 1], ColorGradeGlobalLum: ['gradeGlobalLum', 1],
  SplitToningBalance: ['gradeBalance', 1],
};
const LR_CURVES = { ToneCurvePV2012: 'rgb', ToneCurvePV2012Red: 'r', ToneCurvePV2012Green: 'g', ToneCurvePV2012Blue: 'b' };
// Settings that change the picture and have no match here.
const LR_SKIPPED = [
  [/^(ShadowTint|(Red|Green|Blue)(Hue|Saturation))$/, 'camera calibration'],
  [/^Perspective(Vertical|Horizontal|Rotate|X|Y)$/, 'perspective'],
];
const NS_CRS = 'http://ns.adobe.com/camera-raw-settings/1.0/';
const NS_RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';

/** Map Lightroom settings ({ name: string | string[] }) to a look. */
export function fromLightroom(settings) {
  const look = {}, skipped = new Set();
  for (const [k, v] of Object.entries(settings)) {
    if (Object.hasOwn(LIGHTROOM, k)) look[LIGHTROOM[k][0]] = parseFloat(v) * LIGHTROOM[k][1];
    else if (Object.hasOwn(LR_CURVES, k) && Array.isArray(v)) {
      (look.curves ??= {})[LR_CURVES[k]] = v.map((p) => p.split(',').map((n) => parseFloat(n) / 255));
    } else if (typeof v === 'string' && parseFloat(v)) {
      const hit = LR_SKIPPED.find(([re]) => re.test(k));
      if (hit) skipped.add(hit[1]);
    }
  }
  if (/^true$/i.test(settings.ConvertToGrayscale ?? '') || settings.Treatment === 'Black & White') {
    look.saturation = -100;
    // Black and white presets have their own mixer.
    for (const [c] of COLOURS) look[`lum${c}`] = parseFloat(settings[`GrayMixer${c}`]) || 0;
  }
  return { look: cleanLook(look), skipped: [...skipped] };
}

function readXmp(text, fallbackName) {
  // DOMParser neither runs scripts nor loads anything.
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const settings = {};
  let name = '';
  for (const el of doc.getElementsByTagNameNS(NS_RDF, 'Description')) {
    for (const a of el.attributes) if (a.namespaceURI === NS_CRS) settings[a.localName] ??= a.value;
    for (const c of el.children) {
      if (c.namespaceURI !== NS_CRS) continue;
      const items = [...c.getElementsByTagNameNS(NS_RDF, 'li')].map((li) => li.textContent.trim());
      if (c.localName === 'Name') name ||= items[0] ?? '';
      else settings[c.localName] ??= items.length ? items : c.textContent.trim();
    }
  }
  if (!Object.keys(settings).length) throw new Error('That .xmp file has no Lightroom settings in it.');
  const { look, skipped } = fromLightroom(settings);
  return { presets: [{ name: cleanName(name) || cleanName(fallbackName) || 'Imported', look }], skipped };
}

/** Read a preset file. Returns { presets, skipped }. */
export async function readPresetFile(file) {
  if (file.size > 2 * 1024 * 1024) throw new Error('That preset file is too large.');
  const text = await file.text();
  if (/\.xmp$/i.test(file.name)) return readXmp(text, file.name.replace(/\.[^.]*$/, ''));
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Not a preset file. Use a Pandora .json or a Lightroom .xmp.'); }
  const presets = data?.app === 'pandora' ? cleanList(data.presets) : [];
  if (!presets.length) throw new Error('No presets found in that file.');
  return { presets, skipped: [] };
}
