// The tours: a few steps on the real screen, everything dimmed except the part
// being explained. Tour.svelte draws them, App.svelte knows when a step is done.
const TOUR = 'pandora.tour';          // 'on' while it runs, 'done' after it
const IDE_TOUR = 'pandora.tour-ide';  // 'done'

// at: what is lit, the first selector that is on screen. side: where the card goes if it fits.
// todo: the step is done by trying it. phone: other words where there is no mouse.
export const STEPS = [
  { id: 'open', at: ['.empty .big'], side: ['below', 'above'], title: 'Start with a photo', text: 'It stays on this device. Nothing is uploaded, because there is nowhere to upload it to.' },
  { id: 'slide', at: ['.slider:has(#shadows)'], side: ['below', 'above'], title: 'Move a slider', text: 'Drag Shadows to the right and the dark parts get lighter. Double-click a slider to put it back.', phone: 'Drag Shadows to the right and the dark parts get lighter. Double-tap its name to put it back.', todo: true },
  { id: 'compare', at: ['.view [aria-label="Before and after"]'], side: ['right', 'above'], title: 'See what you changed', text: 'Choose this for before and after. Or press and hold the photo to see the original.', todo: true },
  { id: 'export', at: ['nav .solid', '#tab-export'], side: ['below', 'above'], title: 'Save the result', text: 'Export makes a new file and leaves your original as it is. The location and camera details stay out of it unless you keep them.' },
];
export const IDE_STEPS = [
  { id: 'ide-files', at: ['.ide .side', '.ide .files'], side: ['right', 'below'], title: 'A look is a file', text: 'The files on this photo come first. Below them are your own, to use on any photo.', phone: 'This shows the files on the photo, and your own to use on any photo.' },
  { id: 'ide-code', at: ['.ide .code'], side: ['right', 'below', 'above'], title: 'Type to edit', text: 'Change a number and the photo follows. While there is a mistake, the photo keeps its last good look.' },
  { id: 'ide-photo', at: ['.stage .frame'], side: ['left', 'below'], title: 'The same photo', text: 'Sliders and code change the same edit. Choose Manual, or press I, to go back to the sliders.', phone: 'Sliders and code change the same edit. The other tools at the bottom bring the sliders back.' },
];

const read = (storage, key) => { try { return storage.getItem(key); } catch { return 'done'; } }; // storage blocked: it would come back every time
const write = (storage, key, v) => { try { storage.setItem(key, v); } catch { /* storage blocked */ } };

/** Someone who was never here, or left in the middle of the tour. Ask before anything is stored. */
export function wantsTour(storage) {
  const at = read(storage, TOUR);
  if (at) return at === 'on';
  try { for (let i = 0; i < storage.length; i++) if (storage.key(i).startsWith('pandora.')) return false; } catch { return false; }
  return true;
}
/** Someone who never switched to IDE mode. Ask before the mode is stored. */
export function wantsIdeTour(storage) { return !read(storage, IDE_TOUR) && !read(storage, 'pandora.mode'); }
export const tourStarted = (storage) => write(storage, TOUR, 'on');
export const tourEnded = (storage, ide) => write(storage, ide ? IDE_TOUR : TOUR, 'done');

const GAP = 14, EDGE = 12;
/**
 * Where the card goes, beside the lit part and inside the window.
 * at: { x, y, w, h } or null, card and view: { w, h }, side: the sides to try first.
 */
export function placeCard(at, card, view, side = []) {
  const inside = (x, y) => ({ x: Math.max(EDGE, Math.min(view.w - card.w - EDGE, x)), y: Math.max(EDGE, Math.min(view.h - card.h - EDGE, y)) });
  if (!at) return inside((view.w - card.w) / 2, view.h);
  const midX = at.x + at.w / 2 - card.w / 2, midY = at.y + at.h / 2 - card.h / 2;
  const spots = {
    below: [at.y + at.h + GAP + card.h + EDGE <= view.h, midX, at.y + at.h + GAP],
    above: [at.y - GAP - card.h >= EDGE, midX, at.y - GAP - card.h],
    right: [at.x + at.w + GAP + card.w + EDGE <= view.w, at.x + at.w + GAP, midY],
    left: [at.x - GAP - card.w >= EDGE, at.x - GAP - card.w, midY],
  };
  const fits = [...side, 'below', 'above', 'right', 'left'].find((s) => spots[s][0]);
  return fits ? inside(spots[fits][1], spots[fits][2]) : inside(midX, view.h); // over it, at the bottom
}
