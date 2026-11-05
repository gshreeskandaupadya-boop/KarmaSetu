const User = require('../models/User');
const Task = require('../models/Task');
const { ok, fail, asyncHandler } = require('../utils/response');
const { scopeFilter, sameJurisdiction, taskScopeFilter } = require('../middleware/scope');

const APP_ROLES = ['Supervisor', 'Officer', 'Admin'];
const ROLE_QUERY = { supervisor: 'Supervisor', officer: 'Officer', admin: 'Admin' };

/**
 * GET /api/users?role=supervisor&scheme=<id>
 *
 * Used by Member B's assignee dropdown. Returns the minimum public shape
 * (id, name, role, jurisdiction) and never leaks passwordHash or email.
 * Admin sees everyone; officers see only users inside their jurisdiction.
 */
const listUsers = asyncHandler(async (req, res) => {
  const { role, scheme } = req.query;

  const filter = { isActive: true };
  if (role) {
    const normalised = ROLE_QUERY[String(role).toLowerCase()] || String(role);
    if (!APP_ROLES.includes(normalised)) return fail(res, 422, 'Unknown role filter');
    filter.role = normalised;
  }

  if (req.user.role !== 'Admin') {
    const jurisdiction = scopeFilter(req.user);
    Object.entries(jurisdiction).forEach(([key, value]) => {
      if (key.startsWith('jurisdiction.')) filter[key] = value;
    });
  }

  if (scheme) filter.schemes = scheme;

  const users = await User.find(filter)
    .select('name role jurisdiction schemes')
    .sort({ name: 1 })
    .lean();

  const data = users.map((u) => ({
    id: u._id,
    name: u.name,
    role: u.role,
    jurisdiction: u.jurisdiction || {},
    schemeIds: (u.schemes || []).map(String),
  }));

  return ok(res, data, 'Users');
});

/** GET /api/users/:id — admin or same-jurisdiction officer only. */
const getUserById = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('name role jurisdiction schemes').lean();
  if (!user) return fail(res, 404, 'User not found');

  if (req.user.role !== 'Admin' && !sameJurisdiction(req.user, user.jurisdiction || {})) {
    return fail(res, 403, 'This user is outside your jurisdiction');
  }

  return ok(res, {
    id: user._id,
    name: user.name,
    role: user.role,
    jurisdiction: user.jurisdiction || {},
    schemeIds: (user.schemes || []).map(String),
  });
});

/**
 * GET /api/users/me/summary — small role-aware count used by dashboards.
 * Kept read-only so Phase II can extend it without a schema change.
 */
const getMySummary = asyncHandler(async (req, res) => {
  const counted = await Task.aggregate([
    { $match: taskScopeFilter(req.user) },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const byStatus = counted.reduce((acc, row) => ({ ...acc, [row._id]: row.count }), {});
  return ok(res, { byStatus, total: counted.reduce((sum, row) => sum + row.count, 0) });
});

module.exports = { listUsers, getUserById, getMySummary };
