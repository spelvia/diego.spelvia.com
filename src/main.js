import './app.css';

import('./start.js').catch((e) => {
  console.error(e);
  document.getElementById('app').textContent = 'Pandora could not start. It needs WebAssembly, which this browser does not have or has turned off (Lockdown Mode does that).';
});

// Offline: save the app's own files. Not in dev, where it would hide changes.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .catch((e) => console.warn('Offline mode is unavailable:', e));
}
