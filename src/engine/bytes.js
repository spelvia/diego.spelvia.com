// The engine's WebAssembly, put into the app's own script at build time, so that
// the page needs no way to load anything. See wasmEngine() in build/plugins.js.
import text from 'virtual:aureliano-engine';

const packed = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)); // gzip, or the script would be a quarter larger to load

export default await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
