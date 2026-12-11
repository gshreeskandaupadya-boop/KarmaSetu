import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium as playwrightChromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const { ROLES, RESOURCES, ACTIONS, defaultMatrix } = require('../../../server/config/permissionMatrix.js');
const root = path.resolve(process.cwd(), '..');
const apiBase = 'http://127.0.0.1:5000';
const webBase = 'http://127.0.0.1:4174';
const chromePath = process.env.CHROME_BIN;
const testMongoUri = process.env.KARMASETU_TEST_MONGO_URI;
if (!chromePath) throw new Error('CHROME_BIN must point to installed Chrome/Chromium; browser tests are not skipped.');
if (!testMongoUri || !/_test(?:\?|$)/i.test(new URL(testMongoUri).pathname + new URL(testMongoUri).search)) {
  throw new Error('Browser integration requires KARMASETU_TEST_MONGO_URI pointing only to an isolated database ending in _test.');
}

const demoPassword = 'KarmaSetu-Integration-Password!';
const accounts = {
  Admin: { email: 'admin@example.test', password: demoPassword },
  Officer: { email: 'officer.scoped@example.test', password: demoPassword },
  Supervisor: { email: 'supervisor.scoped@example.test', password: demoPassword },
  Worker: { email: 'worker.one@example.test', password: 'KarmaSetu-Changed-Password-2026!' },
};

const serverEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  NODE_ENV: 'test',
  MONGO_URI: testMongoUri,
  JWT_SECRET: process.env.JWT_SECRET || 'browser-integration-only-secret-with-32-chars',
  JWT_EXPIRES_IN: '1h',
  RATE_LIMIT_HMAC_SECRET: 'browser-integration-only-rate-limit-key',
  PORT: '5000',
  CLIENT_ORIGIN: 'http://127.0.0.1:4174',
};
const api = spawn(process.execPath, ['server/server.js'], { cwd: root, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'] });
const vite = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', '4174', '--strictPort',
], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
let apiOutput = '';
let viteOutput = '';
api.stdout.on('data', (chunk) => { apiOutput += chunk; });
api.stderr.on('data', (chunk) => { apiOutput += chunk; });
vite.stdout.on('data', (chunk) => { viteOutput += chunk; });
vite.stderr.on('data', (chunk) => { viteOutput += chunk; });
let browser;
let adminPage;

async function waitForHttp(child, url, name, output) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${name} exited (${child.exitCode}): ${output()}`);
    try {
      const result = await fetch(url);
      if (result.ok) return;
    } catch { /* service is still starting */ }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${name}: ${output()}`);
}

async function login(page, role) {
  page.on('pageerror', (error) => console.error(`[browser pageerror] ${error.stack || error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') console.error(`[browser console] ${message.text()}`); });
  await page.goto(`${webBase}/login`);
  try {
    await page.locator('#email').waitFor({ state: 'visible', timeout: 10000 });
  } catch (error) {
    console.error(`[login diagnostic] url=${page.url()} title=${await page.title()} body=${(await page.locator('body').innerText()).slice(0, 2000)}`);
    throw error;
  }
  await page.getByLabel('Email').fill(accounts[role].email);
  await page.getByLabel('Password').fill(accounts[role].password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function authorizedResponse(page, pathname, method = 'GET', body, responseType = 'json') {
  return page.evaluate(async ({ pathname, method, body, responseType }) => {
    const token = localStorage.getItem('karmasetu_token');
    const response = await fetch(pathname, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await (responseType === 'text' ? response.text() : response.json().catch(() => null)) };
  }, { pathname, method, body, responseType });
}

const authorizedJson = (page, pathname, method = 'GET', body) => authorizedResponse(page, pathname, method, body);

try {
  await waitForHttp(api, `${apiBase}/api/health`, 'Express API', () => apiOutput);
  await waitForHttp(vite, `${webBase}/login`, 'Vite production preview', () => viteOutput);
  browser = await playwrightChromium.launch({ headless: true, executablePath: chromePath, args: ['--no-sandbox'] });

  // Start with the application’s actual integration fixtures so every route,
  // role decision, save, audit entry, and reload hits Express + MongoDB.
  adminPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await login(adminPage, 'Admin');
  const adminLanding = new URL(adminPage.url()).pathname;
  assert.equal(adminLanding, '/admin/tasks');
  await adminPage.getByRole('link', { name: 'Permission Matrix' }).click();
  await adminPage.getByRole('heading', { name: 'Role permission matrix' }).waitFor();

  for (const resource of RESOURCES) {
    const resourceLabel = resource.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`).replace(/^./, (letter) => letter.toUpperCase());
    await adminPage.getByRole('heading', { name: resourceLabel, exact: true }).waitFor();
    for (const role of ROLES) for (const action of ACTIONS) {
      await adminPage.getByRole('checkbox', { name: `${role} ${action} ${resource}`, exact: true }).waitFor();
    }
  }

  // Confirm scoped Worker experience before changing its grants.
  const workerPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(workerPage, 'Worker');
  assert.equal(new URL(workerPage.url()).pathname, '/worker');
  await workerPage.getByRole('heading', { name: 'My assigned work' }).waitFor();
  await workerPage.getByText('Own task', { exact: true }).waitFor();
  assert.equal(await workerPage.getByText('Other task', { exact: true }).count(), 0);

  const adminTasks = await authorizedJson(adminPage, '/api/tasks');
  assert.equal(adminTasks.status, 200);
  const tasks = adminTasks.body.data.items;
  const foreignJurisdictionTask = tasks.find((item) => item.title === 'Other task');
  const foreignSchemeTask = tasks.find((item) => item.title === 'Cross-scheme assigned fixture');
  assert.ok(foreignJurisdictionTask && foreignSchemeTask, 'synthetic cross-scope DB fixtures are present');
  for (const foreignTask of [foreignJurisdictionTask, foreignSchemeTask]) {
    const denied = await authorizedJson(workerPage, `/api/tasks/${foreignTask._id}`);
    assert.equal(denied.status, 403, `Worker cannot read task ${foreignTask.title}`);
  }
  const foreignEvidence = await authorizedJson(adminPage, `/api/evidence/task/${foreignSchemeTask._id}`);
  assert.equal(foreignEvidence.status, 200);
  assert.ok(foreignEvidence.body.data.length > 0);
  const evidenceId = foreignEvidence.body.data[0]._id;
  assert.equal((await authorizedJson(workerPage, `/api/evidence/file/${evidenceId}`)).status, 403);
  const foreignIssue = await authorizedJson(adminPage, '/api/issues?q=KS-TEST-CROSS-SCHEME');
  assert.equal(foreignIssue.status, 200);
  assert.ok(foreignIssue.body.data.items.length > 0);
  assert.equal((await authorizedJson(workerPage, `/api/issues/${foreignIssue.body.data.items[0]._id}`)).status, 403);
  const otherJurisdictionEvidence = await authorizedJson(adminPage, `/api/evidence/task/${foreignJurisdictionTask._id}`);
  assert.equal(otherJurisdictionEvidence.status, 200);
  assert.ok(otherJurisdictionEvidence.body.data.length > 0);
  const officer = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(officer, 'Officer');
  assert.equal((await authorizedJson(officer, `/api/tasks/${foreignJurisdictionTask._id}`)).status, 403);
  assert.equal((await authorizedJson(officer, `/api/evidence/file/${otherJurisdictionEvidence.body.data[0]._id}`)).status, 403);
  const otherJurisdictionIssue = await authorizedJson(adminPage, '/api/issues?q=KS-TEST-OTHER-JURISDICTION');
  assert.ok(otherJurisdictionIssue.body.data.items.length > 0);
  assert.equal((await authorizedJson(officer, `/api/issues/${otherJurisdictionIssue.body.data.items[0]._id}`)).status, 403);
  const officerReport = await authorizedResponse(officer, '/api/reports/tasks.csv', 'GET', undefined, 'text');
  assert.equal(officerReport.status, 200);
  assert.doesNotMatch(officerReport.body, /Other task|Cross-scheme assigned fixture/);
  await officer.close();
  const scopedReport = await authorizedResponse(workerPage, '/api/reports/tasks.csv', 'GET', undefined, 'text');
  assert.equal(scopedReport.status, 200);
  assert.match(scopedReport.body, /Own task/);
  assert.doesNotMatch(scopedReport.body, /Cross-scheme assigned fixture|Other task/);

  // The permission editor mutates server state; validate API denial, reload
  // persistence, and an append-only audit event, then verify backend effect.
  const tasksRead = adminPage.getByRole('checkbox', { name: 'Worker read tasks', exact: true });
  const reportsRead = adminPage.getByRole('checkbox', { name: 'Worker read reports', exact: true });
  assert.equal(await tasksRead.isChecked(), true);
  assert.equal(await reportsRead.isChecked(), true);
  await tasksRead.uncheck();
  await reportsRead.uncheck();
  await adminPage.getByRole('button', { name: 'Save matrix' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'Permission matrix saved and audited.' }).waitFor();
  const audited = await authorizedJson(adminPage, '/api/audit?action=permissions.matrix.update&limit=10');
  assert.equal(audited.status, 200);
  assert.ok(audited.body.data.entries.some((entry) => entry.payload.changedPermissions.includes('Worker.tasks.read') && entry.payload.changedPermissions.includes('Worker.reports.read')));
  await adminPage.reload();
  await adminPage.getByRole('heading', { name: 'Role permission matrix' }).waitFor();
  assert.equal(await adminPage.getByRole('checkbox', { name: 'Worker read tasks', exact: true }).isChecked(), false);
  assert.equal(await adminPage.getByRole('checkbox', { name: 'Worker read reports', exact: true }).isChecked(), false);
  assert.equal((await authorizedJson(workerPage, '/api/tasks')).status, 403);
  assert.equal((await authorizedJson(workerPage, '/api/reports/tasks.csv')).status, 403);

  // Role-gated UI/API and privilege escalation checks for all non-Admin roles.
  for (const role of ['Officer', 'Supervisor', 'Worker']) {
    const page = role === 'Worker' ? workerPage : await browser.newPage({ viewport: { width: 1440, height: 900 } });
    if (role !== 'Worker') await login(page, role);
    const expectedLanding = { Officer: '/officer', Supervisor: '/supervisor', Worker: '/worker' }[role];
    assert.equal(new URL(page.url()).pathname, expectedLanding);
    await page.goto(`${webBase}/admin/permissions`);
    await page.getByText('Restricted section').waitFor();
    assert.equal(await page.getByRole('link', { name: 'Permission Matrix' }).count(), 0);
    assert.equal((await authorizedJson(page, '/api/permissions')).status, 403);
    assert.equal((await authorizedJson(page, '/api/permissions', 'PUT', { permissions: {} })).status, 403);
    const ownUser = await page.evaluate(() => JSON.parse(localStorage.getItem('karmasetu_user')));
    assert.equal((await authorizedJson(page, `/api/users/${ownUser._id}`, 'PATCH', { role: 'Admin' })).status, 403);
    if (role !== 'Worker') await page.close();
  }

  // Restore grants through the real Admin API so later tests reusing this
  // isolated test database are not affected by browser-side policy changes.
  const reset = await authorizedJson(adminPage, '/api/permissions', 'PUT', { permissions: defaultMatrix() });
  assert.equal(reset.status, 200);
  assert.equal((await authorizedJson(adminPage, '/api/tasks')).status, 200);
  console.log('BROWSER E2E PASS: live Express + MongoDB permission matrix UI/login, complete 4×14×4 matrix, persist-and-reload, audit query, all four role gates, privilege escalation denial, and cross-jurisdiction/cross-scheme task/evidence/issue/report scope checks.');
} finally {
  if (browser) await browser.close();
  if (adminPage && !adminPage.isClosed()) {
    // Best-effort restoration is not used to suppress a failing test.
    await adminPage.close().catch(() => {});
  }
  for (const child of [vite, api]) {
    if (child.exitCode === null) child.kill('SIGTERM');
  }
  await Promise.all([vite, api].map((child) => Promise.race([
    new Promise((resolve) => child.once('exit', resolve)), delay(5000),
  ])));
}
