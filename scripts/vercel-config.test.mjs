/**
 * Checks vercel.json against the real Vite build output.
 * Run: node --test scripts/vercel-config.test.mjs   (after `npm run build`)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));

test('vercel.json points at the Vite build output', () => {
  assert.equal(config.framework, 'vite');
  assert.equal(config.buildCommand, 'npm run build');
  assert.equal(config.outputDirectory, 'dist');
  assert.ok(existsSync(join(root, 'dist', 'index.html')), 'run npm run build first');
});

test('SPA rewrite sends client routes to index.html but not assets or API paths', () => {
  const rule = config.rewrites.find((r) => r.destination === '/index.html');
  assert.ok(rule, 'missing SPA rewrite');
  const re = new RegExp(`^${rule.source}$`);
  assert.ok(re.test('/tasks/KS-1042'));
  assert.ok(re.test('/reports'));
  assert.ok(!re.test('/assets/index-abc.js'));
  assert.ok(!re.test('/api/tasks'));
});
