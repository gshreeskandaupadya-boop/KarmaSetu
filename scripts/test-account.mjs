/**
 * Account page (/account) browser test — mock adapter end-to-end.
 *
 * Covers: GET /me shape for a Worker, PATCH /me permission enforcement
 * (role/scope/identity/status → 403 for Worker and Admin alike), phone /
 * language validation, POST /me/password rules, persistence across login,
 * pending-upload warning on logout, and queued uploads surviving logout.
 *
 * Run: node scripts/test-account.mjs  (starts its own Vite dev server)
 */
import assert from 'node:assert/strict';
import { launchBrowser, withTestServer, switchUser, DEMO_PASSWORD } from './testHelpers.mjs';

const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('BROWSER CONSOLE ERR:', m.text()); });

const log = [];
const ok = (name, cond, extra = '') => {
  log.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) throw new Error(`Assertion failed: ${name} ${extra}`);
};

await withTestServer({ kind: 'dev', port: 5193 }, async (baseUrl) => {
  await switchUser(page, baseUrl, 'worker1.demo');

  // Service-level checks run in the page against the real mock adapter.
  const svc = await page.evaluate(async () => {
    const load = (p) => import(p);
    const accountService = (await load('/src/services/accountService.js')).default;
    const authService = (await load('/src/services/authService.js')).default;
    const evidenceService = (await load('/src/services/evidenceService.js')).default;
    const taskService = (await load('/src/services/taskService.js')).default;
    const out = { log: [] };
    const check = (name, cond, extra = '') => {
      out.log.push(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
      if (!cond) throw new Error(`Assertion failed: ${name} ${extra}`);
    };
    const expectError = async (name, fn, status, code) => {
      try {
        await fn();
        check(name, false, 'expected an error');
      } catch (e) {
        check(name, e.status === status && (!code || e.code === code), `${e.status} ${e.code} ${e.message}`);
      }
    };

    // GET /me — Worker profile shape
    const me = await accountService.getMe();
    check('GET /me returns worker profile', me.username === 'worker1.demo' && me.role === 'Worker', JSON.stringify(me));
    check('GET /me shows village scope and Active status', me.villages.join(',') === 'Rampur' && me.scopeLabel === 'Rampur' && me.status === 'active' && me.statusLabel === 'Active');
    check('GET /me includes phone + language defaults', me.phone === '+919876543214' && me.language === 'en');

    // PATCH /me — Admin-only fields are 403, never silently dropped
    await expectError('PATCH /me role rejected 403', () => accountService.updateMe({ role: 'Admin' }), 403);
    await expectError('PATCH /me villages rejected 403', () => accountService.updateMe({ villages: ['Devpur'] }), 403);
    await expectError('PATCH /me scopeLabel rejected 403', () => accountService.updateMe({ scopeLabel: 'Devpur' }), 403);
    await expectError('PATCH /me reportsTo rejected 403', () => accountService.updateMe({ reportsTo: 'admin-1' }), 403);
    await expectError('PATCH /me employeeId rejected 403', () => accountService.updateMe({ employeeId: 'other' }), 403);
    await expectError('PATCH /me isActive rejected 403', () => accountService.updateMe({ isActive: false }), 403);
    const after403 = await accountService.getMe();
    check('403 attempts leave the profile unchanged', after403.role === 'Worker' && after403.villages.join(',') === 'Rampur');

    // PATCH /me — validation
    await expectError('PATCH /me bad phone rejected 422', () => accountService.updateMe({ phone: '123' }), 422);
    await expectError('PATCH /me bad language rejected 422', () => accountService.updateMe({ language: 'fr' }), 422);

    // PATCH /me — happy path, normalised + persisted
    const updated = await accountService.updateMe({ name: 'Meena Worker', phone: '98765 43211', language: 'hi' });
    check('PATCH /me updates name, phone and language', updated.name === 'Meena Worker' && updated.phone === '+919876543211' && updated.language === 'hi');
    const reread = await accountService.getMe();
    check('PATCH /me persists', reread.name === 'Meena Worker' && reread.phone === '+919876543211' && reread.language === 'hi');
    await accountService.updateMe({ name: 'Meena Devi', phone: '+919876543214', language: 'en' }); // restore seed values

    // POST /me/password — rules
    await expectError('wrong current password 422', () => accountService.changeMyPassword({ currentPassword: 'Nope#12345', newPassword: 'College#2026New' }), 422);
    await expectError('weak new password 422', () => accountService.changeMyPassword({ currentPassword: 'Demo@12345', newPassword: 'short' }), 422);
    await expectError('same-as-current password 422', () => accountService.changeMyPassword({ currentPassword: 'Demo@12345', newPassword: 'Demo@12345' }), 422);
    await expectError('confirm mismatch 422', () => accountService.changeMyPassword({ currentPassword: 'Demo@12345', newPassword: 'College#2026New', confirmPassword: 'Other#1234' }), 422);
    const pw = await accountService.changeMyPassword({ currentPassword: 'Demo@12345', newPassword: 'College#2026New', confirmPassword: 'College#2026New' });
    check('strong password change succeeds', pw.ok === true && pw.user.mustChangePassword === false);
    await authService.logout();
    await expectError('GET /me unauthenticated 401', () => accountService.getMe(), 401);
    await authService.login('worker1.demo', 'College#2026New');
    check('new password logs in', (await accountService.getMe()).username === 'worker1.demo');
    await accountService.changeMyPassword({ currentPassword: 'College#2026New', newPassword: 'Demo@12345' }); // restore

    // Admin cannot self-promote/demote via /me either
    await authService.logout();
    await authService.login('admin.demo', 'Demo@12345');
    await expectError('Admin PATCH /me role rejected 403', () => accountService.updateMe({ role: 'Worker' }), 403);
    await authService.logout();
    await authService.login('worker1.demo', 'Demo@12345');

    // Queue an offline upload, then check the Account page warns on logout
    await taskService.startWork('KS-1042').catch(() => {});
    await taskService.setSimulatedOffline(true);
    const photos = evidenceService.buildSamplePhotos(2, 'road-clean');
    const off = await evidenceService.submitEvidence({
      taskId: 'KS-1042', phase: 'initial', photos, remark: 'Account test offline upload',
      location: { lat: 26.84, lng: 80.94 },
    });
    check('offline submit queued', off.queued === true && off.item.status === 'queued');
    out.queuedId = off.item.id;
    return out;
  });
  log.push(...svc.log);

  // UI: /account as Worker (phone viewport) shows read-only details + pending uploads
  await page.goto(`${baseUrl}/account`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  const bodyText = await page.locator('body').innerText();
  ok('Account page heading', /My account/.test(bodyText));
  ok('Read-only employee ID shown', bodyText.includes('worker1.demo'));
  ok('Read-only role shown', bodyText.includes('Worker'));
  ok('Read-only Rampur scope shown', bodyText.includes('Rampur'));
  ok('Read-only Active status shown', bodyText.includes('Active'));
  ok('Phone field prefilled', (await page.locator('[data-testid="account-phone"]').inputValue()) === '+919876543214');
  const pendingText = await page.locator('[data-testid="pending-uploads"]').innerText();
  ok('Pending upload shown on Account page', /Queued|not synced/i.test(pendingText), pendingText.replace(/\s+/g, ' ').slice(0, 120));
  ok('No horizontal overflow at 390px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  // Logout warns while uploads are unsynced; cancelling keeps the session
  await page.locator('[data-testid="logout-button"]').click();
  await page.getByRole('dialog', { name: /Sign out with uploads not synced/ }).waitFor({ state: 'visible', timeout: 10000 });
  const dialogText = await page.getByRole('dialog').innerText();
  ok('Logout warning mentions unsynced uploads', /not synced/i.test(dialogText) && /will not delete/i.test(dialogText));
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.waitForTimeout(300);
  ok('Cancel keeps session on /account', page.url().endsWith('/account'));

  // Confirming logs out but must NOT delete the queued upload
  await page.locator('[data-testid="logout-button"]').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.waitForURL((u) => u.pathname === '/login', { timeout: 15000 });
  ok('Confirmed logout lands on /login', true);
  await switchUser(page, baseUrl, 'worker1.demo');
  const queueAfter = await page.evaluate(async (queuedId) => {
    const evidenceService = (await import('/src/services/evidenceService.js')).default;
    const items = await evidenceService.getQueue();
    return items.find((i) => i.id === queuedId) || null;
  }, svc.queuedId).catch(() => null);
  ok('Queued upload survives logout', Boolean(queueAfter) && queueAfter.status === 'queued', queueAfter ? `${queueAfter.id} ${queueAfter.status}` : 'missing');

  // Desktop: avatar opens /account
  await page.setViewportSize({ width: 1280, height: 800 });
  await switchUser(page, baseUrl, 'officer1.demo');
  await page.locator('[data-testid="avatar-menu-button"]:visible').click();
  await page.locator('[data-testid="avatar-profile-link"]:visible').click();
  await page.waitForURL((u) => u.pathname === '/account', { timeout: 15000 });
  ok('Desktop avatar opens /account', true);
  await page.waitForTimeout(1000);
  ok('Officer account shows Block A scope', (await page.locator('body').innerText()).includes('Block A'));
});

console.log(log.join('\n'));
assert.ok(log.every((l) => l.startsWith('PASS')), 'all account checks must pass');
await browser.close();
