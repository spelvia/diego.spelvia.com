import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { offlineWorker, rawDecoder } from './build/plugins.js';

export default defineConfig({
  plugins: [svelte(), rawDecoder(), offlineWorker()],
  build: {
    // Never inline assets as data: URIs; the CSP only allows 'self'.
    assetsInlineLimit: 0,
    // No injected inline polyfill script.
    modulePreload: { polyfill: false },
    sourcemap: false,
    target: 'es2022',
  },
});
