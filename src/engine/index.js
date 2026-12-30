// The one engine for Aureliano files, written in Rust. The iPhone app and the command
// line use the same one. It imports nothing: text goes in, text comes out.
import { createEngine } from 'aureliano/engine';
import bytes from '#engine-bytes';

const engine = createEngine(bytes);
export const { API_VERSION, KINDS, LIMITS, SETTINGS, MORE_SETTINGS, MASK_SETTINGS, CURVES, PHOTO, SHAPES, FUNCTIONS, update, rename, toName, resolvePath, write, writeMask, writeManifest, updatePipeline, shapeValue } = engine;

// Files of the app from when it was called Pandora start with another word. They are not read:
// the engine says how a file has to start, and here it also says that nothing else has to change.
const OLD = /^\s*["']?apiVersion["']?\s*:\s*["']?pandora\/v1\b/m;
const START = `"apiVersion: ${API_VERSION}"`, WHY = `This file is from Pandora, which is now Diego Studio. Change "pandora/v1" to "${API_VERSION}" at the top of the file. The rest can stay as it is.`;
/** out with that message where an old file is the reason. texts: { path: text } of the files that were read. */
const kindly = (out, texts) => {
  const say = (e) => (e.message.includes(START) && OLD.test(texts.get(e.file) ?? '') ? { ...e, message: WHY } : e);
  return { ...out, errors: out.errors.map(say), ...(out.files && { files: out.files.map((f) => ({ ...f, errors: f.errors.map(say) })) }) };
};
/** load, which also remembers the texts it gave. */
const noting = (load, texts) => load && ((p) => { const text = load(p); if (typeof text === 'string') texts.set(p, text); return text; });
const reader = (read, usual) => (text, { file = usual, ...how } = {}) => { const texts = new Map([[file, String(text)]]); return kindly(read(text, { ...how, file, load: noting(how.load, texts) }), texts); };

export const compile = reader(engine.compile, 'preset.yaml'), readManifest = reader(engine.readManifest, 'edit.yaml'), readPipeline = reader(engine.readPipeline, 'pipeline.yaml');
export const applyJob = (text, job, { load, ...how } = {}) => { const texts = new Map(); return kindly(engine.applyJob(text, job, { ...how, load: noting(load, texts) }), texts); };
export const apply = (list, { load, ...how } = {}) => {
  const texts = new Map(list.map(({ file = 'preset.yaml', text }) => [file, text]));
  return kindly(engine.apply(list.map((f) => ({ ...f, ...(f.load && { load: noting(f.load, texts) }) })), { ...how, load: noting(load, texts) }), texts);
};
