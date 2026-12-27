/**
 * Production build + Service Worker offline verification (`npm run test:offline`).
 *
 * 1. Builds production bundle (`vite build`) so public/sw.js (registered only in PROD) is active.
 * 2. Starts `vite preview` (production server) and signs in as worker1.demo.
 * 3. Waits for navigator.serviceWorker.ready and an active controller, verifies precached shell & assets in Cache Storage.
 * 4. Turns REAL browser offline mode on (`context.setOffline(true)`).
 * 5. Reloads /worker (cold navigation while offline), opens task detail /worker/tasks/KS-1042 and /notifications offline.
 * 6. Opens evidence page offline, adds demo photos, saves to queue -> queued in IndexedDB, appears on /worker/sync as Queued.
 * 7. Goes back online (`context.setOffline(false)`), syncs queued evidence -> Synced.
 * 8. Requires ZERO `requestfailed` events, ZERO `pageerror`, ZERO `console.error` throughout, and disclaimer on every screen.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ROOT,
  launchBrowser,
  withTestServer,
  switchUser,
  DISCLAIMER,
  DEMO_PASSWORD,
} from './testHelpers.mjs';

if (!process.env.BASE_URL && process.env.SKIP_BUILD !== '1') {
  console.log('Building production bundle (vite build)…');
  const build = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (build.status !== 0) {
    console.error('Production build failed — aborting offline test.');
    process.exit(1);
  }
}

const SW_CACHE_NAME = 'karmasetu-shell-v3';

async function assertOfflineShellOk(page, label, { expectNavigatorOffline = false } = {}) {
  await page.waitForFunction(
    (txt) => {
      const hasDisc = Array.from(document.querySelectorAll('div, p')).some((el) => {
        if (el.textContent.trim() !== txt) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      return hasDisc && document.getElementById('root')?.children.length > 0;
    },
    DISCLAIMER,
    { timeout: 20000 }
  );
  const state = await page.evaluate(() => ({
    online: navigator.onLine,
    controller: Boolean(navigator.serviceWorker?.controller),
    overflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  // Note: Chromium's Blink sets navigator.onLine=true on freshly loaded documents served from ServiceWorkerCache;
  // context.setOffline(true) is active at the browser network layer (verified by 0 requestfailed & offline network tests).
  if (expectNavigatorOffline) {
    assert.equal(state.online, false, `${label}: navigator.onLine must be false for an in-page offline session`);
  }
  assert.equal(state.controller, true, `${label}: page must be controlled by service worker while offline`);
  assert.ok(state.overflow <= 1, `${label}: horizontal overflow ${state.overflow}px`);
  console.log(`  ✓ ${label} (offline shell + data rendered, SW controller active)`);
}

await withTestServer({ kind: 'preview', port: Number(process.env.OFFLINE_PORT || 4196) }, async (baseUrl) => {
  const browser = await launchBrowser();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'allow',
  });
  const page = await context.newPage();

  const pageErrors = [];
  const consoleErrors = [];
  const requestFailures = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('requestfailed', (r) => requestFailures.push(`${r.url()} — ${r.failure()?.errorText || 'unknown'}`));

  try {
    console.log('\n▶ 1. Production app loads in mock mode and worker1.demo signs in');
    await page.goto(`${baseUrl}/login`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Worker', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('button', { name: 'Worker', exact: true }).click();
    await page.waitForURL('**/worker', { timeout: 25000 });
    await page.getByText('KS-1042').first().waitFor({ state: 'visible', timeout: 15000 });
    assert.ok(!page.url().endsWith('/login'), 'Should sign in with demo quick-login (no mustChangePassword for worker1.demo)');
    console.log('  ✓ worker1.demo signed in and landed on /worker (seed account without forced password reset)');

    console.log('\n▶ 2. Wait for production service worker ready + controller + cache priming');
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      if (!reg.active) throw new Error('SW registration has no active worker');
      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 4000);
          navigator.serviceWorker.addEventListener('controllerchange', () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
      }
    });
    // One online reload ensures the active worker controls this page from the start.
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15000 });
    await page.getByText('KS-1042').first().waitFor({ state: 'visible', timeout: 15000 });

    // Give CACHE_URLS handler a moment to cache fonts & asset URLs referenced by page.
    await page.waitForTimeout(2000);

    const cacheSummary = await page.evaluate(async (cacheName) => {
      const keys = await caches.keys();
      const cache = await caches.open(cacheName);
      const reqs = await cache.keys();
      const urls = reqs.map((r) => new URL(r.url).pathname);
      return {
        cacheNames: keys,
        hasRoot: urls.includes('/'),
        hasIndex: urls.includes('/index.html'),
        jsCount: urls.filter((u) => u.endsWith('.js')).length,
        cssCount: urls.filter((u) => u.endsWith('.css')).length,
        fontCount: urls.filter((u) => /\.(woff2?|ttf)$/.test(u)).length,
      };
    }, SW_CACHE_NAME);
    assert.ok(cacheSummary.cacheNames.includes(SW_CACHE_NAME), `Cache ${SW_CACHE_NAME} must exist`);
    assert.ok(cacheSummary.hasRoot || cacheSummary.hasIndex, 'HTML shell must be cached');
    assert.ok(cacheSummary.jsCount >= 1 && cacheSummary.cssCount >= 1, `JS and CSS bundles must be cached: ${JSON.stringify(cacheSummary)}`);
    console.log('  ✓ Service worker active & controlling page:', JSON.stringify(cacheSummary));

    // Visit key worker routes ONLINE once so local IndexedDB state & routes are warm.
    await page.goto(`${baseUrl}/worker/tasks/KS-1042/evidence`, { waitUntil: 'load' });
    await page.getByTestId('evidence-panel').waitFor({ state: 'visible', timeout: 15000 });
    await page.goto(`${baseUrl}/notifications`, { waitUntil: 'load' });
    await page.waitForTimeout(600);
    await page.goto(`${baseUrl}/worker`, { waitUntil: 'load' });
    await page.getByText('KS-1042').first().waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForTimeout(800);

    // Record request failures starting just before offline so online warm-up is separately clean too:
    assert.deepEqual(pageErrors, [], `Page errors during online warm-up: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors during online warm-up: ${consoleErrors.join(' | ')}`);
    assert.deepEqual(requestFailures, [], `Request failures during online warm-up: ${requestFailures.join(' | ')}`);
    console.log('  ✓ Online warm-up finished with 0 page errors, 0 console errors, 0 request failures');

    console.log('\n▶ 3. Go REAL offline (context.setOffline(true)) and reload /worker');
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await assertOfflineShellOk(page, 'Reload /worker while offline');
    await page.getByText('KS-1042').first().waitFor({ state: 'visible', timeout: 15000 });
    await assertOfflineShellOk(page, 'WorkerShell bottom nav & tasks list rendered from local storage offline');
    console.log('  ✓ /worker offline renders cached local tasks from IndexedDB');

    console.log('\n▶ 4. Deep-link navigation while offline: task detail & notifications');
    await page.goto(`${baseUrl}/worker/tasks/KS-1042`, { waitUntil: 'domcontentloaded' });
    await assertOfflineShellOk(page, 'Open /worker/tasks/KS-1042 while offline');
    await page.getByText('Road repair, 200 m').first().waitFor({ state: 'visible', timeout: 15000 });
    console.log('  ✓ Task detail KS-1042 renders offline with full title');

    await page.goto(`${baseUrl}/notifications`, { waitUntil: 'domcontentloaded' });
    await assertOfflineShellOk(page, 'Open /notifications while offline');
    await page.getByText('Notifications').first().waitFor({ state: 'visible', timeout: 15000 });
    console.log('  ✓ Notifications screen renders offline');

    console.log('\n▶ 5. Add demo photos & queue evidence offline');
    // Return online briefly to reload /worker from network (navigator.onLine=true in Blink for SW-served docs),
    // then turn browser network offline again while staying on this live page so navigator.onLine === false too.
    await context.setOffline(false);
    await page.goto(`${baseUrl}/worker`, { waitUntil: 'load' });
    await page.getByText('KS-1042').first().waitFor({ state: 'visible', timeout: 15000 });
    await context.setOffline(true);
    await page.waitForFunction(() => navigator.onLine === false, null, { timeout: 10000 });

    // Client-side navigation (SPA) from /worker -> task evidence while offline:
    await page.locator('a[href="/worker/tasks/KS-1042/evidence"]').first().click();
    await page.getByTestId('offline-save-banner').waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('button', { name: 'Add demo sample photo' }).waitFor({ state: 'visible', timeout: 15000 });
    await assertOfflineShellOk(page, 'Evidence page while offline (in-app offline state)', { expectNavigatorOffline: true });

    await page.getByRole('button', { name: 'Add demo sample photo' }).click();
    await page.getByRole('button', { name: 'Add demo sample photo' }).click();
    await page.getByText('2 of 2 photos added').waitFor({ state: 'visible', timeout: 8000 });
    await page.getByLabel('Remark').fill('Offline demo entry — pipe cleaning completed near junction.');
    await page.getByRole('button', { name: 'Save to queue', exact: true }).click();

    await page.waitForURL('**/worker/sync', { timeout: 20000 });
    await assertOfflineShellOk(page, 'Sync queue screen while offline', { expectNavigatorOffline: true });
    await page.getByTestId('queue-item-queued').filter({ hasText: 'KS-1042' }).first().waitFor({ state: 'visible', timeout: 10000 });
    console.log('  ✓ Evidence saved to offline queue (IndexedDB), listed as Queued on /worker/sync');

    // Strict offline zero-failure assertions (covers cold SW reloads, deep links AND in-app offline queue):
    assert.deepEqual(pageErrors, [], `Page errors during offline session: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors during offline session: ${consoleErrors.join(' | ')}`);
    assert.deepEqual(requestFailures, [], `Request failures during offline session: ${requestFailures.join(' | ')}`);
    console.log('  ✓ ZERO requestfailed, ZERO pageerror, ZERO console.error while browser offline');

    console.log('\n▶ 6. Go back online -> queued evidence syncs');
    await context.setOffline(false);
    await page.locator('header').getByText('Online', { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByTestId('queue-item-synced').first().waitFor({ state: 'visible', timeout: 30000 }).catch(async () => {
      await page.goto(`${baseUrl}/worker/sync`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('queue-item-synced').first().waitFor({ state: 'visible', timeout: 20000 });
    });
    assert.deepEqual(pageErrors, [], `Page errors after reconnect: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `Console errors after reconnect: ${consoleErrors.join(' | ')}`);
    assert.deepEqual(requestFailures, [], `Request failures after reconnect: ${requestFailures.join(' | ')}`);
    console.log('  ✓ Queued evidence synced automatically once online; still 0 errors & 0 request failures');

    void switchUser;
    void DEMO_PASSWORD;
    console.log('\n✅ PROD OFFLINE TEST PASSED — SW cached shell, offline routes, offline photo queue, clean reconnect.');
  } catch (err) {
    console.error('\n❌ PROD OFFLINE TEST FAILED:', err?.stack || err);
    if (pageErrors.length) console.error('pageErrors:', pageErrors);
    if (consoleErrors.length) console.error('consoleErrors:', consoleErrors);
    if (requestFailures.length) console.error('requestFailures:', requestFailures);
    throw err;
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}).catch(() => {
  process.exit(1);
});
