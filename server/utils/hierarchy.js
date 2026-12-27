/** Reporting-chain and object-scope rules shared by mock adapters and tests. */
const MANAGER_ROLE = Object.freeze({ Officer: 'Admin', Supervisor: 'Officer', Worker: 'Supervisor' });
const ROLES = Object.freeze(['Admin', 'Officer', 'Supervisor', 'Worker']);

function refId(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  const direct = value._id
    || (typeof value.id === 'string' || typeof value.id === 'number' ? value.id : null)
    || value.username || value.employeeId;
  if (direct !== null && direct !== undefined && direct !== '') return String(direct);
  if (value.id && typeof value.id === 'object' && !ArrayBuffer.isView(value.id)) {
    const nested = refId(value.id);
    if (nested) return nested;
  }
  const serialized = String(value);
  return serialized === '[object Object]' ? '' : serialized;
}

function userRef(user) {
  return refId(user);
}

function sameRef(a, b) {
  const left = refId(a);
  const right = refId(b);
  return Boolean(left && right && (left === right || left.toLowerCase() === right.toLowerCase()));
}

function managerFor(role) {
  return MANAGER_ROLE[role] || null;
}

function findUser(users, ref) {
  const id = refId(ref);
  if (!id) return null;
  return (users || []).find((user) => sameRef(userRef(user), id) || sameRef(user.username, id) || sameRef(user.employeeId, id)) || null;
}

function actorId(actor) {
  return refId(actor?._id || actor?.id || actor?.username || actor?.employeeId);
}

function isActive(user) {
  return Boolean(user && user.isActive !== false);
}

function schemeRefs(user) {
  const values = user?.schemeIds || user?.schemes || [];
  return (Array.isArray(values) ? values : []).map((value) => {
    if (value && typeof value === 'object') return refId(value) || String(value.code || '');
    return String(value || '');
  }).filter(Boolean);
}

/** Scheme and jurisdiction are independent restrictions on every non-Admin read. */
function sharesScheme(actor, target) {
  if (actor?.role === 'Admin') return isActive(actor);
  if (!isActive(actor)) return false;
  const granted = schemeRefs(actor);
  const owned = schemeRefs(target);
  return Boolean(granted.length && owned.length && granted.some((grant) => owned.some((id) => sameRef(grant, id))));
}

/**
 * Check both supported scope shapes: Mongo jurisdiction objects and the
 * mock adapter's village list. Empty grants never imply system-wide access.
 */
function jurisdictionContains(actor, target) {
  if (actor?.role === 'Admin') return isActive(actor);
  if (!isActive(actor) || !target) return false;
  const own = actor.jurisdiction || {};
  const other = target.jurisdiction || {};
  const jurisdictionKeys = ['district', 'block', 'gramPanchayat'];
  const ownKeys = jurisdictionKeys.filter((key) => own[key]);
  const villages = Array.isArray(actor.villages) ? actor.villages.map(String).filter(Boolean) : [];
  const targetVillages = Array.isArray(target.villages)
    ? target.villages.map(String).filter(Boolean)
    : (target.village ? [String(target.village)] : []);
  const hasOtherJurisdiction = jurisdictionKeys.some((key) => other[key]);
  const hasOtherVillages = targetVillages.length > 0;
  if (!ownKeys.length && !villages.length) return false;
  if (!hasOtherJurisdiction && !hasOtherVillages) return false;

  const ownValues = jurisdictionKeys.map((key) => own[key]).filter(Boolean).map(String);
  let allowed = true;
  if (ownKeys.length) {
    if (hasOtherJurisdiction) {
      allowed = ownKeys.every((key) => other[key] && String(own[key]) === String(other[key]));
    } else if (hasOtherVillages) {
      allowed = targetVillages.every((village) => ownValues.includes(village));
    } else {
      allowed = false;
    }
  }

  if (villages.length) {
    // When both shapes are present, both restrictions must hold. The stored
    // gramPanchayat is also a village reference for server-shaped records.
    const villageRefs = [
      ...targetVillages,
      ...(other.gramPanchayat ? [String(other.gramPanchayat)] : []),
    ];
    const allowedVillages = new Set([
      ...villages,
      ...(own.gramPanchayat ? [String(own.gramPanchayat)] : []),
    ]);
    if (villageRefs.length) {
      allowed = allowed && villageRefs.every((village) => allowedVillages.has(village));
    } else if (!ownKeys.length) {
      allowed = false;
    }
  }
  return allowed;
}

function canReadUserScope(actor, target) {
  if (!actor || !target) return false;
  if (actor.role === 'Admin') return isActive(actor);
  return isActive(actor) && sharesScheme(actor, target) && jurisdictionContains(actor, target);
}

/** Check a stored manager reference, optionally retaining an inactive history link. */
function reportingLineMatches(user, users, requireActive = true) {
  if (!user || (requireActive && !isActive(user))) return false;
  if (user.role === 'Admin') return !user.reportsTo;
  const expectedRole = managerFor(user.role);
  const manager = findUser(users, user.reportsTo);
  return Boolean(manager && manager.role === expectedRole && (!requireActive || isActive(manager)));
}

/** The only valid direct manager for a role. Admin has no reporting manager. */
function assertReportingLine(user, users = []) {
  return reportingLineMatches(user, users, true);
}

/** A non-Admin actor must be active and valid in the authoritative snapshot. */
function hasValidActorSnapshot(actor, users = []) {
  if (!actor || !isActive(actor)) return false;
  const authoritative = findUser(users, actorId(actor));
  if (actor.role === 'Admin') {
    return !users.length || Boolean(authoritative && authoritative.role === 'Admin' && isActive(authoritative));
  }
  return Boolean(
    authoritative && authoritative.role === actor.role && isActive(authoritative)
    && assertReportingLine(authoritative, users)
  );
}


/**
 * Return active reporting-line violations without changing any records.
 * Inactive accounts may retain historical links, but an active user (or an
 * active report of a deactivated manager) can never rely on a missing,
 * inactive, self-referential, or wrong-role manager.
 */
function reportingLineProblems(users = [], { includeInactive = false } = {}) {
  const problems = [];
  for (const user of users || []) {
    if (!user || (!includeInactive && user.isActive === false)) continue;
    const id = user._id || user.id || user.username || user.employeeId || '';
    if (user.role === 'Admin') {
      if (user.reportsTo || user.reportsToName || user.reportsToRole) {
        problems.push({ id: String(id), role: user.role, reason: 'admin-must-not-have-manager' });
      }
      continue;
    }
    const expectedRole = managerFor(user.role);
    const manager = findUser(users, user.reportsTo);
    if (!expectedRole || !manager) {
      problems.push({ id: String(id), role: user.role, reason: 'missing-manager' });
    } else if (sameRef(manager, user)) {
      problems.push({ id: String(id), role: user.role, reason: 'self-manager' });
    } else if (manager.role !== expectedRole) {
      problems.push({ id: String(id), role: user.role, reason: 'wrong-manager-role' });
    } else if (user.isActive !== false && manager.isActive === false) {
      problems.push({ id: String(id), role: user.role, reason: 'inactive-manager' });
    }
  }
  return problems;
}

function normalizeReportingLine(user, users = []) {
  if (!user || user.role === 'Admin') return { ...user, reportsTo: null, reportsToRole: null, reportsToName: null };
  const expectedRole = managerFor(user.role);
  const requested = findUser(users, user.reportsTo);
  const manager = requested?.role === expectedRole && isActive(requested) && !sameRef(requested, user)
    ? requested
    : (users || []).find((candidate) => candidate.role === expectedRole && isActive(candidate));
  if (!manager) return { ...user, reportsTo: null, reportsToRole: null, reportsToName: null };
  return {
    ...user,
    reportsTo: refId(manager),
    reportsToRole: manager.role,
    reportsToName: manager.name || '',
  };
}

/** Include inactive reports for historical reads; assignment checks them separately. */
function directReports(actor, users = []) {
  if (!actor) return [];
  return (users || []).filter((user) => sameRef(user.reportsTo, actorId(actor)));
}

/** Officer -> their supervisors -> those supervisors' workers. */
function officerTeam(actor, users = []) {
  if (actor?.role !== 'Officer') return [];
  const supervisors = directReports(actor, users).filter((user) => user.role === 'Supervisor');
  return (users || []).filter((user) => (
    supervisors.some((supervisor) => sameRef(userRef(user), userRef(supervisor)))
    || (user.role === 'Worker' && supervisors.some((supervisor) => sameRef(user.reportsTo, userRef(supervisor) || supervisor.username)))
  ));
}

/** Supervisor visibility is deliberately not village-wide. */
function supervisorTeam(actor, users = []) {
  if (actor?.role !== 'Supervisor') return [];
  return directReports(actor, users).filter((user) => user.role === 'Worker');
}

function visibleUsers(actor, users = []) {
  if (!actor) return [];
  if (actor.role === 'Admin') return isActive(actor) ? [...users] : [];
  if (!hasValidActorSnapshot(actor, users)) return [];
  if (actor.role === 'Worker') return users.filter((user) => sameRef(userRef(user), actorId(actor)));
  const team = actor.role === 'Officer' ? officerTeam(actor, users) : actor.role === 'Supervisor' ? supervisorTeam(actor, users) : [];
  return users.filter((user) => {
    const self = sameRef(userRef(user), actorId(actor));
    const inTeam = self || team.some((member) => sameRef(userRef(member), userRef(user)));
    return inTeam && (self || canReadUserScope(actor, user));
  });
}

function canViewUser(actor, target, users = []) {
  if (!actor || !target) return false;
  if (actor.role === 'Admin') return isActive(actor);
  return visibleUsers(actor, users).some((user) => sameRef(userRef(user), userRef(target) || target.username));
}

function canAssignWorker(actor, worker, users = []) {
  if (!actor || !worker || worker.role !== 'Worker' || !isActive(worker)) return false;
  if (actor.role === 'Admin') return isActive(actor);
  if (!hasValidActorSnapshot(actor, users)) return false;
  const target = findUser(users, userRef(worker) || worker.username || worker.employeeId);
  if (!target || target.role !== 'Worker' || !isActive(target) || !canReadUserScope(actor, target)) return false;
  if (actor.role === 'Supervisor') {
    return sameRef(target.reportsTo, actorId(actor)) && assertReportingLine(target, users);
  }
  if (actor.role === 'Officer') {
    const supervisor = findUser(users, target.reportsTo);
    return Boolean(supervisor && supervisor.role === 'Supervisor' && isActive(supervisor)
      && sameRef(supervisor.reportsTo, actorId(actor))
      && assertReportingLine(target, users) && assertReportingLine(supervisor, users));
  }
  return false;
}

/** Assignment is also chain-scoped for supervisors, not just workers. */
function canAssignUser(actor, target, users = []) {
  if (!actor || !target || !isActive(target)) return false;
  if (actor.role === 'Admin') return isActive(actor) && ['Supervisor', 'Worker'].includes(target.role);
  if (!hasValidActorSnapshot(actor, users)) return false;
  const authoritativeTarget = findUser(users, userRef(target) || target.username || target.employeeId);
  if (!authoritativeTarget || !isActive(authoritativeTarget) || !canReadUserScope(actor, authoritativeTarget)) return false;
  if (authoritativeTarget.role === 'Worker') return canAssignWorker(actor, authoritativeTarget, users);
  if (authoritativeTarget.role === 'Supervisor' && actor.role === 'Officer') {
    return sameRef(authoritativeTarget.reportsTo, actorId(actor)) && assertReportingLine(authoritativeTarget, users);
  }
  return false;
}

function taskWorkerRef(task) {
  return refId(task?.workerId || task?.assignedTo?._id || task?.assignedTo);
}

function addSchemeCandidate(value, candidates) {
  if (value === null || value === undefined || value === '') return;
  if (typeof value === 'object') {
    for (const key of ['_id', 'id', 'code']) {
      const candidate = refId(value[key]);
      if (candidate) candidates.add(candidate);
    }
  }
  const candidate = refId(value);
  if (candidate) candidates.add(candidate);
}

/** Scheme and jurisdiction checks for both server tasks and mock tasks. */
function hasTaskScope(actor, task) {
  if (!actor || !task || !isActive(actor)) return false;
  if (actor.role === 'Admin') return true;
  const candidates = new Set();
  for (const value of [task.schemeId, task.schemeCode, task.scheme]) addSchemeCandidate(value, candidates);
  const grants = schemeRefs(actor);
  const schemeAllowed = grants.length > 0 && [...candidates].some((candidate) => grants.some((grant) => sameRef(grant, candidate)));
  return schemeAllowed && jurisdictionContains(actor, task);
}

/**
 * A task is visible through its assignee's reporting line, never merely
 * because the caller created it or shares a village. Inactive team members
 * remain visible for historical review, but cannot authenticate or assign.
 */
function canViewTask(actor, task, users = []) {
  if (!actor || !task || !hasValidActorSnapshot(actor, users)) return false;
  if (actor.role === 'Admin') return true;
  if (!hasTaskScope(actor, task)) return false;
  const assigneeRef = task?.workerId || task?.assignedTo;
  const assignee = assigneeRef ? findUser(users, assigneeRef) : null;
  if (assigneeRef && !assignee) return false;
  const id = actorId(actor);
  const lineForRead = (user) => reportingLineMatches(user, users, isActive(user));

  if (actor.role === 'Worker') return sameRef(taskWorkerRef(task), id);
  if (actor.role === 'Supervisor') {
    if (assignee) {
      if (sameRef(userRef(assignee), id)) return true;
      return assignee.role === 'Worker' && sameRef(assignee.reportsTo, id) && lineForRead(assignee);
    }
    return !task?.workerId && !task?.assignedTo && sameRef(task.supervisorId, id);
  }
  if (actor.role === 'Officer') {
    if (assignee) {
      if (sameRef(userRef(assignee), id)) return true;
      if (assignee.role === 'Supervisor') return sameRef(assignee.reportsTo, id) && lineForRead(assignee);
      if (assignee.role === 'Worker') {
        const supervisor = findUser(users, assignee.reportsTo);
        return Boolean(supervisor && supervisor.role === 'Supervisor'
          && sameRef(supervisor.reportsTo, id) && lineForRead(supervisor) && lineForRead(assignee));
      }
      return false;
    }
    return !task?.workerId && !task?.assignedTo && sameRef(task.officerId, id);
  }
  return false;
}

function assertHierarchyAllowed(condition, message = 'You are outside your reporting team.') {
  if (!condition) {
    const error = new Error(message);
    error.status = 403;
    error.code = 'OUTSIDE_REPORTING_TEAM';
    throw error;
  }
}

module.exports = { MANAGER_ROLE, ROLES, refId, sameRef, managerFor, findUser, actorId, isActive, sharesScheme, jurisdictionContains, canReadUserScope, assertReportingLine, hasValidActorSnapshot, reportingLineProblems, normalizeReportingLine, directReports, officerTeam, supervisorTeam, visibleUsers, canViewUser, canAssignWorker, canAssignUser, taskWorkerRef, hasTaskScope, canViewTask, assertHierarchyAllowed };
