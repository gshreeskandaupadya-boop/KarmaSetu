import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reviewChecklistItems, reviewPhase, buildApprovePayload, allChecked, validateRejection,
  DEFAULT_REVIEW_CHECKLIST, CORRECTION_HOURS_DEFAULT, CORRECTION_HOURS_MAX,
} from '../../src/modules/tasks/reviewRules.js';

const supervisor = { id: 'S1', role: 'Supervisor' };

test('checklist comes from the workflow, with defaults when none are configured', () => {
  assert.deepEqual(reviewChecklistItems({ reviewChecklist: ['  Area measured ', '', 'Photo clear'] }), ['Area measured', 'Photo clear']);
  assert.deepEqual(reviewChecklistItems({ reviewChecklist: [] }), DEFAULT_REVIEW_CHECKLIST);
  assert.deepEqual(reviewChecklistItems(undefined), DEFAULT_REVIEW_CHECKLIST);
});

test('a task not waiting for review shows no decision', () => {
  assert.equal(reviewPhase({ task: { status: 'in_progress' }, user: supervisor }).phase, 'not_waiting');
  assert.equal(reviewPhase({ task: { status: 'validated' }, user: supervisor }).phase, 'not_waiting');
});

test('review must be started before decisions', () => {
  const task = { status: 'evidence_submitted', currentStage: { key: 'evidence' } };
  assert.equal(reviewPhase({ task, evidence: [{ submittedBy: 'W1' }], user: supervisor }).phase, 'needs_start');
  const started = { status: 'evidence_submitted', currentStage: { key: 'validation' } };
  assert.equal(reviewPhase({ task: started, evidence: [{ submittedBy: 'W1' }], user: supervisor }).phase, 'in_review');
});

test('the submitter cannot review their own evidence', () => {
  const task = { status: 'evidence_submitted', currentStage: { key: 'validation' } };
  assert.equal(reviewPhase({ task, evidence: [{ submittedBy: { _id: 'S1' } }], user: supervisor }).phase, 'own_evidence');
});

test('approve needs every item ticked; partial ticks do not allow approval', () => {
  assert.equal(allChecked([true, true, false], 3), false);
  assert.equal(allChecked([true, true], 3), false, 'missing items are not ticked');
  assert.equal(allChecked([true, true, true], 3), true);
  assert.equal(allChecked([], 0), false);
  assert.deepEqual(buildApprovePayload([true, true, true], '  looks good  '), { checks: [true, true, true], note: 'looks good' });
  assert.deepEqual(buildApprovePayload([true]), { checks: [true] });
});

test('rejection requires a reason of at least three non-space characters', () => {
  assert.ok(validateRejection({ reason: '  a ' }).fieldErrors.reason);
  assert.ok(validateRejection({ reason: '' }).fieldErrors.reason);
  const ok = validateRejection({ reason: 'Photo is blurred' });
  assert.deepEqual(ok.fieldErrors, {});
  assert.deepEqual(ok.payload, { reason: 'Photo is blurred', severity: 'medium', hours: CORRECTION_HOURS_DEFAULT });
});

test('rejection checks hours and severity before sending', () => {
  assert.ok(validateRejection({ reason: 'abc', hours: '0' }).fieldErrors.hours);
  assert.ok(validateRejection({ reason: 'abc', hours: String(CORRECTION_HOURS_MAX + 1) }).fieldErrors.hours);
  assert.ok(validateRejection({ reason: 'abc', hours: '2.5' }).fieldErrors.hours);
  assert.ok(validateRejection({ reason: 'abc', severity: 'urgent' }).fieldErrors.severity);
  const withCategory = validateRejection({ reason: 'abc', category: 'quality', severity: 'high', hours: '24' });
  assert.deepEqual(withCategory.payload, { reason: 'abc', severity: 'high', hours: 24, category: 'quality' });
});
