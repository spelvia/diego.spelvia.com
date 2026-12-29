// The engine for Pandora files, as a file of this site. The app cannot load
// anything, so it has the same bytes inside its script instead: see src/engine/.
const r = await fetch(new URL('pandorabox/pandora.wasm', import.meta.url));
if (!r.ok) throw new Error(`the engine could not be loaded: ${r.status}`);

export default await r.arrayBuffer();
