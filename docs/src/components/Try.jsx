// A photo to play with, inside a page:
//   <Try photo="hills" sliders={{ Light: ['exposure', 'contrast'] }} ideas={[['Bring back the sky', { highlights: -80 }]]} />
//   sliders: tabs of sliders of the app. geo: the same for straightening.
//   presets, curve: show those. mask: 'linear' or 'radial', with handles on the photo.
import { useEffect, useId, useRef, useState } from 'react';
import './try.css';

const PHOTOS = {
  hills: { w: 1400, h: 933, alt: 'A village below dark hills, with a bright cloudy sky' },
  colours: { w: 1400, h: 1050, alt: 'A fan of paint samples in every colour, on a wooden table' },
};
const GEO = { angle: ['Straighten', -45, 45], v: ['Vertical perspective', -100, 100], h: ['Horizontal perspective', -100, 100] };
const CURVE = [[0, 0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1, 1]];
const MASKS = { linear: { x0: 0.5, y0: 0.08, x1: 0.5, y1: 0.34 }, radial: { cx: 0.5, cy: 0.42, rx: 0.24, ry: 0.13, turn: 0, feather: 50 } };
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

function Slider({ label, value, min, max, onChange }) {
  const id = useId(), at = (v) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <div className={`try-slider${value ? ' changed' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{value > 0 && min < 0 ? '+' : ''}{value}</output>
      <input id={id} type="range" min={min} max={max} value={value} onChange={(e) => onChange(+e.target.value)} onDoubleClick={() => onChange(0)}
        style={{ '--fill': at(value), '--zero': at(0) }} />
    </div>
  );
}

function Tabs({ names, on, onPick, label }) {
  return <div className="try-row" role="group" aria-label={label}>{names.map((n) => <button key={n} type="button" aria-pressed={n === on} onClick={() => onPick(n)}>{n}</button>)}</div>;
}

/** Follows a finger or the mouse, also outside of the element. move(x, y): 0..1 of the box. */
const drag = (box, move) => ({
  onPointerDown: (e) => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); },
  onPointerMove: (e) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const r = box.current.getBoundingClientRect();
    move((e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height);
  },
});
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function Curve({ points, interpolator, onChange }) {
  const box = useRef(null);
  const f = interpolator(points), line = Array.from({ length: 65 }, (_, i) => `${i / 64},${1 - f(i / 64)}`).join(' ');
  const put = (i, y) => onChange(points.map((p, k) => (k === i ? [p[0], clamp(Math.round(y * 100) / 100)] : p)));
  return (
    <div className="try-curve" ref={box}>
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        <path d="M.25 0V1M.5 0V1M.75 0V1M0 .25H1M0 .5H1M0 .75H1" /><path d="M0 1L1 0" /><polyline points={line} />
      </svg>
      {points.map(([x, y], i) => (
        <button key={x} type="button" className="try-handle" role="slider" aria-orientation="vertical" aria-label={['Blacks', 'Dark tones', 'Middle tones', 'Light tones', 'Whites'][i]} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(y * 100)}
          style={{ left: `${x * 100}%`, top: `${(1 - y) * 100}%` }} {...drag(box, (_, v) => put(i, 1 - v))}
          onKeyDown={(e) => { const d = ARROWS[e.key]; if (d) { e.preventDefault(); put(i, y + (d[0] - d[1]) * 0.02); } }} />
      ))}
    </div>
  );
}

/** Handles of a mask. Its places are in shares of the photo's long side. */
function Shape({ mask, box, ratio, onChange }) {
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

export default function Try({ photo = 'hills', title = 'Try it', sliders, ideas = [], presets = false, curve = false, geo = null, mask = null }) {
  const src = PHOTOS[photo], ratio = src.w / src.h;
  const box = useRef(null), canvas = useRef(null), renderer = useRef(null);
  const [tools, setTools] = useState(null), [failed, setFailed] = useState(false), [before, setBefore] = useState(false);
  const [look, setLook] = useState({}), [points, setPoints] = useState(CURVE), [turn, setTurn] = useState({});
  const [shape, setShape] = useState(mask && MASKS[mask]), [area, setArea] = useState(!!mask), [invert, setInvert] = useState(false);
  const [tab, setTab] = useState(sliders && Object.keys(sliders)[0]), [preset, setPreset] = useState(null), [width, setWidth] = useState(0);

  // Loaded only when it comes near the screen, and let go when the page is left.
  useEffect(() => {
    let gone = false;
    const start = async () => {
      try {
        const image = new Image();
        image.src = `/play/${photo}.webp`;
        const [t] = await Promise.all([import('./tools.js'), image.decode()]);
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

  useEffect(() => {
    if (!tools || !width) return undefined;
    const frame = requestAnimationFrame(() => {
      if (!renderer.current) return;
      const curved = points.some(([x, y]) => x !== y), m = shape && { id: 'try', type: mask, on: true, invert, ...shape, adj: { ...tools.noAdj(), ...look } };
      const adj = before ? { ...tools.NEUTRAL, curves: null } : { ...tools.NEUTRAL, curves: null, ...(m ? { masks: [m] } : look), ...(curved && { curves: { rgb: points } }) };
      const size = { w: src.w, h: src.h }, g = tools.readyGeo({ ...tools.freshGeo(), ...(!before && { angle: turn.angle ?? 0, tilt: { v: turn.v ?? 0, h: turn.h ?? 0 } }) }, src.w, src.h);
      const w = Math.min(src.w, Math.round(width * Math.min(2, devicePixelRatio)));
      renderer.current.draw(w, Math.round(w / ratio), tools.sourceMap(g, g.crop, size), adj, { show: area && !before ? 'try' : null });
    });
    return () => cancelAnimationFrame(frame);
  }, [tools, width, look, points, turn, shape, area, invert, before]);

  const change = (more) => { setPreset(null); setArea(false); setLook((l) => ({ ...l, ...more })); };
  const reset = () => { setLook({}); setPoints(CURVE); setTurn({}); setShape(mask && MASKS[mask]); setArea(!!mask); setInvert(false); setPreset(null); };
  const use = ({ look: l, curve: c, geo: g }) => { reset(); if (l) { setLook(l); setArea(false); } if (c) setPoints(CURVE.map(([x], i) => [x, c[i]])); if (g) setTurn(g); };
  const item = (k) => { const [, label, min = -100, max = 100] = tools.ADJUSTMENTS.flatMap((g) => g.items).find((i) => i[0] === k); return { label, min, max }; };
  const hold = { onPointerDown: () => setBefore(true), onPointerUp: () => setBefore(false), onPointerLeave: () => setBefore(false), onPointerCancel: () => setBefore(false), onBlur: () => setBefore(false),
    onKeyDown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setBefore(true); } }, onKeyUp: () => setBefore(false) };

  return (
    <section className="try" aria-label={title}>
      <div className="try-head"><strong>{title}</strong>
        <div className="try-row"><button type="button" disabled={!tools} {...hold} aria-pressed={before}>Hold for before</button><button type="button" disabled={!tools} onClick={reset}>Reset</button></div>
      </div>
      <div className="try-photo" ref={box} style={{ aspectRatio: `${src.w} / ${src.h}` }}>
        <img src={`/play/${photo}.webp`} alt={src.alt} width={src.w} height={src.h} loading="lazy" />
        <canvas ref={canvas} role="img" aria-label={`${src.alt}, with your changes`} hidden={!tools} />
        {tools && mask && !before && <Shape mask={{ type: mask, ...shape }} box={box} ratio={ratio} onChange={(s) => setShape((o) => ({ ...o, ...s }))} />}
      </div>
      {failed ? <p className="try-note">This browser cannot draw the photo here. Pandora needs WebGL 2, which it does not have or has turned off.</p> : (
        <fieldset className="try-tools" disabled={!tools}>
          {ideas.length > 0 && <div className="try-row"><span className="try-kicker">Ideas</span>{ideas.map(([name, set]) => <button key={name} type="button" onClick={() => use(set)}>{name}</button>)}</div>}
          {tools && presets && tools.BUILT_IN.map(([group, list]) => (
            <div className="try-row" key={group}><span className="try-kicker">{group}</span>{list.map((p) => <button key={p.id} type="button" aria-pressed={preset === p.id} onClick={() => { setPreset(p.id); setLook(p.look); }}>{p.name}</button>)}</div>
          ))}
          {tools && curve && <Curve points={points} interpolator={tools.interpolator} onChange={setPoints} />}
          {mask && <div className="try-row"><button type="button" aria-pressed={area} onClick={() => setArea(!area)}>Show area</button><button type="button" aria-pressed={invert} onClick={() => setInvert(!invert)}>Invert</button></div>}
          {sliders && Object.keys(sliders).length > 1 && <Tabs names={Object.keys(sliders)} on={tab} onPick={setTab} label="Which sliders" />}
          <div className="try-sliders">
            {tools && sliders?.[tab].map((k) => <Slider key={k} {...item(k)} value={look[k] ?? 0} onChange={(v) => change({ [k]: v })} />)}
            {tools && geo?.map((k) => <Slider key={k} label={GEO[k][0]} min={GEO[k][1]} max={GEO[k][2]} value={turn[k] ?? 0} onChange={(v) => setTurn((t) => ({ ...t, [k]: v }))} />)}
          </div>
        </fieldset>
      )}
    </section>
  );
}
