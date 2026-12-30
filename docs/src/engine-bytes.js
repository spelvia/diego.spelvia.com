// The engine for Aureliano files, as a file of this site. The app cannot load
// anything, so it has the same bytes inside its script instead: see src/engine/.
const r = await fetch(new URL('aureliano/aureliano.wasm', import.meta.url));
if (!r.ok) throw new Error(`the engine could not be loaded: ${r.status}`);

export default await r.arrayBuffer();
