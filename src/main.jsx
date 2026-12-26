import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/noto-sans-devanagari/devanagari-400.css';
import '@fontsource/noto-sans-devanagari/devanagari-500.css';
import '@fontsource/noto-sans-devanagari/devanagari-600.css';
import '@fontsource/noto-sans-devanagari/devanagari-700.css';
import '@fontsource/noto-sans-kannada/kannada-400.css';
import '@fontsource/noto-sans-kannada/kannada-500.css';
import '@fontsource/noto-sans-kannada/kannada-600.css';
import '@fontsource/noto-sans-kannada/kannada-700.css';
import './index.css';
import App from '../A/frontend/App';

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Service worker is ONLY registered in production builds so Vite HMR/dev modules are never cached.
if (import.meta.env.PROD && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  const collectAssetUrls = () =>
    Array.from(
      new Set(
        performance
          .getEntriesByType('resource')
          .map((entry) => entry.name)
          .filter((href) => {
            try {
              const u = new URL(href);
              return u.origin === window.location.origin && u.pathname.startsWith('/assets/');
            } catch {
              return false;
            }
          })
          .map((href) => new URL(href).pathname)
      )
    );

  const pushUrlsToWorker = async () => {
    try {
      const reg = await navigator.serviceWorker.ready;
      const target = reg.active || navigator.serviceWorker.controller;
      if (target) {
        target.postMessage({ type: 'CACHE_URLS', urls: collectAssetUrls() });
      }
    } catch {
      // SW warm-cache is best-effort; install precache already holds shell + bundles
    }
  };

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => {
        pushUrlsToWorker();
        setTimeout(pushUrlsToWorker, 1500);
        setTimeout(pushUrlsToWorker, 3500);
      })
      .catch(() => {});
  });

  navigator.serviceWorker.addEventListener?.('controllerchange', pushUrlsToWorker);
}
