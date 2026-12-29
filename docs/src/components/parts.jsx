// What the photos to play with share: see Try.jsx (sliders) and Play.jsx (code).
import { useEffect, useId, useRef, useState } from 'react';
import './try.css';

export const PHOTOS = {
  hills: { w: 1400, h: 933, alt: 'A village below dark hills, with a bright cloudy sky' },
  colours: { w: 1400, h: 1050, alt: 'A fan of paint samples in every colour, on a wooden table' },
};
export const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export function Slider({ label, value, min, max, step = 1, zero = 0, onChange }) {
  const id = useId(), at = (v) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <div className={`try-slider${value !== zero ? ' changed' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{value > 0 && min < 0 ? '+' : ''}{value}</output>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} onDoubleClick={() => onChange(zero)}
        style={{ '--fill': at(value), '--zero': at(clamp(zero, min, max)) }} />
    </div>
  );
}

/** Follows a finger or the mouse, also outside of the element. move(x, y): 0..1 of the box. */
export const drag = (box, move) => ({
  onPointerDown: (e) => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); },
  onPointerMove: (e) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = box.current.getBoundingClientRect();
    move((e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height);
  },
});
export const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Handles of a mask. Its places are in shares of the photo's long side. */
export function Handles({ mask, box, ratio, onChange }) {
  const { type } = mask, at = (x, y) => ({ left: `${x * 100}%`, top: `${y * ratio * 100}%` });
  const grips = type === 'linear'
    ? [['Full effect', mask.x0, mask.y0, (x, y) => ({ x0: x, y0: y })], ['No effect', mask.x1, mask.y1, (x, y) => ({ x1: x, y1: y })]]
    : [['Middle', mask.cx, mask.cy, (x, y) => ({ cx: x, cy: y })], ['Width', mask.cx + mask.rx, mask.cy, (x) => ({ rx: Math.max(0.03, Math.abs(x - mask.cx)) })], ['Height', mask.cx, mask.cy + mask.ry, (_, y) => ({ ry: Math.max(0.03, Math.abs(y - mask.cy)) })]];
  return (
    <>
      <svg className="try-shape" viewBox={`0 0 1 ${1 / ratio}`} aria-hidden="true">
        {type === 'linear' ? <line x1={mask.x0} y1={mask.y0} x2={mask.x1} y2={mask.y1} /> : <ellipse cx={mask.cx} cy={mask.cy} rx={mask.rx} ry={mask.ry} />}
      </svg>
      {grips.map(([name, x, y, move], i) => (
        <button key={name} type="button" className={`try-handle${i ? ' hollow' : ''}`} aria-label={`${name}. Drag it, or use the arrow keys.`} title={name} style={at(clamp(x), clamp(y, 0, 1 / ratio))}
          {...drag(box, (u, v) => onChange(move(clamp(u), clamp(v) / ratio)))}
          onKeyDown={(e) => { const d = ARROWS[e.key]; if (d) { e.preventDefault(); onChange(move(clamp(x + d[0] * 0.02), clamp(y + d[1] * 0.02, 0, 1 / ratio))); } }} />
      ))}
    </>
  );
}

/** The photo on a canvas. load: gets the code to draw it with, and anything else the part needs. */
export function usePhoto(photo, load = () => import('./tools.js')) {
  const box = useRef(null), canvas = useRef(null), renderer = useRef(null);
  const [tools, setTools] = useState(null), [failed, setFailed] = useState(false), [width, setWidth] = useState(0);
  // Loaded only when it comes near the screen, and let go when the page is left.
  useEffect(() => {
    let gone = false;
    const start = async () => {
      try {
        const image = new Image();
        image.src = `/play/${photo}.webp`;
        const [t] = await Promise.all([load(), image.decode()]);
        const bitmap = await createImageBitmap(image);
        if (gone) return;
        renderer.current = t.createRenderer(canvas.current);
        renderer.current.upload(bitmap);
        setTools(t);
      } catch (e) { console.warn(e); if (!gone) setFailed(true); }
    };
    const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) { near.disconnect(); start(); } }, { rootMargin: '400px' });
    const size = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    near.observe(box.current); size.observe(box.current);
    return () => { gone = true; near.disconnect(); size.disconnect(); renderer.current?.destroy(); renderer.current = null; };
  }, [photo]);
  return { box, canvas, renderer, tools, failed, width };
}

/** Shows the photo as it was, while it is held. */
export function Hold({ disabled, on, onHold }) {
  const hold = { onPointerDown: () => onHold(true), onPointerUp: () => onHold(false), onPointerLeave: () => onHold(false), onPointerCancel: () => onHold(false), onBlur: () => onHold(false),
    onKeyDown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onHold(true); } }, onKeyUp: () => onHold(false) };
  return <button type="button" disabled={disabled} {...hold} aria-pressed={on}>Hold for before</button>;
}
