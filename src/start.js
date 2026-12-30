import { mount } from 'svelte';
import App from './App.svelte';

// public/boot.js reloads the page when a file is missing, so not once this has started.
if (!('failed' in document.documentElement.dataset)) {
  mount(App, { target: document.getElementById('app') });
  dispatchEvent(new Event('pandora:started'));
}
