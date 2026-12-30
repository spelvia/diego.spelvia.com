<script>
  let { id, label, value = $bindable(0), min = -100, max = 100, step = 1, zero = 0, oncommit } = $props();
  const digits = $derived(step < 0.1 ? 2 : step < 1 ? 1 : 0);
  const show = (v) => `${v > 0 && min < 0 ? '+' : ''}${v.toFixed(digits)}`;
  const reset = () => { value = zero; oncommit?.(); };

  let field;
  let typing = $state(false);

  // Typed values: anything that is not a number puts the old one back.
  function typed() {
    if (field.value === show(value)) return; // a number from a file can be between the steps
    const text = field.value.trim().replace(',', '.').replace('\u2212', '-');
    const n = text === '' ? NaN : Number(text);
    if (Number.isFinite(n)) {
      const v = Math.min(max, Math.max(min, +(Math.round(n / step) * step).toFixed(digits)));
      if (v !== value) { value = v; oncommit?.(); }
    }
    field.value = show(value);
  }
  function key(e) {
    if (e.key === 'Enter') field.blur(); // blur fires change
    else if (e.key === 'Escape') { field.value = show(value); field.blur(); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      field.value = String((parseFloat(field.value) || 0) + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1));
      typed();
      field.select();
    }
  }
</script>

<div class={['slider', { changed: value !== zero }]}>
  <label for={id} ondblclick={reset} title="Double-click to reset">{label}</label>
  <!-- iPhone number pads have no minus sign, so only positive ranges use one. -->
  <input
    bind:this={field} class="num" type="text" inputmode={min < 0 ? 'text' : 'decimal'} autocomplete="off"
    aria-label={`${label} value`} title="Click to type a value"
    value={show(value)} tabindex={typing ? 0 : -1}
    onfocus={() => { typing = true; field.select(); }} onblur={() => { typing = false; typed(); }} onchange={typed} onkeydown={key}
  />
  <input {id} type="range" {min} {max} {step} bind:value onchange={() => oncommit?.()} ondblclick={reset}
    onkeydown={(e) => { if (e.key === 'Enter') field.focus(); }}
    style:--fill={`${((value - min) / (max - min)) * 100}%`}
    style:--zero={`${((zero - min) / (max - min)) * 100}%`} />
</div>

<style>
  .slider {
    display: grid;
    grid-template-columns: 1fr auto;
    align-items: baseline;
    gap: 0.15rem 0.5rem;
  }
  label { font-size: 0.82rem; color: var(--muted); cursor: default; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
  .changed label { color: var(--ink); }
  .slider .num {
    width: 3.4rem; padding: 0 0.15rem;
    border: 0; border-bottom: 1px solid transparent;
    text-align: right; line-height: 1.4;
    font-family: var(--mono); font-size: 0.75rem; color: var(--muted); font-variant-numeric: tabular-nums;
    cursor: text;
  }
  .slider.changed .num { color: var(--ink); }
  .slider .num:hover { border-color: var(--rule); }
  .slider .num:focus { border-color: var(--ink); color: var(--ink); outline: none; }
  @media (max-width: 820px) { .slider .num { font-size: 16px; line-height: 1.2; } }
  [type='range'] {
    grid-column: 1 / -1;
    width: 100%;
    margin: 0;
    height: 18px;
    appearance: none;
    background: transparent;
    cursor: pointer;
  }
  [type='range']::-webkit-slider-runnable-track {
    height: 2px;
    background: linear-gradient(to right,
      var(--rule) 0 min(var(--zero), var(--fill)),
      var(--ink) min(var(--zero), var(--fill)) max(var(--zero), var(--fill)),
      var(--rule) max(var(--zero), var(--fill)) 100%);
  }
  [type='range']::-moz-range-track {
    height: 2px;
    background: linear-gradient(to right,
      var(--rule) 0 min(var(--zero), var(--fill)),
      var(--ink) min(var(--zero), var(--fill)) max(var(--zero), var(--fill)),
      var(--rule) max(var(--zero), var(--fill)) 100%);
  }
  [type='range']::-webkit-slider-thumb {
    appearance: none;
    width: 12px; height: 12px; margin-top: -5px;
    border-radius: 50%;
    background: var(--paper);
    border: 2px solid var(--ink);
  }
  [type='range']::-moz-range-thumb {
    width: 8px; height: 8px;
    border-radius: 50%;
    background: var(--paper);
    border: 2px solid var(--ink);
  }
  [type='range']:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
  /* Easier to grab with a finger. */
  @media (pointer: coarse) {
    [type='range'] { height: 28px; }
    [type='range']::-webkit-slider-thumb { width: 20px; height: 20px; margin-top: -9px; }
    [type='range']::-moz-range-thumb { width: 16px; height: 16px; }
  }
</style>
