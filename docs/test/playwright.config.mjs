// The photos to play with, on the built manual with its production headers.
//   (cd docs && npm run build) && npx playwright test -c docs/test/playwright.config.mjs
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import app from '../../playwright.config.js';

export default defineConfig({
  ...app,
  testDir: '.',
  outputDir: '../../test-results/docs',
  use: { ...app.use, viewport: { width: 1280, height: 900 }, baseURL: 'http://localhost:8871' },
  webServer: { command: 'npx wrangler dev --config docs/wrangler.jsonc --port 8871 --inspector-port 0', cwd: fileURLToPath(new URL('../../', import.meta.url)), url: 'http://localhost:8871/privacy', timeout: 60_000 },
});
