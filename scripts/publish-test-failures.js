#!/usr/bin/env node
/**
 * Publish a bounded batch of TAP failures as GitHub Actions annotations.
 * GitHub retains only the latest 10 annotations from one step, so CI splits
 * the complete inventory across several steps instead of losing old failures.
 */
import fs from 'node:fs';

const [start = '0', count = '10'] = process.argv.slice(2);
const log = fs.readFileSync(process.env.TEST_LOG || 'server-test.log', 'utf8');
const lines = log.split(/\r?\n/);
const failures = [];
for (let i = 0; i < lines.length; i += 1) {
  if (!/^\s*not ok \d+ - /.test(lines[i])) continue;
  failures.push(lines.slice(i, Math.min(i + 35, lines.length)).join('\n'));
}
const escape = (value) => value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const batch = failures.slice(Number(start), Number(start) + Number(count));
for (const [index, text] of batch.entries()) {
  // eslint-disable-next-line no-console
  console.log(`::error title=Server test failure ${Number(start) + index + 1}::${escape(text.slice(0, 3500))}`);
}
