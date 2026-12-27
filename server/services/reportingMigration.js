const User = require('../models/User');
const { managerFor, findUser, sameRef, reportingLineProblems, refId } = require('../utils/hierarchy');

function jurisdictionScore(candidate, user) {
  const own = user.jurisdiction || {};
  const other = candidate.jurisdiction || {};
  return (own.district && own.district === other.district ? 4 : 0)
    + (own.block && own.block === other.block ? 2 : 0)
    + (own.gramPanchayat && own.gramPanchayat === other.gramPanchayat ? 1 : 0);
}

function chooseManager(user, users) {
  const expectedRole = managerFor(user.role);
  if (!expectedRole) return null;
  const own = user.jurisdiction || {};
  // Prefer managers whose jurisdiction can actually see this account. An
  // incompatible manager would make every subsequent task/issue read fail
  // closed even though a valid manager in the same area exists.
  const candidates = users.filter((candidate) => {
    if (candidate.role !== expectedRole || candidate.isActive === false || sameRef(candidate, user)) return false;
    const manager = candidate.jurisdiction || {};
    return !own.district || manager.district === own.district;
  });
  return (candidates.length ? candidates : users.filter((candidate) => (
    candidate.role === expectedRole && candidate.isActive !== false && !sameRef(candidate, user)
  )))
    .sort((a, b) => jurisdictionScore(b, user) - jurisdictionScore(a, user)
      || String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      || String(a._id || a.id).localeCompare(String(b._id || b.id)))[0] || null;
}

/**
 * Backfill the reporting chain without deleting users or tasks. Existing
 * valid links are retained; invalid/missing links are repaired deterministically.
 * The returned unresolved list makes installations with no possible manager
 * visible to an administrator instead of silently granting broad access.
 */
async function migrateReportingLines(UserModel = User, { dryRun = false, missingOnly = false } = {}) {
  const users = await UserModel.find({}).lean();
  const updates = [];
  const unresolved = [];
  for (const user of users) {
    // The request-time fallback is deliberately conservative: it may fill a
    // missing legacy link, but must never silently repair an invalid chain.
    if (missingOnly && user.reportsTo) continue;
    let manager = null;
    if (user.role !== 'Admin') {
      const current = findUser(users, user.reportsTo);
      const expectedRole = managerFor(user.role);
      manager = current?.role === expectedRole && current.isActive !== false && !sameRef(current, user) ? current : chooseManager(user, users);
      if (!manager) unresolved.push({ id: String(user._id), role: user.role });
    }
    const nextReportsTo = refId(manager) || null;
    const changed = user.role === 'Admin'
      ? Boolean(user.reportsTo || user.reportsToName || user.reportsToRole)
      : !sameRef(user.reportsTo, nextReportsTo)
        || (user.reportsToName || '') !== (manager?.name || '')
        || (user.reportsToRole || '') !== (manager?.role || '');
    if (!changed) continue;
    const update = user.role === 'Admin'
      ? { reportsTo: null, reportsToName: '', reportsToRole: '' }
      : manager
        ? { reportsTo: nextReportsTo, reportsToName: manager.name || '', reportsToRole: manager.role }
        : { reportsTo: null, reportsToName: '', reportsToRole: '' };
    updates.push({ id: user._id, update });
    // Simulate the write in memory as well, so later manager choices and the
    // final validation see the same chain that will actually be persisted.
    Object.assign(user, update);
    if (!dryRun) await UserModel.updateOne({ _id: user._id }, { $set: update });
  }
  const knownUnresolved = new Set(unresolved.map((item) => String(item.id)));
  for (const problem of reportingLineProblems(users, { includeInactive: true })) {
    if (!knownUnresolved.has(problem.id)) unresolved.push({ id: problem.id, role: problem.role });
  }
  return { checked: users.length, updated: updates.length, unresolved, updates };
}

module.exports = { migrateReportingLines, chooseManager, jurisdictionScore };
