// Runs test/browser/grain.html in Brave/Chrome (a throwaway profile, driven
// over the DevTools protocol) and checks that grain survives export.
// BROWSER overrides the browser path. ANGLE=swiftshader forces software GL.
import { createServer } from 'vite';
import { launch } from './harness.mjs';

const server = await createServer({ server: { port: 8823, strictPort: true }, logLevel: 'error' });
await server.listen();
const page = await launch({ port: 9334, size: '400,300' });

try {
  await page.goto('http://localhost:8823/test/browser/grain.html');
  await page.wait("!document.getElementById('result').textContent.startsWith('running')", 'grain results', 180_000);
  const text = await page.eval("document.getElementById('result').textContent");
  if (!text.startsWith('RESULT ')) throw new Error(text);

  const r = JSON.parse(text.slice(7));
  console.log(`renderer: ${r.renderer}\nfragment int precision (min/max/bits): ${JSON.stringify(r.precision)}`);
  console.table(r.results);
  let failed = false;
  for (const f of ['jpeg', 'png']) {
    const base = r.results.find((x) => x.format === f && x.grain === 0);
    for (const x of r.results.filter((x) => x.format === f && x.grain > 0)) {
      // Grain must add clearly measurable noise in the file, also at phone width.
      if (x.full < base.full + 1 || x.phone1170 < base.phone1170 + 1) {
        console.error(`FAIL ${f} grain ${x.grain}: no grain in the exported file`);
        failed = true;
      }
    }
  }
  if (failed) process.exitCode = 1; else console.log('PASS: grain is present in exported files');
} finally {
  await page.close();
  await server.close();
}
