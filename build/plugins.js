// Three small build steps:
//  wasmEngine()    puts the engine for Aureliano files into the app's script.
//  rawDecoder()    serves LibRaw + our worker verbatim under /raw/<hash>/, so
//                  public/_headers can give that path its own CSP.
//  offlineWorker() writes /sw.js with the exact list of built files.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const require = createRequire(import.meta.url);
const root = join(import.meta.dirname, '..');
const sha = (...parts) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest('hex').slice(0, 12);

// Emscripten builds its C++ bindings with `new Function`, which would need
// 'unsafe-eval'. These closures do the same work. Every replacement must match
// exactly once, so a changed package fails the build instead of shipping eval.
const HELPERS = `
function plainInvoker(argTypes, isMethod, returns, needsStack) {
  const n = argTypes.length - 2;
  return (humanName, bindingError, invoker, fn, runDestructors, fromRet, toThis, ...rest) => {
    const toWire = rest.slice(0, n), dtors = rest.slice(n);
    return function (...a) {
      const stack = needsStack ? [] : null, wired = [];
      if (isMethod) wired.push(toThis(stack, this));
      for (let i = 0; i < n; i++) wired.push(toWire[i](stack, a[i]));
      const rv = invoker(fn, ...wired);
      if (needsStack) runDestructors(stack);
      else for (let i = isMethod ? 1 : 2, k = 0; i < argTypes.length; i++) {
        if (argTypes[i].destructorFunction !== null) dtors[k++](wired[isMethod ? i - 1 : i - 2]);
      }
      if (returns) return fromRet(rv);
    };
  };
}
function plainCaller(kind, c, readers, size, isVoid) {
  return (handle, methodName, destructorsRef, args) => {
    const a = readers.map((read, i) => read(args + i * size));
    let v;
    if (kind === 0) v = c.toValue(handle)(...a);
    else if (kind === 1) v = c.toValue(handle)[c.getStringOrSymbol(methodName)](...a);
    else if (kind === 2) v = new (c.toValue(handle))(...a);
    else v = a[a.length - 1];
    if (!isVoid) return c.emval_returnValue(c.toReturnWire, destructorsRef, v);
  };
}
`;

export function patchLibraw(source) {
  let s = source.replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
  for (const [from, to] of [
    ['new Function(_,d)}', 'plainInvoker(e,r,t,i)}'],
    ['new Function(Object.keys(u),v)(...Object.values(u))', 'plainCaller(t,u,l,n,i.isVoid)'],
  ]) {
    if (s.split(from).length !== 2) throw new Error(`libraw-wasm changed: expected exactly one "${from}"`);
    s = s.replace(from, () => to);
  }
  if (/new Function|\beval\(/.test(s)) throw new Error('libraw-wasm still contains dynamic code');
  return s + HELPERS;
}

const EXPORTS = ['aureliano_alloc', 'aureliano_ask', 'aureliano_free', 'memory'];

export function wasmEngine() {
  const id = 'virtual:aureliano-engine';
  return {
    name: 'aureliano-engine',
    resolveId: (v) => (v === id ? `\0${id}` : null),
    load(v) {
      if (v !== `\0${id}`) return null;
      const bytes = readFileSync(require.resolve('aureliano/aureliano.wasm')), module = new WebAssembly.Module(bytes);
      const has = WebAssembly.Module.exports(module).map((e) => e.name).filter((n) => !n.startsWith('__')).sort();
      // It must not be able to reach anything of the page.
      if (WebAssembly.Module.imports(module).length || has.join() !== EXPORTS.join()) throw new Error(`the engine changed: exports ${has}`);
      return `export default ${JSON.stringify(gzipSync(bytes, { level: 9 }).toString('base64'))}`;
    },
  };
}

export function rawDecoder() {
  const dist = dirname(require.resolve('libraw-wasm'));
  const files = {
    'libraw.js': patchLibraw(readFileSync(join(dist, 'libraw.js'), 'utf8')),
    'libraw.wasm': readFileSync(join(dist, 'libraw.wasm')),
    'worker.js': readFileSync(join(root, 'src/raw/worker.js'), 'utf8'),
    'light.js': readFileSync(join(root, 'src/raw/light.js'), 'utf8'),
  };
  const base = `raw/${sha(...Object.values(files))}`;
  return {
    name: 'diego-raw-decoder',
    config: () => ({ define: { __RAW_WORKER__: JSON.stringify(`/${base}/worker.js`) } }),
    generateBundle() {
      for (const [name, source] of Object.entries(files)) this.emitFile({ type: 'asset', fileName: `${base}/${name}`, source });
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = req.url.startsWith(`/${base}/`) && req.url.slice(base.length + 2).split('?')[0];
        if (!name || !Object.hasOwn(files, name)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
        res.end(files[name]);
      });
    },
  };
}

export function offlineWorker() {
  let out;
  return {
    name: 'diego-offline',
    apply: 'build',
    configResolved(c) { out = join(c.root, c.build.outDir); },
    closeBundle() {
      if (!existsSync(join(out, 'index.html'))) return;
      const all = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((d) => d.isFile() && d.name !== 'sw.js')
        .map((d) => relative(out, join(d.parentPath, d.name)).split('\\').join('/')).sort();
      // _headers is hashed too: saved responses keep the CSP they came with.
      const version = sha(...all.flatMap((f) => [f, readFileSync(join(out, f))]));
      const files = all.filter((f) => f !== '_headers' && f !== '_redirects' && !f.endsWith('.woff'))
        .map((f) => (f === 'index.html' ? '/' : `/${f}`));
      const sw = readFileSync(join(root, 'src/sw/sw.js'), 'utf8')
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace("['__FILES__']", JSON.stringify(files));
      writeFileSync(join(out, 'sw.js'), sw);
    },
  };
}
