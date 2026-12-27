import { normalizeReportingLine, reportingLineProblems, sameRef } from '../shared/hierarchy';

/**
 * Backfill reporting links in an existing IndexedDB mock database.
 *
 * The migration deliberately validates the simulated post-write snapshot, not
 * just each input document. A manager repaired earlier in the loop must still
 * satisfy the same rules as the records that point to it.
 */
export async function migrateMockReportingLines(db) {
  const users = await db.getAll('users');
  let updated = 0;
  const unresolved = [];

  for (const user of users) {
    const next = normalizeReportingLine(user, users);
    const changed = user.role === 'Admin'
      ? Boolean(user.reportsTo || user.reportsToName || user.reportsToRole)
      : !sameRef(user.reportsTo, next.reportsTo)
        || (user.reportsToName || '') !== (next.reportsToName || '')
        || (user.reportsToRole || '') !== (next.reportsToRole || '');
    if (!changed) continue;
    await db.put('users', next);
    Object.assign(user, next);
    updated += 1;
  }

  // Include inactive records here: the old migration also reported them when
  // no active manager could be found. Keep the return shape backward-compatible.
  for (const problem of reportingLineProblems(users, { includeInactive: true })) {
    if (!unresolved.includes(problem.id)) unresolved.push(problem.id);
  }
  return { checked: users.length, updated, unresolved };
}
