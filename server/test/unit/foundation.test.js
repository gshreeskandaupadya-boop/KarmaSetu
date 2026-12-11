const test = require('node:test');
const assert = require('node:assert/strict');
const { computeHash, canonicalPayload } = require('../../services/auditChain');
const WorkflowDefinition = require('../../models/WorkflowDefinition');
const { sameJurisdiction, canAccessTask, scopeFilter } = require('../../middleware/scope');
const { validateWorkflow, resolveIssueTransition } = require('../../services/workflowEngine');
const { workflows } = require('../../seed/workflows.data');

const baseAudit = {
  sequence: 3,
  prevHash: 'abc',
  action: 'task.create',
  entityType: 'Task',
  entityId: 'task-1',
  actor: 'user-1',
  timestamp: new Date('2026-12-11T00:00:00.000Z'),
  payload: { title: 'Sample', nested: { b: 2, a: 1 } },
};

test('audit hash is stable for semantically identical payload key order', () => {
  const one = computeHash(baseAudit);
  const two = computeHash({ ...baseAudit, payload: { nested: { a: 1, b: 2 }, title: 'Sample' } });
  assert.equal(one, two);
  assert.match(one, /^[a-f0-9]{64}$/);
});

test('audit hash binds sequence, actor, payload, timestamp, and previous link', () => {
  const expected = computeHash(baseAudit);
  for (const change of [
    { sequence: 4 }, { actor: 'user-2' }, { payload: { ...baseAudit.payload, title: 'Edited' } },
    { timestamp: new Date('2026-12-12T00:00:00.000Z') }, { prevHash: 'other' },
  ]) assert.notEqual(computeHash({ ...baseAudit, ...change }), expected);
});

test('canonical payload sorts object keys recursively and preserves array order', () => {
  assert.deepEqual(canonicalPayload({ z: 1, a: { y: 2, b: 3 } }), { a: { b: 3, y: 2 }, z: 1 });
  assert.deepEqual(canonicalPayload([2, 1]), [2, 1]);
});

test('workflow validation rejects missing, duplicate, and unknown stages/transitions', () => {
  const invalid = {
    stages: [{ key: 'one', label: 'One', order: 1 }, { key: 'one', label: 'Duplicate', order: 1 }],
    transitions: [{ from: 'one', to: 'missing' }],
    evidenceRequirements: { maxPhotoMb: 6 },
  };
  const errors = WorkflowDefinition.validateDefinition(invalid);
  assert.ok(errors.some((error) => error.includes('unique key')));
  assert.ok(errors.some((error) => error.includes('order')));
  assert.ok(errors.some((error) => error.includes('unknown stage')));
  assert.ok(errors.some((error) => error.includes('5 MB')));
});

test('each seeded scheme has a valid independent task and issue workflow', () => {
  assert.equal(workflows.length, 3);
  for (const workflow of workflows) assert.deepEqual(validateWorkflow(workflow), [], `${workflow.scheme} should validate`);
  assert.notDeepEqual(workflows[0].stages, workflows[1].stages);
  assert.notDeepEqual(workflows[0].evidenceRequirements, workflows[1].evidenceRequirements);
});

test('issue transition authorization comes from workflow config', () => {
  const workflow = workflows.find((item) => item.scheme === 'SBMG');
  assert.doesNotThrow(() => resolveIssueTransition(workflow, { from: 'new', to: 'open', role: 'Worker' }));
  assert.throws(() => resolveIssueTransition(workflow, { from: 'open', to: 'escalated', role: 'Worker', note: 'reason' }), /not permitted/);
  assert.throws(() => resolveIssueTransition(workflow, { from: 'open', to: 'escalated', role: 'Officer' }), /note is required/);
});

test('non-admin scope denies missing scheme grants and cross-jurisdiction task IDs', () => {
  const user = { _id: 'u1', role: 'Officer', schemes: [], jurisdiction: { district: 'D1' } };
  const task = { scheme: 's1', assignedTo: 'u2', jurisdiction: { district: 'D2' } };
  assert.deepEqual(scopeFilter(user).scheme, { $in: [] });
  assert.equal(canAccessTask(user, task), false);
  assert.equal(sameJurisdiction({ role: 'Officer', jurisdiction: {} }, task.jurisdiction), false);
});

test('worker and supervisor task access is limited to the assigned account', () => {
  const task = { scheme: 's1', assignedTo: 'worker1', jurisdiction: {} };
  const worker = { _id: 'worker1', role: 'Worker', schemes: ['s1'] };
  const other = { _id: 'worker2', role: 'Worker', schemes: ['s1'] };
  assert.equal(canAccessTask(worker, task), true);
  assert.equal(canAccessTask(other, task), false);
});
