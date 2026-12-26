const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reportRows, columnsFor, issueReportFilter, REPORT_TYPES } = require('../../services/reportService');

const range = { $gte: new Date('2026-01-01'), $lte: new Date('2026-01-31') };

test('report types include grievances and closures alongside the existing ones', () => {
  for (const type of ['tasks', 'issues', 'sla', 'escalations', 'grievances', 'closures', 'audit']) {
    assert.ok(REPORT_TYPES.includes(type), `${type} is a report type`);
  }
});

test('grievances report only grievance-type issues, dated by creation time', () => {
  assert.deepEqual(issueReportFilter('grievances', range), { type: 'grievance', createdAt: range });
  assert.deepEqual(issueReportFilter('grievances', null), { type: 'grievance' });
});

test('closures report only closed issues, dated by close time', () => {
  assert.deepEqual(issueReportFilter('closures', range), { status: 'closed', closedAt: range });
  assert.deepEqual(issueReportFilter('closures', null), { status: 'closed' });
});

test('existing issue-based types keep their date fields', () => {
  assert.deepEqual(issueReportFilter('issues', range), { createdAt: range });
  assert.deepEqual(issueReportFilter('sla', range), { slaDueAt: range });
  assert.deepEqual(issueReportFilter('escalations', range), { escalatedAt: range });
});

test('new report types have their own columns', () => {
  const grievance = columnsFor('grievances').map((c) => c.label);
  assert.ok(grievance.includes('Reference') && grievance.includes('Routed role') && grievance.includes('Escalated at'));
  const closure = columnsFor('closures').map((c) => c.label);
  assert.ok(closure.includes('Closed at') && closure.includes('Closed by') && closure.includes('Verification note'));
});

test('an unknown report type is rejected with 422 before any database query', async () => {
  const req = { user: { role: 'Admin' }, query: {} };
  await assert.rejects(reportRows('unknown', req), (error) => {
    assert.equal(error.status, 422);
    assert.match(error.message, /grievances/);
    assert.match(error.message, /closures/);
    return true;
  });
});
