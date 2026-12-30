// A photo to play with, inside a page:
//   <Try photo="hills" sliders={{ Light: ['exposure', 'contrast'] }} ideas={[['Bring back the sky', { highlights: -80 }]]} />
//   sliders: tabs of sliders of the app. geo: the same for straightening.
//   presets, curve: show those. mask: 'linear' or 'radial', with handles on the photo.
import { useEffect, useRef, useState } from 'react';
import { Handles, Hold, PHOTOS, Slider, clamp, drag, usePhoto, ARROWS } from './parts.jsx';

const GEO = { angle: ['Straighten', -45, 45], v: ['Vertical perspective', -100, 100], h: ['Horizontal perspective', -100, 100] };
const CURVE = [[0, 0], [0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [1, 1]];
const MASKS = { linear: { x0: 0.5, y0: 0.08, x1: 0.5, y1: 0.34 }, radial: { cx: 0.5, cy: 0.42, rx: 0.24, ry: 0.13, turn: 0, feather: 50 } };

function Tabs({ names, on, onPick, label }) {
  return <div className="try-row" role="group" aria-label={label}>{names.map((n) => <button key={n} type="button" aria-pressed={n === on} onClick={() => onPick(n)}>{n}</button>)}</div>;
}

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

export default function Try({ photo = 'hills', title = 'Try it', sliders, ideas = [], presets = false, curve = false, geo = null, mask = null }) {
  const src = PHOTOS[photo], ratio = src.w / src.h;
  const { box, canvas, renderer, tools, failed, width } = usePhoto(photo), [before, setBefore] = useState(false);
  const [look, setLook] = useState({}), [points, setPoints] = useState(CURVE), [turn, setTurn] = useState({});
  const [shape, setShape] = useState(mask && MASKS[mask]), [area, setArea] = useState(!!mask), [invert, setInvert] = useState(false);
  const [tab, setTab] = useState(sliders && Object.keys(sliders)[0]), [preset, setPreset] = useState(null);

  useEffect(() => {
    if (!tools || !width) return undefined;
    const frame = requestAnimationFrame(() => {
      if (!renderer.current) return;
      const curved = points.some(([x, y]) => x !== y), m = shape && { id: 'try', type: mask, on: true, invert, ...shape, adj: { ...tools.noAdj(), ...look } };
      const adj = before ? { ...tools.NEUTRAL, curves: null, process: 2 } : { ...tools.NEUTRAL, curves: null, process: 2, ...(m ? { masks: [m] } : look), ...(curved && { curves: { rgb: points } }) };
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

  return (
    <section className="try" aria-label={title}>
      <div className="try-head"><strong>{title}</strong>
        <div className="try-row"><Hold disabled={!tools} on={before} onHold={setBefore} /><button type="button" disabled={!tools} onClick={reset}>Reset</button></div>
      </div>
      <div className="try-photo" ref={box} style={{ aspectRatio: `${src.w} / ${src.h}` }}>
        <img src={`/play/${photo}.webp`} alt={src.alt} width={src.w} height={src.h} loading="lazy" />
        <canvas ref={canvas} role="img" aria-label={`${src.alt}, with your changes`} hidden={!tools} />
        {tools && mask && !before && <Handles mask={{ type: mask, ...shape }} box={box} ratio={ratio} onChange={(s) => setShape((o) => ({ ...o, ...s }))} />}
      </div>
      {failed ? <p className="try-note">This browser cannot draw the photo here. Diego Studio needs WebGL 2, which it does not have or has turned off.</p> : (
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
