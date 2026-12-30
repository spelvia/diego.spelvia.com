// The same for the unit tests, which run without a build.
import { readFileSync } from 'node:fs';

export default readFileSync(new URL(import.meta.resolve('aureliano/aureliano.wasm')));
