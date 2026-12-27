'use strict';

/**
 * Task lifecycle service: the single place where assignment and start-of-work
 * rules live. Controllers handle HTTP, scope and body shape; this module owns
 * the state transitions and their audit records.
 */
const mongoose = require('mongoose');
const Task = require('../models/Task');
const User = require('../models/User');
const { logAudit } = require('../utils/audit');
const { notifyUser } = require('./notificationService');
const { resolveTransition, getPinnedWorkflow, WorkflowTransitionError } = require('./workflowEngine');
const { sameJurisdiction } = require('../middleware/scope');
const { canAssignUser } = require('../utils/hierarchy');

const TASK_CODE_RE = /^KS-\d{4,}$/;
const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

/** Error carrying an HTTP status, shared with the workflow engine's convention. */
class TaskLifecycleError extends WorkflowTransitionError {
  constructor(message, status = 422) {
    super(message, status);
    this.name = 'TaskLifecycleError';
  }
}

/**
 * Resolve a contract `:ref` (task code such as KS-1042) or an ObjectId string
 * to a task document. Returns null for anything else, so callers answer 404.
 */
async function findTaskByRef(ref) {
  const value = String(ref || '').trim();
  if (OBJECT_ID_RE.test(value)) return Task.findById(value);
  if (TASK_CODE_RE.test(value.toUpperCase())) return Task.findOne({ code: value.toUpperCase() });
  return null;
}

/**
 * Assign (or reassign) a task before work starts. Only an active Supervisor or
 * Worker who is enabled for the task's scheme and covers its jurisdiction can
 * receive it. Each assignment is appended to the task's history and audited.
 */
async function assignTask(task, actor, workerId, note = '') {
  if (task.status !== 'assigned') throw new TaskLifecycleError('Tasks can only be assigned before work starts', 409);
  if (!mongoose.isValidObjectId(workerId)) throw new TaskLifecycleError('workerId must be a valid user id', 422);
  if (String(workerId) === String(task.assignedTo)) throw new TaskLifecycleError('Select a different assignee', 422);

  const recipient = await User.findById(workerId);
  if (!recipient || !recipient.isActive || !['Supervisor', 'Worker'].includes(recipient.role)) {
    throw new TaskLifecycleError('Assignee must be an active Supervisor or Worker', 422);
  }
  if (!recipient.schemes?.some((id) => String(id) === String(task.scheme))) {
    throw new TaskLifecycleError('Assignee is not enabled for this task scheme', 422);
  }
  if (!sameJurisdiction(recipient, task.jurisdiction || {})) {
    throw new TaskLifecycleError('Assignee must cover the task jurisdiction', 422);
  }
  const allUsers = await User.find({}).select('name role reportsTo reportsToName reportsToRole employeeId schemes jurisdiction isActive').lean();
  if (!canAssignUser(actor, recipient, allUsers)) {
    throw new TaskLifecycleError('Assignee is outside your reporting team', 403);
  }

  const previous = task.assignedTo;
  const trimmedNote = String(note || '').trim().slice(0, 500);
  task.assignedTo = recipient._id;
  task.assignedBy = actor._id;
  task.assignmentHistory.push({ assignedTo: recipient._id, assignedBy: actor._id, note: trimmedNote });
  task.markModified('assignmentHistory');
  await task.save();

  await logAudit('task.assign', 'Task', task._id, { code: task.code, from: String(previous), to: String(recipient._id), note: trimmedNote }, actor);
  const eventKey = `assignment:${task._id}:${task.assignmentHistory.length}`;
  await Promise.all([
    notifyUser(recipient._id, { type: 'assignment', title: 'Task assigned to you', message: task.title, entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: eventKey }),
    previous && String(previous) !== String(recipient._id)
      ? notifyUser(previous, { type: 'assignment', title: 'Task reassigned', message: `Task “${task.title}” was assigned to another user.`, entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `${eventKey}:previous` })
      : Promise.resolve(),
  ]);
  return task;
}

/**
 * Move an assigned task to in_progress. Only the assigned user may start it,
 * and the transition must be allowed by the workflow version pinned to the task.
 */
async function startTaskWork(task, actor, note = '') {
  if (task.status !== 'assigned') throw new TaskLifecycleError('Only an assigned task can be started', 422);
  if (['Supervisor', 'Worker'].includes(actor.role) && String(task.assignedTo) !== String(actor._id)) {
    throw new TaskLifecycleError('Only the assigned user can start this task', 403);
  }
  const workflow = await getPinnedWorkflow(task);
  const firstStage = workflow.stages.find((stage) => stage.key === task.currentStage?.key);
  const nextStage = workflow.stages.slice().sort((a, b) => a.order - b.order).find((stage) => stage.order > (firstStage?.order ?? -1));
  if (!nextStage) throw new TaskLifecycleError('No start-work transition is configured', 422);

  const { stage } = await resolveTransition(task, { to: nextStage.key, role: actor.role, note });
  const previous = task.status;
  task.status = 'in_progress';
  task.currentStage = { key: stage.key, label: stage.label };
  task.statusHistory.push({ status: 'in_progress', stageKey: stage.key, by: actor._id, note: String(note).slice(0, 300) || 'Work started' });
  await task.save();
  await logAudit('task.status.update', 'Task', task._id, { code: task.code, from: previous, to: task.status, stage: stage.key }, actor);
  return task;
}

module.exports = { TaskLifecycleError, findTaskByRef, assignTask, startTaskWork, TASK_CODE_RE };
