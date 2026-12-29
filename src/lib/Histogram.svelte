<script>
  import { peak } from './histogram.js';
  // data: see countPixels()
  let { data, clip, dark = false, onclip } = $props();
  const W = 256, H = 72;

  function draw(el) {
    const ctx = el.getContext('2d');
    ctx.clearRect(0, 0, W, H);
    if (!data) return;
    const top = peak(data);
    ctx.globalCompositeOperation = dark ? 'screen' : 'multiply'; // overlaps go toward ink
    for (const [k, colour] of [['r', '#e58a78'], ['g', '#8dbb84'], ['b', '#86a5da']]) {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let i = 0; i < 256; i++) ctx.lineTo(i + 0.5, H - Math.min(1, Math.sqrt(data[k][i] / top)) * (H - 2));
      ctx.lineTo(W, H);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }
  const pct = (v) => (v === 0 ? '0%' : v < 0.001 ? '<0.1%' : `${(v * 100).toFixed(1)}%`);
</script>

<div class="histogram">
  <div role="img" aria-label="Histogram"><canvas width={W} height={H} {@attach draw}></canvas></div>
  <div class="foot">
    <span class="fine mono">Black {pct(data?.low ?? 0)}</span>
    <button class="link" aria-pressed={clip} onclick={onclip} title="Show lost detail on the photo (J)">{clip ? 'Hide clipping' : 'Show clipping'}</button>
    <span class="fine mono">White {pct(data?.high ?? 0)}</span>
  </div>
</div>

<style>
  .histogram { display: grid; gap: 0.3rem; }
  canvas { display: block; width: 100%; height: 72px; border: 1px solid var(--rule); }
  .foot { display: flex; justify-content: space-between; align-items: baseline; }
  @media (max-width: 820px) { canvas { height: 44px; } }
</style>
