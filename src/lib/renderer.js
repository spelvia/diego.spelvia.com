import { buildLUT, LUT_SIZE } from './curves.js';
import { localMaps } from './local.js';
import { MASK_SLIDERS, MAX_MASKS, paint, isFlat, mostMasks } from './masks.js';
import { letGo, shrinkRgb } from './pixels.js';
import { NO_SPOTS, findSource, heal, windowOf } from './heal.js';
import { isStraight, mapPoint } from './geometry.js';
import { GRADING, MIXER, gradingValues, mixerValues } from './colour.js';
import { FRAG2, WIDTH, around, hasDetail, looksAround, pack, spaces } from './process2.js';

// WebGL2 renderer: one fragment shader does geometry (via the map of geometry.js)
// and every adjustment, so slider changes stay fast on large photos. There are two
// of them: a photo keeps the one it was edited with (adj.process), see process2.js.

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5); // y down
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
// The grain hash needs full 32-bit integers. Fragment-shader ints default to
// mediump, which phone GPUs may run as 16-bit, collapsing the hash to 0.
precision highp int;
uniform highp sampler2D u_img, u_curve;
uniform float u_base;   // default exposure gain; above 1 only for RAW
uniform bool u_raw, u_curved, u_clipping, u_edges;
uniform vec2 u_origin, u_ax, u_ay, u_texel, u_size;
uniform bool u_warp;
uniform vec3 u_w, u_bend;  // tilt; lens correction and the photo's size, corners at 1
uniform float u_corners, u_purple, u_green;
uniform vec4 u_part;    // the part of the photo being drawn: x, y, w, h (0..1)
uniform float u_exposure, u_brightness, u_contrast, u_highlights, u_shadows, u_whites, u_blacks,
  u_saturation, u_vibrance, u_temperature, u_tint, u_hue, u_fade,
  u_vignette, u_grain, u_sharpen, u_gradeBalance,
  u_texture, u_clarity, u_dehaze, u_noise, u_noiseColour;
uniform bool u_local;
uniform sampler2D u_fine, u_coarse; // surroundings of each pixel, see local.js
uniform vec3 u_air;     // colour of the haze
uniform float u_lod;    // mip level being shown: 0 at 100% and closer
uniform float u_gain;   // brings stored values to the scale of those maps
uniform int u_masks, u_show;        // how many, and which one to paint red (-1: none)
uniform vec4 u_maskA[8], u_maskB[8]; // see setMasks()
uniform vec4 u_delta[32];           // four per mask, in the order of MASK_SLIDERS
uniform vec2 u_side;                // photo size, long side 1
uniform highp sampler2DArray u_brush;
uniform bool u_mixed, u_graded;
uniform vec3 u_mix[8];    // hue, saturation, brightness for each of HUES
uniform vec3 u_zone[4];   // shadows, midtones, highlights, all
uniform float u_lift[4];
in vec2 v_uv;
out vec4 o;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// Centres of the colour mixer's ranges, in degrees; the last one is red again.
const float HUES[9] = float[9](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 280.0, 320.0, 360.0);

vec3 mixer(vec3 c) {
  float top = max(c.r, max(c.g, c.b)), low = min(c.r, min(c.g, c.b)), chroma = top - low;
  if (chroma < 1e-4) return c; // grey has no hue
  float h = top == c.r ? (c.g - c.b) / chroma : top == c.g ? (c.b - c.r) / chroma + 2.0 : (c.r - c.g) / chroma + 4.0;
  h = mod(h * 60.0 + 360.0, 360.0);
  vec3 m = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (h >= HUES[i] && h <= HUES[i + 1]) {
      m = mix(u_mix[i], u_mix[(i + 1) % 8], smoothstep(0.0, 1.0, (h - HUES[i]) / (HUES[i + 1] - HUES[i])));
      break;
    }
  }
  float L = dot(c, LUMA);
  if (m.x != 0.0) { // turn the hue, keep the brightness
    float k = mod(h + m.x * 40.0 + 360.0, 360.0) / 60.0;
    c = low + chroma * clamp(vec3(abs(k - 3.0) - 1.0, 2.0 - abs(k - 2.0), 2.0 - abs(k - 4.0)), 0.0, 1.0);
    c += L - dot(c, LUMA);
  }
  c = max(mix(vec3(L), c, 1.0 + m.y), 0.0);
  // Near-greys barely have a colour, so their brightness barely moves.
  float g = exp2(abs(m.z) * 1.2 * smoothstep(0.0, 0.35, chroma / top));
  return m.z < 0.0 ? c / g : 1.0 - pow(1.0 - min(c, 1.0), vec3(g));
}

vec3 grade(vec3 c) {
  float L = pow(clamp(dot(c, LUMA), 0.0, 1.0), exp2(-u_gradeBalance));
  vec4 w = vec4((1.0 - L) * (1.0 - L), 3.0 * L * (1.0 - L), L * L, 1.0);
  for (int i = 0; i < 4; i++) c += (u_zone[i] + u_lift[i]) * w[i];
  return c;
}

vec3 hueRotate(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float ca = cos(a);
  return c * ca + cross(k, c) * sin(a) + k * dot(k, c) * (1.0 - ca);
}

// Integer hash: stable for any coordinate size (a float hash loses precision
// on large exports).
float hash(uvec2 p) {
  uint h = p.x * 1664525u + p.y * 1013904223u;
  h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15; h *= 0x846ca68bu; h ^= h >> 16;
  return float(h) / 4294967295.0;
}

// Smooth value noise. Grain cells are tied to the image, not to output
// pixels, so the preview and a full-resolution export get the same grain.
float grainNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  uvec2 u = uvec2(ivec2(i) + 65536);
  float a = hash(u), b = hash(u + uvec2(1, 0)), c = hash(u + uvec2(0, 1)), d = hash(u + uvec2(1, 1));
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Noise reduction: average pixels that look alike. It works on the photo's own
// pixels, so zoomed out, where noise is already averaged away, it changes little.
vec3 denoise(vec2 uv, vec3 c) {
  float L = dot(c, LUMA);
  if (u_noise > 0.0) {
    float alike = 0.02 + 0.13 * u_noise, sum = L, weight = 1.0;
    for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
      if (x == 0 && y == 0) continue;
      float n = dot(textureLod(u_img, uv + vec2(x, y) * u_texel, u_lod).rgb, LUMA), d = (n - L) / alike;
      float w = exp(-d * d - float(x * x + y * y) / 9.0);
      sum += n * w; weight += w;
    }
    c += (sum / weight - L) * min(1.0, u_noise * 2.0);
    L = dot(c, LUMA);
  }
  if (u_noiseColour > 0.0) {
    // Colour blotches are larger, and the eye misses little when colour is soft.
    vec3 sum = vec3(0.0); float weight = 0.0;
    for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
      vec3 n = textureLod(u_img, uv + vec2(x, y) * u_texel * 2.5, max(u_lod, 1.0)).rgb;
      float l = dot(n, LUMA), d = (l - L) / 0.12;
      // Real colour edges differ by more than noise does.
      vec3 e = ((n - l) - (c - L)) / (0.06 + 0.24 * u_noiseColour);
      float w = exp(-d * d - dot(e, e) - float(x * x + y * y) / 9.0);
      sum += (n - l) * w; weight += w;
    }
    if (weight > 0.0) c = L + mix(c - L, sum / weight, min(1.0, u_noiseColour * 2.0));
  }
  return c;
}

// Slider values at this pixel: the main ones plus those of each mask.
float a_exposure, a_contrast, a_highlights, a_shadows, a_whites, a_blacks, a_temperature, a_tint, a_saturation, a_texture, a_clarity, a_dehaze, a_sharpen;

float maskAt(int i, vec2 uv) {
  vec4 a = u_maskA[i], b = u_maskB[i];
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

// Returns the strength of the mask whose area is being shown.
float blendMasks(vec2 uv) {
  vec4 d[4] = vec4[4](vec4(0.0), vec4(0.0), vec4(0.0), vec4(0.0));
  float shown = 0.0;
  for (int i = 0; i < u_masks; i++) {
    float m = maskAt(i, uv);
    if (i == u_show) shown = m;
    for (int k = 0; k < 4; k++) d[k] += u_delta[i * 4 + k] * m;
  }
  a_exposure = clamp(u_exposure + d[0].x, -1.0, 1.0);
  a_contrast = clamp(u_contrast + d[0].y, -1.0, 1.0);
  a_highlights = clamp(u_highlights + d[0].z, -1.0, 1.0);
  a_shadows = clamp(u_shadows + d[0].w, -1.0, 1.0);
  a_whites = clamp(u_whites + d[1].x, -1.0, 1.0);
  a_blacks = clamp(u_blacks + d[1].y, -1.0, 1.0);
  a_temperature = clamp(u_temperature + d[1].z, -1.0, 1.0);
  a_tint = clamp(u_tint + d[1].w, -1.0, 1.0);
  a_saturation = clamp(u_saturation + d[2].x, -1.0, 1.0);
  a_texture = clamp(u_texture + d[2].y, -1.0, 1.0);
  a_clarity = clamp(u_clarity + d[2].z, -1.0, 1.0);
  a_dehaze = clamp(u_dehaze + d[2].w, -1.0, 1.0);
  a_sharpen = clamp(u_sharpen + d[3].x, 0.0, 1.0);
  return shown;
}

// Texture and clarity push a pixel away from its surroundings (or toward them);
// dehaze removes the airlight, or adds it.
vec3 local(vec2 uv, vec3 c) {
  vec4 wide = texture(u_coarse, uv);
  vec2 fine = texture(u_fine, uv).rg;
  vec3 q = c * u_gain;
  float I = dot(q, LUMA);
  float r1 = (I + 0.03) / (max(fine.x * I + fine.y, 0.0) + 0.03), r2 = (I + 0.03) / (max(wide.x * I + wide.y, 0.0) + 0.03);
  if (a_dehaze != 0.0) {
    float haze = clamp(wide.z * I + wide.w, 0.0, 1.0);
    if (a_dehaze > 0.0) {
      float t = max(1.0 - 0.9 * a_dehaze * haze, 0.15);
      q = max((q - u_air) / t + u_air, 0.0);
    } else q = mix(q, u_air, -a_dehaze * (0.25 + 0.5 * haze));
  }
  float k1 = a_texture * (a_texture > 0.0 ? 1.6 : 0.9), k2 = a_clarity * (a_clarity > 0.0 ? 1.1 : 0.7);
  return q * clamp(pow(r1, k1) * pow(r2, k2), 0.25, 4.0) / u_gain;
}

// Purple and green fringes: that colour is taken out, but only beside a hard edge.
vec3 defringe(vec2 uv, vec3 c) {
  float lo = 1.0, hi = 0.0;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 0.785398, r = i < 8 ? 2.0 : 5.0;
    float l = dot(textureLod(u_img, uv + vec2(cos(a), sin(a)) * r * u_texel, u_lod).rgb, LUMA);
    lo = min(lo, l); hi = max(hi, l);
  }
  float edge = smoothstep(0.12, 0.4, hi - lo);
  c.rb -= max(min(c.r, c.b) - c.g, 0.0) * edge * u_purple;
  c.g -= max(c.g - max(c.r, c.b), 0.0) * edge * u_green;
  return c;
}

void main() {
  vec2 uv = u_origin + u_ax * v_uv.x + u_ay * v_uv.y;
  if (u_warp) {
    uv /= u_w.x + u_w.y * v_uv.x + u_w.z * v_uv.y;
    vec2 d = (uv - 0.5) * u_bend.yz;
    uv = 0.5 + (uv - 0.5) * (1.0 + u_bend.x * min(1.0, dot(d, d)));
  }
  vec2 at = u_part.xy + v_uv * u_part.zw; // position in the whole photo
  vec4 s = texture(u_img, uv);
  if (u_edges && any(greaterThan(abs(uv - 0.5), vec2(0.5)))) { o = vec4(0.0); return; } // beside a tilted photo
  vec3 c = s.rgb;
  float shown = blendMasks(uv);
  if (u_noise > 0.0 || u_noiseColour > 0.0) c = denoise(uv, c);

  if (a_sharpen > 0.0) {
    vec2 dx = vec2(u_texel.x, 0.0), dy = vec2(0.0, u_texel.y);
    vec3 blur = (texture(u_img, uv + dx).rgb + texture(u_img, uv - dx).rgb +
                 texture(u_img, uv + dy).rgb + texture(u_img, uv - dy).rgb) * 0.25;
    vec3 edge = s.rgb - blur;
    // With noise reduction on, do not sharpen the noise back in.
    if (u_noise > 0.0) edge *= smoothstep(0.0, 0.1 * u_noise, abs(dot(edge, LUMA)));
    c = clamp(c + edge * a_sharpen * 3.0, 0.0, 1.0);
  }
  if (u_purple > 0.0 || u_green > 0.0) c = defringe(uv, c);
  if (u_local) c = local(uv, c);

  // Exposure and white balance in linear light.
  c = pow(c, vec3(2.2));
  c *= u_base * exp2(a_exposure * 2.0);
  if (u_corners != 0.0) { vec2 d = (uv - 0.5) * u_bend.yz; c *= exp2(u_corners * 1.5 * dot(d, d)); }
  c *= vec3(1.0 + a_temperature * 0.3 + a_tint * 0.1, 1.0 - a_tint * 0.2, 1.0 - a_temperature * 0.3 + a_tint * 0.1);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));

  // RAW keeps highlights above white. Highlights < 0 pulls them back into range.
  if (u_base > 1.0 && a_highlights < 0.0) {
    float top = pow(u_base, 1.0 / 2.2), m = max(c.r, max(c.g, c.b));
    if (m > 0.6) c *= mix(1.0, (0.6 + 0.4 * (min(m, top) - 0.6) / (top - 0.6)) / m, -a_highlights);
  }

  // Default RAW contrast. Sensor data is flat; this curve was fitted to how
  // macOS renders files from seven cameras.
  if (u_raw) {
    c = pow(clamp(c, 0.0, 1.0), vec3(1.75));
    c += 0.35 * c * c * (1.0 - c);
  }

  // Tone.
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 - u_brightness * 0.5));
  float L = dot(c, LUMA);
  c += a_shadows * 0.45 * pow(1.0 - L, 3.0) * (a_shadows > 0.0 ? vec3(1.0) : c * 2.0);
  c += a_highlights * 0.45 * pow(L, 3.0) * (a_highlights < 0.0 ? max(c, 0.0) * 2.0 : vec3(1.0));
  // Whites and blacks move the end points: + is brighter, - is darker.
  float white = 1.0 - a_whites * 0.25, black = a_blacks * -0.15;
  c = (c - black) / (white - black);
  float k = a_contrast > 0.0 ? 1.0 + a_contrast * 1.5 : 1.0 + a_contrast;
  c = (c - 0.5) * k + 0.5;
  c = mix(c, c * 0.82 + 0.12, u_fade);
  c = clamp(c, 0.0, 1.0);

  if (u_curved) {
    vec3 t = (c * float(1023) + 0.5) / float(1024);
    c = vec3(texture(u_curve, vec2(t.r, 0.5)).r, texture(u_curve, vec2(t.g, 0.5)).g, texture(u_curve, vec2(t.b, 0.5)).b);
  }

  // Colour. The mixer comes before saturation, so it also shapes black and white.
  if (u_mixed) c = mixer(c);
  L = dot(c, LUMA);
  c = mix(vec3(L), c, 1.0 + a_saturation);
  float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  c = mix(vec3(L), c, 1.0 + u_vibrance * (1.0 - clamp(sat, 0.0, 1.0)));
  if (u_hue != 0.0) c = hueRotate(c, u_hue * 3.14159265);
  if (u_graded) c = grade(clamp(c, 0.0, 1.0));

  // Effects.
  if (u_vignette != 0.0) {
    vec2 p = (at - 0.5) * vec2(u_size.x / max(u_size.x, u_size.y), u_size.y / max(u_size.x, u_size.y)) * 2.0;
    float m = smoothstep(0.35, 1.25, length(p));
    c = u_vignette > 0.0 ? c * (1.0 - m * u_vignette) : mix(c, vec3(1.0), m * -u_vignette);
  }
  if (u_grain > 0.0) {
    // About 1000 grains across the long side, whatever the output size.
    vec2 p = at * u_size / max(u_size.x, u_size.y) * 1000.0;
    c += (grainNoise(p) - 0.5) * u_grain * 0.4;
  }

  c = clamp(c, 0.0, 1.0);
  if (u_clipping) { // judged at 8 bits, as in the exported file
    if (max(c.r, max(c.g, c.b)) >= 254.5 / 255.0) c = vec3(0.9, 0.1, 0.1);
    else if (max(c.r, max(c.g, c.b)) < 0.5 / 255.0) c = vec3(0.1, 0.3, 1.0);
  }
  if (u_show >= 0) c = mix(c, vec3(0.9, 0.1, 0.1), shown * 0.55);
  o = vec4(c, s.a);
}`;

const BASIC = [
  { group: 'Light', items: [
    ['exposure', 'Exposure'], ['brightness', 'Brightness'], ['contrast', 'Contrast'],
    ['highlights', 'Highlights'], ['shadows', 'Shadows'],
    ['whites', 'Whites'], ['blacks', 'Blacks'], ['fade', 'Fade', 0, 100],
  ] },
  { group: 'Colour', items: [
    ['temperature', 'Temperature'], ['tint', 'Tint'], ['saturation', 'Saturation'],
    ['vibrance', 'Vibrance'], ['hue', 'Hue'],
  ] },
  { group: 'Effects', items: [
    ['texture', 'Texture'], ['clarity', 'Clarity'], ['dehaze', 'Dehaze'],
    ['vignette', 'Vignette'], ['grain', 'Grain', 0, 100],
  ] },
  { group: 'Detail', items: [
    ['sharpen', 'Sharpen', 0, 100], ['noise', 'Noise reduction', 0, 100], ['noiseColour', 'Colour noise', 0, 100],
  ] },
];

export const ADJUSTMENTS = [BASIC[0], BASIC[1], { group: 'Mixer', items: MIXER }, { group: 'Grading', items: GRADING }, BASIC[2], BASIC[3]];

export const NEUTRAL = Object.freeze(Object.fromEntries(
  ADJUSTMENTS.flatMap((g) => g.items.map(([k]) => [k, 0])),
));

/** Allowed [min, max] of each slider. */
export const RANGES = Object.freeze(Object.fromEntries(
  ADJUSTMENTS.flatMap((g) => g.items.map(([k, , min = -100, max = 100]) => [k, [min, max]])),
));

// Sliders that are one shader number each.
const SLIDERS = [...BASIC.flatMap((g) => g.items.map(([k]) => k)), 'gradeBalance'];

// Masks that change something, or whose area is being shown.
const activeMasks = (adj, show) => (adj.masks ?? []).filter((m) => (m.on && !isFlat(m)) || m.id === show).slice(0, mostMasks(adj.process));

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

/** { maxTexture, deep }: the largest photo side, 0 without WebGL 2, and whether it can draw more than 10 bits per channel. */
export function graphics() {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  if (!gl) return { maxTexture: 0, deep: false };
  const out = { maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE), deep: !!(gl.getExtension('EXT_texture_norm16') || gl.getExtension('EXT_color_buffer_float')) };
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return out;
}

export function createRenderer(canvas, { preserve = false } = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: preserve,
  });
  if (!gl) throw new Error('WebGL 2 is not available in this browser.');

  const programs = {};
  let now = null; // the program in use: { prog, places }
  const u = (name) => (now.places[name] ??= gl.getUniformLocation(now.prog, name));
  function use(process) {
    if (now && now === programs[process]) return;
    if (!programs[process]) {
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, process === 2 ? FRAG2 : FRAG));
      gl.bindAttribLocation(prog, 0, 'a_pos');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      programs[process] = { prog, places: {} };
    }
    now = programs[process];
    gl.useProgram(now.prog);
  }

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const tex = gl.createTexture();
  let texSize = [1, 1], aspect = 1;
  let base = 1, raw = 0; // raw: how a RAW photo starts, 1 or 2, see light.js; 0 for other photos
  // How the photo is stored: RAW in 10 bits, or 16 for an export, anything else in 8.
  const norm16 = gl.getExtension('EXT_texture_norm16');
  const BYTES = { type: gl.UNSIGNED_BYTE, make: (n) => new Uint8Array(n * 4), top: 255 };
  const TEN = { type: gl.UNSIGNED_INT_2_10_10_10_REV, make: (n) => new Uint32Array(n), top: 1023 };
  // Without 16-bit integers, half floats: as large, and finer than 10 bits everywhere.
  const DEEP = norm16 ? { type: gl.UNSIGNED_SHORT, make: (n) => new Uint16Array(n * 4), top: 65535, photo: norm16.RGBA16_EXT, target: norm16.RGBA16_EXT }
    : gl.getExtension('EXT_color_buffer_float') ? { type: gl.FLOAT, make: (n) => new Float32Array(n * 4), top: 1, photo: gl.RGBA16F, target: gl.RGBA32F } : null;
  let store = BYTES;
  let baked = null; // see bake()
  let spare = null; // see drawDeep()
  let first = -1, room = 0; // see fill()
  let target = null, targetSize = ''; // where 16-bit results are drawn; the canvas has 8 bits

  // Curves are a 1-pixel-high half-float texture on unit 1.
  const curveTex = gl.createTexture();
  let curveKey = null;
  function setCurves(curves) {
    const key = JSON.stringify(curves ?? null);
    gl.uniform1i(u('u_curve'), 1);
    gl.uniform1i(u('u_curved'), curves ? 1 : 0);
    if (key === curveKey) return;
    curveKey = key;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, curveTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, LUT_SIZE, 1, 0, gl.RGBA, gl.FLOAT, buildLUT(curves));
    for (const [p, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, val);
    gl.activeTexture(gl.TEXTURE0);
  }

  // The surroundings maps are made when first needed. Units 2 and 3.
  const maps = [gl.createTexture(), gl.createTexture()];
  let photo = null, mapped = null;
  /** Process 1 only knows sRGB: the browser fits other colours to it. */
  const spaceOf = (bitmap, process) => (process === 2 && (bitmap.data || bitmap.deep || bitmap.rows || 'unpackColorSpace' in gl) ? bitmap.space ?? 'srgb' : 'srgb');
  let space = 'srgb', surround = null; // the colours of the texture; what process 2 knows of the photo's surroundings
  function setLocal(adj, live) {
    const on = [adj, ...activeMasks(adj).map((m) => m.adj)].some((a) => a.texture || a.clarity || a.dehaze);
    gl.uniform1i(u('u_local'), on ? 1 : 0);
    gl.uniform1i(u('u_fine'), 2);
    gl.uniform1i(u('u_coarse'), 3);
    if (!on || !photo) return;
    const made = localMaps(photo, small, adj.spots?.length ? adj.spots : NO_SPOTS, live), { fine, coarse, air, gain } = made;
    gl.uniform3fv(u('u_air'), air);
    gl.uniform1f(u('u_gain'), gain);
    showMaps(made, fine, coarse);
  }
  function showMaps(made, fine, coarse) {
    if (mapped === made) return;
    mapped = made;
    [fine, coarse].forEach((m, i) => {
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, maps[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, m.w, m.h, 0, gl.RGBA, gl.FLOAT, m.data);
      for (const [p, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, val);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  // Painted masks are layers of one texture, on unit 4.
  const brushTex = gl.createTexture();
  let layers = [], layerSize = '';
  /** The two vectors that say where a mask is. brush: its layer. */
  const shapeOf = (m, brush) => (m.type === 'brush' ? [[brush, 0, 0, 0], [0, +m.invert, 0, 0]]
    : m.type === 'linear' ? [[m.x0, m.y0, m.x1, m.y1], [1, +m.invert, 0, 0]] : [[m.cx, m.cy, m.rx, m.ry], [2, +m.invert, m.turn, m.feather / 100]]);
  function setMasks(adj, show) {
    const list = activeMasks(adj, show), brushes = list.filter((m) => m.type === 'brush');
    gl.uniform1i(u('u_brush'), 4);
    gl.uniform1i(u('u_masks'), list.length);
    gl.uniform1i(u('u_show'), show ? list.findIndex((m) => m.id === show) : -1);
    if (!list.length) return;
    const A = new Float32Array(MAX_MASKS * 4), B = new Float32Array(MAX_MASKS * 4), D = new Float32Array(MAX_MASKS * 16);
    list.forEach((m, i) => {
      const [a, b] = shapeOf(m, brushes.indexOf(m));
      A.set(a, i * 4); B.set(b, i * 4);
      MASK_SLIDERS.forEach(([k], n) => (D[i * 16 + n] = m.on ? (m.adj[k] || 0) / 100 : 0));
    });
    gl.uniform4fv(u('u_maskA'), A);
    gl.uniform4fv(u('u_maskB'), B);
    gl.uniform4fv(u('u_delta'), D);
    setBrushes(brushes);
  }
  function setBrushes(brushes) {
    gl.uniform2f(u('u_side'), Math.min(1, aspect), Math.min(1, 1 / aspect));
    if (!brushes.length) return;
    const maps = brushes.map((m) => paint(m.strokes, aspect)), { w, h } = maps[0], key = `${w}x${h}x${maps.length}`;
    if (maps.every((m, i) => m === layers[i]) && key === layerSize) return;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, brushTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (key !== layerSize) {
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R8, w, h, maps.length, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      for (const [p, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, val);
      layers = [];
      layerSize = key;
    }
    maps.forEach((m, i) => { if (m !== layers[i]) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RED, gl.UNSIGNED_BYTE, m.data); });
    layers = maps;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE0);
  }

  // Spots are healed in the photo's own texture, so every tool sees the result.
  // What was there before is kept, to take spots back out.
  const fbo = gl.createFramebuffer();
  let healed = []; // [{ spot, x, y, w, h, old }], in the order they were applied
  /** Raw pixels of one mip level: as `store` says. */
  function peek(level, x, y, w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, level);
    const px = store.make(w * h);
    gl.readPixels(x, y, w, h, gl.RGBA, store.type, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null);
    return px;
  }
  const poke = (x, y, w, h, px) => gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, store.type, px);
  function toRgb(px, n) {
    const out = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = store === TEN ? ((px[i] >>> (c * 10)) & 1023) / 1023 : px[i * 4 + c] / store.top;
    return out;
  }
  /** The healed photo at w×h, from the next larger mip level. */
  function small(w, h) {
    let level = 0;
    while (texSize[0] >> (level + 1) >= w && texSize[1] >> (level + 1) >= h) level++;
    const W = Math.max(1, texSize[0] >> level), H = Math.max(1, texSize[1] >> level);
    return shrinkRgb(toRgb(peek(level, 0, 0, W, H), W * H), W, H, w, h);
  }
  function setSpots(spots) {
    let same = 0;
    while (same < healed.length && healed[same].spot === spots[same]) same++;
    if (same === healed.length && same === spots.length) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const [W, H] = texSize;
    while (healed.length > same) { const p = healed.pop(); if (p.old) poke(p.x, p.y, p.w, p.h, p.old); }
    for (const spot of spots.slice(same)) {
      const win = windowOf(spot, W, H);
      if (!win) { healed.push({ spot }); continue; }
      const { x, y, w, h, dx, dy } = win, old = peek(0, x, y, w, h), dst = toRgb(old, w * h);
      // The source window may reach past the photo: repeat its edge there.
      const x0 = Math.min(W - 1, Math.max(0, x + dx)), y0 = Math.min(H - 1, Math.max(0, y + dy)), x1 = Math.min(W, Math.max(x0 + 1, x + dx + w)), y1 = Math.min(H, Math.max(y0 + 1, y + dy + h));
      const part = toRgb(peek(0, x0, y0, x1 - x0, y1 - y0), (x1 - x0) * (y1 - y0)), src = new Float32Array(w * h * 3);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const k = ((Math.min(y1 - 1, Math.max(y0, y + dy + j)) - y0) * (x1 - x0) + Math.min(x1 - 1, Math.max(x0, x + dx + i)) - x0) * 3, o = (j * w + i) * 3;
        src[o] = part[k]; src[o + 1] = part[k + 1]; src[o + 2] = part[k + 2];
      }
      heal(dst, src, win, spot.clone);
      const now = old.slice();
      for (let i = 0; i < w * h; i++) {
        if (store === TEN) now[i] = ((old[i] & 0xc0000000) | (Math.round(dst[i * 3 + 2] * 1023) << 20) | (Math.round(dst[i * 3 + 1] * 1023) << 10) | Math.round(dst[i * 3] * 1023)) >>> 0;
        else for (let c = 0; c < 3; c++) { const v = dst[i * 3 + c] * store.top; now[i * 4 + c] = store.type === gl.FLOAT ? v : Math.round(v); }
      }
      poke(x, y, w, h, now);
      healed.push({ spot, x, y, w, h, old });
    }
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  // Process 2: all settings, those of the masks and the curves are in two textures.
  const looks = [gl.createTexture(), gl.createTexture()];
  function numbers(unit, texture, w, h, data) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, data);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
  }
  let lookKey = '';
  function setLook2(adj, show, live) {
    const list = activeMasks(adj, show), brushes = list.filter((m) => m.type === 'brush');
    const shown = list.map((m) => { const [a, b] = shapeOf(m, brushes.indexOf(m)); return { a, b, look: m.on ? m.adj : {} }; });
    const { spots, masks, ...own } = adj, key = JSON.stringify([own, shown]);
    if (key !== lookKey) {
      lookKey = key;
      const { settings, rows, curves, used } = pack(adj, shown), all = new Float32Array(Math.max(1, curves.length) * LUT_SIZE * 4);
      curves.forEach((c, i) => all.set(c, i * LUT_SIZE * 4));
      numbers(6, looks[0], WIDTH, rows, settings);
      gl.uniform1i(u('u_used'), used);
      numbers(7, looks[1], LUT_SIZE, Math.max(1, curves.length), all);
    }
    const on = photo && [adj, ...shown.map((m) => m.look)].some(looksAround);
    if (on) {
      const own_ = adj.spots?.length ? adj.spots : NO_SPOTS;
      if (!surround || (surround.spots !== own_ && !live)) surround = { ...around(photo.width, photo.height, small, { space, raw, base }), spots: own_ };
      showMaps(surround, surround.fine, surround.coarse);
      gl.uniform3fv(u('u_air'), surround.air);
    }
    gl.uniform1i(u('u_local'), on ? 1 : 0);
    for (const [name, unit] of [['u_fine', 2], ['u_coarse', 3], ['u_brush', 4], ['u_set', 6], ['u_curves', 7]]) gl.uniform1i(u(name), unit);
    gl.uniform1i(u('u_masks'), list.length);
    gl.uniform1i(u('u_show'), show ? list.findIndex((m) => m.id === show) : -1);
    gl.uniform1f(u('u_vignette'), Math.max(-100, Math.min(100, Number(adj.vignette) || 0)) / 100);
    setBrushes(brushes);
  }

  /**
   * Noise, sharpness and fringes are about the pixels of the photo itself. For a file
   * of a photo that is turned or bent they come first, in a picture of their own.
   */
  function bake(adj) {
    const [w, h] = texSize, deep = target && DEEP;
    if (!baked) {
      baked = { fbo: gl.createFramebuffer(), tex: gl.createTexture() };
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, baked.tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, deep ? DEEP.photo : gl.RGB10_A2, w, h);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, baked.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, baked.tex, 0);
    }
    setLook(adj); // first: it can read the photo, and then draws go back to where they went
    gl.bindFramebuffer(gl.FRAMEBUFFER, baked.fbo);
    gl.viewport(0, 0, w, h);
    gl.uniform1f(u('u_lod'), 0);
    gl.uniform1i(u('u_bake'), 1);
    gl.enable(gl.SCISSOR_TEST);
    for (let y = 0; y < h; y += 512) { gl.scissor(0, y, w, 512); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.flush(); }
    gl.disable(gl.SCISSOR_TEST);
    gl.uniform1i(u('u_bake'), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null);
    baked.adj = adj;
  }

  let carry = null;
  /** 16-bit RGB into the texture, from its first row on. In parts, so that no second copy of a whole photo is needed. */
  function send(deep, w, h) {
    const k = DEEP.top / 65535, ROWS = 256;
    if (!(carry?.length >= w * Math.min(ROWS, h) * 4)) carry = DEEP.make(w * Math.min(ROWS, h));
    for (let y = 0; y < h; y += ROWS) {
      const n = Math.min(ROWS, h - y);
      for (let i = 0, from = y * w * 3; i < w * n * 4; i += 4, from += 3) { carry[i] = deep[from] * k; carry[i + 1] = deep[from + 1] * k; carry[i + 2] = deep[from + 2] * k; carry[i + 3] = DEEP.top; }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, w, n, gl.RGBA, DEEP.type, carry);
    }
  }

  function setLook(adj, show = null, live = false) {
    setSpots(adj.spots ?? NO_SPOTS);
    if (now === programs[2]) { setLook2(adj, show, live); return; }
    setLocal(adj, live);
    setMasks(adj, show);
    setCurves(adj.curves);
    for (const k of SLIDERS) {
      const n = Number(adj[k] ?? 0);
      gl.uniform1f(u('u_' + k), Number.isFinite(n) ? Math.max(-100, Math.min(100, n)) / 100 : 0);
    }
    const mix = mixerValues(adj), { tint, lum } = gradingValues(adj);
    gl.uniform1i(u('u_mixed'), mix.some(Boolean) ? 1 : 0);
    gl.uniform1i(u('u_graded'), tint.some(Boolean) || lum.some(Boolean) ? 1 : 0);
    gl.uniform3fv(u('u_mix'), mix);
    gl.uniform3fv(u('u_zone'), tint);
    gl.uniform1fv(u('u_lift'), lum);
  }

  return {
    gl,
    /** The colours of the photo as it is now: 'srgb', 'p3' or 'wide'. */
    get space() { return space; },
    /**
     * An ImageBitmap, or decoded RAW: { width, height, base, develop } with data (Uint32Array,
     * 10-bit) or deep (Uint16Array, RGB). finished: deep is a picture that was drawn before.
     * With `rows` in place of those the pixels come in strips, see fill().
     * ratio: the full photo's width / height, when this is a small copy.
     * process: the one it will be drawn with.
     */
    upload(bitmap, ratio = bitmap.width / bitmap.height, process = 1) {
      photo = bitmap;
      surround = mapped = null;
      space = spaceOf(bitmap, process);
      if ('unpackColorSpace' in gl) gl.unpackColorSpace = space === 'p3' ? 'display-p3' : 'srgb';
      aspect = ratio;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      store = bitmap.deep || bitmap.rows ? DEEP : bitmap.data ? TEN : BYTES;
      first = -1; room = 0;
      if (bitmap.rows) { /* nothing yet */
      } else if (bitmap.deep) {
        gl.texImage2D(gl.TEXTURE_2D, 0, DEEP.photo, bitmap.width, bitmap.height, 0, gl.RGBA, DEEP.type, null);
        send(bitmap.deep, bitmap.width, bitmap.height);
        letGo(carry); carry = null;
      } else if (bitmap.data) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB10_A2, bitmap.width, bitmap.height, 0, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, bitmap.data);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      }
      base = bitmap.base ?? 1;
      raw = store !== BYTES && !bitmap.finished ? bitmap.develop ?? 1 : 0; // a finished picture is no longer light as a camera sees it
      healed = [];
      if (!bitmap.rows) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, bitmap.rows ? gl.NEAREST : gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      texSize = [bitmap.width, bitmap.height];
    },
    /**
     * The next n rows, from y on, of a picture that comes in strips: 16-bit RGB. Only these can be drawn then, with
     * process 2 and with nothing that turns the picture or looks around a pixel.
     */
    fill(rows, y, n) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (n > room) { gl.texImage2D(gl.TEXTURE_2D, 0, DEEP.photo, texSize[0], n, 0, gl.RGBA, DEEP.type, null); room = n; }
      send(rows, texSize[0], n);
      first = y;
    },
    /** Whether drawDeep() works here. */
    deep: !!DEEP,
    /** Whether graphics memory ran out. Slow, so only for right after an upload. */
    full() { return gl.isContextLost() || gl.getError() === gl.OUT_OF_MEMORY; },
    /**
     * Draw at width×height using a geometry map and adjustment values (-100..100).
     * adj.masks, adj.spots, if any: see masks.js, heal.js.
     * live: a spot is being dragged.
     * part: when drawing only a part of the photo, where it is, and the whole
     * photo's size, so grain and vignette stay in place while zooming.
     * clip: paint lost highlights red and lost shadows blue.
     * show: id of a mask whose area to paint red.
     * edges: leave the area outside the photo empty.
     * before: draw the left share (0..1) without adjustments.
     * plain: leave out the lens's corners and fringes too.
     * sharp: for a file, only for process 2: as Pandorabox draws it, slower. map: of the whole
     *   photo or a part, at full size. The photo and adj stay the same for all parts.
     * only: [y, n] draws just those rows, on a canvas that is large enough already.
     * colours: 'srgb', 'p3', or 'wide' for drawDeep, only for process 2. Those of the photo when left out.
     */
    draw(width, height, map, adj, { part = null, size = null, before = 0, clip = false, edges = false, show = null, live = false, plain = false, sharp = false, only = null, colours = null } = {}) {
      const process = adj.process === 2 ? 2 : 1, want = photo ? spaceOf(photo, process) : space;
      if (want !== space) this.upload(photo, aspect, process);
      use(process);
      // The result: P3 for a photo with more colours than sRGB has, or what was asked for.
      const out = process === 2 && 'drawingBufferColorSpace' in gl ? colours ?? (space === 'srgb' ? 'srgb' : 'p3') : 'srgb';
      if ('drawingBufferColorSpace' in gl) gl.drawingBufferColorSpace = out === 'p3' ? 'display-p3' : 'srgb';
      if (process === 2) {
        const k = spaces(space, out);
        gl.uniformMatrix3fv(u('u_from'), false, k.from);
        gl.uniformMatrix3fv(u('u_out'), false, k.out);
        gl.uniform3fv(u('u_luma'), k.luma);
      }
      if (!target && !only && canvas.width !== width) canvas.width = width;
      if (!target && !only && canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.uniform1i(u('u_img'), 0);
      if (process === 2) gl.uniform1i(u('u_first'), first);
      gl.uniform1f(u('u_base'), base);
      gl.uniform1i(u('u_raw'), raw ? 1 : 0);
      if (process === 2) gl.uniform1i(u('u_plain'), raw === 2 ? 1 : 0);
      gl.uniform2f(u('u_origin'), map.origin[0], map.origin[1]);
      gl.uniform2f(u('u_ax'), map.ax[0], map.ax[1]);
      gl.uniform2f(u('u_ay'), map.ay[0], map.ay[1]);
      gl.uniform2f(u('u_texel'), 1 / texSize[0], 1 / texSize[1]);
      // Source pixels per drawn pixel, along the output's x axis.
      let step = Math.hypot(map.ax[0] * texSize[0], map.ax[1] * texSize[1]) / width;
      const warped = !isStraight(map);
      if (warped) { const a = mapPoint(map, 0.5, 0.5), b = mapPoint(map, 0.5 + 1 / width, 0.5); step = Math.hypot((b[0] - a[0]) * texSize[0], (b[1] - a[1]) * texSize[1]); }
      gl.uniform1i(u('u_warp'), warped ? 1 : 0);
      gl.uniform3f(u('u_w'), ...map.w);
      gl.uniform3f(u('u_bend'), map.bend, ...map.side);
      const setLens = (lens) => { for (const k of ['corners', 'purple', 'green']) gl.uniform1f(u('u_' + k), (lens?.[k] ?? 0) / 100); };
      setLens(plain ? null : map.lens);
      gl.uniform1f(u('u_lod'), Math.max(0, Math.log2(step)));
      gl.uniform2f(u('u_size'), size?.w ?? width, size?.h ?? height);
      gl.uniform4f(u('u_part'), part?.x ?? 0, part?.y ?? 0, part?.w ?? 1, part?.h ?? 1);
      if (only) { gl.enable(gl.SCISSOR_TEST); gl.scissor(0, height - only[0] - only[1], width, only[1]); }
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1i(u('u_edges'), edges || map.edges ? 1 : 0);
      gl.uniform1i(u('u_clipping'), clip ? 1 : 0);
      const detail = [adj, ...activeMasks(adj).map((m) => m.adj)].some(hasDetail) || map.lens?.purple || map.lens?.green;
      if (process === 2) {
        gl.uniform1i(u('u_sharp'), sharp ? 1 : 0);
        gl.uniform1i(u('u_detailed'), 0);
        gl.uniform1i(u('u_ready'), 0);
        if (sharp && detail) {
          if (baked?.adj !== adj) { const lod = Math.max(0, Math.log2(step)); bake(adj); gl.uniform1f(u('u_lod'), lod); gl.viewport(0, 0, width, height); }
          gl.uniform1i(u('u_detailed'), 8);
          gl.uniform1i(u('u_ready'), 1);
        }
      }
      setLook(adj, show, live);
      if (!(sharp && process === 2) && [adj, ...activeMasks(adj).map((m) => m.adj)].some((a) => a.noise || a.noiseColour)) {
        // Many samples per pixel: in strips, so a phone's GPU is never held for long.
        gl.enable(gl.SCISSOR_TEST);
        for (let y = 0; y < height; y += 512) { gl.scissor(0, y, width, 512); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.flush(); }
        gl.disable(gl.SCISSOR_TEST);
      } else gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (only) gl.disable(gl.SCISSOR_TEST);
      if (before > 0) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, Math.round(width * before), height);
        setLook({ ...NEUTRAL, curves: null, process });
        setLens(null);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disable(gl.SCISSOR_TEST);
      }
    },
    /**
     * Like draw(), but returns the pixels: 16-bit RGBA, the bottom row first. Every later draw goes there too.
     * again: in the same memory as the last time, when that is large enough.
     */
    drawDeep(width, height, map, adj, { again = false, ...rest } = {}) {
      if (!DEEP) throw new Error('This browser cannot draw 16 bits per colour.');
      target ??= { fbo: gl.createFramebuffer(), tex: gl.createTexture() };
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      if (targetSize !== `${width}x${height}`) {
        targetSize = `${width}x${height}`;
        gl.activeTexture(gl.TEXTURE5);
        gl.bindTexture(gl.TEXTURE_2D, target.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, DEEP.target, width, height, 0, gl.RGBA, DEEP.type, null);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.tex, 0);
        gl.activeTexture(gl.TEXTURE0);
      }
      this.draw(width, height, map, adj, rest);
      const n = width * height * 4, px = again && spare?.length >= n ? spare.subarray(0, n) : DEEP.make(width * height);
      if (again && px.length > (spare?.length ?? 0)) spare = px;
      gl.readPixels(0, 0, width, height, gl.RGBA, DEEP.type, px);
      return DEEP.top === 65535 ? px : Uint16Array.from(px, (v) => Math.min(1, Math.max(0, v)) * 65535 + 0.5);
    },
    /**
     * A good source for a spot at (x, y) with radius r, as [sx, sy] in photo
     * units, or null. avoid: [[x, y], ...] sources already tried.
     */
    findSource(x, y, r, avoid = []) {
      const S = Math.max(...texSize), level = Math.max(0, Math.ceil(Math.log2(r * S / 24))), k = S / 2 ** level;
      const W = Math.max(1, texSize[0] >> level), H = Math.max(1, texSize[1] >> level), R = Math.max(1.5, r * k), out = R * 7 + 2;
      const x0 = Math.max(0, Math.floor(x * k - out)), y0 = Math.max(0, Math.floor(y * k - out)), x1 = Math.min(W, Math.ceil(x * k + out)), y1 = Math.min(H, Math.ceil(y * k + out));
      if (x1 <= x0 || y1 <= y0) return null;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      const w = x1 - x0, h = y1 - y0, rgb = toRgb(peek(level, x0, y0, w, h), w * h);
      const ok = (a, b) => avoid.every(([p, q]) => Math.hypot((a + x0) / k - p, (b + y0) / k - q) > r);
      const d = findSource(rgb, w, h, x * k - x0, y * k - y0, R, ok);
      return d && [x + d[0] / k, y + d[1] / k];
    },
    destroy() {
      gl.deleteFramebuffer(fbo);
      if (baked) { gl.deleteFramebuffer(baked.fbo); gl.deleteTexture(baked.tex); }
      if (target) { gl.deleteFramebuffer(target.fbo); gl.deleteTexture(target.tex); }
      gl.deleteTexture(tex);
      gl.deleteTexture(curveTex);
      maps.forEach((t) => gl.deleteTexture(t));
      gl.deleteTexture(brushTex);
      photo = mapped = null;
      letGo(spare); letGo(carry); spare = carry = null;
      gl.deleteBuffer(buf);
      looks.forEach((t) => gl.deleteTexture(t));
      Object.values(programs).forEach((p) => gl.deleteProgram(p.prog));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
