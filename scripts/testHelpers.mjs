import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
export const ROOT = path.resolve(path.dirname(__filename), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
export const { chromium } = require('playwright-core');

export const DISCLAIMER = 'College project demo · sample data · not a government portal';
export const DEMO_PASSWORD = 'Demo@12345';

export async function launchBrowser(extra = {}) {
  const env = { ...process.env };
  if (fs.existsSync('/tmp/ks-browser/al2023-libs/lib')) {
    env.LD_LIBRARY_PATH =
      '/tmp/ks-browser/al2023-libs/lib:/tmp/ks-browser' +
      (env.LD_LIBRARY_PATH ? `:${env.LD_LIBRARY_PATH}` : '');
  }
  const opts = {
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    env,
    ...extra,
  };
  const exe = process.env.CHROMIUM_PATH || (fs.existsSync('/tmp/ks-browser/chromium') ? '/tmp/ks-browser/chromium' : null);
  if (exe) opts.executablePath = exe;
  return chromium.launch(opts);
}

async function waitForHttpOk(url, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (res.ok) return;
    } catch {
      // server not ready yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

export async function withTestServer({ kind = 'dev', port = 5191 } = {}, fn) {
  if (process.env.BASE_URL) {
    const baseUrl = process.env.BASE_URL.replace(/\/$/, '');
    return fn(baseUrl, null);
  }
  const child = spawn(
    process.execPath,
    [
      path.join(ROOT, 'node_modules/vite/bin/vite.js'),
      ...(kind === 'preview' ? ['preview'] : []),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ],
    { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
  );
  let serverLog = '';
  child.stdout.on('data', (d) => { serverLog += String(d); });
  child.stderr.on('data', (d) => { serverLog += String(d); });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await waitForHttpOk(`${baseUrl}/login`, 90000);
    return await fn(baseUrl, child);
  } catch (err) {
    if (serverLog) console.error('[server log tail]\n', serverLog.slice(-2500));
    throw err;
  } finally {
    try {
      child.kill('SIGTERM');
      setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }, 1500).unref();
    } catch {
      // already exited
    }
  }
}

export async function switchUser(page, baseUrl, username, password = DEMO_PASSWORD) {
  await page.evaluate(() => {
    try {
      localStorage.removeItem('karmasetu_token');
      localStorage.removeItem('karmasetu_user');
      sessionStorage.clear();
    } catch {
      // ignore storage access issues
    }
  }).catch(() => {});
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-username').waitFor({ state: 'visible', timeout: 20000 });
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 25000 });
  await page.waitForTimeout(300);
}

export async function useDemoControl(page, actionMatcher) {
  const panelRoot = page.locator('main').last();
  void panelRoot;
  const toggleBtn = page.getByRole('button', { name: /Demo tools/ });
  await toggleBtn.scrollIntoViewIfNeeded();
  // Check if action button is already visible in expanded panel; otherwise expand.
  let actionBtn = page.getByRole('button', { name: actionMatcher });
  if (!(await actionBtn.isVisible().catch(() => false))) {
    await toggleBtn.click();
    await page.waitForTimeout(150);
  }
  actionBtn = page.getByRole('button', { name: actionMatcher });
  await actionBtn.waitFor({ state: 'visible', timeout: 10000 });
  await actionBtn.click();
  // Collapse panel so nothing blocks page buttons and toast messages are unobstructed.
  const collapseBtn = page.getByRole('button', { name: 'Collapse demo panel' });
  if (await collapseBtn.isVisible().catch(() => false)) {
    await collapseBtn.click();
  }
}

export function createErrorTrackers(page, label) {
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(`[${label}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`);
  });
  return { pageErrors, consoleErrors };
}
