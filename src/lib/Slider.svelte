<script>
  let { id, label, value = $bindable(0), min = -100, max = 100, zero = 0, oncommit } = $props();
  const reset = () => { value = zero; oncommit?.(); };
</script>

<div class={['slider', { changed: value !== zero }]}>
  <label for={id} ondblclick={reset} title="Double-click to reset">{label}</label>
  <output for={id}>{value > 0 && min < 0 ? '+' : ''}{value}</output>
  <input {id} type="range" {min} {max} step="1" bind:value onchange={() => oncommit?.()}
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
  label { font-size: 0.82rem; color: var(--muted); cursor: default; user-select: none; }
  .changed label { color: var(--ink); }
  output { font-family: var(--mono); font-size: 0.75rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .changed output { color: var(--ink); }
  input {
    grid-column: 1 / -1;
    width: 100%;
    margin: 0;
    height: 18px;
    appearance: none;
    background: transparent;
    cursor: pointer;
  }
  input::-webkit-slider-runnable-track {
    height: 2px;
    background: linear-gradient(to right,
      var(--rule) 0 min(var(--zero), var(--fill)),
      var(--ink) min(var(--zero), var(--fill)) max(var(--zero), var(--fill)),
      var(--rule) max(var(--zero), var(--fill)) 100%);
  }
  input::-moz-range-track {
    height: 2px;
    background: linear-gradient(to right,
      var(--rule) 0 min(var(--zero), var(--fill)),
      var(--ink) min(var(--zero), var(--fill)) max(var(--zero), var(--fill)),
      var(--rule) max(var(--zero), var(--fill)) 100%);
  }
  input::-webkit-slider-thumb {
    appearance: none;
    width: 12px; height: 12px; margin-top: -5px;
    border-radius: 50%;
    background: var(--paper);
    border: 2px solid var(--ink);
  }
  input::-moz-range-thumb {
    width: 8px; height: 8px;
    border-radius: 50%;
    background: var(--paper);
    border: 2px solid var(--ink);
  }
  input:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
</style>
