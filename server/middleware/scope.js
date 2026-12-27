const { canViewTask: canViewTaskHierarchy, visibleUsers } = require('../utils/hierarchy');

/**
 * Jurisdiction + scheme scoping. Admin sees everything. Other roles retain
 * their explicit scheme and jurisdiction grants; reporting-chain checks are
 * an additional restriction, never a replacement for those grants.
 */
function schemeIds(user) {
  return (user.schemes || []).map((s) => (s._id ? s._id : s));
}

function isAdmin(user) {
  return user.role === 'Admin';
}

function scopeFilter(user) {
  if (!user || user.isActive === false) return { _id: { $in: [] } };
  if (isAdmin(user)) return {};
  const filter = { scheme: { $in: schemeIds(user) } };
  const jurisdiction = {};
  if (user.jurisdiction?.district) jurisdiction['jurisdiction.district'] = user.jurisdiction.district;
  if (user.jurisdiction?.block) jurisdiction['jurisdiction.block'] = user.jurisdiction.block;
  if (user.jurisdiction?.gramPanchayat) jurisdiction['jurisdiction.gramPanchayat'] = user.jurisdiction.gramPanchayat;
  // Missing jurisdiction is a denied grant, not an unscoped query.
  if (!Object.keys(jurisdiction).length) return { ...filter, _id: { $in: [] } };
  return { ...filter, ...jurisdiction };
}

function sameJurisdiction(user, jurisdiction = {}) {
  if (!user || user.isActive === false) return false;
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

/**
 * Build the common list filter. When a reporting snapshot is present (the
 * normal authenticated-server path), only tasks assigned to the caller or
 * their visible direct team are returned. An empty snapshot deliberately
 * returns no team tasks rather than falling back to a broad jurisdiction scan.
 */
function taskScopeFilter(user, users) {
  if (!user || user.isActive === false) return { _id: { $in: [] } };
  if (isAdmin(user)) return {};
  const snapshot = users === undefined ? user.scopeUsers : users;
  // A list query must not become broader when a snapshot is absent. Keep the
  // scheme/jurisdiction predicates, but make the result impossible to match.
  const visible = Array.isArray(snapshot) ? visibleUsers(user, snapshot) : [];
  if (!visible.length) return { ...scopeFilter(user), _id: { $in: [] } };
  if (user.role === 'Worker') return { ...scopeFilter(user), assignedTo: user._id || user.id };
  if (user.role === 'Supervisor' || user.role === 'Officer') {
    const ids = visible.map((member) => member._id || member.id).filter(Boolean);
    return { ...scopeFilter(user), assignedTo: { $in: ids } };
  }
  return { ...scopeFilter(user), _id: { $in: [] } };
}

function canAccessTask(user, task, users) {
  if (!user || !task || user.isActive === false) return false;
  const snapshot = users === undefined ? user.scopeUsers : users;
  return canViewTaskHierarchy(user, task, Array.isArray(snapshot) ? snapshot : []);
}

module.exports = { scopeFilter, taskScopeFilter, sameJurisdiction, canAccessTask, schemeIds, isAdmin };
