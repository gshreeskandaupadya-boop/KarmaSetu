/**
 * Jurisdiction + scheme scoping.
 *
 * Admin sees everything. Everyone else is limited to:
 *   - schemes explicitly assigned on their user record (empty list grants
 *     no scheme access; privileges are never inferred from missing config), and
 *   - their own district / block / gramPanchayat.
 *
 * The helpers return plain Mongo filters so every list endpoint is scoped
 * consistently and no controller re-implements the rules.
 */

function schemeIds(user) {
  return (user.schemes || []).map((s) => (s._id ? s._id : s));
}

function isAdmin(user) {
  return user.role === 'Admin';
}

/**
 * Scope for documents that carry `scheme` + `jurisdiction`.
 * Supervisor is additionally restricted to their assigned tasks by the
 * caller, because that rule is task-specific.
 */
function scopeFilter(user) {
  if (isAdmin(user)) return {};

  const filter = {};
  const ids = schemeIds(user);
  filter.scheme = { $in: ids };

  const jurisdiction = {};
  if (user.jurisdiction?.district) jurisdiction['jurisdiction.district'] = user.jurisdiction.district;
  if (user.jurisdiction?.block) jurisdiction['jurisdiction.block'] = user.jurisdiction.block;
  if (user.jurisdiction?.gramPanchayat) {
    jurisdiction['jurisdiction.gramPanchayat'] = user.jurisdiction.gramPanchayat;
  }
  return { ...filter, ...jurisdiction };
}

/** Supervisor: only tasks assigned to them; Officer: scheme + jurisdiction. */
function taskScopeFilter(user) {
  if (isAdmin(user)) return {};
  if (user.role === 'Supervisor' || user.role === 'Worker') {
    const filter = { assignedTo: user._id };
    const ids = schemeIds(user);
    filter.scheme = { $in: ids };
    return filter;
  }
  return scopeFilter(user);
}

function sameJurisdiction(user, jurisdiction = {}) {
  if (isAdmin(user)) return true;
  const own = user.jurisdiction || {};
  const checks = [
    ['district', own.district, jurisdiction.district],
    ['block', own.block, jurisdiction.block],
    ['gramPanchayat', own.gramPanchayat, jurisdiction.gramPanchayat],
  ];
  if (!checks.some(([, mine]) => Boolean(mine))) return false;
  return checks.every(([, mine, theirs]) => !mine || (Boolean(theirs) && String(mine) === String(theirs)));
}

function canAccessTask(user, task) {
  if (!user || !task) return false;
  if (isAdmin(user)) return true;

  const ids = schemeIds(user).map(String);
  const taskScheme = String(task.scheme?._id || task.scheme || '');
  if (!taskScheme || !ids.includes(taskScheme)) return false;

  if (user.role === 'Supervisor' || user.role === 'Worker') {
    const assignee = String(task.assignedTo?._id || task.assignedTo || '');
    return assignee === String(user._id);
  }

  return sameJurisdiction(user, task.jurisdiction || {});
}

module.exports = { scopeFilter, taskScopeFilter, sameJurisdiction, canAccessTask, schemeIds, isAdmin };
