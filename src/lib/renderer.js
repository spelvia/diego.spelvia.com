import { buildLUT, LUT_SIZE } from './curves.js';
import { localMaps } from './local.js';
import { GRADING, MIXER, gradingValues, mixerValues } from './colour.js';

// WebGL2 renderer: one fragment shader does geometry (via an affine UV map)
// and every adjustment, so slider changes stay fast on large photos.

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
uniform sampler2D u_img, u_curve;
uniform float u_base;   // default exposure gain; above 1 only for RAW
uniform bool u_raw, u_curved, u_clipping, u_edges;
uniform vec2 u_origin, u_ax, u_ay, u_texel, u_size;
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

// Texture and clarity push a pixel away from its surroundings (or toward them);
// dehaze removes the airlight, or adds it.
vec3 local(vec2 uv, vec3 c) {
  vec4 wide = texture(u_coarse, uv);
  vec2 fine = texture(u_fine, uv).rg;
  vec3 q = c * u_gain;
  float I = dot(q, LUMA);
  float r1 = (I + 0.03) / (max(fine.x * I + fine.y, 0.0) + 0.03), r2 = (I + 0.03) / (max(wide.x * I + wide.y, 0.0) + 0.03);
  if (u_dehaze != 0.0) {
    float haze = clamp(wide.z * I + wide.w, 0.0, 1.0);
    if (u_dehaze > 0.0) {
      float t = max(1.0 - 0.9 * u_dehaze * haze, 0.15);
      q = max((q - u_air) / t + u_air, 0.0);
    } else q = mix(q, u_air, -u_dehaze * (0.25 + 0.5 * haze));
  }
  float k1 = u_texture * (u_texture > 0.0 ? 1.6 : 0.9), k2 = u_clarity * (u_clarity > 0.0 ? 1.1 : 0.7);
  return q * clamp(pow(r1, k1) * pow(r2, k2), 0.25, 4.0) / u_gain;
}

void main() {
  vec2 uv = u_origin + u_ax * v_uv.x + u_ay * v_uv.y;
  vec2 at = u_part.xy + v_uv * u_part.zw; // position in the whole photo
  vec4 s = texture(u_img, uv);
  if (u_edges && any(greaterThan(abs(uv - 0.5), vec2(0.5)))) { o = vec4(0.0); return; } // beside a tilted photo
  vec3 c = s.rgb;
  if (u_noise > 0.0 || u_noiseColour > 0.0) c = denoise(uv, c);

  if (u_sharpen > 0.0) {
    vec2 dx = vec2(u_texel.x, 0.0), dy = vec2(0.0, u_texel.y);
    vec3 blur = (texture(u_img, uv + dx).rgb + texture(u_img, uv - dx).rgb +
                 texture(u_img, uv + dy).rgb + texture(u_img, uv - dy).rgb) * 0.25;
    vec3 edge = s.rgb - blur;
    // With noise reduction on, do not sharpen the noise back in.
    if (u_noise > 0.0) edge *= smoothstep(0.0, 0.1 * u_noise, abs(dot(edge, LUMA)));
    c = clamp(c + edge * u_sharpen * 3.0, 0.0, 1.0);
  }
  if (u_local) c = local(uv, c);

  // Exposure and white balance in linear light.
  c = pow(c, vec3(2.2));
  c *= u_base * exp2(u_exposure * 2.0);
  c *= vec3(1.0 + u_temperature * 0.3 + u_tint * 0.1, 1.0 - u_tint * 0.2, 1.0 - u_temperature * 0.3 + u_tint * 0.1);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));

  // RAW keeps highlights above white. Highlights < 0 pulls them back into range.
  if (u_base > 1.0 && u_highlights < 0.0) {
    float top = pow(u_base, 1.0 / 2.2), m = max(c.r, max(c.g, c.b));
    if (m > 0.6) c *= mix(1.0, (0.6 + 0.4 * (min(m, top) - 0.6) / (top - 0.6)) / m, -u_highlights);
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
  c += u_shadows * 0.45 * pow(1.0 - L, 3.0) * (u_shadows > 0.0 ? vec3(1.0) : c * 2.0);
  c += u_highlights * 0.45 * pow(L, 3.0) * (u_highlights < 0.0 ? max(c, 0.0) * 2.0 : vec3(1.0));
  // Whites and blacks move the end points: + is brighter, - is darker.
  float white = 1.0 - u_whites * 0.25, black = u_blacks * -0.15;
  c = (c - black) / (white - black);
  float k = u_contrast > 0.0 ? 1.0 + u_contrast * 1.5 : 1.0 + u_contrast;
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
  c = mix(vec3(L), c, 1.0 + u_saturation);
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

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

export function maxTextureSize() {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  if (!gl) return 0;
  const n = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return n;
}

export function createRenderer(canvas, { preserve = false } = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: preserve,
  });
  if (!gl) throw new Error('WebGL 2 is not available in this browser.');

  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const uniforms = {};
  const u = (name) => (uniforms[name] ??= gl.getUniformLocation(prog, name));

  const tex = gl.createTexture();
  let texSize = [1, 1];
  let base = 1, raw = false;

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
  function setLocal(adj) {
    const on = ['texture', 'clarity', 'dehaze'].some((k) => adj[k]);
    gl.uniform1i(u('u_local'), on ? 1 : 0);
    gl.uniform1i(u('u_fine'), 2);
    gl.uniform1i(u('u_coarse'), 3);
    if (!on || !photo) return;
    const { fine, coarse, air, gain } = localMaps(photo);
    gl.uniform3fv(u('u_air'), air);
    gl.uniform1f(u('u_gain'), gain);
    if (mapped === photo) return;
    mapped = photo;
    [fine, coarse].forEach((m, i) => {
      gl.activeTexture(gl.TEXTURE2 + i);
      gl.bindTexture(gl.TEXTURE_2D, maps[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, m.w, m.h, 0, gl.RGBA, gl.FLOAT, m.data);
      for (const [p, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, val);
    });
    gl.activeTexture(gl.TEXTURE0);
  }

  function setLook(adj) {
    setLocal(adj);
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
    /** An ImageBitmap, or decoded RAW: { width, height, data: Uint32Array (10-bit), base }. */
    upload(bitmap) {
      photo = bitmap;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      if (bitmap.data) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB10_A2, bitmap.width, bitmap.height, 0, gl.RGBA, gl.UNSIGNED_INT_2_10_10_10_REV, bitmap.data);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
      }
      base = bitmap.base ?? 1;
      raw = !!bitmap.data;
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      texSize = [bitmap.width, bitmap.height];
    },
    /**
     * Draw at width×height using a geometry map and adjustment values (-100..100).
     * part: when drawing only a part of the photo, where it is, and the whole
     * photo's size, so grain and vignette stay in place while zooming.
     * clip: paint lost highlights red and lost shadows blue.
     * edges: leave the area outside the photo empty.
     * before: draw the left share (0..1) without adjustments.
     */
    draw(width, height, map, adj, { part = null, size = null, before = 0, clip = false, edges = false } = {}) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      gl.viewport(0, 0, width, height);
      gl.uniform1i(u('u_img'), 0);
      gl.uniform1f(u('u_base'), base);
      gl.uniform1i(u('u_raw'), raw ? 1 : 0);
      gl.uniform2f(u('u_origin'), map.origin[0], map.origin[1]);
      gl.uniform2f(u('u_ax'), map.ax[0], map.ax[1]);
      gl.uniform2f(u('u_ay'), map.ay[0], map.ay[1]);
      gl.uniform2f(u('u_texel'), 1 / texSize[0], 1 / texSize[1]);
      // Source pixels per drawn pixel, along the output's x axis.
      const step = Math.hypot(map.ax[0] * texSize[0], map.ax[1] * texSize[1]) / width;
      gl.uniform1f(u('u_lod'), Math.max(0, Math.log2(step)));
      gl.uniform2f(u('u_size'), size?.w ?? width, size?.h ?? height);
      gl.uniform4f(u('u_part'), part?.x ?? 0, part?.y ?? 0, part?.w ?? 1, part?.h ?? 1);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1i(u('u_edges'), edges ? 1 : 0);
      gl.uniform1i(u('u_clipping'), clip ? 1 : 0);
      setLook(adj);
      if (adj.noise || adj.noiseColour) {
        // Many samples per pixel: in strips, so a phone's GPU is never held for long.
        gl.enable(gl.SCISSOR_TEST);
        for (let y = 0; y < height; y += 512) { gl.scissor(0, y, width, 512); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.flush(); }
        gl.disable(gl.SCISSOR_TEST);
      } else gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (before > 0) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, Math.round(width * before), height);
        setLook({ ...NEUTRAL, curves: null });
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.disable(gl.SCISSOR_TEST);
      }
    },
    destroy() {
      gl.deleteTexture(tex);
      gl.deleteTexture(curveTex);
      maps.forEach((t) => gl.deleteTexture(t));
      photo = mapped = null;
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
