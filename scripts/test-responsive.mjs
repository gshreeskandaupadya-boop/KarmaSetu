/**
 * Responsive & shell QA sweep across Desktop (1280x800), Mobile (390x844) and Tablet (768x1024).
 *
 * Asserts on every screen and open modal/sheet:
 *  - document.documentElement.scrollWidth <= window.innerWidth (no horizontal page overflow;
 *    global overflow-x:hidden was intentionally NOT used to mask overflow)
 *  - The disclaimer in the active language is visibly rendered
 *  - Zero pageerror and zero console.error events, zero HTTP >=400 responses
 *  - Modals and Confirm/Action sheets behave as bottom sheets on <768px and centered dialogs on >=768px
 *  - Wrong-role visits show role-appropriate shell (Worker always in WorkerShell) + 403 Access restricted view
 */
import assert from 'node:assert/strict';
import { translate } from '../src/i18n.js';
import {
  launchBrowser,
  withTestServer,
  switchUser,
  useDemoControl,
  DISCLAIMER,
  DEMO_PASSWORD,
} from './testHelpers.mjs';

const VIEWPORTS = [
  { width: 1280, height: 800, label: 'desktop-1280' },
  { width: 390, height: 844, label: 'mobile-390' },
  { width: 768, height: 1024, label: 'tablet-768' },
];

const ROLE_ROUTES = {
  Admin: [
    '/admin/overview', '/admin/users', '/schemes', '/workflows', '/audit', '/reports', '/account',
    '/admin/tasks/KS-1042', '/issues', '/notifications', '/officer', '/no-such-page',
  ],
  Officer: [
    '/officer', '/tasks', '/tasks/new', '/tasks/KS-1042', '/tasks/KS-1028/closure',
    '/officer/tasks/KS-1042/close', '/issues', '/issues/ISS-201', '/issues?tab=grievances',
    '/corrective-actions', '/corrective-actions/CA-80', '/reports', '/audit', '/notifications', '/account',
    '/admin/overview', '/no-such-route',
  ],
  Supervisor: [
    '/supervisor', '/tasks', '/tasks/KS-1043', '/supervisor/review/KS-1043', '/review/KS-1040',
    '/issues', '/issues/ISS-201', '/corrective-actions', '/corrective-actions/CA-80',
    '/corrective-actions/CA-75/verify', '/supervisor/verify/KS-1054', '/field-team', '/account',
    '/reports', '/audit', '/notifications', '/officer',
  ],
  Worker: [
    '/worker', '/worker/tasks/KS-1042', '/worker/tasks/KS-1042/evidence', '/worker/tasks/KS-1031',
    '/worker/sync', '/worker/alerts', '/worker/me', '/account', '/issues', '/notifications',
    '/admin/users', '/officer', '/nonexistent-page',
  ],
};

const failures = [];
let checksRun = 0;
const DISCLAIMERS = Object.fromEntries(
  ['en', 'kn', 'hi'].map((lang) => [lang, translate(lang, 'disclaimer')]),
);

async function inspectScreen(page, label, bucket, vp) {
  checksRun += 1;
  const info = await page.evaluate((disclaimers) => {
    const vw = window.innerWidth;
    const overflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw;
    const culprits = [];
    if (overflow > 1) {
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > vw + 1) {
          const style = window.getComputedStyle(el);
          if (style.visibility !== 'hidden' && style.display !== 'none') {
            culprits.push(`${el.tagName}.${String(el.className || '').slice(0, 60)} right=${Math.round(r.right)}`);
          }
        }
        if (culprits.length >= 6) break;
      }
    }
    const lang = document.documentElement.lang || 'en';
    const expected = disclaimers[lang] || disclaimers.en;
    const disc = Array.from(document.querySelectorAll('div, p')).some((el) => {
      if (el.textContent.trim() !== expected) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && window.getComputedStyle(el).visibility !== 'hidden';
    });
    return { overflow, disc, culprits };
  }, DISCLAIMERS);

  const errs = bucket.splice(0, bucket.length);
  if (info.overflow > 1 || !info.disc || errs.length) {
    const msg = `FAIL ${label} (overflow=${info.overflow}px, disclaimer=${info.disc}) ${info.culprits.join(' | ')} ${errs.slice(0, 4).join(' || ')}`;
    failures.push(msg);
    console.error(' ', msg);
  } else {
    void vp;
    console.log(`  ✓ ${label}`);
  }
}

async function assertDialogPlacement(page, label, vp) {
  checksRun += 1;
  const boxes = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('[role="dialog"]'))
      .filter((d) => d.getClientRects().length > 0)
      .map((d) => {
        const r = d.getBoundingClientRect();
        return { label: d.getAttribute('aria-label') || '', x: r.x, y: r.y, width: r.width, height: r.height };
      });
  });
  const b = boxes[boxes.length - 1];
  if (!b) {
    failures.push(`FAIL ${label}: no visible dialog`);
    console.error(`  FAIL ${label}: no visible dialog`);
    return;
  }
  let ok = true;
  let mode = '';
  if (vp.width < 768) {
    mode = 'bottom-sheet';
    ok =
      Math.abs(b.y + b.height - vp.height) <= 3 &&
      b.width >= vp.width - 2 &&
      Math.abs(b.x) <= 2;
  } else {
    mode = 'centered';
    const midY = b.y + b.height / 2;
    ok = Math.abs(midY - vp.height / 2) <= 12 && b.width <= vp.width - 20;
  }
  if (ok) {
    console.log(`  ✓ ${label} dialog placement (${mode}, w=${Math.round(b.width)}, h=${Math.round(b.height)})`);
  } else {
    const msg = `FAIL ${label} expected ${mode} on ${vp.width}x${vp.height}, got box=${JSON.stringify(b)}`;
    failures.push(msg);
    console.error(' ', msg);
  }
}

await withTestServer({ kind: 'dev', port: Number(process.env.RESPONSIVE_PORT || 5193) }, async (baseUrl) => {
  const browser = await launchBrowser();
  try {
    for (const vp of VIEWPORTS) {
      console.log(`\n================ ${vp.label} (${vp.width}x${vp.height}) ================`);
      for (const [role, routes] of Object.entries(ROLE_ROUTES)) {
        console.log(`\n[${vp.label} · ${role}]`);
        const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
        const page = await ctx.newPage();
        const errs = [];
        page.on('pageerror', (e) => errs.push(`pageerror: ${e.message}`));
        page.on('console', (m) => { if (m.type() === 'error') errs.push(`console.error: ${m.text()}`); });
        page.on('response', (r) => {
          if (r.status() >= 400 && !r.url().includes('/__vite')) errs.push(`HTTP ${r.status()}: ${r.url()}`);
        });

        try {
          // Login screen itself (with quick-login button for first role checks):
          await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
          await page.locator('#login-username').waitFor({ state: 'visible', timeout: 20000 });
          await page.waitForTimeout(200);
          await inspectScreen(page, `${vp.label} [login]`, errs, vp);

          // Demo quick-login buttons are intentionally disabled by default.
          // Exercise the real credential flow instead of changing that policy.
          const demoUsername = { Admin: 'admin.demo', Officer: 'officer1.demo', Supervisor: 'supervisor1.demo', Worker: 'worker1.demo' }[role];
          await page.locator('#login-username').fill(demoUsername);
          await page.locator('#login-password').fill(DEMO_PASSWORD);
          await page.getByRole('button', { name: 'Sign in', exact: true }).click();
          await page.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 20000 });
          await page.waitForTimeout(400);

          for (const r of routes) {
            await page.goto(`${baseUrl}${r}`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(420);
            await inspectScreen(page, `${vp.label} [${role}] ${r}`, errs, vp);

            // Wrong-role checks for Worker: must stay in WorkerShell with Worker bottom tabs visible.
            if (role === 'Worker' && (r === '/admin/users' || r === '/officer')) {
              checksRun += 1;
              const workerShellOk = await page.evaluate(() => {
                const workerTabLink = document.querySelector('a[href="/worker"]');
                return Boolean(workerTabLink && workerTabLink.getClientRects().length > 0 && document.body.innerText.includes('Access restricted'));
              });
              if (!workerShellOk) {
                failures.push(`FAIL ${vp.label} [Worker] wrong-role ${r} not rendered inside WorkerShell with Access restricted`);
                console.error(`  FAIL ${vp.label} [Worker] wrong-role ${r} shell/403 check`);
              } else {
                console.log(`  ✓ ${vp.label} [Worker] wrong-role ${r} uses WorkerShell + 403`);
              }
            }
          }

          // Role-specific dialogs & sheets:
          if (role === 'Admin') {
            await page.goto(`${baseUrl}/admin/users`, { waitUntil: 'domcontentloaded' });
            await page.getByRole('button', { name: 'Add user', exact: true }).waitFor({ state: 'visible' });
            await page.getByRole('button', { name: 'Add user', exact: true }).click();
            await page.getByRole('dialog', { name: 'Add user' }).waitFor({ state: 'visible' });
            await inspectScreen(page, `${vp.label} [Admin] modal Add user`, errs, vp);
            await assertDialogPlacement(page, `${vp.label} [Admin] Add user`, vp);
            await page.getByRole('dialog', { name: 'Add user' }).getByRole('button', { name: 'Cancel', exact: true }).click();

            // Deactivate ConfirmDialog (works in both desktop table and mobile cards)
            const deactivateBtn = page.getByRole('button', { name: 'Deactivate', exact: true }).filter({ visible: true }).first();
            await deactivateBtn.click();
            const lastDialog = page.locator('[role="dialog"]').last();
            await lastDialog.waitFor({ state: 'visible', timeout: 10000 });
            await inspectScreen(page, `${vp.label} [Admin] Deactivate ConfirmDialog`, errs, vp);
            await assertDialogPlacement(page, `${vp.label} [Admin] Deactivate ConfirmDialog`, vp);
            await lastDialog.getByRole('button', { name: 'Cancel', exact: true }).click();

            // Mobile nav drawer if visible
            const menuBtn = page.getByRole('button', { name: 'Menu', exact: true });
            if (await menuBtn.isVisible().catch(() => false)) {
              await menuBtn.click();
              await page.locator('[role="dialog"]').last().waitFor({ state: 'visible' });
              await inspectScreen(page, `${vp.label} [Admin] mobile Menu drawer`, errs, vp);
              await page.keyboard.press('Escape');
              await page.waitForTimeout(150);
            }

            // Bell popover
            await page.locator('button[aria-label^="Notifications"]:visible').first().click();
            await page.getByRole('dialog', { name: 'Notifications' }).waitFor({ state: 'visible' });
            await inspectScreen(page, `${vp.label} [Admin] bell popover`, errs, vp);
            await page.keyboard.press('Escape');

            // HI language on /workflows & /admin/users
            await page.goto(`${baseUrl}/admin/users`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(500);
            const hiBtn = page.getByRole('button', { name: 'HI', exact: true }).filter({ visible: true }).first();
            if (await hiBtn.isVisible().catch(() => false)) {
              await hiBtn.click();
              await page.waitForTimeout(300);
              await inspectScreen(page, `${vp.label} [Admin] HI language on /admin/users`, errs, vp);
              const enBtn = page.getByRole('button', { name: 'EN', exact: true }).filter({ visible: true }).first();
              if (await enBtn.isVisible().catch(() => false)) await enBtn.click();
              await page.waitForTimeout(200);
            }
          }

          if (role === 'Officer') {
            // Close dialog already visited via URL; verify disabled when task not ready:
            await page.goto(`${baseUrl}/officer/tasks/KS-1042/close`, { waitUntil: 'domcontentloaded' });
            const cd = page.getByRole('dialog', { name: 'Close this task?' });
            await cd.waitFor({ state: 'visible', timeout: 10000 });
            await inspectScreen(page, `${vp.label} [Officer] CloseTaskDialog conditions`, errs, vp);
            await assertDialogPlacement(page, `${vp.label} [Officer] CloseTaskDialog`, vp);
            await cd.getByRole('button', { name: 'Cancel', exact: true }).click();
          }

          if (role === 'Supervisor') {
            await page.goto(`${baseUrl}/supervisor/review/KS-1043`, { waitUntil: 'domcontentloaded' });
            await page.getByRole('button', { name: 'Reject and raise issue', exact: true }).click();
            const rd = page.getByRole('dialog', { name: 'Reject and raise issue' });
            await rd.waitFor({ state: 'visible' });
            await inspectScreen(page, `${vp.label} [Supervisor] Reject dialog`, errs, vp);
            await assertDialogPlacement(page, `${vp.label} [Supervisor] Reject sheet`, vp);
            await rd.getByRole('button', { name: 'Cancel', exact: true }).click();
          }

          if (role === 'Worker') {
            await page.goto(`${baseUrl}/worker`, { waitUntil: 'domcontentloaded' });
            await page.getByRole('button', { name: 'Report a problem', exact: true }).first().click();
            const rp = page.getByRole('dialog', { name: 'Report a problem' });
            await rp.waitFor({ state: 'visible' });
            await inspectScreen(page, `${vp.label} [Worker] Report a problem modal`, errs, vp);
            await assertDialogPlacement(page, `${vp.label} [Worker] Report a problem`, vp);
            await rp.getByRole('button', { name: 'Cancel', exact: true }).click();

            // Mock offline UI on 390/mobile (DemoPanel Go offline)
            await page.goto(`${baseUrl}/worker/sync`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(400);
            await useDemoControl(page, 'Go offline');
            await page.goto(`${baseUrl}/worker/tasks/KS-1042/evidence`, { waitUntil: 'domcontentloaded' });
            await page.getByTestId('offline-save-banner').waitFor({ state: 'visible' });
            await inspectScreen(page, `${vp.label} [Worker] offline evidence banner`, errs, vp);
            await useDemoControl(page, 'Go online');
          }
        } catch (err) {
          failures.push(`FAIL ${vp.label} [${role}] EXCEPTION: ${err.message}`);
          console.error(`  EXCEPTION in ${vp.label} [${role}]: ${err.stack || err.message}`);
        } finally {
          await ctx.close();
        }
      }
    }

    // Sanity reference check for imports used above
    void DEMO_PASSWORD;
    assert.equal(DISCLAIMER, 'College project demo · sample data · not a government portal');
  } finally {
    await browser.close().catch(() => {});
  }

  console.log(`\nResponsive checks run: ${checksRun}; failures: ${failures.length}`);
  if (failures.length) {
    throw new Error(`${failures.length} responsive check(s) failed:\n${failures.join('\n')}`);
  }
  console.log('✅ RESPONSIVE SWEEP PASSED — no overflow, disclaimer on every screen, no console/page errors.');
}).catch((err) => {
  console.error('\n❌ RESPONSIVE TEST FAILED:', err?.stack || err);
  process.exit(1);
});
