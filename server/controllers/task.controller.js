const mongoose = require('mongoose');
const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const Issue = require('../models/Issue');
const CorrectiveAction = require('../models/CorrectiveAction');
const { closeConditions } = require('../services/taskClosure');
const User = require('../models/User');
const Scheme = require('../models/Scheme');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const TaskComment = require('../models/TaskComment');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
const { taskScopeFilter, canAccessTask, sameJurisdiction, schemeIds } = require('../middleware/scope');
const { canAssignUser, visibleUsers } = require('../utils/hierarchy');
const { startTaskWork, assignTask, findTaskByRef } = require('../services/taskLifecycle');
const { resolveTransition } = require('../services/workflowEngine');
const { notifyUser } = require('../services/notificationService');

const STATUSES = Task.TASK_STATUS;
const PRIORITIES = Task.PRIORITIES;

const populateTask = (query) =>
  query
    .populate('scheme', 'code name')
    .populate('assignedTo', 'name role jurisdiction reportsTo reportsToName reportsToRole')
    .populate('assignedBy', 'name role')
    .populate('assignmentHistory.assignedTo', 'name role')
    .populate('assignmentHistory.assignedBy', 'name role');

/** POST /api/tasks — Officer (or Admin) assigns work to a Supervisor. */
const createTask = asyncHandler(async (req, res) => {
  const {
    title,
    description = '',
    scheme: schemeId,
    worksite,
    assignedTo,
    priority = 'medium',
    deadline,
    externalRefs = {},
  } = req.body || {};

  const errors = [];
  if (!title || !String(title).trim()) errors.push({ field: 'title', message: 'Title is required' });
  if (!schemeId) errors.push({ field: 'scheme', message: 'Scheme is required' });
  if (!worksite || !String(worksite.name || '').trim()) {
    errors.push({ field: 'worksite.name', message: 'Worksite name is required' });
  }
  if (!worksite || worksite.lat === undefined || worksite.lat === null || worksite.lat === '') {
    errors.push({ field: 'worksite.lat', message: 'Worksite latitude is required' });
  }
  if (!worksite || worksite.lng === undefined || worksite.lng === null || worksite.lng === '') {
    errors.push({ field: 'worksite.lng', message: 'Worksite longitude is required' });
  }
  if (schemeId && !mongoose.isValidObjectId(schemeId)) errors.push({ field: 'scheme', message: 'Select a scheme from the list' });
  if (!assignedTo) errors.push({ field: 'assignedTo', message: 'Assignee is required' });
  else if (!mongoose.isValidObjectId(assignedTo)) errors.push({ field: 'assignedTo', message: 'Select a supervisor or worker from the list' });
  if (priority && !PRIORITIES.includes(priority)) {
    errors.push({ field: 'priority', message: `Priority must be one of ${PRIORITIES.join(', ')}` });
  }
  if (deadline !== undefined && deadline !== null && deadline !== '' && Number.isNaN(new Date(deadline).getTime())) {
    errors.push({ field: 'deadline', message: 'Deadline must be a valid date' });
  }
  if (errors.length) return fail(res, 422, 'Please correct the highlighted fields', errors);

  const lat = Number(worksite.lat);
  const lng = Number(worksite.lng);
  if (Number.isNaN(lat) || lat < -90 || lat > 90) {
    return fail(res, 422, 'Latitude must be a number between -90 and 90', [{ field: 'worksite.lat', message: 'Invalid latitude' }]);
  }
  if (Number.isNaN(lng) || lng < -180 || lng > 180) {
    return fail(res, 422, 'Longitude must be a number between -180 and 180', [{ field: 'worksite.lng', message: 'Invalid longitude' }]);
  }

  const scheme = await Scheme.findById(schemeId).lean();
  if (!scheme) return fail(res, 404, 'Scheme not found');
  if (!scheme.isActive) return fail(res, 409, 'Tasks cannot be created for an inactive scheme');

  if (req.user.role !== 'Admin') {
    const ids = schemeIds(req.user).map(String);
    if (!ids.includes(String(scheme._id))) {
      return fail(res, 403, 'You are not assigned to this scheme');
    }
  }

  const assignee = await User.findById(assignedTo).lean();
  if (!assignee) return fail(res, 404, 'Assignee not found');
  if (!['Supervisor', 'Worker'].includes(assignee.role)) {
    return fail(res, 422, 'Tasks may only be assigned to a Supervisor or Worker');
  }
  const allUsers = await User.find({}).select('name role reportsTo reportsToName reportsToRole employeeId schemes jurisdiction isActive').lean();
  if (!canAssignUser(req.user, assignee, allUsers)) {
    return fail(res, 403, 'That assignee is outside your reporting team');
  }
  if (req.user.role !== 'Admin' && !sameJurisdiction(req.user, assignee.jurisdiction || {})) {
    return fail(res, 403, 'That assignee is outside your jurisdiction');
  }

  // Stage 1 of the scheme's configured workflow becomes currentStage.
  const workflow = await WorkflowDefinition.findOne({ scheme: scheme._id, isActive: true })
    .sort({ version: -1 })
    .lean();
  if (!workflow) return fail(res, 409, 'No active workflow is configured for this scheme');
  const firstStage = workflow.stages.slice().sort((a, b) => (a.order || 0) - (b.order || 0))[0];
  if (!firstStage) return fail(res, 409, 'The active workflow has no starting stage');
  if (!assignee.schemes?.some((id) => String(id) === String(scheme._id))) {
    return fail(res, 403, 'The assigned supervisor is not enabled for this scheme');
  }

  const task = await Task.create({
    title: String(title).trim(),
    description: String(description || '').trim(),
    scheme: scheme._id,
    worksite: { name: String(worksite.name).trim(), lat, lng },
    jurisdiction: {
      district: assignee.jurisdiction?.district || req.user.jurisdiction?.district || '',
      block: assignee.jurisdiction?.block || req.user.jurisdiction?.block || '',
      gramPanchayat: assignee.jurisdiction?.gramPanchayat || req.user.jurisdiction?.gramPanchayat || '',
    },
    assignedTo: assignee._id,
    assignedBy: req.user._id,
    priority,
    deadline: deadline ? new Date(deadline) : undefined,
    status: 'assigned',
    currentStage: {
      key: firstStage?.key || 'assignment',
      label: firstStage?.label || 'Assignment',
    },
    workflow: workflow._id,
    workflowVersion: workflow.version,
    externalRefs: {
      nmmsRef: String(externalRefs?.nmmsRef || '').trim(),
      eShramRef: String(externalRefs?.eShramRef || '').trim(),
      misRef: String(externalRefs?.misRef || '').trim(),
    },
    assignmentHistory: [{ assignedTo: assignee._id, assignedBy: req.user._id, note: 'Initial assignment' }],
    statusHistory: [
      { status: 'assigned', stageKey: firstStage?.key || 'assignment', by: req.user._id, note: 'Task assigned' },
    ],
  });

  await logAudit('task.create', 'Task', task._id, {
    scheme: scheme.code,
    assignedTo: String(assignee._id),
    title: task.title,
  }, req.user);
  await notifyUser(assignee._id, {
    type: 'assignment', title: 'New task assigned', message: task.title,
    entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`,
    dedupeKey: `assignment:${task._id}:v1`,
  });

  const full = await populateTask(Task.findById(task._id));
  return created(res, full, 'Task created');
});

/** Escape user text so it is matched literally inside a regular expression. */
function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Text search for the task list. Matches the title (contains, case-insensitive)
 * or an exact stored external reference (NMMS, e-Shram, MIS; case-insensitive).
 * Returns null when there is no search text. The result is meant to be combined
 * with the caller's scope filter via $and, never merged over it.
 */
function buildTaskTextFilter(q) {
  const text = String(q ?? '').trim().slice(0, 100);
  if (!text) return null;
  const exact = new RegExp(`^${escapeRegex(text)}$`, 'i');
  return {
    $or: [
      { title: { $regex: escapeRegex(text), $options: 'i' } },
      { 'externalRefs.nmmsRef': exact },
      { 'externalRefs.eShramRef': exact },
      { 'externalRefs.misRef': exact },
    ],
  };
}

// Tasks without a deadline sort after every dated task when ordering by deadline (urgency).
const FAR_FUTURE = new Date('9999-12-31T00:00:00.000Z');
const TASK_POPULATE_PATHS = [
  { path: 'scheme', select: 'code name' },
  { path: 'assignedTo', select: 'name role jurisdiction' },
  { path: 'assignedBy', select: 'name role' },
  { path: 'assignmentHistory.assignedTo', select: 'name role' },
  { path: 'assignmentHistory.assignedBy', select: 'name role' },
];

function toObjectId(value) {
  return value instanceof mongoose.Types.ObjectId ? value : new mongoose.Types.ObjectId(String(value));
}

/** Deadline-ordered page with undated tasks last. Aggregation does not cast filters, so IDs are cast here. */
async function findTasksByDeadline(filter, direction, page, limit) {
  const match = { ...filter };
  for (const key of ['scheme', 'assignedTo']) {
    if (match[key] === undefined) continue;
    // Scope filters use { $in: [...] }; query filters use a single ID string.
    const value = match[key];
    if (value && typeof value === 'object' && Array.isArray(value.$in)) {
      match[key] = { ...value, $in: value.$in.map(toObjectId) };
    } else {
      match[key] = toObjectId(value);
    }
  }
  const rows = await Task.aggregate([
    { $match: match },
    { $addFields: { _sortDeadline: { $ifNull: ['$deadline', FAR_FUTURE] } } },
    { $sort: { _sortDeadline: direction, _id: direction } },
    { $skip: (page - 1) * limit },
    { $limit: limit },
    { $project: { _sortDeadline: 0 } },
  ]);
  return Task.populate(rows, TASK_POPULATE_PATHS);
}

/** GET /api/tasks — scoped, searchable and paginated task list. */
const listTasks = asyncHandler(async (req, res) => {
  const { scheme, status, priority, q, assignedTo, sortBy, sortOrder } = req.query;
  const filter = taskScopeFilter(req.user);
  if (scheme && !mongoose.isValidObjectId(scheme)) return fail(res, 422, 'Unknown scheme filter');
  if (assignedTo && !mongoose.isValidObjectId(assignedTo)) return fail(res, 422, 'Unknown assignee filter');
  if (scheme) {
    const allowed = schemeIds(req.user).map(String);
    if (req.user.role !== 'Admin' && !allowed.includes(String(scheme))) return fail(res, 403, 'You are not assigned to this scheme');
    filter.scheme = scheme;
  }
  if (status) {
    if (!STATUSES.includes(status)) return fail(res, 422, 'Unknown task status filter');
    filter.status = status;
  }
  if (priority) {
    if (!PRIORITIES.includes(priority)) return fail(res, 422, 'Unknown priority filter');
    filter.priority = priority;
  }
  if (assignedTo && ['Admin', 'Officer'].includes(req.user.role)) {
    // Never replace the reporting-chain assignee restriction with a query
    // parameter. Keep both predicates so an outside-team ID cannot widen it.
    if (filter.assignedTo) filter.$and = [...(filter.$and || []), { assignedTo: filter.assignedTo }];
    filter.assignedTo = assignedTo;
  }
  const textFilter = buildTaskTextFilter(q);
  if (textFilter) filter.$and = [...(filter.$and || []), textFilter];
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), 100000);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
  const allowedSorts = ['createdAt', 'deadline', 'priority', 'title'];
  const field = allowedSorts.includes(sortBy) ? sortBy : 'createdAt';
  const direction = sortOrder === 'asc' ? 1 : -1;
  const [tasks, total] = await Promise.all([
    field === 'deadline'
      ? findTasksByDeadline(filter, direction, page, limit)
      : populateTask(Task.find(filter).sort({ [field]: direction, _id: direction }).skip((page - 1) * limit).limit(limit)).lean(),
    Task.countDocuments(filter),
  ]);
  return ok(res, { items: tasks, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }, 'Tasks');
});

/** GET /api/tasks/:id — detail + evidence, scoped by role/jurisdiction. */
const getTask = asyncHandler(async (req, res) => {
  const found = await findTaskByRef(req.params.id);
  if (!found) return fail(res, 404, 'Task not found');
  const task = await populateTask(Task.findById(found._id)).lean();
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');

  const [evidence, comments] = await Promise.all([
    Evidence.find({ task: task._id }).populate('submittedBy', 'name role').sort({ createdAt: -1 }).lean(),
    TaskComment.find({ task: task._id }).populate('author', 'name role').sort({ createdAt: 1 }).limit(200).lean(),
  ]);

  const workflow = task.workflow
    ? await WorkflowDefinition.findOne({ _id: task.workflow, version: task.workflowVersion }).populate('scheme', 'code name').lean()
    : null;

  // Contract §4 bundle: issues, grievances, corrective actions, escalations and the closing checklist.
  const issues = await Issue.find({ task: task._id }).sort({ createdAt: 1 }).lean();
  const correctiveActions = issues.length
    ? await CorrectiveAction.find({ issue: { $in: issues.map((issue) => issue._id) } }).sort({ createdAt: 1 }).lean()
    : [];
  const closing = await closeConditions(task);

  return ok(res, {
    task,
    evidence,
    comments,
    workflow,
    issues,
    grievances: issues.filter((issue) => issue.type === 'grievance'),
    correctiveActions,
    escalations: issues.filter((issue) => issue.escalatedAt),
    closing,
  }, 'Task detail');
});

/** PATCH /api/tasks/:id — edit permitted task details or reassign before work starts. */
const updateTask = asyncHandler(async (req, res) => {
  if (!['Officer', 'Admin'].includes(req.user.role)) return fail(res, 403, 'Only an officer or administrator may edit or reassign tasks');
  const body = req.body || {};
  const allowed = new Set(['title', 'description', 'worksite', 'priority', 'deadline', 'externalRefs', 'assignedTo', 'assignmentNote']);
  const unknown = Object.keys(body).filter((key) => !allowed.has(key));
  if (unknown.length) return fail(res, 422, `Fields cannot be changed on an existing task: ${unknown.join(', ')}`);
  if (!Object.keys(body).some((key) => key !== 'assignmentNote')) return fail(res, 422, 'At least one task field must be provided');

  const task = await Task.findById(req.params.id);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');
  if (['evidence_submitted', 'validated', 'closed'].includes(task.status)) return fail(res, 409, 'Tasks cannot be edited after evidence submission');
  const before = {
    title: task.title, description: task.description, priority: task.priority,
    deadline: task.deadline?.toISOString?.() || null,
    worksite: task.worksite?.toObject?.() || task.worksite,
    externalRefs: task.externalRefs?.toObject?.() || task.externalRefs,
  };

  if (body.title !== undefined) {
    const title = String(body.title).trim();
    if (!title || title.length > 200) return fail(res, 422, 'Title must contain 1–200 characters');
    task.title = title;
  }
  if (body.description !== undefined) {
    const description = String(body.description).trim();
    if (description.length > 4000) return fail(res, 422, 'Description cannot exceed 4000 characters');
    task.description = description;
  }
  if (body.priority !== undefined) {
    if (!PRIORITIES.includes(body.priority)) return fail(res, 422, 'Unknown task priority');
    task.priority = body.priority;
  }
  if (body.worksite !== undefined) {
    if (!body.worksite || typeof body.worksite !== 'object' || Array.isArray(body.worksite)) return fail(res, 422, 'Worksite must be an object');
    const worksite = { ...task.worksite.toObject(), ...body.worksite };
    const lat = Number(worksite.lat); const lng = Number(worksite.lng);
    if (!String(worksite.name || '').trim() || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return fail(res, 422, 'Worksite requires a name and valid latitude/longitude');
    }
    task.worksite = { name: String(worksite.name).trim(), lat, lng };
  }
  if (body.deadline !== undefined) {
    const deadline = body.deadline === null || body.deadline === '' ? null : new Date(body.deadline);
    if (deadline && Number.isNaN(deadline.getTime())) return fail(res, 422, 'Invalid task deadline');
    task.deadline = deadline || undefined;
  }
  if (body.externalRefs !== undefined) {
    if (!body.externalRefs || typeof body.externalRefs !== 'object' || Array.isArray(body.externalRefs)) return fail(res, 422, 'External references must be an object');
    const refKeys = ['nmmsRef', 'eShramRef', 'misRef'];
    const invalid = Object.keys(body.externalRefs).filter((key) => !refKeys.includes(key));
    if (invalid.length) return fail(res, 422, `Unknown external reference fields: ${invalid.join(', ')}`);
    for (const key of refKeys) if (body.externalRefs[key] !== undefined) {
      const value = String(body.externalRefs[key] || '').trim();
      if (value.length > 120) return fail(res, 422, `${key} cannot exceed 120 characters`);
      task.externalRefs[key] = value;
    }
  }

  let recipient = null;
  let previousRecipient = null;
  let reassignment = null;
  if (body.assignedTo !== undefined) {
    if (task.status !== 'assigned') return fail(res, 409, 'Tasks can only be reassigned before work starts');
    if (String(body.assignedTo) === String(task.assignedTo)) return fail(res, 422, 'Select a different assignee');
    recipient = await User.findById(body.assignedTo);
    if (!recipient || !recipient.isActive || !['Supervisor', 'Worker'].includes(recipient.role)) return fail(res, 422, 'Assignee must be an active Supervisor or Worker');
    if (!recipient.schemes?.some((id) => String(id) === String(task.scheme))) return fail(res, 422, 'Assignee is not enabled for this task scheme');
    if (!sameJurisdiction(recipient, task.jurisdiction || {})) return fail(res, 422, 'Assignee must cover the task jurisdiction');
    const allUsers = await User.find({}).select('name role reportsTo reportsToName reportsToRole employeeId schemes jurisdiction isActive').lean();
    if (!canAssignUser(req.user, recipient, allUsers)) return fail(res, 403, 'That assignee is outside your reporting team');
    const oldAssignee = task.assignedTo;
    previousRecipient = oldAssignee;
    const assignmentNote = String(body.assignmentNote || '').trim().slice(0, 500);
    task.assignedTo = recipient._id;
    task.assignmentHistory.push({ assignedTo: recipient._id, assignedBy: req.user._id, note: assignmentNote });
    task.markModified('assignmentHistory');
    reassignment = { from: String(oldAssignee), to: String(recipient._id), note: assignmentNote };
  }

  await task.save();
  if (reassignment) await logAudit('task.reassign', 'Task', task._id, reassignment, req.user);
  const changed = Object.keys(body).filter((key) => key !== 'assignmentNote' && key !== 'assignedTo');
  const changes = {};
  for (const key of changed) {
    const after = key === 'deadline' ? task.deadline?.toISOString?.() || null : task[key]?.toObject?.() || task[key];
    if (JSON.stringify(before[key]) === JSON.stringify(after)) continue;
    changes[key] = key === 'externalRefs'
      ? { changedKeys: Object.keys(body.externalRefs || {}).filter((ref) => before.externalRefs?.[ref] !== after?.[ref]) }
      : { from: before[key], to: after };
  }
  if (Object.keys(changes).length) await logAudit('task.update', 'Task', task._id, { changes }, req.user);
  if (recipient) {
    const eventKey = `reassignment:${task._id}:${task.assignmentHistory.length}`;
    await Promise.all([
      notifyUser(recipient._id, {
        type: 'assignment', title: 'Task reassigned to you', message: task.title,
        entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: eventKey,
      }),
      notifyUser(previousRecipient, {
        type: 'assignment', title: 'Task reassigned', message: `Task “${task.title}” was assigned to another user.`,
        entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `${eventKey}:previous`,
      }),
    ]);
  }
  const full = await populateTask(Task.findById(task._id));
  return ok(res, full, recipient ? 'Task updated and reassigned' : 'Task updated');
});

/** PATCH /api/tasks/:id/status — compatibility endpoint for starting work. */
const advanceTask = asyncHandler(async (req, res) => {
  const { to, note = '' } = req.body || {};
  if (typeof to !== 'string' || !to.trim()) return fail(res, 422, 'A destination workflow stage is required');
  const task = await Task.findById(req.params.id);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');
  if (task.status !== 'validated') return fail(res, 409, 'Only validated tasks can advance through closure stages');

  try {
    const workflow = task.workflow ? await WorkflowDefinition.findById(task.workflow).lean() : null;
    if (!workflow || Number(workflow.version) !== Number(task.workflowVersion)) return fail(res, 409, 'The task workflow version is unavailable');
    const { stage } = await resolveTransition(task, { to: to.trim(), role: req.user.role, note });
    // Closing has its own rules (open issues, verified corrections, a remark). It must
    // go through POST /tasks/:id/close, which checks them, never through a stage advance.
    if (stage.key === 'complete') return fail(res, 409, 'Close the task with POST /tasks/:id/close, which checks the closure conditions');
    const previousStage = task.currentStage?.key || '';
    task.currentStage = { key: stage.key, label: stage.label };
    if (stage.key === 'complete') task.status = 'closed';
    task.statusHistory.push({ status: task.status, stageKey: stage.key, by: req.user._id, note: String(note).trim().slice(0, 300) || `Advanced from ${previousStage}` });
    await task.save();
    await logAudit('task.workflow.advance', 'Task', task._id, { from: previousStage, to: stage.key, status: task.status }, req.user);
    const full = await populateTask(Task.findById(task._id));
    return ok(res, full, stage.key === 'complete' ? 'Task closed' : 'Task advanced');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    throw err;
  }
});

const updateStatus = asyncHandler(async (req, res) => {
  const { status, note = '' } = req.body || {};
  if (status !== 'in_progress') {
    return fail(res, 422, 'Task state changes must follow the active workflow; this endpoint only starts assigned work');
  }
  const task = await findTaskByRef(req.params.id);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');
  try {
    await startTaskWork(task, req.user, note);
    const full = await populateTask(Task.findById(task._id));
    return ok(res, full, 'Task started');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    throw err;
  }
});

/** POST /api/tasks/:id/assign — contract §3 (`:ref` is the task code). Officer or Admin. */
const assignTaskByRef = asyncHandler(async (req, res) => {
  const task = await findTaskByRef(req.params.id);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');
  try {
    await assignTask(task, req.user, req.body?.workerId, req.body?.note);
    const full = await populateTask(Task.findById(task._id));
    return ok(res, full, 'Task assigned');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    throw err;
  }
});

/** POST /api/tasks/:id/start — contract §3 (`:ref` is the task code). Assigned user only. */
const startTaskByRef = asyncHandler(async (req, res) => {
  const task = await findTaskByRef(req.params.id);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');
  try {
    await startTaskWork(task, req.user, req.body?.note || '');
    const full = await populateTask(Task.findById(task._id));
    return ok(res, full, 'Task started');
  } catch (err) {
    if (err.status) return fail(res, err.status, err.message);
    throw err;
  }
});

/** GET /api/tasks/meta/options — form support: schemes + assignable supervisors. */
const getFormOptions = asyncHandler(async (req, res) => {
  const schemeFilter = { isActive: true };
  const visibleSchemeIds = req.user.role === 'Admin' ? null : schemeIds(req.user).map(String);
  if (visibleSchemeIds) schemeFilter._id = { $in: visibleSchemeIds };

  const [schemes, allUsers] = await Promise.all([
    Scheme.find(schemeFilter).select('code name').sort({ code: 1 }).lean(),
    // Include managers as well as assignable workers: validating a Supervisor's
    // Officer (or an Officer's Admin) requires the complete reporting snapshot.
    User.find({ isActive: true })
      .select('name role reportsTo reportsToName reportsToRole jurisdiction schemes isActive employeeId')
      .sort({ name: 1 }).lean(),
  ]);
  const assignable = allUsers.filter((user) => ['Supervisor', 'Worker'].includes(user.role)
    && canAssignUser(req.user, user, allUsers)
    && (!visibleSchemeIds || (user.schemes || []).some((id) => visibleSchemeIds.includes(String(id)))));

  return ok(
    res,
    {
      schemes: schemes.map((s) => ({ id: s._id, code: s.code, name: s.name })),
      supervisors: assignable.map((u) => ({
        id: u._id,
        name: u.name,
        role: u.role,
        jurisdiction: u.jurisdiction || {},
        reportsTo: u.reportsTo || null,
        reportsToName: u.reportsToName || '',
        reportsToRole: u.reportsToRole || '',
        schemeIds: (u.schemes || []).map(String).filter((id) => !visibleSchemeIds || visibleSchemeIds.includes(id)),
      })),
    },
    'Form options'
  );
});

const addTaskComment = asyncHandler(async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');
  const body = String(req.body?.body || '').trim();
  if (!body || body.length > 2000) return fail(res, 422, 'Comment must contain 1–2000 characters');
  const comment = await TaskComment.create({ task: task._id, author: req.user._id, body });
  await logAudit('task.comment.create', 'TaskComment', comment._id, { task: String(task._id) }, req.user);
  const recipient = String(task.assignedTo) === String(req.user._id) ? task.assignedBy : task.assignedTo;
  await notifyUser(recipient, { type: 'comment', title: 'Task clarification added', message: body.slice(0, 180), entityType: 'Task', entityId: task._id, link: `/tasks/${task._id}`, dedupeKey: `comment:${comment._id}` });
  const populated = await TaskComment.findById(comment._id).populate('author', 'name role').lean();
  return created(res, populated, 'Comment added');
});

module.exports = { createTask, listTasks, getTask, updateTask, advanceTask, updateStatus, assignTaskByRef, startTaskByRef, getFormOptions, addTaskComment, buildTaskTextFilter };
