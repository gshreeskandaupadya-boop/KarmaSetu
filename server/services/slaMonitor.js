const Task = require('../models/Task');
const Issue = require('../models/Issue');
const { appendAudit } = require('./auditChain');
const { notifyUser, notifyRoleInScope } = require('./notificationService');

let timer = null;
let running = false;

async function processOverdue(now = new Date()) {
  if (running) return { skipped: true };
  running = true;
  const result = { tasks: 0, issues: 0 };
  try {
    const overdueTasks = await Task.find({ deadline: { $lte: now }, status: { $in: ['assigned', 'in_progress'] } }).populate('scheme', 'code').limit(500).lean();
    for (const task of overdueTasks) {
      const dedupeKey = `sla-task:${task._id}:${task.deadline?.toISOString() || ''}`;
      await notifyUser(task.assignedTo, { type: 'sla_overdue', title: 'Task deadline overdue', message: task.title, entityType: 'Task', entityId: task._id, dedupeKey });
      await notifyUser(task.assignedBy, { type: 'sla_overdue', title: 'Assigned task is overdue', message: task.title, entityType: 'Task', entityId: task._id, dedupeKey: `${dedupeKey}:assigner` });
      result.tasks += 1;
    }
    const overdueIssues = await Issue.find({ status: { $in: ['open', 'escalated', 'corrective_action', 'verification'] }, slaDueAt: { $lte: now }, overdueNotifiedAt: null }).populate({ path: 'task', populate: [{ path: 'scheme', select: 'code' }, { path: 'assignedBy', select: '_id' }] }).limit(500);
    for (const issue of overdueIssues) {
      if (!issue.task) continue;
      issue.overdueNotifiedAt = now;
      issue.escalatedAt = now;
      issue.timeline.push({ status: issue.status, at: now, note: 'SLA overdue notification sent' });
      await issue.save();
      const key = `sla-issue:${issue._id}:${issue.slaDueAt?.toISOString() || ''}`;
      await notifyRoleInScope({ role: issue.routedToRole || 'Officer', schemes: [issue.task.scheme?._id || issue.task.scheme], jurisdiction: issue.task.jurisdiction, notification: { type: 'sla_overdue', title: 'Issue SLA overdue', message: `${issue.referenceNumber}: ${issue.description}`, entityType: 'Issue', entityId: issue._id, dedupeKey: key } });
      await appendAudit({ action: 'issue.sla.overdue', entityType: 'Issue', entityId: issue._id, actor: null, payload: { referenceNumber: issue.referenceNumber, slaDueAt: issue.slaDueAt, status: issue.status } });
      result.issues += 1;
    }
    return result;
  } finally { running = false; }
}

function startSlaMonitor({ intervalMs = 60000 } = {}) {
  if (timer) return timer;
  // Only an explicitly enabled monitor mutates the database. It is enabled
  // when the API process is started; independent replicas should designate
  // one monitor instance to avoid duplicate work (notification keys dedupe).
  timer = setInterval(() => processOverdue().catch((err) => console.error('[karmasetu] SLA monitor failed:', err.message)), intervalMs);
  timer.unref?.();
  return timer;
}

function stopSlaMonitor() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { processOverdue, startSlaMonitor, stopSlaMonitor };
