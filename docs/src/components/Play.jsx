// An Aureliano file to play with. The code is an ordinary block inside it:
//   <Play title="..." ideas={[['Colder', ['temperature: 15', 'temperature: -30']]]}>
//   (a ```yaml block)
//   </Play>
//   ideas: [name, [text, what to put there]]. iso: buttons for the ISO that photo.iso gives.
//   The code runs in the app's own engine, and handles of a mask write their places into it.
import { Children, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Handles, Hold, PHOTOS, Slider, usePhoto } from './parts.jsx';

const load = async () => { const [draw, code] = await Promise.all([import('./tools.js'), import('./codeTools.js')]); return { ...draw, ...code }; };
const textOf = (node) => (typeof node === 'string' ? node : Children.toArray(node?.props?.children ?? node).map((c) => (typeof c === 'string' ? c : textOf(c))).join(''));
const FILE = 'photo.yaml', ISOS = [100, 1600, 6400, 12800];
const short = (v) => String(+(+v).toFixed(1));

/** The app's sliders for what a file has under values. */
function Values({ defs, values, onChange }) {
  return defs.map((d) => {
    const v = values[d.key] ?? d.default, label = d.label || d.key, set = (x) => onChange({ ...values, [d.key]: x }), span = d.max - d.min;
    if (d.type === 'number') return <Slider key={d.key} label={label} min={d.min} max={d.max} step={span > 20 ? 1 : span > 2 ? 0.1 : 0.01} zero={d.default} value={v} onChange={set} />;
    if (d.type === 'yes/no') return <label key={d.key} className="try-check"><input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />{label}</label>;
    if (d.type === 'choice') return <div key={d.key} className="try-row" role="group" aria-label={label}><span className="try-kicker">{label}</span>{d.options.map((o) => <button key={o} type="button" aria-pressed={o === v} onClick={() => set(o)}>{o}</button>)}</div>;
    return <label key={d.key} className="try-check">{label}<input type="text" value={v} maxLength={200} onChange={(e) => set(e.target.value)} /></label>;
  });
}

export default function Play({ photo = 'hills', title, ideas = [], iso = false, children }) {
  const src = PHOTOS[photo], ratio = src.w / src.h, first = useMemo(() => `${textOf(<>{children}</>).trimEnd()}\n`, [children]);
  const { box, canvas, renderer, tools, failed, width } = usePhoto(photo, load), [before, setBefore] = useState(false);
  const [text, setText] = useState(first), [values, setValues] = useState({}), [light, setLight] = useState(iso ? ISOS[0] : null), [copied, setCopied] = useState(false);
  const id = useId(), field = useRef(null), good = useRef(null);

  const photoFacts = useMemo(() => ({ iso: light, width: src.w, height: src.h, raw: false }), [light, src]);
  const shelf = useMemo(() => tools?.starterFiles().files ?? {}, [tools]);
  const ran = useMemo(() => tools && tools.runCode([{ file: FILE, text, values, known: [] }], photoFacts, shelf), [tools, text, values, photoFacts, shelf]);
  if (ran?.look) good.current = ran; // while there is a mistake, the photo keeps its last good look
  const shown = good.current, mask = ran?.look && ran.masks[0];

  useEffect(() => {
    if (!tools || !width || !shown) return undefined;
    const frame = requestAnimationFrame(() => {
      if (!renderer.current) return;
      const g = tools.readyGeo(tools.freshGeo(), src.w, src.h), w = Math.min(src.w, Math.round(width * Math.min(2, devicePixelRatio)));
      const look = before ? { ...tools.NEUTRAL, curves: null, process: shown.look.process } : { ...shown.look, masks: shown.masks };
      renderer.current.draw(w, Math.round(w / ratio), tools.sourceMap(g, g.crop, { w: src.w, h: src.h }), look, {});
    });
    return () => cancelAnimationFrame(frame);
  }, [tools, width, shown, before]);

  // The handles change the same numbers that could be typed.
  const move = (patch) => {
    const masks = [{ ...mask, ...patch }], next = tools.followMasks({ files: [{ file: FILE, text, values, known: [] }], masks: ran.masks }, masks, photoFacts, shelf);
    if (next) setText(next.files[0].text);
  };
  const key = (e) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || !tools) return;
    e.preventDefault();
    const insert = tools.newLine(text, e.target.selectionStart);
    // Unlike setting the value, this keeps the browser's own undo.
    if (!document.execCommand('insertText', false, insert)) e.target.setRangeText(insert, e.target.selectionStart, e.target.selectionEnd, 'end');
  };
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { field.current.select(); } };
  const reset = () => { setText(first); setValues({}); setLight(iso ? ISOS[0] : null); };
  const lines = text.split('\n'), bad = new Set(ran?.errors.map((e) => e.line)), defs = ran?.files[0].defs ?? [];
  const gets = shown && [...tools.ADJUSTMENTS.flatMap((g) => g.items).map(([k, label]) => [label, shown.look[k]]), ...shown.masks.flatMap((m) => tools.MASK_SLIDERS.map(([k, label]) => [`${label}, in the mask`, m.adj[k]]))].filter(([, v]) => v);

  return (
    <section className="try play" aria-label={title}>
      <div className="try-head"><strong>{title}</strong>
        <div className="try-row"><Hold disabled={!tools} on={before} onHold={setBefore} /><button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button><button type="button" disabled={!tools} onClick={reset}>Reset</button></div>
      </div>
      <div className="try-photo" ref={box} style={{ aspectRatio: `${src.w} / ${src.h}` }}>
        <img src={`/play/${photo}.webp`} alt={src.alt} width={src.w} height={src.h} loading="lazy" />
        <canvas ref={canvas} role="img" aria-label={`${src.alt}, with this file applied`} hidden={!tools} />
        {mask && !before && <Handles mask={mask} box={box} ratio={ratio} onChange={move} />}
      </div>
      <div className="play-code">
        <div className="play-lines" aria-hidden="true">{lines.map((_, i) => <div key={i} className={bad.has(i + 1) ? 'bad' : undefined}>{i + 1}</div>)}</div>
        <div className="play-paper">
          <pre aria-hidden="true">{lines.map((l, i) => <div key={i} className={bad.has(i + 1) ? 'bad' : undefined}>{tools ? tools.colour(l).map(([kind, t], k) => <span key={k} className={kind || undefined}>{t}</span>) : l}{'\n'}</div>)}</pre>
          <textarea ref={field} value={text} readOnly={!tools} onChange={(e) => setText(e.target.value)} onKeyDown={key} maxLength={20000} aria-label={`Code: ${title}`} aria-invalid={bad.size > 0} aria-describedby={`${id}-say`}
            wrap="off" spellCheck="false" autoComplete="off" autoCapitalize="off" autoCorrect="off" />
        </div>
      </div>
      {failed ? <p className="try-note">This part cannot run here. It needs WebGL 2 and WebAssembly, which this browser does not have or has turned off. The code works in the app.</p> : (
        <fieldset className="try-tools" disabled={!tools}>
          <div id={`${id}-say`} role="log" className="play-say">
            {ran?.errors.length ? ran.errors.slice(0, 3).map((e, i) => <p key={i} className="bad">{e.line ? `Line ${e.line}: ` : ''}{e.message}</p>)
              : gets && <p><b>The photo gets</b> {gets.length ? gets.map(([label, v]) => `${label} ${short(v)}`).join(', ') : 'nothing yet'}</p>}
          </div>
          {ideas.length > 0 && <div className="try-row"><span className="try-kicker">Ideas</span>{ideas.map(([name, [from, to]]) => <button key={name} type="button" onClick={() => { setValues({}); setText(first.replace(from, to)); }}>{name}</button>)}</div>}
          {iso && <div className="try-row" role="group" aria-label="ISO of the photo"><span className="try-kicker">Photo&rsquo;s ISO</span>{ISOS.map((n) => <button key={n} type="button" aria-pressed={n === light} onClick={() => setLight(n)}>{n}</button>)}</div>}
          {defs.length > 0 && <div className="try-sliders"><Values defs={defs} values={values} onChange={setValues} /></div>}
        </fieldset>
      )}
    </section>
  );
}
