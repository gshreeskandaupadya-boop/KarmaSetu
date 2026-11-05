const Task = require('../models/Task');
const Evidence = require('../models/Evidence');
const User = require('../models/User');
const Scheme = require('../models/Scheme');
const WorkflowDefinition = require('../models/WorkflowDefinition');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
const { taskScopeFilter, canAccessTask, sameJurisdiction, schemeIds } = require('../middleware/scope');

const STATUSES = Task.TASK_STATUS;
const PRIORITIES = Task.PRIORITIES;

const populateTask = (query) =>
  query
    .populate('scheme', 'code name')
    .populate('assignedTo', 'name role jurisdiction')
    .populate('assignedBy', 'name role');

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
  if (!assignedTo) errors.push({ field: 'assignedTo', message: 'Assignee is required' });
  if (priority && !PRIORITIES.includes(priority)) {
    errors.push({ field: 'priority', message: `Priority must be one of ${PRIORITIES.join(', ')}` });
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

  if (req.user.role !== 'Admin') {
    const ids = schemeIds(req.user).map(String);
    if (ids.length && !ids.includes(String(scheme._id))) {
      return fail(res, 403, 'You are not assigned to this scheme');
    }
  }

  const assignee = await User.findById(assignedTo).lean();
  if (!assignee) return fail(res, 404, 'Assignee not found');
  if (assignee.role !== 'Supervisor') {
    return fail(res, 422, 'Tasks can only be assigned to a Supervisor');
  }
  if (req.user.role !== 'Admin' && !sameJurisdiction(req.user, assignee.jurisdiction || {})) {
    return fail(res, 403, 'That supervisor is outside your jurisdiction');
  }

  // Stage 1 of the scheme's configured workflow becomes currentStage.
  const workflow = await WorkflowDefinition.findOne({ scheme: scheme._id, isActive: true })
    .sort({ version: -1 })
    .lean();
  const firstStage = workflow?.stages?.slice().sort((a, b) => (a.order || 0) - (b.order || 0))[0];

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
    workflow: workflow?._id,
    externalRefs: {
      nmmsRef: String(externalRefs?.nmmsRef || '').trim(),
      eShramRef: String(externalRefs?.eShramRef || '').trim(),
    },
    statusHistory: [
      { status: 'assigned', stageKey: firstStage?.key || 'assignment', by: req.user._id, note: 'Task assigned' },
    ],
  });

  logAudit('task.create', 'Task', task._id, {
    scheme: scheme.code,
    assignedTo: String(assignee._id),
    title: task.title,
  });

  const full = await populateTask(Task.findById(task._id));
  return created(res, full, 'Task created');
});

/** GET /api/tasks — scoped list with optional scheme/status/priority filters. */
const listTasks = asyncHandler(async (req, res) => {
  const { scheme, status, priority, q, assignedTo } = req.query;
  const filter = taskScopeFilter(req.user);

  if (scheme) filter.scheme = scheme;
  if (status) {
    if (!STATUSES.includes(status)) return fail(res, 422, 'Unknown task status filter');
    filter.status = status;
  }
  if (priority) filter.priority = priority;
  if (assignedTo && req.user.role !== 'Supervisor') filter.assignedTo = assignedTo;
  if (q) filter.title = { $regex: String(q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };

  const tasks = await populateTask(Task.find(filter).sort({ createdAt: -1 }).limit(200)).lean();
  return ok(res, tasks, 'Tasks');
});

/** GET /api/tasks/:id — detail + evidence, scoped by role/jurisdiction. */
const getTask = asyncHandler(async (req, res) => {
  const task = await populateTask(Task.findById(req.params.id)).lean();
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');

  const evidence = await Evidence.find({ task: task._id })
    .populate('submittedBy', 'name role')
    .sort({ createdAt: -1 })
    .lean();

  const workflow = task.workflow
    ? await WorkflowDefinition.findById(task.workflow).populate('scheme', 'code name').lean()
    : await WorkflowDefinition.findOne({ scheme: task.scheme?._id || task.scheme, isActive: true }).lean();

  return ok(res, { task, evidence, workflow }, 'Task detail');
});

/** PATCH /api/tasks/:id/status — Supervisor starts work; Officer can reopen. */
const updateStatus = asyncHandler(async (req, res) => {
  const { status, note = '' } = req.body || {};
  if (!STATUSES.includes(status)) {
    return fail(res, 422, `Status must be one of ${STATUSES.join(', ')}`);
  }

  const task = await Task.findById(req.params.id);
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');

  const isAssignee = String(task.assignedTo) === String(req.user._id);
  const unchanged = task.status === status;
  if (req.user.role === 'Supervisor') {
    if (!isAssignee) return fail(res, 403, 'Only the assigned supervisor can update this task');
    if (!(task.status === 'assigned' && status === 'in_progress')) {
      return fail(res, 422, 'Supervisors can only move an assigned task to in progress');
    }
  } else if (status === 'in_progress' && task.status !== 'assigned') {
    return fail(res, 422, 'Only an assigned task can be started');
  }

  if (unchanged) {
    const idempotent = await populateTask(Task.findById(task._id));
    return ok(res, idempotent, 'Task is already in that status');
  }

  const previous = task.status;
  task.status = status;
  task.statusHistory.push({
    status,
    stageKey: task.currentStage?.key || '',
    by: req.user._id,
    note: String(note || '').slice(0, 300),
  });
  await task.save();

  logAudit('task.status.update', 'Task', task._id, { from: previous, to: status, by: req.user._id });

  const full = await populateTask(Task.findById(task._id));
  return ok(res, full, `Task moved to ${status.replace(/_/g, ' ')}`);
});

/** GET /api/tasks/meta/options — form support: schemes + assignable supervisors. */
const getFormOptions = asyncHandler(async (req, res) => {
  const schemeFilter = { isActive: true };
  if (req.user.role !== 'Admin') {
    const ids = schemeIds(req.user);
    if (ids.length) schemeFilter._id = { $in: ids };
  }

  const userFilter = { isActive: true, role: 'Supervisor' };
  if (req.user.role !== 'Admin') {
    const own = req.user.jurisdiction || {};
    if (own.district) userFilter['jurisdiction.district'] = own.district;
    if (own.block) userFilter['jurisdiction.block'] = own.block;
    if (own.gramPanchayat) userFilter['jurisdiction.gramPanchayat'] = own.gramPanchayat;
  }

  const [schemes, supervisors] = await Promise.all([
    Scheme.find(schemeFilter).select('code name').sort({ code: 1 }).lean(),
    User.find(userFilter).select('name jurisdiction schemes').sort({ name: 1 }).lean(),
  ]);

  return ok(
    res,
    {
      schemes: schemes.map((s) => ({ id: s._id, code: s.code, name: s.name })),
      supervisors: supervisors.map((u) => ({
        id: u._id,
        name: u.name,
        jurisdiction: u.jurisdiction || {},
        schemeIds: (u.schemes || []).map(String),
      })),
    },
    'Form options'
  );
});

module.exports = { createTask, listTasks, getTask, updateStatus, getFormOptions };
