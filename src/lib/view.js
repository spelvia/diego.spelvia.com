// Where the photo sits in the stage. A zoom is null (fit) or { s, cx, cy }:
// s is CSS pixels per photo pixel, cx/cy the photo point (0..1) at the centre.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const MAX_ZOOM = 8; // screen pixels per photo pixel

/** Scale that fits the photo in the stage, never above one CSS pixel per photo pixel. */
export function fitScale(size, stage, pad) {
  return Math.max(0.001, Math.min((stage.w - pad.x * 2) / size.w, (stage.h - pad.top - pad.bottom) / size.h, 1));
}

/** The whole photo's box in stage coordinates; it may be larger than the stage. */
export function photoBox(size, stage, pad, zoom, dpr) {
  const s = zoom ? zoom.s : fitScale(size, stage, pad);
  const w = size.w * s, h = size.h * s;
  const snap = (v) => Math.round(v * dpr) / dpr; // whole screen pixels keep 100% sharp
  // Smaller than the stage: centred. Larger: no gap at the edges.
  const along = (len, room, lo, hi, c) => (!zoom || len <= room ? lo + (room - lo - hi - len) / 2 : clamp(room / 2 - c * len, room - len, 0));
  return {
    x: snap(along(w, stage.w, pad.x, pad.x, zoom?.cx)), y: snap(along(h, stage.h, pad.top, pad.bottom, zoom?.cy)),
    w: Math.max(1, w), h: Math.max(1, h), s,
  };
}

/** The part of the box inside the stage, in stage pixels and as a fraction of the photo. */
export function visible(box, stage, dpr) {
  const x = Math.max(0, box.x), y = Math.max(0, box.y);
  const r = Math.min(stage.w, box.x + box.w), b = Math.min(stage.h, box.y + box.h);
  // Whole screen pixels, so the canvas maps 1:1 to the display.
  const px = Math.max(1, Math.round((r - x) * dpr)), py = Math.max(1, Math.round((b - y) * dpr));
  const w = px / dpr, h = py / dpr;
  return { x, y, w, h, px, py, part: { x: (x - box.x) / box.w, y: (y - box.y) / box.h, w: w / box.w, h: h / box.h } };
}

/** Zoom to scale s, keeping the photo point under (px, py) in place. */
export function zoomTo(box, stage, s, px, py, fit, dpr) {
  s = Math.min(s, MAX_ZOOM / dpr);
  if (s <= fit * 1.001) return null;
  const u = clamp((px - box.x) / box.w, 0, 1), v = clamp((py - box.y) / box.h, 0, 1);
  const w = (box.w / box.s) * s, h = (box.h / box.s) * s;
  return clampZoom({ s, cx: u + (stage.w / 2 - px) / w, cy: v + (stage.h / 2 - py) / h }, w, h, stage);
}

/** Move a zoomed photo by dx, dy stage pixels. */
export function pan(zoom, box, stage, dx, dy) {
  return zoom && clampZoom({ ...zoom, cx: zoom.cx - dx / box.w, cy: zoom.cy - dy / box.h }, box.w, box.h, stage);
}

// Keep the centre where the edges allow, so a pan never has to be "undone".
function clampZoom(z, w, h, stage) {
  const c = (v, len, room) => (len <= room ? 0.5 : clamp(v, room / 2 / len, 1 - room / 2 / len));
  return { s: z.s, cx: c(z.cx, w, stage.w), cy: c(z.cy, h, stage.h) };
}

/** Scale for "zoom in" from fit: 100%, or 2x when the photo is already that big. */
export const closeScale = (fit, dpr) => (1 / dpr > fit * 1.05 ? 1 / dpr : fit * 2);

/** A crop rectangle of a part of another crop rectangle. */
export const subCrop = (c, p) => ({ x: c.x + p.x * c.w, y: c.y + p.y * c.h, w: c.w * p.w, h: c.h * p.h });
