'use strict';

/**
 * Contract §4 closure: the close checklist, the officer's close action, and the
 * closure record (JSON, CSV and PDF). Closing is allowed only when every checklist
 * condition is met; the server enforces it, not the screen.
 */
const crypto = require('crypto');
const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const Issue = require('../models/Issue');
const CorrectiveAction = require('../models/CorrectiveAction');
const User = require('../models/User');
const { logAudit } = require('../utils/audit');
const { notifyUser } = require('./notificationService');
const { TaskLifecycleError } = require('./taskLifecycle');
const { STAGES, stageFor, moveTask } = require('./taskReview');
const { toCsv, pdfBuffer } = require('./reportService');

/** Conditions the officer must see met before closing. */
async function closeConditions(task) {
  const [evidenceCount, openIssues, unverifiedActions] = await Promise.all([
    Evidence.countDocuments({ task: task._id }),
    Issue.countDocuments({ task: task._id, status: { $ne: 'closed' } }),
    CorrectiveAction.countDocuments({ issue: { $in: await Issue.find({ task: task._id }).distinct('_id') }, status: { $ne: 'verified' } }),
  ]);
  const conditions = [
    { key: 'awaiting_closure', label: 'Review or verification has passed', met: task.status === 'validated' && task.verificationPassed === true, reason: 'Review or correction verification has not passed yet' },
    { key: 'evidence_present', label: 'Evidence is on file', met: evidenceCount > 0, reason: 'No evidence has been submitted' },
    { key: 'no_open_issues', label: 'No issue is still open', met: openIssues === 0, reason: `${openIssues} issue(s) are still open` },
    { key: 'corrections_verified', label: 'Every correction is verified', met: unverifiedActions === 0, reason: `${unverifiedActions} corrective action(s) are not verified` },
    { key: 'not_closed', label: 'Task is not already closed', met: task.status !== 'closed', reason: 'The task is already closed' },
  ];
  for (const condition of conditions) if (condition.met) condition.reason = null;
  return { canClose: conditions.every((condition) => condition.met), conditions };
}

/** POST /tasks/:ref/close — the officer closes the task with a remark. */
async function closeTask(task, actor, { remark } = {}) {
  const text = String(remark || '').trim().slice(0, 1000);
  if (text.replace(/\s/g, '').length < 3) throw new TaskLifecycleError('A closing remark of at least 3 characters is required', 422);
  const checklist = await closeConditions(task);
  if (!checklist.canClose) {
    const unmet = checklist.conditions.filter((condition) => !condition.met);
    const error = new TaskLifecycleError(`The task cannot be closed yet: ${unmet.map((item) => item.label.toLowerCase()).join('; ')}`, 422);
    error.code = 'CLOSE_BLOCKED';
    error.conditions = unmet;
    throw error;
  }
  const { stage } = await stageFor(task, STAGES.complete);
  const closedAt = new Date();
  const closed = await Task.findOneAndUpdate(
    { _id: task._id, status: 'validated' },
    { $set: { status: 'closed', currentStage: { key: stage.key, label: stage.label }, closure: { remark: text, closedAt, closedBy: actor._id } }, $push: { statusHistory: { status: 'closed', stageKey: stage.key, by: actor._id, at: closedAt, note: text } } },
    { new: true }
  );
  if (!closed) throw new TaskLifecycleError('The task is no longer awaiting closure', 409);
  await logAudit('task.close', 'Task', task._id, { code: task.code, stage: stage.key }, actor);
  await notifyUser(task.assignedTo, { type: 'closure', title: 'Task closed', message: task.title, entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `closed:${task._id}` });
  return closed;
}

/** Everything the closure record shows, built from the stored records (no photo bytes). */
async function buildClosureRecord(task) {
  const issues = await Issue.find({ task: task._id }).sort({ createdAt: 1 }).lean();
  const actions = await CorrectiveAction.find({ issue: { $in: issues.map((issue) => issue._id) } }).sort({ createdAt: 1 }).lean();
  const evidence = await Evidence.find({ task: task._id }).sort({ createdAt: 1 }).lean();
  const userIds = [...new Set([task.closure?.closedBy, task.assignedTo, task.assignedBy].filter(Boolean).map(String))];
  const users = new Map((await User.find({ _id: { $in: userIds } }).select('name role').lean()).map((user) => [String(user._id), user]));
  const nameOf = (id) => (id && users.get(String(id))?.name) || '';
  const timeline = [
    ...task.statusHistory.map((entry) => ({ at: entry.at, source: 'task', status: entry.status, stage: entry.stageKey, by: nameOf(entry.by), note: entry.note || '' })),
    ...issues.flatMap((issue) => issue.timeline.map((entry) => ({ at: entry.at, source: `issue ${issue.referenceNumber || issue._id}`, status: entry.status, stage: '', by: nameOf(entry.by), note: entry.note || '' }))),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  const closed = task.status === 'closed';
  const verifiedCorrection = closed && actions.length > 0 && actions.every((action) => action.status === 'verified');
  const record = {
    task: {
      code: task.code,
      title: task.title,
      status: task.status,
      scheme: task.scheme?.code || '',
      worksite: task.worksite,
      jurisdiction: task.jurisdiction,
      assignedTo: nameOf(task.assignedTo),
      createdAt: task.createdAt,
    },
    closure: closed ? { remark: task.closure?.remark || '', closedAt: task.closure?.closedAt, closedBy: nameOf(task.closure?.closedBy) } : null,
    evidence: evidence.map((row) => ({ id: String(row._id), phase: row.purpose === 'corrective' ? 'correction' : 'initial', status: row.status, capturedAt: row.capturedAt, lat: row.lat, lng: row.lng, geoSource: row.geoSource, remarks: row.remarks, submittedBy: nameOf(row.submittedBy) })),
    issues: issues.map((issue) => ({ id: String(issue._id), referenceNumber: issue.referenceNumber, type: issue.type, severity: issue.severity, description: issue.description, status: issue.status, closedAt: issue.closedAt })),
    correctiveActions: actions.map((action) => ({ id: String(action._id), status: action.status, description: action.description, deadline: action.deadline, submittedAt: action.submittedAt, verifiedAt: action.verifiedAt, verificationNote: action.verificationNote, assignedTo: nameOf(action.assignedTo) })),
    timeline,
    readOnly: closed,
    verifiedCorrection,
  };
  const recordHash = crypto.createHash('sha256').update(JSON.stringify(record)).digest('hex');
  return { ...record, recordHash };
}

const csvColumns = [
  { label: 'Task code', value: (row) => row.code },
  { label: 'Section', value: (row) => row.section },
  { label: 'Item', value: (row) => row.item },
  { label: 'Value', value: (row) => row.value },
];

/** Flat rows for CSV and the PDF text lines. Every row carries the task code. */
function recordRows(record) {
  const code = record.task.code;
  const rows = [
    { code, section: 'task', item: 'title', value: record.task.title },
    { code, section: 'task', item: 'status', value: record.task.status },
    { code, section: 'task', item: 'scheme', value: record.task.scheme },
    { code, section: 'closure', item: 'closed', value: record.closure ? new Date(record.closure.closedAt).toISOString() : 'not closed' },
    { code, section: 'closure', item: 'remark', value: record.closure?.remark || '' },
    { code, section: 'closure', item: 'verified correction', value: record.verifiedCorrection ? 'yes' : 'no' },
    { code, section: 'record', item: 'hash', value: record.recordHash },
  ];
  for (const row of record.evidence) rows.push({ code, section: 'evidence', item: row.phase, value: `${row.status} at ${new Date(row.capturedAt).toISOString()} by ${row.submittedBy}` });
  for (const row of record.issues) rows.push({ code, section: 'issue', item: row.referenceNumber || row.id, value: `${row.type}/${row.severity} ${row.status}: ${row.description}` });
  for (const row of record.correctiveActions) rows.push({ code, section: 'corrective action', item: row.id, value: `${row.status}: ${row.description}` });
  for (const row of record.timeline) rows.push({ code, section: 'timeline', item: row.source, value: `${new Date(row.at).toISOString()} ${row.status} ${row.note}`.trim() });
  return rows;
}

function recordCsv(record) {
  return toCsv(recordRows(record), csvColumns);
}

function recordPdf(record) {
  return pdfBuffer(`KarmaSetu closure record ${record.task.code}`, recordRows(record).map((row) => `${row.section} / ${row.item}: ${row.value}`));
}

module.exports = { closeConditions, closeTask, buildClosureRecord, recordCsv, recordPdf, recordRows };
