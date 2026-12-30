// Process 2, for the graphics card: everything happens to light, in colours wider
// than any screen has. The reference is process2.rs in Aureliano, which the
// command draws with; test/browser/process2.spec.mjs keeps the two alike.
import { boxMin, guided } from './local.js';
import { COLOURS, ZONES, hueRgb } from './colour.js';
import { BRADFORD, KELVIN, balance, cleanKelvin } from './kelvin.js';
import { LIGHT_OF, lightOf } from '../raw/light.js';
import { CHANNELS, LINE, LUT_SIZE, cleanCurves, interpolator } from './curves.js';

// ---- colours -----------------------------------------------------------------

const mul = (a, b) => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));
const times = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
function inverse([[a, b, c], [d, e, f], [g, h, i]]) {
  const k = 1 / (a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g));
  return [[(e * i - f * h) * k, (c * h - b * i) * k, (b * f - c * e) * k], [(f * g - d * i) * k, (a * i - c * g) * k, (c * d - a * f) * k], [(d * h - e * g) * k, (b * g - a * h) * k, (a * e - b * d) * k]];
}
/** Light in colours with these corners and a D65 white, to XYZ. */
function toXyz(corners) {
  const c = corners.map(([x, y]) => [x / y, 1, (1 - x - y) / y]), m = [0, 1, 2].map((i) => c.map((v) => v[i]));
  const s = times(inverse(m), [0.3127 / 0.329, 1, (1 - 0.3127 - 0.329) / 0.329]);
  return m.map((r) => r.map((v, i) => v * s[i]));
}
const XYZ = {
  srgb: toXyz([[0.64, 0.33], [0.3, 0.6], [0.15, 0.06]]),
  p3: toXyz([[0.68, 0.32], [0.265, 0.69], [0.15, 0.06]]),
  wide: toXyz([[0.708, 0.292], [0.17, 0.797], [0.131, 0.046]]), // Rec. 2020, what it works in
};
const whole = (m) => m.map((r) => r.map((v) => v / (r[0] + r[1] + r[2]))); // white is 1, 1, 1: grey stays grey
const LMS = whole(mul([[0.8189330101, 0.3618667424, -0.1288597137], [0.0329845436, 0.9293118715, 0.0361456387], [0.0482003018, 0.2643662691, 0.6338517070]], XYZ.wide));
const LAB = [[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]];
const CONES = whole(mul([[0.401288, 0.650173, -0.051461], [-0.250268, 1.204414, 0.045854], [-0.002079, 0.048952, 0.953127]], XYZ.wide));
const LAMP = whole(mul(BRADFORD, XYZ.wide)); // for white balance in Kelvin
const between = (from, to) => mul(inverse(XYZ[to]), XYZ[from]);
const LUMA = [0.2627002, 0.6779981, 0.0593017];
const WARM = [0.063, -0.053, -0.92], PINK = [0.078, -0.042, 0.375];

const decode = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const mat = (m) => new Float32Array([0, 1, 2].flatMap((c) => m.map((r) => r[c]))); // columns first
const glsl = (m) => `mat3(${[...mat(m)].map((v) => v.toFixed(9)).join(', ')})`;
const vec = (v) => `vec3(${v.map((x) => x.toFixed(7)).join(', ')})`;

/** A hue of the wheel as an amount of colour in Oklab: [a, b], 0.13 long. */
function tintOf(hue) {
  const [, a, b] = times(LAB, times(LMS, times(between('srgb', 'wide'), hueRgb(hue).map(decode))).map(Math.cbrt)), n = 0.13 / Math.hypot(a, b);
  return [a * n, b * n];
}

/** White balance from a point that should be grey, rgb 0..1 as stored: { temperature, tint, limited } or null. raw: 0, or how a RAW photo starts, see light.js. */
export function neutralise2(rgb, space = 'srgb', raw = 0) {
  if (Math.max(...rgb) > 0.985 || Math.min(...rgb) < 0.02) return null; // its colour is lost
  const e = times(CONES, times(between(space, 'wide'), rgb.map(raw ? (v) => lightOf(v, raw) : decode))).map(Math.log2);
  // e + t × WARM + n × PINK is the same three times.
  const a1 = WARM[0] - WARM[1], b1 = PINK[0] - PINK[1], c1 = e[1] - e[0], a2 = WARM[2] - WARM[1], b2 = PINK[2] - PINK[1], c2 = e[1] - e[2];
  const det = a1 * b2 - a2 * b1, t = (c1 * b2 - c2 * b1) / det * 100, n = (a1 * c2 - a2 * c1) / det * 100;
  const clamp = (v) => Math.round(Math.min(100, Math.max(-100, v)));
  return { temperature: clamp(t), tint: clamp(n), limited: Math.abs(t) > 100.5 || Math.abs(n) > 100.5 };
}

// ---- the look, as two small textures -------------------------------------------

const KEYS = [
  'exposure', 'brightness', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'fade', 'temperature', 'tint', 'saturation', 'vibrance',
  'hue', 'texture', 'clarity', 'dehaze', 'grain', 'sharpen', 'noise', 'noiseColour', 'gradeBalance',
];
const LOWEST = new Set(['fade', 'grain', 'sharpen', 'noise', 'noiseColour']); // these end at 0, the others at -1
const range = (k) => (LOWEST.has(k) || /^grade.*Sat$/.test(k) ? [0, 100] : /^grade.*Hue$/.test(k) ? [0, 360] : [-100, 100]);
const MASK_KEYS = [...KEYS, ...COLOURS.flatMap(([c]) => [`hue${c}`, `sat${c}`, `lum${c}`]), ...ZONES.flatMap(([z]) => [`grade${z}Hue`, `grade${z}Sat`, `grade${z}Lum`])];
/** What a mask changes, without what it leaves alone. */
export function cleanMaskLook(v) {
  const out = {};
  for (const k of MASK_KEYS) {
    const n = Math.round(num(typeof v?.[k] === 'number' ? v[k] : 0, ...range(k)));
    if (n) out[k] = n;
  }
  for (const [z] of ZONES) if (!out[`grade${z}Sat`]) delete out[`grade${z}Hue`];
  const curves = cleanCurves(v?.curves);
  if (curves) out.curves = curves;
  const kelvin = cleanKelvin(v?.kelvin);
  if (kelvin) out.kelvin = kelvin;
  if (v?.process === 2) out.process = 2; // it comes from a file for process 2
  return out;
}
/** The same with everything it leaves alone, for writing it into a file. */
export const wholeMaskLook = (look) => ({ ...Object.fromEntries(MASK_KEYS.map((k) => [k, 0])), kelvin: KELVIN.rest, ...look, curves: look.curves ?? Object.fromEntries(CHANNELS.map(([k]) => [k, LINE()])) });

export const WIDTH = 20; // texels per look: 18 of settings, 2 for the shape of a mask
const num = (v, lo, hi) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : 0);

function settingsOf(look, out, at) {
  KEYS.forEach((k, i) => (out[at + i] = num(look[k], -100, 100) / 100));
  COLOURS.forEach(([c], i) => ['hue', 'sat', 'lum'].forEach((k, j) => (out[at + 24 + i * 4 + j] = num(look[k + c], -100, 100) / 100)));
  ZONES.forEach(([z], i) => {
    const s = num(look[`grade${z}Sat`], 0, 100) / 100, t = s ? tintOf(num(look[`grade${z}Hue`], 0, 360) % 360) : [0, 0];
    out.set([t[0] * s, t[1] * s, num(look[`grade${z}Lum`], -100, 100) / 400], at + 56 + i * 4);
  });
  balance(look.kelvin).forEach((v, i) => (out[at + 59 + i * 4] = v)); // beside the grading, where there is room
}
const bent = (p) => p && !(p.length === 2 && String(p) === String(LINE()));

/** One curve per channel, and in the last number the one for all of them. */
function curveRow(curves) {
  const out = new Float32Array(LUT_SIZE * 4), f = ['r', 'g', 'b', 'rgb'].map((k) => interpolator(curves[k] ?? LINE()));
  for (let i = 0; i < LUT_SIZE; i++) for (let c = 0; c < 4; c++) out[i * 4 + c] = f[c](i / (LUT_SIZE - 1));
  return out;
}

/** masks: [{ a, b, look }], a and b: the shape as in renderer.js. */
export function pack(adj, masks) {
  const settings = new Float32Array(WIDTH * 4 * (1 + masks.length)), curves = [];
  [{ look: adj }, ...masks].forEach(({ look, a, b }, i) => {
    const at = i * WIDTH * 4, own = look.curves && CHANNELS.some(([k]) => bent(look.curves[k]));
    settingsOf(look, settings, at);
    settings[at + 21] = own ? curves.length : -1;
    if (own) curves.push(curveRow(look.curves));
    if (a) { settings.set(a, at + 72); settings.set(b, at + 76); }
  });
  // The mixer and grading are most of the numbers, and seldom used.
  const mixed = settings.some((v, i) => v && i % (WIDTH * 4) >= 24 && i % (WIDTH * 4) < 72);
  return { settings, rows: 1 + masks.length, curves, used: mixed ? 18 : 6 };
}
/** Whether what is around a pixel matters. */
export const looksAround = (a) => !!(a.highlights || a.shadows || a.texture || a.clarity || a.dehaze);
/** Whether it changes noise or sharpness, which are about the pixels next to each other. */
export const hasDetail = (a) => !!(a.noise || a.noiseColour || a.sharpen);

// ---- surroundings ----------------------------------------------------------------

const FLOOR = 0.001;
const half = Math.max; // sizes and radii are at least 1

/** Like local.js, but in stops. read(w, h): the photo's own numbers at that size. raw: as in neutralise2(). */
export function around(w, h, read, { space, raw, base }) {
  const size = (side) => { const k = Math.min(1, side / Math.max(w, h)); return [half(1, Math.round(w * k)), half(1, Math.round(h * k))]; };
  const m = between(space, 'wide');
  const light = (W, H) => {
    const px = read(W, H), n = W * H, out = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i += 3) {
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]].map(raw ? (v) => lightOf(v, raw) * base : decode);
      for (let k = 0; k < 3; k++) out[i + k] = Math.max(0, m[k][0] * r + m[k][1] * g + m[k][2] * b);
    }
    return out;
  };
  const stops = (px) => { const out = new Float32Array(px.length / 3); for (let i = 0; i < out.length; i++) out[i] = Math.log2(px[i * 3] * LUMA[0] + px[i * 3 + 1] * LUMA[1] + px[i * 3 + 2] * LUMA[2] + FLOOR); return out; };
  const [fw, fh] = size(1024), [cw, ch] = size(512);

  const I = stops(light(fw, fh)), f = guided(I, I, fw, fh, half(1, Math.round(Math.max(fw, fh) * 0.0025)), 0.08);
  const fine = new Float32Array(fw * fh * 4);
  for (let i = 0; i < fw * fh; i++) { fine[i * 4] = f.a[i]; fine[i * 4 + 1] = f.b[i]; }

  const px = light(cw, ch), n = cw * ch, long = Math.max(cw, ch), J = stops(px), wide = guided(J, J, cw, ch, half(1, Math.round(long * 0.025)), 0.25);
  const dark = new Float32Array(n);
  for (let i = 0; i < n; i++) dark[i] = Math.min(1, px[i * 3], px[i * 3 + 1], px[i * 3 + 2]);
  const low = boxMin(dark, cw, ch, half(1, Math.round(long * 0.012)));
  const cut = Float32Array.from(low).sort()[half(0, Math.floor(n * 0.995) - 1)], sum = [0, 0, 0];
  let count = 0;
  for (let i = 0; i < n; i++) if (low[i] >= cut) { for (let k = 0; k < 3; k++) sum[k] += px[i * 3 + k]; count++; }
  const grey = (sum[0] + sum[1] + sum[2]) / 3, air = sum.map((v) => Math.min(1, Math.max(0.3, (grey + (v - grey) * 0.6) / count))), top = Math.min(...air);
  for (let i = 0; i < n; i++) low[i] = Math.min(1, low[i] / top);
  const haze = guided(J, low, cw, ch, half(1, Math.round(long * 0.04)), 0.02), coarse = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) coarse.set([wide.a[i], wide.b[i], haze.a[i], haze.b[i]], i * 4);
  return { fine: { w: fw, h: fh, data: fine }, coarse: { w: cw, h: ch, data: coarse }, air };
}

/** What the shader has to know about the colours of the photo and of the result. */
export const spaces = (from, to) => ({ from: mat(between(from, 'wide')), luma: new Float32Array(XYZ[from][1]), out: mat(between('wide', to)) });

// ---- the shader --------------------------------------------------------------------

const RAW = 'p3'; // the colours a camera's curve works in

export const FRAG2 = `#version 300 es
precision highp float;
precision highp int; // for the grain, see renderer.js
uniform highp sampler2D u_img, u_set, u_curves;
uniform highp sampler2D u_detailed; // the photo after noise, sharpness and fringes, when u_ready
uniform highp sampler2D u_fine, u_coarse;
uniform highp sampler2DArray u_brush;
uniform float u_base;
uniform bool u_raw, u_plain, u_clipping, u_edges, u_local, u_warp, u_sharp, u_ready, u_bake;
uniform vec2 u_origin, u_ax, u_ay, u_texel, u_size, u_side;
uniform vec3 u_w, u_bend, u_air, u_luma;
uniform float u_corners, u_purple, u_green, u_vignette, u_lod;
uniform vec4 u_part;
uniform int u_first; // the first row that u_img has, of a picture that comes in strips; -1: it has all
uniform int u_masks, u_show, u_used; // used: 6 without a mixer and grading, else 18
uniform mat3 u_from, u_out;
in vec2 v_uv;
out vec4 o;

const vec3 LUMA = ${vec(LUMA)}, WARM = ${vec(WARM)}, PINK = ${vec(PINK)};
const mat3 LMS = ${glsl(LMS)}, LAB = ${glsl(LAB)}, CONES = ${glsl(CONES)}, LAMP = ${glsl(LAMP)};
const mat3 LMS_BACK = ${glsl(inverse(LMS))}, LAB_BACK = ${glsl(inverse(LAB))}, CONES_BACK = ${glsl(inverse(CONES))}, LAMP_BACK = ${glsl(inverse(LAMP))};
const mat3 TO_SRGB = ${glsl(between('wide', 'srgb'))}, FROM_SRGB = ${glsl(between('srgb', 'wide'))};
const mat3 TO_RAW = ${glsl(between('wide', RAW))}, FROM_RAW = ${glsl(between(RAW, 'wide'))};
const float PI = 3.14159265, GREY = 0.18, PIVOT = 0.461356;
const float HUES[9] = float[9](29.2, 56.0, 109.8, 142.5, 194.8, 264.1, 305.0, 328.4, 389.2);

// The settings here: those of the photo and what each mask adds. See KEYS.
vec4 S[18];
#define exposure S[0].x
#define brightness S[0].y
#define contrast S[0].z
#define highlights S[0].w
#define shadows S[1].x
#define whites S[1].y
#define blacks S[1].z
#define fade S[1].w
#define temperature S[2].x
#define tint S[2].y
#define saturation S[2].z
#define vibrance S[2].w
#define hueTurn S[3].x
#define texture_ S[3].y
#define clarity S[3].z
#define dehaze S[3].w
#define grain S[4].x
#define sharpness S[4].y
#define noise S[4].z
#define noiseColour S[4].w
#define balance S[5].x
#define kelvin vec3(S[14].w, S[15].w, S[16].w) // as stops for LAMP, see kelvin.js
int curveOf[33];
float curveShare[33];
int curveCount = 0;

float encode(float v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1.0 / 2.4) - 0.055; }
float decode(float v) { return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
${LIGHT_OF}
vec3 decode3(vec3 c) { return vec3(decode(c.r), decode(c.g), decode(c.b)); }
float bend(float t, float s) { return s * t / (1.0 + (s - 1.0) * t); }
float top(vec3 c) { return max(c.r, max(c.g, c.b)); }
float low(vec3 c) { return min(c.r, min(c.g, c.b)); }
vec3 cbrt3(vec3 c) { return sign(c) * pow(abs(c), vec3(1.0 / 3.0)); }
vec3 toLab(vec3 c) { return LAB * cbrt3(LMS * c); }
vec3 toLight(vec3 c) { vec3 v = LAB_BACK * c; return LMS_BACK * (v * v * v); }
float stops(float y) { return log2(max(y, 0.0) + ${FLOOR}); }
vec3 photo(vec2 uv) { return textureLod(u_img, uv, u_lod).rgb; }

float hash(uvec2 p) {
  uint h = p.x * 1664525u + p.y * 1013904223u;
  h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15; h *= 0x846ca68bu; h ^= h >> 16;
  return float(h) / 4294967295.0;
}
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  uvec2 u = uvec2(ivec2(i) + 65536);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(u), hash(u + uvec2(1, 0)), f.x), mix(hash(u + uvec2(0, 1)), hash(u + uvec2(1, 1)), f.x), f.y) * 2.0 - 1.0;
}

float maskAt(vec4 a, vec4 b, vec2 uv) {
  vec2 p = uv * u_side;
  float m;
  if (b.x < 0.5) m = textureLod(u_brush, vec3(uv, a.x), 0.0).r;
  else if (b.x < 1.5) { vec2 d = a.zw - a.xy; m = 1.0 - smoothstep(0.0, 1.0, dot(p - a.xy, d) / max(dot(d, d), 1e-8)); }
  else {
    vec2 d = p - a.xy; float c = cos(b.z), s = sin(b.z);
    m = 1.0 - smoothstep(1.0 - b.w, 1.002, length(vec2(c * d.x + s * d.y, c * d.y - s * d.x) / a.zw));
  }
  return b.y > 0.5 ? 1.0 - m : m;
}

float gather(vec2 uv) {
  float shown = 0.0;
  for (int k = 0; k < u_used; k++) S[k] = texelFetch(u_set, ivec2(k, 0), 0);
  for (int k = u_used; k < 18; k++) S[k] = vec4(0.0);
  if (S[5].y >= 0.0) { curveOf[0] = int(S[5].y); curveShare[0] = 1.0; curveCount = 1; }
  for (int i = 1; i <= u_masks; i++) {
    float m = maskAt(texelFetch(u_set, ivec2(18, i), 0), texelFetch(u_set, ivec2(19, i), 0), uv);
    if (i - 1 == u_show) shown = m;
    if (m <= 0.0) continue;
    float row = texelFetch(u_set, ivec2(5, i), 0).y;
    if (row >= 0.0) { curveOf[curveCount] = int(row); curveShare[curveCount] = m; curveCount++; }
    for (int k = 0; k < u_used; k++) S[k] += texelFetch(u_set, ivec2(k, i), 0) * m;
  }
  if (u_masks > 0) {
    for (int k = 0; k < 14; k++) S[k] = clamp(S[k], -1.0, 1.0);
    for (int k = 14; k < 17; k++) S[k].w = clamp(S[k].w, -4.0, 4.0);
    fade = max(fade, 0.0); S[4] = max(S[4], 0.0);
  }
  return shown;
}

// Places that look alike are averaged: a place is a pixel and its four neighbours.
vec3 denoise(vec2 uv, vec3 c) {
  float l = dot(c, u_luma);
  if (noise > 0.0) {
    const vec2 PLUS[5] = vec2[5](vec2(0.0), vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0));
    // The square around it once, instead of every place five times.
    float px[81];
    for (int y = 0; y < 9; y++) for (int x = 0; x < 9; x++) px[y * 9 + x] = dot(photo(uv + vec2(x - 4, y - 4) * u_texel), u_luma);
    float alike = 0.012 + 0.085 * noise, sum = 0.0, weight = 0.0;
    for (int y = 1; y < 8; y++) for (int x = 1; x < 8; x++) {
      int at = y * 9 + x;
      float a = px[at] - px[40], b = px[at + 1] - px[41], c1 = px[at - 1] - px[39], e = px[at + 9] - px[49], f = px[at - 9] - px[31];
      float d = (a * a + b * b + c1 * c1 + e * e + f * f) / 5.0, i = float(x - 4), j = float(y - 4);
      float w = exp(-max(d - alike * alike * 0.35, 0.0) / (alike * alike) - (i * i + j * j) / 14.0);
      sum += px[at] * w; weight += w;
    }
    float d = (sum / weight - l) * min(1.0, noise * 2.0);
    c += d; l += d;
  }
  if (noiseColour > 0.0) {
    vec3 sum = vec3(0.0), own = c - l; float weight = 0.0;
    for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
      vec3 n = textureLod(u_img, uv + vec2(x, y) * u_texel * 2.5, max(u_lod, 1.0)).rgb;
      float nl = dot(n, u_luma), d = (nl - l) / 0.12;
      vec3 e = ((n - nl) - own) / (0.06 + 0.24 * noiseColour);
      float w = exp(-d * d - dot(e, e) - float(x * x + y * y) / 9.0);
      sum += (n - nl) * w; weight += w;
    }
    if (weight > 1e-6) c = mix(own, sum / weight, min(1.0, noiseColour * 2.0)) + l;
  }
  return c;
}

// Only brightness, and it stays between its neighbours, or nearly: no halos.
vec3 sharpen(vec2 uv, vec3 c) {
  const float W[3] = float[3](0.375, 0.25, 0.0625);
  float l = dot(c, u_luma), blur = 0.0, lo = l, hi = l;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    float n = dot(photo(uv + vec2(i, j) * u_texel), u_luma);
    blur += n * W[abs(i)] * W[abs(j)];
    if (abs(i) + abs(j) == 1) { lo = min(lo, n); hi = max(hi, n); }
  }
  float d = l - blur, k = smoothstep(0.0, 0.006 + 0.05 * noise, abs(d)), room = 0.015 + 0.1 * (hi - lo);
  return max(c + clamp(l + d * k * sharpness * 2.4, lo - room, hi + room) - l, 0.0);
}

vec3 defringe(vec2 uv, vec3 c) {
  float lo = 1.0, hi = 0.0;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 0.785398, l = dot(photo(uv + vec2(cos(a), sin(a)) * (i < 8 ? 2.0 : 5.0) * u_texel), u_luma);
    lo = min(lo, l); hi = max(hi, l);
  }
  float edge = smoothstep(0.12, 0.4, hi - lo);
  c.rb -= max(min(c.r, c.b) - c.g, 0.0) * edge * u_purple;
  c.g -= max(c.g - max(c.r, c.b), 0.0) * edge * u_green;
  return c;
}

float lightAndShade(float x, float head) {
  float near = smoothstep(-1.6, 0.4, x - head);
  float h = smoothstep(-4.0, -0.8, x) * (1.0 - 0.6 * near) * (highlights < 0.0 ? 1.5 : 0.9);
  float s = (1.0 - smoothstep(-7.0, -1.2, x)) * (shadows > 0.0 ? 2.2 : 1.8);
  return highlights * h + shadows * s;
}

vec4 curve(int row, float v) {
  float x = clamp(v, 0.0, 1.0) * 1023.0, n = floor(x);
  return mix(texelFetch(u_curves, ivec2(int(n), row), 0), texelFetch(u_curves, ivec2(min(int(n) + 1, 1023), row), 0), x - n);
}

float shoulder(float v, float white) { return v > GREY ? GREY + (1.0 - GREY) * bend(min((v - GREY) / (white - GREY), 1.0), (white - GREY) / (1.0 - GREY)) : v; }
// Light from a sensor is flat; this curve was fitted to files from seven cameras: to how
// Diego Studio showed them before 0.11, and to macOS and the cameras' own JPEGs. Each colour
// gets its own, as in a camera: that gives reds their depth. Not u_plain: RAW as it was
// before 0.11, for the edits made then. None of that may change.
float develop(float v) {
  if (!u_plain) { float g = pow(encode(clamp(v, 0.0, 1.0)), 1.75); return decode(g + 0.35 * g * g * (1.0 - g)) + min(v, 0.0); }
  float g = pow(encode(clamp(v, 0.0, 1.0)), 1.33); return decode(g + 0.7 * g * (1.0 - g)) + min(v, 0.0);
}

float tone(float light) {
  float g = encode(max(light, 0.0));
  if (blacks != 0.0 && g < PIVOT) {
    float from = -blacks * 0.12;
    g = PIVOT - PIVOT * bend(min((PIVOT - g) / (PIVOT - from), 1.0), (PIVOT - from) / PIVOT);
  }
  if (contrast != 0.0) {
    float m = exp2(contrast);
    g = g < PIVOT ? PIVOT * bend(g / PIVOT, 1.0 / m) : PIVOT + (1.0 - PIVOT) * bend((g - PIVOT) / (1.0 - PIVOT), m);
  }
  if (brightness != 0.0) g = bend(g, exp2(brightness * 1.4));
  g = mix(g, g * 0.82 + 0.12, fade);
  for (int i = 0; i < curveCount; i++) g = mix(g, curve(curveOf[i], g).a, curveShare[i]);
  return g;
}

// The brightest and the darkest colour get the curve and the third stays where it
// was between them, so a colour does not turn into another one.
vec3 stretch(vec3 c, float a, float b) {
  float hi = top(c), lo = low(c);
  return hi - lo < 1e-6 ? vec3(a) : b + (a - b) * ((c - lo) / (hi - lo));
}
vec3 toneColour(vec3 c, float white) {
  c = stretch(c, shoulder(top(c), white), shoulder(low(c), white));
  if (u_raw) { c = TO_RAW * c; c = FROM_RAW * vec3(develop(c.r), develop(c.g), develop(c.b)); }
  if (blacks == 0.0 && contrast == 0.0 && brightness == 0.0 && fade == 0.0 && curveCount == 0) return c;
  return stretch(c, decode(tone(top(c))), decode(tone(low(c))) + min(low(c), 0.0));
}

vec3 colour(vec3 light, vec2 at) {
  vec3 c = toLab(light);
  float strength = length(c.yz);
  if (strength > 1e-5) {
    float hue = atan(c.z, c.y) * 180.0 / PI;
    if (hue < HUES[0]) hue += 360.0;
    float turn = hueTurn * 180.0, more = 1.0 + saturation;
    int i = 7;
    for (int n = 0; n < 7; n++) if (hue < HUES[n + 1]) { i = n; break; }
    vec3 m = mix(S[6 + i], S[6 + (i + 1) % 8], smoothstep(HUES[i], HUES[i + 1], hue)).xyz;
    turn += m.x * 35.0;
    more *= 1.0 + m.y;
    c.x *= exp2(m.z * 0.7 * smoothstep(0.0, 0.1, strength));
    float skin = vibrance > 0.0 ? 1.0 - 0.5 * (1.0 - smoothstep(15.0, 40.0, abs(hue - 55.0))) : 1.0;
    more *= 1.0 + vibrance * (1.0 - smoothstep(0.05, 0.3, strength)) * skin;
    if (turn != 0.0) { float s = sin(turn * PI / 180.0), k = cos(turn * PI / 180.0); c.yz = vec2(c.y * k - c.z * s, c.y * s + c.z * k); }
    c.yz *= more;
  }
  float y = pow(clamp(c.x, 0.0, 1.0), exp2(-balance));
  c += (S[14] * (1.0 - y) * (1.0 - y) + S[15] * 2.6 * y * (1.0 - y) + S[16] * y * y + S[17]).zxy;
  if (grain > 0.0) {
    float g = 0.62 * cloud(at * 1100.0) + 0.5 * cloud(at * 2300.0 + vec2(17.0, 31.0)), l = clamp(c.x, 0.0, 1.0);
    c.x += g * grain * 0.4 * sqrt(l * (1.0 - l)); // as in film: none in pure black and white
  }
  return toLight(vec3(clamp(c.x, 0.0, 1.0), c.yz));
}

bool fits(vec3 c) { return low(c) >= -0.0005 && top(c) <= 1.0005; }
// A colour that does not fit gets weaker until it does, and keeps its brightness and kind.
vec3 fit(vec3 c) {
  vec3 r = u_out * c;
  if (!fits(r)) {
    vec3 l = toLab(c);
    if (l.x >= 1.0) return vec3(1.0);
    float good = 0.0, bad = 1.0;
    for (int i = 0; i < 12; i++) {
      float k = (good + bad) * 0.5;
      if (fits(u_out * toLight(vec3(l.x, l.yz * k)))) good = k; else bad = k;
    }
    r = u_out * toLight(vec3(l.x, l.yz * good));
  }
  r = clamp(r, 0.0, 1.0);
  return vec3(encode(r.r), encode(r.g), encode(r.b));
}

// Between the pixels, from the 16 around it: sharper than from 4. It stays between
// the nearest four, so edges get no halos.
vec4 between(sampler2D img, vec2 uv) {
  ivec2 size = textureSize(img, 0);
  vec2 p = uv * vec2(size) - 0.5, i = floor(p), t = p - i, t2 = t * t, t3 = t2 * t;
  vec2 k[4] = vec2[4](-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1.0, -1.5 * t3 + 2.0 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2);
  vec4 sum = vec4(0.0), lo = vec4(1e9), hi = vec4(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec4 n = texelFetch(img, clamp(ivec2(i) + ivec2(x, y) - 1, ivec2(0), size - 1), 0);
    sum += n * k[x].x * k[y].y;
    if ((x == 1 || x == 2) && (y == 1 || y == 2)) { lo = min(lo, n); hi = max(hi, n); }
  }
  return clamp(sum, lo, hi);
}

void main() {
  vec2 uv = u_bake ? gl_FragCoord.xy * u_texel : u_origin + u_ax * v_uv.x + u_ay * v_uv.y;
  if (u_warp && !u_bake) {
    uv /= u_w.x + u_w.y * v_uv.x + u_w.z * v_uv.y;
    vec2 d = (uv - 0.5) * u_bend.yz;
    uv = 0.5 + (uv - 0.5) * (1.0 + u_bend.x * min(1.0, dot(d, d)));
  }
  vec4 s = u_first >= 0 ? texelFetch(u_img, ivec2(uv / u_texel) - ivec2(0, u_first), 0) : u_sharp ? between(u_img, uv) : texture(u_img, uv);
  if (u_ready) s.rgb = between(u_detailed, uv).rgb;
  if (u_edges && any(greaterThan(abs(uv - 0.5), vec2(0.5)))) { o = vec4(0.0); return; }
  vec2 at = u_part.xy + v_uv * u_part.zw; // position in the whole photo
  float shown = gather(uv);

  // Detail, in the file's own numbers: there noise is about as strong everywhere.
  vec3 c = s.rgb;
  if (!u_ready) {
    if (noise > 0.0 || noiseColour > 0.0) c = denoise(uv, c);
    if (sharpness > 0.0) c = sharpen(uv, c);
    if (u_purple > 0.0 || u_green > 0.0) c = defringe(uv, c);
  }
  c = max(c, 0.0);
  if (u_bake) { o = vec4(min(c, 1.0), 1.0); return; }
  if (u_raw) c = (u_plain ? vec3(lightOf(c.r), lightOf(c.g), lightOf(c.b)) : pow(c, vec3(2.2))) * u_base; else c = decode3(c);
  c = u_from * c;

  // Light. A colour can be a little below 0 here, see toneColour().
  // head: stops between the white of a screen and the brightest there is. For RAW that is
  // where the sensor is full, so nothing it saw is cut off. Not u_plain: only a part of it.
  float gain = exposure * 2.0, head = max(gain, 0.0) + (u_raw ? log2(u_base) * (u_plain ? 1.0 : 0.6) : 0.0), ev = gain;
  if (u_local) {
    vec2 fine = texture(u_fine, uv).rg;
    vec4 wide = texture(u_coarse, uv);
    float own = stops(dot(c, LUMA)), base = wide.x * own + wide.y;
    if (dehaze != 0.0) {
      float haze = clamp(wide.z * own + wide.w, 0.0, 1.0);
      c = dehaze > 0.0 ? max((c - u_air) / max(1.0 - 0.92 * dehaze * haze, 0.12) + u_air, 0.0) : mix(c, u_air, -dehaze * (0.15 + 0.45 * haze));
    }
    float small = clamp(own - fine.x * own - fine.y, -2.0, 2.0), large = clamp(own - base, -2.0, 2.0);
    // Less in the deepest shadows, where it is mostly noise.
    ev += smoothstep(-9.5, -5.0, base) * (small * texture_ * (texture_ > 0.0 ? 1.3 : 0.85) + large * clarity * (clarity > 0.0 ? 0.7 : 0.6));
    ev += lightAndShade(base + gain, head);
  }
  if (u_corners != 0.0) { vec2 d = (uv - 0.5) * u_bend.yz; ev += u_corners * 1.5 * dot(d, d); }
  if (u_vignette != 0.0) {
    vec2 q = (at - 0.5) * (u_size / max(u_size.x, u_size.y)) * 2.0;
    ev -= u_vignette * smoothstep(0.25, 1.35, length(q)) * (u_vignette > 0.0 ? 3.0 : 2.0);
  }
  if (kelvin != vec3(0.0)) c = LAMP_BACK * (LAMP * c * exp2(kelvin));
  if (temperature != 0.0 || tint != 0.0) c = CONES_BACK * (CONES * c * exp2(temperature * WARM + tint * PINK));
  c *= exp2(ev);

  // Tone: from here on 1 is the white of a screen.
  c = toneColour(c, exp2(head - whites));
  if (curveCount > 0) { // in sRGB's red, green and blue; what is outside them stays outside
    c = TO_SRGB * c;
    for (int i = 0; i < curveCount; i++) {
      vec3 g = clamp(c, 0.0, 1.0);
      g = vec3(encode(g.r), encode(g.g), encode(g.b));
      vec3 t = mix(g, vec3(curve(curveOf[i], g.r).r, curve(curveOf[i], g.g).g, curve(curveOf[i], g.b).b), curveShare[i]);
      if (t != g) c += decode3(t) - decode3(g);
    }
    c = FROM_SRGB * c;
  }
  bool recolours = saturation != 0.0 || vibrance != 0.0 || hueTurn != 0.0 || grain > 0.0;
  for (int k = 6; k < u_used; k++) recolours = recolours || S[k].xyz != vec3(0.0);
  if (recolours) c = colour(c, at * u_size / max(u_size.x, u_size.y));
  c = fit(c);

  if (u_clipping) { // judged at 8 bits, as in the exported file
    if (top(c) >= 254.5 / 255.0) c = vec3(0.9, 0.1, 0.1);
    else if (top(c) < 0.5 / 255.0) c = vec3(0.1, 0.3, 1.0);
  }
  if (u_show >= 0) c = mix(c, vec3(0.9, 0.1, 0.1), shown * 0.55);
  o = vec4(c, s.a);
}`;
