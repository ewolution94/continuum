import './app.css';
// Folio's shared elements (vendor/ewo, from `npm run vendor -- continuum` in Folio); each defines itself once.
import '../vendor/ewo/elements/button.js';
import '../vendor/ewo/elements/field.js';
import '../vendor/ewo/elements/segmented.js';
import '../vendor/ewo/elements/switch.js';
import '../vendor/ewo/elements/sheet.js';
import '../vendor/ewo/elements/settings-button.js';
import '../vendor/ewo/elements/empty.js';
import '../vendor/ewo/elements/skeleton.js';
import '../vendor/ewo/elements/toaster.js';
import { pressFeedback } from '../vendor/ewo/elements/press.js';

import { mount } from 'svelte';
import App from './App.svelte';
import { lib } from './lib/library.svelte.ts';
import { loadCensus } from './lib/census.ts';

pressFeedback();

function start() {
  mount(App, { target: document.getElementById('app')! });
  requestAnimationFrame(() => dispatchEvent(new Event('splash:ready')));
  void lib.start();
  loadCensus();
}

if (location.protocol === 'http:' && location.hostname.endsWith('.ewolution.cloud')) {
  // Over plain http the page has no offline shell, no passkeys and no clipboard: off to https.
  location.replace(`https://${location.host}${location.pathname}${location.search}`);
} else if (document.documentElement.classList.contains('splash')) {
  // Installed, the app opens on the splash screen (public/boot.js switches it on). It has to be on screen
  // before the app's first render takes the main thread, or iOS fades its launch image into a blank page.
  let started = false;
  const once = () => {
    if (started) return;
    started = true;
    start();
  };
  requestAnimationFrame(() => setTimeout(once));
  setTimeout(once, 100);
} else {
  start();
}

/**
 * The offline shell and the notifications (public/sw.js). Production only: a worker in front of the dev
 * server would cache the modules Vite is trying to hot-replace.
 */
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
