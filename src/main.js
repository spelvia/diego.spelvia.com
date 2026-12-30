import './app.css';
import { loadUi, night, showUi } from './lib/settings.js';

// Before anything is drawn, so no other theme flashes by.
const paint = () => { let kept = null; try { kept = localStorage; } catch { /* storage blocked */ } showUi(loadUi(kept)); };
paint();
night().addEventListener('change', paint);

import('./start.js').catch((e) => {
  console.error(e);
  // A missing file: public/boot.js answers, and reloads once.
  if (typeof WebAssembly === 'object' && !dispatchEvent(new Event('diego:failed', { cancelable: true }))) return;
  document.getElementById('app').textContent = 'Diego Studio could not start. It needs WebAssembly, which this browser does not have or has turned off (Lockdown Mode does that).';
});

// Offline: save the app's own files. Not in dev, where it would hide changes.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .catch((e) => console.warn('Offline mode is unavailable:', e));
}
