// Pointer, wheel and trackpad gestures on the preview.
//   drag: pan    pinch, Ctrl+wheel: zoom    double tap: toggle zoom
//   press and hold: compare with the original
// While tool() is true, one finger or the mouse draws instead: ondraw(phase, points)
// with phase 'start' | 'move' | 'end' | 'cancel'. Two fingers still zoom.
const HOLD = 260, SLOP = 6, DOUBLE = 320;

export function gestures(el, { enabled, onpan, onzoom, ontoggle, onhold, ontap, tool = () => false, ondraw }) {
  const down = new Map(); // pointerId -> { x, y }
  let start = null, moved = false, holding = false, pinched = false, drawing = false, timer = 0, lastTap = null, gesture = 1;

  const at = (e) => { const b = el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const middle = () => { const [a, b] = [...down.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }; };
  const release = () => { clearTimeout(timer); if (holding) { holding = false; onhold(false); } };

  function pointerdown(e) {
    if (!enabled() || e.button !== 0 || e.target.closest('[data-own-pointer]')) return;
    down.set(e.pointerId, at(e));
    el.setPointerCapture(e.pointerId);
    if (down.size === 1 && tool()) { pinched = false; drawing = true; ondraw('start', [at(e)]); return; }
    if (drawing) { drawing = false; ondraw('cancel', []); moved = true; }
    if (down.size === 1) {
      start = { ...at(e), t: e.timeStamp }; moved = pinched = false;
      timer = setTimeout(() => { holding = true; onhold(true); }, HOLD);
    } else { pinched = true; release(); }
  }
  function pointermove(e) {
    const from = down.get(e.pointerId);
    if (!from) return;
    const to = at(e);
    if (drawing) { const all = e.getCoalescedEvents?.() ?? []; ondraw('move', (all.length ? all : [e]).map(at)); return; }
    if (down.size === 1) {
      if (!start) return; // left over from a pinch while drawing
      if (!moved && Math.hypot(to.x - start.x, to.y - start.y) < SLOP) return;
      // As with taps: a quick drag stays a drag when a busy phone runs the timer first.
      if (!moved && holding && e.timeStamp - start.t < HOLD) release();
      moved = true;
      clearTimeout(timer);
      if (!holding) onpan(to.x - from.x, to.y - from.y);
      down.set(e.pointerId, to);
    } else if (down.size === 2) {
      const a = middle();
      down.set(e.pointerId, to);
      const b = middle();
      onpan(b.x - a.x, b.y - a.y);
      if (a.d > 10 && b.d > 10) onzoom(b.d / a.d, b.x, b.y);
    }
  }
  function pointerup(e) {
    if (!down.delete(e.pointerId)) return;
    if (drawing) { drawing = false; start = lastTap = null; ondraw(e.type === 'pointerup' ? 'end' : 'cancel', []); return; }
    // By the clock of the touch itself: on a busy phone the hold timer can fire
    // before a quick tap's release has been handled.
    const tap = !moved && !pinched && e.type === 'pointerup' && start && (!holding || e.timeStamp - start.t < HOLD);
    release();
    if (!tap) { lastTap = null; return; }
    const p = at(e), now = e.timeStamp;
    if (ontap(p.x, p.y)) { lastTap = null; return; } // a tool used the tap
    if (lastTap && now - lastTap.t < DOUBLE && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30) { lastTap = null; ontoggle(p.x, p.y); } else lastTap = { ...p, t: now };
  }
  function wheel(e) {
    if (!enabled()) return;
    e.preventDefault();
    const unit = e.deltaMode ? 16 : 1, p = at(e);
    // A trackpad pinch arrives as a wheel event with ctrlKey set.
    if (e.ctrlKey || e.metaKey) onzoom(Math.exp(-Math.max(-40, Math.min(40, e.deltaY * unit)) * 0.01), p.x, p.y);
    else onpan(-e.deltaX * unit, -e.deltaY * unit);
  }
  // Safari on a Mac reports trackpad pinches this way instead. On touch screens
  // the pointers above already did the work; this only stops the page zooming.
  function safari(e) {
    e.preventDefault();
    if (e.type === 'gesturestart') gesture = 1;
    else if (e.type === 'gesturechange' && !down.size && enabled()) { const p = at(e); onzoom(e.scale / gesture, p.x, p.y); gesture = e.scale; }
  }

  const list = { pointerdown, pointermove, pointerup, pointercancel: pointerup, wheel, gesturestart: safari, gesturechange: safari, gestureend: safari };
  for (const [k, fn] of Object.entries(list)) el.addEventListener(k, fn, { passive: false });
  return () => { release(); for (const [k, fn] of Object.entries(list)) el.removeEventListener(k, fn); };
}
