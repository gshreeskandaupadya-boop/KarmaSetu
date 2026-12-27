const { clockNow } = require('./demoState');
const Task = require('../models/Task');
const Issue = require('../models/Issue');
const { appendAudit, createAnchorIfStale } = require('./auditChain');
const { notifyUser, notifyRoleInScope } = require('./notificationService');
const SlaMonitorLease = require('../models/SlaMonitorLease');
const { randomUUID } = require('node:crypto');

let timer = null;
let running = false;
const LEASE_NAME = 'sla-monitor';
const LEASE_MS = 10 * 60 * 1000;

async function acquireLease(now = new Date(), owner = randomUUID()) {
  // The unique index on `name` is what makes the lease exclusive. Wait for the
  // index build to finish so a fresh database cannot race past it.
  await SlaMonitorLease.init();
  const expiresAt = new Date(now.getTime() + LEASE_MS);
  const claimed = await SlaMonitorLease.updateOne(
    { name: LEASE_NAME, expiresAt: { $lte: now } },
    { $set: { owner, expiresAt } },
    { timestamps: false }
  );
  if (claimed.modifiedCount === 1) return owner;
  try {
    await SlaMonitorLease.create({ name: LEASE_NAME, owner, expiresAt });
    return owner;
  } catch (error) {
    if (error?.code === 11000) return null;
    throw error;
  }
}

async function renewLease(owner) {
  const now = new Date();
  const update = await SlaMonitorLease.updateOne(
    { name: LEASE_NAME, owner, expiresAt: { $gt: now } },
    { $set: { expiresAt: new Date(now.getTime() + LEASE_MS) } },
    { timestamps: false }
  );
  return update.modifiedCount === 1;
}

async function releaseLease(owner) {
  if (owner) await SlaMonitorLease.deleteOne({ name: LEASE_NAME, owner });
}

async function processOverdue(now = new Date()) {
  if (running) return { skipped: true, reason: 'local monitor is already running' };
  running = true;
  let leaseOwner;
  let heartbeat;
  let leaseLost = false;
  const result = { tasks: 0, issues: 0 };
  try {
    leaseOwner = await acquireLease(now);
    if (!leaseOwner) return { skipped: true, reason: 'another monitor instance holds the lease' };
    heartbeat = setInterval(() => {
      renewLease(leaseOwner).then((renewed) => { if (!renewed) leaseLost = true; }).catch((error) => {
        leaseLost = true;
        console.error('[karmasetu] SLA monitor lease renewal failed:', error.message);
      });
    }, 60_000);
    heartbeat.unref?.();
    const assertLease = () => { if (leaseLost) throw new Error('SLA monitor lease was lost; stopping this scan'); };
    const BATCH_SIZE = 500;
    let taskCursor = null;
    while (true) {
      assertLease();
      const taskQuery = { deadline: { $lte: now }, status: { $in: ['assigned', 'in_progress'] } };
      if (taskCursor) taskQuery._id = { $gt: taskCursor };
      const overdueTasks = await Task.find(taskQuery).sort({ _id: 1 }).populate('scheme', 'code').limit(BATCH_SIZE).lean();
      if (!overdueTasks.length) break;
      for (const task of overdueTasks) {
        assertLease();
        const dedupeKey = `sla-task:${task._id}:${task.deadline?.toISOString() || ''}`;
        await notifyUser(task.assignedTo, { type: 'sla_overdue', title: 'Task deadline overdue', message: task.title, entityType: 'Task', entityId: task._id, dedupeKey });
        await notifyUser(task.assignedBy, { type: 'sla_overdue', title: 'Assigned task is overdue', message: task.title, entityType: 'Task', entityId: task._id, dedupeKey: `${dedupeKey}:assigner` });
        result.tasks += 1;
      }
      taskCursor = overdueTasks[overdueTasks.length - 1]._id;
      if (overdueTasks.length < BATCH_SIZE) break;
    }

    while (true) {
      assertLease();
      const overdueIssues = await Issue.find({
        status: { $in: ['open', 'escalated', 'corrective_action', 'verification'] },
        slaDueAt: { $lte: now },
        overdueNotifiedAt: null,
      })
        .sort({ slaDueAt: 1, _id: 1 })
        .populate({ path: 'task', populate: [{ path: 'scheme', select: 'code' }, { path: 'assignedBy', select: '_id' }] })
        .limit(BATCH_SIZE);
      if (!overdueIssues.length) break;
      let updatedInBatch = 0;
      for (const issue of overdueIssues) {
        assertLease();
        if (!issue.task) continue;
        issue.overdueNotifiedAt = now;
        issue.escalatedAt = now;
        issue.timeline.push({ status: issue.status, at: now, note: 'SLA overdue notification sent' });
        await issue.save();
        const key = `sla-issue:${issue._id}:${issue.slaDueAt?.toISOString() || ''}`;
        await notifyRoleInScope({ role: issue.routedToRole || 'Officer', schemes: [issue.task.scheme?._id || issue.task.scheme], jurisdiction: issue.task.jurisdiction, task: issue.task, notification: { type: 'sla_overdue', title: 'Issue SLA overdue', message: `${issue.referenceNumber}: ${issue.description}`, entityType: 'Issue', entityId: issue._id, dedupeKey: key } });
        await appendAudit({ action: 'issue.sla.overdue', entityType: 'Issue', entityId: issue._id, actor: null, payload: { referenceNumber: issue.referenceNumber, slaDueAt: issue.slaDueAt, status: issue.status } });
        result.issues += 1;
        updatedInBatch += 1;
      }
      if (overdueIssues.length < BATCH_SIZE || updatedInBatch === 0) break;
    }
    // Anchor the audit chain at most once a day (this process holds the
    // monitor lease, so exactly one instance anchors).
    try {
      const anchor = await createAnchorIfStale();
      if (anchor) console.log(`[karmasetu] audit chain anchored at sequence ${anchor.sequence}`);
    } catch (error) {
      console.error('[karmasetu] audit anchoring failed:', error.message);
    }
    // Anchor the audit chain at most once a day (this process holds the
    // monitor lease, so exactly one instance anchors).
    try {
      const anchor = await createAnchorIfStale();
      if (anchor) console.log(`[karmasetu] audit chain anchored at sequence ${anchor.sequence}`);
    } catch (error) {
      console.error('[karmasetu] audit anchoring failed:', error.message);
    }
    return result;
  } finally {
    if (heartbeat) clearInterval(heartbeat);
    try { await releaseLease(leaseOwner); }
    finally { running = false; }
  }
}

function startSlaMonitor({ intervalMs = 60000 } = {}) {
  if (timer) return timer;
  // Only an explicitly enabled monitor mutates the database. It is enabled
  // when the API process is started; independent replicas should designate
  // one monitor instance to avoid duplicate work (notification keys dedupe).
  // The timer runs on the simulated clock so advance-time and the scheduled scan agree.
  timer = setInterval(() => clockNow()
    .then((now) => processOverdue(now))
    .catch((err) => console.error('[karmasetu] SLA monitor failed:', err.message)), intervalMs);
  timer.unref?.();
  return timer;
}

function stopSlaMonitor() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { processOverdue, startSlaMonitor, stopSlaMonitor, acquireLease, renewLease, releaseLease };
