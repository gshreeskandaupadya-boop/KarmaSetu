import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium as playwrightChromium } from 'playwright-core';
import { seedBrowserFixtures } from './browser-fixtures.mjs';

const require = createRequire(import.meta.url);
const root = path.resolve(process.cwd(), '..');
const serverRequire = createRequire(path.join(root, 'server', 'package.json'));
const { ROLES, RESOURCES, ACTIONS, defaultMatrix } = serverRequire('./config/permissionMatrix.js');
const apiBase = 'http://127.0.0.1:5000';
const webBase = 'http://127.0.0.1:4174';
const chromePath = process.env.CHROME_BIN;
const testMongoUri = process.env.KARMASETU_TEST_MONGO_URI;
if (!chromePath) throw new Error('CHROME_BIN must point to installed Chrome/Chromium; browser tests are not skipped.');
if (!testMongoUri || !/_test(?:\?|$)/i.test(new URL(testMongoUri).pathname + new URL(testMongoUri).search)) {
  throw new Error('Browser integration requires KARMASETU_TEST_MONGO_URI pointing only to an isolated database ending in _test.');
}

const demoPassword = 'KarmaSetu-Integration-Password-1!';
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
  // This disposable browser database must not inherit the production limiter.
  API_RATE_LIMIT_MAX: String(process.env.API_RATE_LIMIT_MAX || 100000),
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
let fixtureConnection;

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

async function login(page, role, account = accounts[role]) {
  page.on('pageerror', (error) => console.error(`[browser pageerror] ${error.stack || error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/\b(401|403)\b/.test(message.text())) console.error(`[browser console] ${message.text()}`);
  });
  await page.goto(`${webBase}/login`);
  try {
    await page.locator('#email').waitFor({ state: 'visible', timeout: 10000 });
  } catch (error) {
    console.error(`[login diagnostic] url=${page.url()} title=${await page.title()} body=${(await page.locator('body').innerText()).slice(0, 2000)}`);
    throw error;
  }
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  const loginResponsePromise = page.waitForResponse((response) => response.url().endsWith('/api/auth/login') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in' }).click();
  const loginResponse = await loginResponsePromise;
  assert.equal(loginResponse.status(), 200);
  const loginHeaders = await loginResponse.allHeaders();
  assert.match(loginHeaders['set-cookie'] || '', /HttpOnly/i, 'session cookie must be unreadable to JavaScript');
  assert.match(loginHeaders['set-cookie'] || '', /SameSite=Lax/i);
  assert.match(loginHeaders['set-cookie'] || '', /Path=\/api/i);
  const loginBody = await loginResponse.json();
  assert.equal(Object.hasOwn(loginBody.data, 'token'), false, 'login must not expose a bearer token to browser JavaScript');
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
}

async function optionValue(page, selector, text) {
  const value = await page.locator(`${selector} option`, { hasText: text }).first().getAttribute('value');
  assert.ok(value, `option containing "${text}" in ${selector}`);
  return value;
}

async function authorizedResponse(page, pathname, method = 'GET', body, responseType = 'json') {
  return page.evaluate(async ({ pathname, method, body, responseType }) => {
    const response = await fetch(pathname, {
      method,
      credentials: 'include',
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await (responseType === 'text' ? response.text() : response.json().catch(() => null)) };
  }, { pathname, method, body, responseType });
}

const authorizedJson = (page, pathname, method = 'GET', body) => authorizedResponse(page, pathname, method, body);

try {
  await waitForHttp(api, `${apiBase}/api/health`, 'Express API', () => apiOutput);
  await waitForHttp(vite, `${webBase}/login`, 'Vite production preview', () => viteOutput);

  // Own the isolated _test database: wipe it and create exactly the accounts and
  // records this journey asserts on. Nothing is inherited from the server suite,
  // whose cleanup removes shared JJM tasks and would otherwise decide the outcome.
  const mongoose = serverRequire('mongoose');
  // Use Mongoose's default connection: server models such as Task call Counter.next(),
  // and Counter is bound to the default connection.
  await mongoose.connect(testMongoUri, { serverSelectionTimeoutMS: 10000 });
  fixtureConnection = mongoose.connection;
  await seedBrowserFixtures({
    connection: fixtureConnection, serverRequire, demoPassword, workerPassword: accounts.Worker.password,
  });
  // Add enough synthetic _test-only accounts to exercise the Admin UI's
  // server-backed pagination without calling user-creation APIs in a loop.
  const FixtureUser = fixtureConnection.model('User');
  const passwordSource = await FixtureUser.findOne({ email: 'worker.one@example.test' }).select('+passwordHash').lean();
  assert.ok(passwordSource?.passwordHash, 'browser fixtures must create the worker fixture');
  await FixtureUser.insertMany(Array.from({ length: 45 }, (_, index) => ({
    name: `ZZ Pagination Fixture ${String(index).padStart(3, '0')}`,
    email: `zz-pagination-${String(index).padStart(3, '0')}@example.test`,
    passwordHash: passwordSource.passwordHash,
    role: 'Worker', schemes: passwordSource.schemes,
    jurisdiction: passwordSource.jurisdiction,
  })));

  browser = await playwrightChromium.launch({ headless: true, executablePath: chromePath, args: ['--no-sandbox'] });

  // Negative credential handling is a browser-visible regression, not only an API assertion.
  const invalidLoginPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await invalidLoginPage.goto(`${webBase}/login`);
  await invalidLoginPage.getByLabel('Email').fill('admin@example.test');
  await invalidLoginPage.getByLabel('Password').fill('Definitely-Wrong-Password!');
  await invalidLoginPage.getByRole('button', { name: 'Sign in' }).click();
  await invalidLoginPage.getByRole('status').getByText('Invalid email or password', { exact: true }).waitFor();
  assert.equal(new URL(invalidLoginPage.url()).pathname, '/login');
  assert.equal(await invalidLoginPage.evaluate(() => localStorage.getItem('karmasetu_token')), null, 'browser never stores a bearer token');
  await invalidLoginPage.setViewportSize({ width: 390, height: 844 });
  await invalidLoginPage.getByLabel('Email').waitFor({ state: 'visible' });
  await invalidLoginPage.getByRole('button', { name: 'Sign in' }).waitFor({ state: 'visible' });
  assert.equal(await invalidLoginPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'login has no horizontal overflow at phone width');
  await invalidLoginPage.close();

  // A malformed HttpOnly session must be rejected during app bootstrap and
  // must not leave a cached identity or expose protected content.
  const invalidSessionPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await invalidSessionPage.context().addCookies([{
    name: 'karmasetu_session', value: 'not.a.valid.session', domain: '127.0.0.1',
    path: '/api', httpOnly: true, sameSite: 'Lax',
  }]);
  await invalidSessionPage.goto(`${webBase}/admin/dashboard`);
  await invalidSessionPage.waitForURL((url) => url.pathname === '/login');
  assert.equal(await invalidSessionPage.evaluate(() => localStorage.getItem('karmasetu_user')), null, 'invalid cookie never authenticates a cached user');
  assert.equal(await invalidSessionPage.evaluate(() => localStorage.getItem('karmasetu_token')), null, 'invalid cookie does not create a bearer token');
  assert.equal((await authorizedJson(invalidSessionPage, '/api/auth/me')).status, 401, 'invalid HttpOnly cookie is rejected by protected API');
  await invalidSessionPage.close();

  const expiredSessionPage = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const jwt = serverRequire('jsonwebtoken');
  const expiredToken = jwt.sign({ sub: '000000000000000000000001', jti: 'browser-expired-session' }, serverEnv.JWT_SECRET, {
    expiresIn: -1, issuer: 'karmasetu', audience: 'karmasetu-client',
  });
  await expiredSessionPage.context().addCookies([{
    name: 'karmasetu_session', value: expiredToken, domain: '127.0.0.1',
    path: '/api', httpOnly: true, sameSite: 'Lax',
  }]);
  await expiredSessionPage.goto(`${webBase}/admin/dashboard`);
  await expiredSessionPage.waitForURL((url) => url.pathname === '/login');
  assert.equal((await authorizedJson(expiredSessionPage, '/api/auth/me')).status, 401, 'expired signed cookie is rejected by API');
  await expiredSessionPage.close();

  // Start with the application’s actual integration fixtures so every route,
  // role decision, save, audit entry, and reload hits Express + MongoDB.
  adminPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await login(adminPage, 'Admin');
  const adminLanding = new URL(adminPage.url()).pathname;
  assert.equal(adminLanding, '/admin/dashboard');
  await adminPage.getByRole('heading', { name: 'Admin dashboard' }).waitFor();
  await adminPage.getByRole('link', { name: 'Open all tasks' }).waitFor();
  assert.equal(await adminPage.getByRole('link', { name: 'Open audit trail' }).count(), 1);

  // Responsive shell smoke at phone/tablet/desktop widths; restore desktop for
  // the rest of this browser journey.
  for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
    await adminPage.setViewportSize(viewport);
    await adminPage.getByRole('heading', { name: 'Admin dashboard' }).waitFor();
    const dimensions = await adminPage.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      innerWidth: window.innerWidth,
    }));
    assert.equal(dimensions.scrollWidth <= dimensions.innerWidth, true, `no page-level horizontal overflow at ${viewport.width}px: ${JSON.stringify(dimensions)}`);
    if (viewport.width < 1280) await adminPage.getByRole('button', { name: 'Toggle navigation' }).waitFor({ state: 'visible' });
  }
  await adminPage.setViewportSize({ width: 1440, height: 1000 });

  // Exercise a real page-level API failure and a network failure, then restore
  // the dashboard route before continuing normal Admin work.
  await adminPage.route('**/api/dashboard/summary', async (route) => {
    await delay(200);
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Simulated dashboard failure' }) });
  });
  await adminPage.goto(`${webBase}/admin/dashboard`);
  await adminPage.getByText('Loading live dashboard…').waitFor();
  await adminPage.getByRole('alert').getByText(/Simulated dashboard failure/).waitFor();
  assert.doesNotMatch(await adminPage.locator('[role="alert"]').innerText(), /stack|JWT_SECRET|Bearer /i);
  await adminPage.unroute('**/api/dashboard/summary');
  await adminPage.route('**/api/dashboard/summary', (route) => route.abort('failed'));
  await adminPage.goto(`${webBase}/admin/dashboard`);
  await adminPage.getByRole('alert').getByText(/Cannot reach the server/).waitFor();
  await adminPage.unroute('**/api/dashboard/summary');
  await adminPage.goto(`${webBase}/admin/dashboard`);
  await adminPage.getByRole('heading', { name: 'Admin dashboard' }).waitFor();

  // Admin overview (spec screen 3): counters equal the API, the activity list
  // loads, and the chain badge matches /api/audit/verify.
  const summaryForCounters = await authorizedJson(adminPage, '/api/dashboard/summary');
  assert.equal(summaryForCounters.status, 200);
  const counterValue = (label) => adminPage.locator('div.card', { has: adminPage.getByText(label, { exact: true }) }).locator('p').first().innerText();
  const expectedCounters = {
    'Active users': summaryForCounters.body.data.totalUsers,
    Schemes: summaryForCounters.body.data.totalSchemes,
    'Open tasks': summaryForCounters.body.data.totals.openTasks,
    'Escalated issues': summaryForCounters.body.data.totals.escalatedIssues,
  };
  for (const [label, value] of Object.entries(expectedCounters)) {
    assert.equal(await counterValue(label), Number(value || 0).toLocaleString(), `${label} counter matches the API`);
  }
  await adminPage.getByRole('heading', { name: 'Recent activity' }).waitFor();
  await adminPage.getByRole('link', { name: 'Add user' }).waitFor();
  await adminPage.getByRole('link', { name: 'New workflow' }).waitFor();
  const chainApi = await authorizedJson(adminPage, '/api/audit/verify');
  assert.equal(chainApi.status, 200);
  await adminPage.getByText(chainApi.body.data.valid ? 'Chain intact' : 'Integrity failure', { exact: true }).waitFor();

  // Officer dashboard (spec screen 6): counters equal the scope-wide summary, a
  // counter filters the table and a second click clears it, tasks are ordered by
  // urgency (earliest deadline first, undated last), and phone width does not overflow.
  const officerDash = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(officerDash, 'Officer');
  assert.equal(new URL(officerDash.url()).pathname, '/officer');
  await officerDash.getByRole('heading', { name: 'Tasks in my jurisdiction' }).waitFor();
  const officerSummary = await authorizedJson(officerDash, '/api/dashboard/summary');
  assert.equal(officerSummary.status, 200);
  const officerCounter = (key) => officerDash.locator('button[aria-pressed]').nth(['assigned', 'in_progress', 'evidence_submitted'].indexOf(key));
  for (const key of ['assigned', 'in_progress', 'evidence_submitted']) {
    assert.equal(await officerCounter(key).locator('p').first().innerText(), Number(officerSummary.body.data.taskCounts[key] || 0).toLocaleString(), `${key} counter matches the scope-wide summary`);
  }
  const rowTitles = () => officerDash.locator('tbody tr a.font-semibold').allInnerTexts();
  const ORDER_FIXTURES = ['Urgent task', 'Own task', 'Undated task'];
  let titles = (await rowTitles()).filter((title) => ORDER_FIXTURES.includes(title));
  assert.ok(titles.indexOf('Urgent task') < titles.indexOf('Own task'), `earliest deadline first: ${titles.join(', ')}`);
  assert.equal(titles.at(-1), 'Undated task', 'tasks without a deadline sort last');
  await officerDash.getByText('Stage: Execution', { exact: true }).waitFor();
  const urgentRow = officerDash.locator('tbody tr a.font-semibold', { hasText: /^Urgent task$/ });
  const filteredList = officerDash.waitForResponse((r) => r.url().includes('/api/tasks') && r.url().includes('status=assigned') && r.request().method() === 'GET');
  await officerCounter('assigned').click();
  assert.equal((await filteredList).status(), 200, 'the Assigned counter requests a filtered list');
  assert.equal(await officerCounter('assigned').getAttribute('aria-pressed'), 'true');
  await urgentRow.waitFor({ state: 'detached' });
  titles = (await rowTitles()).filter((title) => ORDER_FIXTURES.includes(title));
  assert.deepEqual(titles, ['Own task', 'Undated task'], 'the Assigned counter filters the table');
  const clearedList = officerDash.waitForResponse((r) => r.url().includes('/api/tasks') && !r.url().includes('status=') && r.request().method() === 'GET');
  await officerCounter('assigned').click();
  assert.equal((await clearedList).status(), 200, 'clearing the counter requests the unfiltered list');
  assert.equal(await officerCounter('assigned').getAttribute('aria-pressed'), 'false');
  await urgentRow.waitFor();
  await officerDash.setViewportSize({ width: 390, height: 844 });
  await officerDash.getByRole('heading', { name: 'Tasks in my jurisdiction' }).waitFor();
  assert.equal(await officerDash.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'officer dashboard has no horizontal overflow at phone width');
  await officerDash.close();

  // Officer create-task (spec screen 7): client validation, a real create that lands on the
  // task, server field errors mapped to inputs, a non-field error shown inline, an options
  // load failure with Retry, and no overflow at 390 px or 1280 px.
  const createPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await login(createPage, 'Officer');
  await createPage.goto(`${webBase}/officer/tasks/new`);
  await createPage.getByRole('heading', { name: 'Assign a new task' }).waitFor();
  await createPage.getByRole('button', { name: 'Create task' }).click();
  await createPage.getByText('Title is required').waitFor();
  await createPage.getByText('Select a scheme').waitFor();
  await createPage.locator('#scheme').selectOption(await optionValue(createPage, '#scheme', 'JJM'));
  await createPage.locator('#title').fill('Browser created task');
  await createPage.locator('#worksiteName').fill('Browser created site');
  await createPage.locator('#lat').fill('12.95');
  await createPage.locator('#lng').fill('77.65');
  await createPage.locator('#assignedTo').selectOption(await optionValue(createPage, '#assignedTo', 'Worker One'));
  await createPage.locator('#deadline').fill('2099-01-15');
  await createPage.getByRole('button', { name: 'Create task' }).click();
  await createPage.waitForURL(/\/officer\/tasks\/[a-f0-9]{24}$|\/officer\/tasks\/KS-/);
  await createPage.getByRole('heading', { name: 'Browser created task' }).first().waitFor();
  const created = await authorizedJson(createPage, '/api/tasks?q=Browser%20created%20task');
  assert.equal(created.status, 200);
  assert.equal(created.body.data.items[0].currentStage.label, 'Assigned', 'the new task starts at the first workflow stage');

  // Server field error lands beside the matching input.
  await createPage.goto(`${webBase}/officer/tasks/new`);
  await createPage.getByRole('heading', { name: 'Assign a new task' }).waitFor();
  await createPage.route('**/api/tasks', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Please correct the highlighted fields', errors: [{ field: 'worksite.lat', message: 'Latitude is outside the mapped area' }] }) });
  });
  await createPage.locator('#scheme').selectOption(await optionValue(createPage, '#scheme', 'JJM'));
  await createPage.locator('#title').fill('Server error task');
  await createPage.locator('#worksiteName').fill('Server error site');
  await createPage.locator('#lat').fill('12.95');
  await createPage.locator('#lng').fill('77.65');
  await createPage.locator('#assignedTo').selectOption(await optionValue(createPage, '#assignedTo', 'Worker One'));
  await createPage.getByRole('button', { name: 'Create task' }).click();
  await createPage.locator('form').getByText('Latitude is outside the mapped area').waitFor();
  await createPage.unroute('**/api/tasks');

  // A non-field error (403) is shown inline, not only as a toast.
  await createPage.route('**/api/tasks', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'That supervisor is outside your jurisdiction' }) });
  });
  await createPage.getByRole('button', { name: 'Create task' }).click();
  await createPage.locator('form').getByText('That supervisor is outside your jurisdiction').waitFor();
  await createPage.unroute('**/api/tasks');

  // Options load failure shows an error with Retry, and Retry recovers the form.
  await createPage.route('**/api/tasks/meta/options', async (route) => {
    await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Simulated options failure' }) });
  });
  await createPage.goto(`${webBase}/officer/tasks/new`);
  await createPage.getByRole('alert').getByText(/Simulated options failure/).waitFor();
  await createPage.unroute('**/api/tasks/meta/options');
  await createPage.getByRole('button', { name: 'Retry' }).click();
  await createPage.getByRole('heading', { name: 'Assign a new task' }).waitFor();
  assert.equal(await createPage.locator('#scheme option', { hasText: 'JJM' }).count(), 1, 'Retry reloads the scheme list');

  for (const width of [390, 1280]) {
    await createPage.setViewportSize({ width, height: 844 });
    await createPage.goto(`${webBase}/officer/tasks/new`);
    await createPage.getByRole('heading', { name: 'Assign a new task' }).waitFor();
    assert.equal(await createPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `create task has no horizontal overflow at ${width} px`);
  }
  await createPage.close();

  // Task detail actions. Worker starts an assigned task (contract POST /tasks/:ref/start);
  // Officer edits the priority (PATCH /tasks/:ref) and adds a comment; both widths checked.
  const workerDetail = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await login(workerDetail, 'Worker');
  const undatedRef = (await authorizedJson(workerDetail, '/api/tasks?q=Undated%20task')).body.data.items[0]._id;
  await workerDetail.goto(`${webBase}/worker/tasks/${undatedRef}`);
  await workerDetail.getByRole('heading', { name: 'Undated task' }).waitFor();
  const startRequest = workerDetail.waitForResponse((r) => r.url().endsWith(`/api/tasks/${undatedRef}/start`) && r.request().method() === 'POST');
  await workerDetail.getByRole('button', { name: 'Start work' }).click();
  assert.equal((await startRequest).status(), 200, 'Start work uses POST /tasks/:ref/start');
  await workerDetail.getByRole('link', { name: 'Submit evidence' }).first().waitFor();
  assert.equal(await workerDetail.getByRole('button', { name: 'Start work' }).count(), 0, 'Start work is removed once the task is in progress');
  assert.equal((await authorizedJson(workerDetail, `/api/tasks/${undatedRef}`)).body.data.task.status, 'in_progress');
  await workerDetail.close();

  const officerDetail = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await login(officerDetail, 'Officer');
  const urgentRef = (await authorizedJson(officerDetail, '/api/tasks?q=Urgent%20task')).body.data.items[0]._id;
  await officerDetail.goto(`${webBase}/officer/tasks/${urgentRef}`);
  await officerDetail.getByRole('heading', { name: 'Urgent task' }).waitFor();
  await officerDetail.getByRole('button', { name: 'Edit task' }).click();
  await officerDetail.getByLabel('Priority').selectOption('high');
  await officerDetail.getByRole('button', { name: 'Save changes' }).click();
  await officerDetail.getByText('Task updated').waitFor();
  assert.equal((await authorizedJson(officerDetail, `/api/tasks/${urgentRef}`)).body.data.task.priority, 'high', 'Edit saves the priority');
  await officerDetail.getByLabel('Task comment').fill('Browser comment from the Officer');
  await officerDetail.getByRole('button', { name: 'Add' }).click();
  await officerDetail.getByText('Browser comment from the Officer').waitFor();
  for (const width of [390, 1280]) {
    await officerDetail.setViewportSize({ width, height: 844 });
    await officerDetail.getByRole('heading', { name: 'Urgent task' }).waitFor();
    assert.equal(await officerDetail.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `task detail has no horizontal overflow at ${width} px`);
  }
  await officerDetail.close();

  // Issue Centre (Officer). Register through the contract body, comment, resolve, and check
  // both widths. Reviewer reassignment is covered by the server contract tests, not here.
  const issuePage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await login(issuePage, 'Officer');
  await issuePage.goto(`${webBase}/issues`);
  await issuePage.getByRole('heading', { name: 'Issues & grievances' }).waitFor();
  const registerForm = issuePage.locator('form', { has: issuePage.getByRole('button', { name: 'Register issue' }) });
  await registerForm.locator('textarea').fill('Browser issue reason');
  await registerForm.getByRole('button', { name: 'Register issue' }).click();
  await issuePage.getByText('Issue registered').waitFor();
  await issuePage.getByRole('button', { name: /Browser issue reason/ }).first().click();
  await issuePage.getByRole('heading', { name: 'Browser issue reason' }).waitFor();
  await issuePage.getByLabel('Issue comment').fill('Browser issue comment');
  await issuePage.getByRole('button', { name: 'Add comment' }).click();
  await issuePage.getByText('Comment: Browser issue comment').waitFor();
  await issuePage.getByRole('button', { name: 'Resolve issue' }).click();
  // 'Issue resolved' also appears as a timeline entry, so match the toast only.
  await issuePage.getByRole('status').getByText('Issue resolved', { exact: true }).waitFor();
  // The toast appears before the issue reloads, so wait for the button to leave the DOM.
  await issuePage.getByRole('button', { name: 'Resolve issue' }).waitFor({ state: 'detached' });
  for (const width of [390, 1280]) {
    await issuePage.setViewportSize({ width, height: 844 });
    await issuePage.getByRole('heading', { name: 'Issues & grievances' }).waitFor();
    assert.equal(await issuePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `issue centre has no horizontal overflow at ${width} px`);
  }
  await issuePage.close();

  // Workflow builder (spec screen 5). Publish stays disabled until Validate passes,
  // an empty checklist is refused, an edit after validation needs validating again,
  // and publishing makes the next version live. Phone width has no horizontal overflow.
  await adminPage.goto(`${webBase}/admin/workflows`);
  await adminPage.getByRole('heading', { name: 'Workflow builder' }).waitFor();
  const schemeCatalogueForBuilder = await authorizedJson(adminPage, '/api/schemes/admin');
  const jjmId = String(schemeCatalogueForBuilder.body.data.find((item) => item.code === 'JJM')._id);
  await adminPage.getByLabel('Scheme').selectOption(jjmId);
  await adminPage.getByLabel('Time limit (hours)').waitFor();
  const liveBefore = (await authorizedJson(adminPage, `/api/workflows/builder?schemeId=${jjmId}`)).body.data;
  const publishButton = adminPage.getByRole('button', { name: 'Publish new version' });
  assert.equal(await publishButton.isDisabled(), true, 'publish is disabled before validation');
  await adminPage.getByLabel(/One item per line/).fill('');
  await adminPage.getByRole('button', { name: 'Validate' }).click();
  await adminPage.getByText('This workflow cannot be published yet.').waitFor();
  assert.equal(await publishButton.isDisabled(), true, 'an incomplete workflow cannot be published');
  await adminPage.getByLabel(/One item per line/).fill('Photos show the completed road\nWorker name is recorded');
  await adminPage.getByRole('button', { name: 'Validate' }).click();
  await adminPage.getByText('Valid. You can publish this version.').waitFor();
  assert.equal(await publishButton.isEnabled(), true, 'a valid workflow can be published');
  await adminPage.getByLabel('Time limit (hours)').fill('30');
  assert.equal(await publishButton.isDisabled(), true, 'an edit after validation requires validating again');
  await adminPage.getByRole('button', { name: 'Validate' }).click();
  await adminPage.getByText('Valid. You can publish this version.').waitFor();
  const publishResponsePromise = adminPage.waitForResponse((response) => response.url().endsWith('/api/workflows/publish') && response.request().method() === 'POST');
  await publishButton.click();
  const publishResponse = await publishResponsePromise;
  assert.equal(publishResponse.status(), 201, await publishResponse.text());
  await adminPage.getByRole('status').filter({ hasText: 'Running tasks keep their old version' }).waitFor();
  const liveAfter = (await authorizedJson(adminPage, `/api/workflows/builder?schemeId=${jjmId}`)).body.data;
  assert.equal(liveAfter.liveVersion, liveBefore.nextVersion, 'publishing makes the next version live');
  assert.equal(liveAfter.stages.find((stage) => stage.key === 'assigned').slaHours, 30, 'the published time limit is stored');
  await adminPage.setViewportSize({ width: 390, height: 844 });
  await adminPage.getByRole('heading', { name: 'Workflow builder' }).waitFor();
  assert.equal(await adminPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'workflow builder has no horizontal overflow at phone width');
  await adminPage.setViewportSize({ width: 1440, height: 1000 });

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

  // Essential per-role browser journey: dashboard, direct protected navigation,
  // authenticated refresh, permitted API use, and complete logout cleanup.
  for (const role of ROLES) {
    const journeyPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await login(journeyPage, role);
    const expectedLanding = { Admin: '/admin/dashboard', Officer: '/officer', Supervisor: '/supervisor', Worker: '/worker' }[role];
    assert.equal(new URL(journeyPage.url()).pathname, expectedLanding, `${role} lands on its own dashboard`);
    await journeyPage.getByRole('heading').first().waitFor();
    assert.equal((await authorizedJson(journeyPage, '/api/auth/me')).status, 200, `${role} has a live backend session`);
    assert.equal((await authorizedJson(journeyPage, '/api/tasks')).status, 200, `${role} can access scoped work resources`);
    const userList = await authorizedJson(journeyPage, '/api/users');
    assert.equal(userList.status, role === 'Worker' ? 403 : 200, `${role} user-management permission is enforced by the API`);
    await journeyPage.reload();
    assert.equal(new URL(journeyPage.url()).pathname, expectedLanding, `${role} refresh retains a valid cookie session`);
    assert.equal((await authorizedJson(journeyPage, '/api/auth/me')).status, 200);
    if (role !== 'Admin') {
      await journeyPage.goto(`${webBase}/admin/permissions`);
      await journeyPage.getByText('Restricted section').waitFor();
      assert.equal((await authorizedJson(journeyPage, '/api/permissions')).status, 403);
    }
    await journeyPage.getByRole('button', { name: 'Log out' }).click();
    await journeyPage.waitForURL((url) => url.pathname === '/login');
    await journeyPage.waitForFunction(() => localStorage.getItem('karmasetu_user') === null);
    assert.equal((await authorizedJson(journeyPage, '/api/auth/me')).status, 401, `${role} logout revokes the server session`);
    await journeyPage.close();
  }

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

  // Exercise Phase 1 account creation and the paginated user-administration UI.
  await adminPage.getByRole('link', { name: 'Users & Access' }).click();
  await adminPage.getByRole('heading', { name: 'User & access administration' }).waitFor();
  await adminPage.setViewportSize({ width: 390, height: 844 });
  assert.equal(await adminPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'Admin user administration has no page-level horizontal overflow at phone width');
  await adminPage.getByRole('button', { name: 'Create account' }).waitFor({ state: 'visible' });
  await adminPage.setViewportSize({ width: 1440, height: 1000 });
  const createdAdminEmail = 'phase1-ui-admin@example.test';
  await adminPage.getByLabel('Full name').fill('Phase One UI Admin');
  await adminPage.getByLabel('Email', { exact: true }).fill(createdAdminEmail);
  await adminPage.getByLabel('Initial password (12+ characters)').fill('KarmaSetu-UI-Admin-Password-1!');
  await adminPage.getByLabel('Role').selectOption('Admin');
  await adminPage.getByRole('button', { name: 'Create account' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'User created.' }).waitFor();
  await adminPage.getByText(createdAdminEmail, { exact: true }).waitFor();
  const listedAdmins = await authorizedJson(adminPage, '/api/users?role=Admin&limit=50');
  assert.equal(listedAdmins.status, 200, listedAdmins.body?.message);
  const createdAdmin = listedAdmins.body.data.items.find((item) => item.email === createdAdminEmail);
  assert.ok(createdAdmin, 'Admin account must be persisted and visible to the Admin list');
  assert.deepEqual(createdAdmin.schemeIds, [], 'system-wide Admin must not need an artificial scheme grant');
  assert.equal(Object.hasOwn(createdAdmin, 'passwordHash'), false);

  const createdAdminRow = () => adminPage.getByRole('row').filter({ hasText: createdAdminEmail });
  await createdAdminRow().getByRole('button', { name: 'Edit' }).click();
  const editSection = adminPage.locator('section').filter({ has: adminPage.getByLabel('Login email') });
  await editSection.getByLabel('Full name').fill('Phase One UI Admin Edited');
  await editSection.getByRole('button', { name: 'Save user changes' }).click();
  await adminPage.getByText('Phase One UI Admin Edited', { exact: true }).waitFor();
  await adminPage.getByRole('status').filter({ hasText: 'User updated' }).waitFor();
  // Deactivate asks for confirmation (spec screen 4); accept it here.
  adminPage.once('dialog', (dialog) => dialog.accept());
  await createdAdminRow().getByRole('button', { name: 'Deactivate' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'Account deactivated' }).waitFor();
  await createdAdminRow().getByText('Inactive', { exact: true }).waitFor();
  await createdAdminRow().getByRole('button', { name: 'Activate' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'Account activated' }).waitFor();
  await createdAdminRow().getByText('Active', { exact: true }).waitFor();

  // Provision a scoped account through the Admin UI, then change its role and
  // jurisdiction using the existing allowlisted lifecycle controls.
  const createdWorkerEmail = 'phase1-ui-scoped-worker@example.test';
  await adminPage.getByLabel('Full name').fill('Phase One Scoped Worker');
  await adminPage.getByLabel('Email', { exact: true }).fill(createdWorkerEmail);
  await adminPage.getByLabel('Initial password (12+ characters)').fill('KarmaSetu-Scoped-Worker-Password-1!');
  await adminPage.getByLabel('Role').selectOption('Worker');
  await adminPage.getByLabel('JJM', { exact: true }).check();
  await adminPage.getByLabel('District', { exact: true }).fill('Test District');
  await adminPage.getByLabel('Block', { exact: true }).fill('North');
  await adminPage.getByLabel('Gram Panchayat', { exact: true }).fill('GP-1');
  const createWorkerResponsePromise = adminPage.waitForResponse((response) => response.url().endsWith('/api/users') && response.request().method() === 'POST');
  await adminPage.getByRole('button', { name: 'Create account' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'User created.' }).waitFor();
  const createWorkerResponse = await createWorkerResponsePromise;
  assert.equal(createWorkerResponse.status(), 201, 'Admin UI creates a scoped Worker');
  const createdWorker = (await createWorkerResponse.json()).data;
  assert.equal(createdWorker.email, createdWorkerEmail);
  const persistedWorker = await authorizedJson(adminPage, `/api/users/${createdWorker.id}`);
  assert.equal(persistedWorker.status, 200, 'created Worker is retrievable by its persisted ID');
  assert.equal(persistedWorker.body.data.role, 'Worker');
  const scopedUsers = await authorizedJson(adminPage, '/api/users?role=Worker&limit=200');
  assert.equal(scopedUsers.status, 200, scopedUsers.body?.message);
  assert.ok(scopedUsers.body.data.items.some((item) => String(item.id) === String(createdWorker.id)),
    `created Worker is in Admin list (${scopedUsers.body.data.items.length} items)`);
  const schemeCatalogue = await authorizedJson(adminPage, '/api/schemes/admin');
  assert.equal(schemeCatalogue.status, 200);
  const jjmScheme = schemeCatalogue.body.data.find((item) => item.code === 'JJM');
  assert.ok(jjmScheme, 'the supported JJM scheme is present in the seeded catalogue');
  assert.deepEqual(createdWorker.schemeIds, [String(jjmScheme._id)]);
  assert.equal(createdWorker.jurisdiction.block, 'North');
  const createdWorkerRow = () => adminPage.getByRole('row').filter({ hasText: createdWorkerEmail });
  await createdWorkerRow().getByRole('button', { name: 'Edit' }).click();
  const workerEdit = adminPage.locator('section').filter({ has: adminPage.getByLabel('Login email') });
  await workerEdit.getByLabel('Role').selectOption('Supervisor');
  await workerEdit.getByLabel('Block', { exact: true }).fill('South');
  await workerEdit.getByRole('button', { name: 'Save user changes' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'sessions were revoked' }).waitFor();
  const editedWorker = await authorizedJson(adminPage, `/api/users/${createdWorker.id}`);
  assert.equal(editedWorker.status, 200);
  assert.equal(editedWorker.body.data.role, 'Supervisor');
  assert.deepEqual(editedWorker.body.data.schemeIds, createdWorker.schemeIds);

  // Admin user screen: five wrong passwords lock the account and the row shows
  // Locked; Unlock clears it and sign-in works again. Deactivate asks first, can
  // be cancelled, and Activate restores the account. Nothing is deleted.
  const correctWorkerPassword = 'KarmaSetu-Scoped-Worker-Password-1!';
  const lockProbe = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const signInStatus = (password) => lockProbe.evaluate(async ({ email, password }) => {
    const response = await fetch('/api/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    return response.status;
  }, { email: createdWorkerEmail, password });
  await lockProbe.goto(`${webBase}/login`);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal(await signInStatus('Wrong-Password-Attempt-1!'), 401);
  }
  assert.equal(await signInStatus(correctWorkerPassword), 423, 'a locked account is refused even with the right password');
  await adminPage.goto(`${webBase}/admin/users`);
  await adminPage.getByRole('heading', { name: 'User & access administration' }).waitFor();
  const scopedRow = () => adminPage.getByRole('row').filter({ hasText: createdWorkerEmail });
  await scopedRow().getByText('Locked', { exact: true }).waitFor();
  await scopedRow().getByRole('button', { name: 'Unlock' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'is unlocked' }).waitFor();
  await scopedRow().getByText('Locked', { exact: true }).waitFor({ state: 'detached' });
  assert.equal(await signInStatus(correctWorkerPassword), 200, 'an unlocked account signs in again');

  adminPage.once('dialog', (dialog) => dialog.dismiss());
  await scopedRow().getByRole('button', { name: 'Deactivate' }).click();
  await scopedRow().getByText('Active', { exact: true }).waitFor();
  assert.equal((await authorizedJson(adminPage, `/api/users/${createdWorker.id}`)).body.data.isActive, true, 'cancelling the confirmation must not deactivate the account');
  adminPage.once('dialog', (dialog) => dialog.accept());
  const deactivateResponsePromise = adminPage.waitForResponse((response) => response.url().endsWith(`/api/users/${createdWorker.id}/status`) && response.request().method() === 'PATCH');
  await scopedRow().getByRole('button', { name: 'Deactivate' }).click();
  const deactivateResponse = await deactivateResponsePromise;
  assert.equal(deactivateResponse.status(), 200, `deactivate must succeed: ${await deactivateResponse.text()}`);
  await adminPage.getByRole('status').filter({ hasText: 'Account deactivated' }).waitFor();
  await scopedRow().getByText('Inactive', { exact: true }).waitFor();
  await scopedRow().getByRole('button', { name: 'Activate' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'Account activated' }).waitFor();
  await lockProbe.close();
  assert.equal(editedWorker.body.data.jurisdiction.block, 'South');

  const resetAdminPassword = 'KarmaSetu-UI-Reset-Admin-Password-2!';
  await createdAdminRow().getByLabel('New password for Phase One UI Admin Edited').fill(resetAdminPassword);
  await createdAdminRow().getByRole('button', { name: 'Reset' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'Password reset' }).waitFor();
  const resetAdminPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(resetAdminPage, 'Admin', { email: createdAdminEmail, password: resetAdminPassword });
  assert.equal(new URL(resetAdminPage.url()).pathname, '/admin/dashboard');
  await resetAdminPage.getByRole('button', { name: 'Log out' }).click();
  await resetAdminPage.waitForURL((url) => url.pathname === '/login');
  await resetAdminPage.close();

  await adminPage.getByRole('button', { name: 'Next' }).click();
  await adminPage.getByText(/Page 2 of 2/).waitFor();
  await adminPage.getByText('ZZ Pagination Fixture 044', { exact: true }).waitFor();
  await adminPage.getByRole('button', { name: 'Previous' }).click();
  await adminPage.getByText(/Page 1 of 2/).waitFor();

  await adminPage.getByRole('link', { name: 'My profile' }).click();
  await adminPage.getByRole('heading', { name: 'My profile' }).waitFor();
  await adminPage.getByLabel('Display name').fill('Test Admin Phase1 UI');
  await adminPage.getByRole('button', { name: 'Save profile' }).click();
  await adminPage.getByRole('status').filter({ hasText: 'Profile updated' }).waitFor();
  const liveProfile = await authorizedJson(adminPage, '/api/auth/me');
  assert.equal(liveProfile.body.data.name, 'Test Admin Phase1 UI');

  // Exercise self-service password change, server session invalidation, re-login,
  // and restore the known synthetic fixture secret before leaving the _test DB.
  const originalAdminPassword = accounts.Admin.password;
  const changedAdminPassword = 'KarmaSetu-Phase1-Changed-Password-3!';
  await adminPage.getByRole('link', { name: 'Account security' }).click();
  await adminPage.getByLabel('Current password').fill(originalAdminPassword);
  await adminPage.getByLabel('New password', { exact: true }).fill(changedAdminPassword);
  await adminPage.getByLabel('Confirm new password').fill(changedAdminPassword);
  await adminPage.getByRole('button', { name: 'Change password and sign out' }).click();
  await adminPage.waitForURL((url) => url.pathname === '/login');
  accounts.Admin.password = changedAdminPassword;
  await login(adminPage, 'Admin');
  await adminPage.getByRole('link', { name: 'Account security' }).click();
  await adminPage.getByLabel('Current password').fill(changedAdminPassword);
  await adminPage.getByLabel('New password', { exact: true }).fill(originalAdminPassword);
  await adminPage.getByLabel('Confirm new password').fill(originalAdminPassword);
  await adminPage.getByRole('button', { name: 'Change password and sign out' }).click();
  await adminPage.waitForURL((url) => url.pathname === '/login');
  accounts.Admin.password = originalAdminPassword;

  await login(adminPage, 'Admin');
  await adminPage.getByRole('button', { name: 'Log out' }).click();
  await adminPage.waitForURL((url) => url.pathname === '/login');
  await adminPage.waitForFunction(() => localStorage.getItem('karmasetu_user') === null);
  assert.equal(await adminPage.evaluate(() => localStorage.getItem('karmasetu_token')), null, 'browser never stores a bearer token');
  assert.equal((await authorizedJson(adminPage, '/api/auth/me')).status, 401, 'logout clears the session cookie and the API rejects anonymous access');

  console.log('BROWSER E2E PASS: invalid login, invalid cookie session, four-role RBAC, permission matrix CRUD/persistence/audit, scope denials, Admin account create/edit/activate/deactivate, pagination, profile update, password rotation, session invalidation, re-login, and logout.');
} catch (error) {
  console.error('[browser failure]', error?.stack || error);
  console.error('[api output tail]\n', apiOutput.slice(-5000));
  console.error('[vite output tail]\n', viteOutput.slice(-1500));
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  if (fixtureConnection?.readyState) await fixtureConnection.close();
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
