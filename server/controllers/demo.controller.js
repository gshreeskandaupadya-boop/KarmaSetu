const mongoose = require('mongoose');
const SyncQueueItem = require('../models/SyncQueueItem');
const LocalDraft = require('../models/LocalDraft');
const WorkflowDraft = require('../models/WorkflowDraft');
const { ok, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
const { getDemoState, setDemoState, clockNow, parseAdvanceHours } = require('../services/demoState');
const { processOverdue } = require('../services/slaMonitor');

function publicState(state, now) {
  return {
    offline: Boolean(state.offline),
    demoOffline: Boolean(state.offline),
    // The server cannot read the browser's own connectivity; this mirrors the simulated switch.
    browserOnline: !state.offline,
    failNextUpload: Boolean(state.failNextUpload),
    offsetHours: state.offsetHours || 0,
    nowIso: now.toISOString(),
  };
}

const getState = asyncHandler(async (req, res) => {
  const state = await getDemoState();
  return ok(res, publicState(state, await clockNow()), 'Demo state');
});

const setOffline = asyncHandler(async (req, res) => {
  if (typeof req.body?.offline !== 'boolean') return fail(res, 422, 'offline must be true or false', [{ field: 'offline', message: 'offline must be true or false' }]);
  const state = await setDemoState({ offline: req.body.offline }, req.user._id);
  await logAudit('demo.offline', 'DemoState', new mongoose.Types.ObjectId(), { offline: state.offline }, req.user);
  return ok(res, publicState(state, await clockNow()), state.offline ? 'Simulated network is offline' : 'Simulated network is online');
});

const advanceTime = asyncHandler(async (req, res) => {
  const parsed = parseAdvanceHours(req.body?.hours);
  if (!parsed.ok) return fail(res, 422, parsed.message, [{ field: 'hours', message: parsed.message }]);
  const current = await getDemoState();
  const state = await setDemoState({ offsetHours: (current.offsetHours || 0) + parsed.hours }, req.user._id);
  const now = await clockNow();
  // Run the same SLA scan the timer runs, at the advanced time, so overdue issues escalate now.
  const sla = await processOverdue(now);
  await logAudit('demo.advance-time', 'DemoState', new mongoose.Types.ObjectId(), { hours: parsed.hours, offsetHours: state.offsetHours }, req.user);
  return ok(res, { ...publicState(state, now), sla }, `Clock advanced by ${parsed.hours} hours`);
});

const failNextUpload = asyncHandler(async (req, res) => {
  if (typeof req.body?.fail !== 'boolean') return fail(res, 422, 'fail must be true or false', [{ field: 'fail', message: 'fail must be true or false' }]);
  const state = await setDemoState({ failNextUpload: req.body.fail }, req.user._id);
  await logAudit('demo.fail-next-upload', 'DemoState', new mongoose.Types.ObjectId(), { fail: state.failNextUpload }, req.user);
  return ok(res, publicState(state, await clockNow()), state.failNextUpload ? 'The next upload will fail once' : 'Next upload failure cleared');
});

/**
 * Clears the demo's runtime data (queued uploads, local drafts, workflow drafts) and resets the
 * switches and clock. Tasks, issues, evidence and seeded accounts are not touched: the seeder
 * refuses to run on a non-empty database, so a full reseed is done on a fresh *_demo database.
 */
const reset = asyncHandler(async (req, res) => {
  const databaseName = mongoose.connection.name || '';
  if (!/_(demo|test)$/i.test(databaseName)) return fail(res, 409, 'Demo reset is only available on a *_demo or *_test database');
  const [queued, drafts, workflowDrafts] = await Promise.all([
    SyncQueueItem.deleteMany({}),
    LocalDraft.deleteMany({}),
    WorkflowDraft.deleteMany({}),
  ]);
  const state = await setDemoState({ offline: false, offsetHours: 0, failNextUpload: false }, req.user._id);
  await logAudit('demo.reset', 'DemoState', new mongoose.Types.ObjectId(), { syncQueue: queued.deletedCount, drafts: drafts.deletedCount, workflowDrafts: workflowDrafts.deletedCount }, req.user);
  return ok(res, {
    ...publicState(state, await clockNow()),
    cleared: { syncQueue: queued.deletedCount, drafts: drafts.deletedCount, workflowDrafts: workflowDrafts.deletedCount },
  }, 'Demo runtime data reset');
});

module.exports = { getState, setOffline, advanceTime, failNextUpload, reset };
