/* KarmaSetu offline shell service worker (production only).
   Precaches the built index.html and bundled /assets/ JS+CSS on install, then warms cached
   CSS font references and /assets/ URLs reported by the page via CACHE_URLS.
   Cache keys use pathname so they match cleanly regardless of port. */
const CACHE_NAME = 'karmasetu-shell-v3';

function extractAssetPaths(html) {
  return Array.from(
    new Set(
      Array.from(html.matchAll(/(?:src|href)=["']([^"']*\/assets\/[^"']+)["']/g))
        .map((m) => new URL(m[1], self.location.origin).pathname)
        .concat(Array.from(html.matchAll(/["'](\/assets\/[^"']+\.(?:js|css))["']/g)).map((m) => new URL(m[1], self.location.origin).pathname))
    )
  );
}

async function cachePathAndFonts(cache, path) {
  try {
    const cleanPath = new URL(path, self.location.origin).pathname;
    if (!cleanPath.startsWith('/assets/')) return;
    const existing = await cache.match(cleanPath, { ignoreVary: true });
    if (!existing) {
      const res = await fetch(cleanPath, { credentials: 'same-origin', cache: 'reload' });
      if (res && res.ok) await cache.put(cleanPath, res.clone());
    }
    if (cleanPath.endsWith('.css')) {
      const storedCss = await cache.match(cleanPath, { ignoreVary: true });
      const cssText = storedCss ? await storedCss.text() : '';
      const urlRefs = Array.from(cssText.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)).map((m) => m[1]);
      for (const ref of urlRefs) {
        if (ref.startsWith('data:')) continue;
        try {
          const fontPath = new URL(ref, `${self.location.origin}${cleanPath}`).pathname;
          if (fontPath.startsWith('/assets/')) {
            const hasFont = await cache.match(fontPath, { ignoreVary: true });
            if (!hasFont) {
              const fRes = await fetch(fontPath, { credentials: 'same-origin' });
              if (fRes && fRes.ok) await cache.put(fontPath, fRes.clone());
            }
          }
        } catch {
          // ignore one font
        }
      }
    }
  } catch {
    // ignore single asset failure
  }
}

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch('/index.html', { cache: 'reload', credentials: 'same-origin' });
    if (res && res.ok) {
      const html = await res.clone().text();
      await cache.put('/', new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      await cache.put('/index.html', new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      const assetPaths = extractAssetPaths(html);
      for (const p of assetPaths) {
        await cachePathAndFonts(cache, p);
      }
    }
  } catch {
    // Ignore offline install edge; message CACHE_URLS retries when online.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'CACHE_URLS' && Array.isArray(data.urls)) {
    const work = (async () => {
      const cache = await caches.open(CACHE_NAME);
      // Refresh cached HTML shell only while online so SPA navigations work offline.
      if (self.navigator.onLine !== false) {
        try {
          const r = await fetch('/index.html', { credentials: 'same-origin', cache: 'reload' });
          if (r && r.ok) {
            const html = await r.clone().text();
            await cache.put('/', new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
            await cache.put('/index.html', new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
            for (const p of extractAssetPaths(html)) await cachePathAndFonts(cache, p);
          }
        } catch {
          // Ignore network race
        }
      }
      for (const u of data.urls) {
        try {
          const pathname = new URL(u, self.location.origin).pathname;
          await cachePathAndFonts(cache, pathname);
        } catch {
          // ignore single URL
        }
      }
    })();
    event.waitUntil(work);
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // SPA navigations: cached shell while offline; network-first (and update cache) while online.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cached = (await caches.match('/', { ignoreVary: true })) || (await caches.match('/index.html', { ignoreVary: true }));
        if (self.navigator.onLine === false) {
          return cached || new Response('<!doctype html><html><head><meta charset="utf-8"><title>KarmaSetu</title></head><body>KarmaSetu</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
        }
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok) {
            const clone = fresh.clone();
            caches.open(CACHE_NAME).then((c) => c.put('/', clone)).catch(() => {});
            return fresh;
          }
          return cached || fresh;
        } catch {
          return cached || new Response('<!doctype html><html><body>KarmaSetu</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
        }
      })()
    );
    return;
  }

  // Static assets under /assets/ (bundled JS, CSS, fonts): cache-first, never hit network while offline.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(url.pathname, { ignoreVary: true });
        if (cached) return cached;
        if (self.navigator.onLine === false) {
          return new Response('', { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
        }
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((c) => c.put(url.pathname, copy)).catch(() => {});
          }
          return response;
        } catch {
          return new Response('', { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
        }
      })()
    );
  }
});
