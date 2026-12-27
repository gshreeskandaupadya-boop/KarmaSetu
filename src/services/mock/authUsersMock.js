import { getDb, mockDelay, nowIso, nowMs, uid, withMutex, appendAuditInternal, emitDataChange } from './db';
import { passwordHash } from './sha256';
import { requireActor, storeSession, clearStoredSession, resolveActor } from './session';
import { publicUser, assertRole, computeUserStatus, openCountForWorker } from './engine';
import { ApiError, conflictError, forbiddenError, notFoundError, validationError } from '../errors';
import { ROLES, VILLAGES } from '../shared/constants';
import { passwordRules } from '../shared/evidenceRules';
import { validateAccountPatch, validatePasswordChange, normalizePhone } from '../shared/accountRules';
import { visibleUsers, canViewUser, findUser, managerFor, sameRef, reportingLineProblems } from '../shared/hierarchy';

const MAX_ATTEMPTS = 5;

function mockUserId(user) {
  return user?.id || user?._id || user?.username || user?.employeeId || '';
}

function mockChangeProblems(users, target) {
  const targetId = mockUserId(target);
  const snapshot = users.map((item) => sameRef(mockUserId(item), targetId) ? { ...item, ...target } : item);
  const affected = new Set([String(targetId)]);
  for (const item of users) if (sameRef(item.reportsTo, targetId)) affected.add(String(mockUserId(item)));
  return reportingLineProblems(snapshot).filter((problem) => affected.has(problem.id));
}


const LOCK_DURATION_MS = 60 * 1000; // 60-second timed lock

function normalizeLoginInput(input, passwordArg) {
  if (typeof input === 'string') return { username: input, password: passwordArg };
  return {
    name: input?.name || '',
    username: input?.username || input?.employeeId || input?.id || input?.email || '',
    password: input?.password ?? passwordArg,
  };
}

async function getAttemptMap(db) {
  const rec = await db.get('meta', 'loginAttempts');
  return rec?.map || {};
}

async function saveAttemptMap(db, map) {
  await db.put('meta', { key: 'loginAttempts', map });
}

function generateTemporaryPassword(username) {
  const digits = String(Math.floor(100000 + Math.random() * 900000));
  void username;
  return `Temp${digits}@${(Math.floor(Math.random() * 9) + 1)}`;
}

export const authMock = {
  async login(input, passwordArg) {
    const { name, username, password } = normalizeLoginInput(input, passwordArg);
    await mockDelay();
    return withMutex(async () => {
      const db = await getDb();
      const key = String(username || '').trim().toLowerCase();
      const cleanPassword = String(password || '');
      const attempts = await getAttemptMap(db);
      const rec = attempts[key] || { failed: 0, lockUntil: 0 };
      const currentMs = nowMs();
      const userRecord = await db.getAll('users').then((list) => list.find((u) => u.usernameLower === key) || null);
      const lockMs = Math.max(Number(rec.lockUntil || 0), Number(userRecord?.lockUntil || 0));

      if (lockMs && lockMs > currentMs) {
        const secs = Math.max(1, Math.ceil((lockMs - currentMs) / 1000));
        throw new ApiError({
          status: 401,
          code: 'LOGIN_LOCKED',
          message: `Too many failed attempts. Try again in ${secs} seconds.`,
          details: { locked: true, retryAfterSeconds: secs },
        });
      }

      const users = await db.getAll('users');
      const user = users.find((u) => u.usernameLower === key);
      const activeUser = user && user.isActive !== false ? user : null;
      const matches = Boolean(
        activeUser && activeUser.passwordHash === passwordHash(activeUser.username, cleanPassword)
      );

      if (!matches) {
        let failed = (rec.failed || 0) + 1;
        let lockUntil = 0;
        if (failed >= MAX_ATTEMPTS) {
          lockUntil = currentMs + LOCK_DURATION_MS;
          failed = 0;
        }
        attempts[key] = { failed, lockUntil };
        await saveAttemptMap(db, attempts);
        if (user) {
          user.failedAttempts = failed;
          user.lockUntil = lockUntil;
          await db.put('users', user);
        }
        await appendAuditInternal({
          action: 'auth.login_failed',
          label: 'Failed sign-in attempt',
          entityType: 'User',
          entityId: user?.id || 'unknown',
          actorId: user?.id || null,
          actorName: user?.name || 'Unknown user',
          payload: { username: key },
        });

        if (lockUntil) {
          const secs = Math.ceil((lockUntil - currentMs) / 1000);
          throw new ApiError({
            status: 401,
            code: 'LOGIN_LOCKED',
            message: `Too many failed attempts. Try again in ${secs} seconds.`,
            details: { locked: true, retryAfterSeconds: secs },
          });
        }

        const left = MAX_ATTEMPTS - failed;
        throw new ApiError({
          status: 401,
          code: 'INVALID_CREDENTIALS',
          message: `Incorrect ID or password. ${left} attempt${left === 1 ? '' : 's'} left.`,
          details: { attemptsLeft: left },
        });
      }

      attempts[key] = { failed: 0, lockUntil: 0 };
      await saveAttemptMap(db, attempts);
      activeUser.failedAttempts = 0;
      activeUser.lockUntil = 0;
      activeUser.lastLoginAt = nowIso();
      await db.put('users', activeUser);

      const token = `mockjwt.${uid('tok')}.${Math.random().toString(36).slice(2, 14)}`;
      await db.put('sessions', { token, userId: activeUser.id, createdAt: nowIso() });
      await appendAuditInternal({
        action: 'auth.login',
        label: 'Signed in',
        entityType: 'User',
        entityId: activeUser.id,
        actorId: activeUser.id,
        actorName: activeUser.name,
        payload: { username: activeUser.username },
      });
      storeSession(token, activeUser);
      const safeUser = publicUser(activeUser, 0);
      return { user: safeUser, token };
    });
  },

  async logout() {
    await mockDelay();
    const db = await getDb();
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('karmasetu_token') : null;
    if (token) {
      const session = await db.get('sessions', token);
      await db.delete('sessions', token);
      if (session) {
        const u = await db.get('users', session.userId);
        await appendAuditInternal({
          action: 'auth.logout',
          label: 'Signed out',
          entityType: 'User',
          entityId: session.userId,
          actorId: session.userId,
          actorName: u?.name || 'User',
          payload: {},
        });
      }
    }
    // Offline queue and saved evidence drafts are intentionally preserved.
    clearStoredSession();
    emitDataChange('logout');
    return { loggedOut: true };
  },

  async me() {
    await mockDelay();
    const db = await getDb();
    const user = await resolveActor(db);
    if (!user) throw new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'Not signed in.' });
    const tasks = await db.getAll('tasks');
    return publicUser(user, openCountForWorker(tasks, user.id));
  },

  async getCurrentUser() {
    // Fast session restoration helper: validates the IndexedDB session behind the token.
    const db = await getDb();
    const user = await resolveActor(db);
    if (!user) {
      clearStoredSession();
      return null;
    }
    return publicUser(user, 0);
  },

  async setNewPassword(payload = {}) {
    await mockDelay();
    const oldPass = payload.temporaryPassword ?? payload.currentPassword ?? '';
    const newPass = payload.newPassword || '';
    return withMutex(async () => {
      const actor = await requireActor({ allowPasswordChange: true });
      const fieldErrors = {};
      const requestedName = String(payload.name || payload.fullName || actor.name || '').trim();
      if (!requestedName || requestedName.length < 2) fieldErrors.name = 'Full name is required';
      if (actor.passwordHash !== passwordHash(actor.username, String(oldPass))) {
        fieldErrors.temporaryPassword = 'Temporary password is incorrect';
      }
      const rules = passwordRules(newPass);
      if (!rules.lengthOk || !rules.numberOk || !rules.symbolOk) {
        const missing = [];
        if (!rules.lengthOk) missing.push('10+ characters');
        if (!rules.numberOk) missing.push('a number');
        if (!rules.symbolOk) missing.push('a symbol');
        fieldErrors.newPassword = `Include ${missing.join(', ')}`;
      }
      if (String(newPass) === String(oldPass)) {
        fieldErrors.newPassword = 'New password must be different from your temporary password';
      }
      if (Object.keys(fieldErrors).length) {
        throw validationError('Please check your password details.', fieldErrors);
      }

      const db = await getDb();
      actor.name = requestedName;
      actor.passwordHash = passwordHash(actor.username, String(newPass));
      actor.mustChangePassword = false;
      actor.failedAttempts = 0;
      actor.lockUntil = 0;
      await db.put('users', actor);
      await appendAuditInternal({
        action: 'auth.password_changed',
        label: 'Password changed',
        entityType: 'User',
        entityId: actor.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {},
      });
      storeSession(localStorage.getItem('karmasetu_token'), actor);
      return { ok: true, user: publicUser(actor), message: 'Password updated' };
    });
  },
};

/**
 * Self-service account adapter (mock) — GET /me, PATCH /me, POST /me/password.
 *
 * Mirrors the HTTP adapter (`meHttp`) and the Express `/api/me` routes:
 * every call acts only on the signed-in user's own record, and Admin-only
 * fields (role, village/block scope, name, employee ID, status) are
 * rejected with 403 — they can only change via the Admin user-management
 * endpoint (`userMock.updateUser`). Password changes use the same
 * `passwordRules` as the set-password flow.
 */
export const accountMock = {
  async exportMyData() {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const [tasks, notifications, audit] = await Promise.all([db.getAll('tasks'), db.getAll('notifications'), db.getAll('audit')]);
    const pickTask = (t) => ({ id: t.id, code: t.code, title: t.title, status: t.status, stage: t.stage, createdAt: t.createdAt, updatedAt: t.updatedAt });
    return {
      exportedAt: new Date().toISOString(),
      profile: publicUser(actor),
      tasksAssignedToMe: tasks.filter((t) => t.workerId === actor.id || t.assignedTo === actor.id).map(pickTask),
      tasksAssignedByMe: tasks.filter((t) => t.supervisorId === actor.id || t.assignedBy === actor.id).map(pickTask),
      notifications: notifications
        .filter((n) => n.userId === actor.id)
        .map((n) => ({ type: n.type, title: n.title, message: n.message, entityType: n.entityType, entityId: n.entityId, createdAt: n.createdAt, readAt: n.readAt || null })),
      auditEntries: audit
        .filter((e) => e.actorId === actor.id)
        .map((e) => ({ action: e.action, entityType: e.entityType, entityId: e.entityId, timestamp: e.timestamp })),
      note: 'Export of personal data held in KarmaSetu (demo mode). Password hashes, photo files and other users\u2019 personal data are not included.',
    };
  },

  async getMe() {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const tasks = await db.getAll('tasks');
    return publicUser(actor, openCountForWorker(tasks, actor.id));
  },

  async updateMe(patch = {}) {
    await mockDelay();
    const actor = await requireActor();
    const { clean, fieldErrors, privileged } = validateAccountPatch(patch);
    if (privileged.length) {
      throw new ApiError({
        status: 403,
        code: 'ADMIN_ONLY_FIELD',
        message:
          'Only an Admin can change your role, scope, employee ID, reporting line or account status. Your name, email, phone, photo and language can be changed here.',
      });
    }
    if (Object.keys(fieldErrors).length) {
      throw validationError('Please check your account details.', fieldErrors);
    }
    return withMutex(async () => {
      const db = await getDb();
      const user = await db.get('users', actor.id);
      if (!user) throw notFoundError('Account not found.');
      if (clean.email && clean.email !== user.email) {
        const users = await db.getAll('users');
        if (users.some((candidate) => candidate.id !== user.id && String(candidate.email || '').toLowerCase() === clean.email)) {
          throw conflictError('Email address is already in use', 'EMAIL_IN_USE', { field: 'email' });
        }
      }
      const changedFields = [];
      if ('name' in clean && clean.name !== user.name) {
        user.name = clean.name;
        changedFields.push('name');
      }
      if ('email' in clean && clean.email !== user.email) {
        user.email = clean.email;
        changedFields.push('email');
      }
      if ('photo' in clean || 'avatarUrl' in clean) {
        const photoValue = clean.photo || clean.avatarUrl || '';
        if (photoValue !== (user.photo || user.avatarUrl || '')) {
          if (photoValue.startsWith('data:image/')) {
            const match = photoValue.match(/^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=\s]+)$/i);
            if (match) {
              const photoId = uid('profile_photo');
              await db.put('photos', {
                id: photoId,
                name: `profile-${user.id}.${match[1] === 'image/png' ? 'png' : 'jpg'}`,
                type: match[1].toLowerCase(),
                size: Math.floor(match[2].replace(/\s/g, '').length * 3 / 4),
                dataUrl: photoValue,
                ownerUserId: user.id,
                isProfile: true,
                createdAt: nowIso(),
              });
              user.profilePhotoId = photoId;
            }
          }
          // Mock photos remain available as data URLs for offline display.
          // Never delete the previous photo/queue record during account or
          // session changes; this also protects unsynced evidence uploads.
          user.photo = photoValue;
          user.avatarUrl = photoValue;
          changedFields.push('photo');
        }
      }
      if ('phone' in clean && clean.phone !== user.phone) {
        user.phone = clean.phone;
        changedFields.push('phone');
      }
      if ('language' in clean && clean.language !== user.language) {
        user.language = clean.language;
        changedFields.push('language');
      }
      await db.put('users', user);
      await appendAuditInternal({
        action: 'account.updated',
        label: 'Account details updated',
        entityType: 'User',
        entityId: user.id,
        actorId: user.id,
        actorName: user.name,
        payload: { changedFields },
      });
      storeSession(localStorage.getItem('karmasetu_token'), user);
      emitDataChange('account-updated');
      return publicUser(user, openCountForWorker(await db.getAll('tasks'), user.id));
    });
  },

  async changeMyPassword(payload = {}) {
    await mockDelay();
    const { fieldErrors } = validatePasswordChange(payload);
    if (Object.keys(fieldErrors).length) {
      throw validationError('Please check your password details.', fieldErrors);
    }
    return withMutex(async () => {
      const actor = await requireActor({ allowPasswordChange: true });
      const currentPassword = String(payload.currentPassword ?? payload.temporaryPassword ?? '');
      const newPassword = String(payload.newPassword ?? '');
      if (actor.passwordHash !== passwordHash(actor.username, currentPassword)) {
        throw validationError('Please check your password details.', {
          currentPassword: 'Current password is incorrect',
        });
      }
      const requestedName = String(payload.name || payload.fullName || actor.name || '').trim();
      if (requestedName.length < 2 || requestedName.length > 120) {
        throw validationError('Full name is required', { name: 'Full name must contain 2–120 characters' });
      }
      const db = await getDb();
      actor.name = requestedName;
      actor.passwordHash = passwordHash(actor.username, newPassword);
      actor.mustChangePassword = false;
      actor.failedAttempts = 0;
      actor.lockUntil = 0;
      await db.put('users', actor);
      await appendAuditInternal({
        action: 'account.password_changed',
        label: 'Password changed',
        entityType: 'User',
        entityId: actor.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {},
      });
      storeSession(localStorage.getItem('karmasetu_token'), actor);
      return { ok: true, user: publicUser(actor), message: 'Password updated' };
    });
  },
};

export const userMock = {
  async listUsers(filters = {}) {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin', 'Officer', 'Supervisor'], 'Only Admin, Officer and Supervisor roles can list users.');
    const db = await getDb();
    const [users, tasks] = await Promise.all([db.getAll('users'), db.getAll('tasks')]);

    const q = String(filters.q || filters.search || '').trim().toLowerCase();
    let list = users.map((u) => publicUser(u, openCountForWorker(tasks, u.id)));

    // Visibility is based on the reporting chain, never just village membership.
    const visible = visibleUsers(actor, users);
    const visibleIds = new Set(visible.map((u) => u.id));
    list = list.filter((u) => visibleIds.has(u.id));

    if (filters.assignable) {
      list = list.filter((u) => u.isActive && u.status !== 'locked');
    }
    if (filters.role) {
      const roles = Array.isArray(filters.role) ? filters.role : [filters.role];
      list = list.filter((u) => roles.includes(u.role));
    }
    if (filters.status) {
      const s = String(filters.status).toLowerCase();
      const mapped = s === 'deactivated' ? 'inactive' : s;
      list = list.filter((u) => u.status === mapped);
    }
    if (filters.isActive !== undefined) {
      list = list.filter((u) => u.isActive === Boolean(filters.isActive));
    }
    if (filters.village) {
      list = list.filter((u) => (u.villages || []).includes(filters.village));
    }
    if (q) {
      list = list.filter((u) =>
        [u.name, u.username, u.employeeId, u.role, u.scopeLabel].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      );
    }

    list.sort((a, b) => {
      const ao = users.find((x) => x.id === a.id)?.listSortOrder ?? -100;
      const bo = users.find((x) => x.id === b.id)?.listSortOrder ?? -100;
      return ao - bo || a.name.localeCompare(b.name);
    });
    return list;
  },

  async getUser(id) {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin', 'Officer', 'Supervisor']);
    const db = await getDb();
    const u = await db.get('users', id);
    if (!u) throw notFoundError('User not found.');

    const allUsers = await db.getAll('users');
    if (!canViewUser(actor, u, allUsers)) throw forbiddenError('User is outside your team hierarchy (403).');

    const tasks = await db.getAll('tasks');
    return publicUser(u, openCountForWorker(tasks, u.id));
  },

  async createUser(data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can create user accounts.');
      const db = await getDb();

      const fieldErrors = {};
      const name = String(data.name || data.fullName || '').trim();
      const username = String(data.username || data.employeeId || '').trim();
      const role = String(data.role || '').trim();
      if (name.length < 2) fieldErrors.name = 'Full name is required';
      if (!username) fieldErrors.username = 'Employee ID is required';
      else if (!/^[A-Za-z0-9._-]{3,50}$/.test(username)) {
        fieldErrors.username = 'Use 3–50 letters, numbers, dots, hyphens or underscores (no spaces)';
      }
      if (!ROLES.includes(role)) fieldErrors.role = 'Choose a valid role';

      let villages = Array.isArray(data.villages) ? [...data.villages] : [];
      if (!villages.length && data.scope && data.scope !== 'Block A' && data.scope !== 'All schemes') {
        villages = VILLAGES.includes(data.scope) ? [data.scope] : String(data.scope).split(',').map((s) => s.trim()).filter(Boolean);
      }
      if (!villages.length) {
        if (role === 'Officer') {
          villages = [...VILLAGES];
        } else if (role === 'Supervisor') {
          villages = [...VILLAGES];
        } else if (role === 'Worker') {
          if (!data.scope && !data.villages) fieldErrors.scope = 'Scope is required for workers';
        }
      }

      const scopeLabel =
        role === 'Admin'
          ? 'All schemes'
          : role === 'Officer'
            ? (data.scopeLabel || 'Block A')
            : villages.length === VILLAGES.length && role === 'Supervisor'
              ? '3 villages'
              : villages.join(', ');

      const existing = await db.getAll('users');
      if (username && existing.some((u) => u.usernameLower === username.toLowerCase())) {
        fieldErrors.username = 'Employee ID already exists';
        throw conflictError('An account with this Employee ID already exists.', 'DUPLICATE_USERNAME', { fieldErrors });
      }

      let reportsTo = null;
      let reportsToName = null;
      let reportsToRole = null;
      if (role !== 'Admin') {
        const expectedRole = managerFor(role);
        const requestedManager = data.reportsTo ? findUser(existing, data.reportsTo) : null;
        if (data.reportsTo && (!requestedManager || requestedManager.role !== expectedRole || requestedManager.isActive === false)) {
          fieldErrors.reportsTo = `Reports to must be an active ${expectedRole}`;
        }
        const manager = !fieldErrors.reportsTo && requestedManager
          ? requestedManager
          : (!data.reportsTo ? existing.find((candidate) => candidate.role === expectedRole && candidate.isActive !== false) : null);
        if (!manager) fieldErrors.reportsTo = `Choose an active ${expectedRole}`;
        else {
          reportsTo = manager.id;
          reportsToName = manager.name;
          reportsToRole = manager.role;
        }
      }
      if (Object.keys(fieldErrors).length) {
        throw validationError('Please correct the highlighted fields.', fieldErrors);
      }

      let tempPassword = String(data.temporaryPassword || '').trim();
      if (tempPassword && !passwordRules(tempPassword).allOk) {
        throw validationError('Temporary password is too weak.', {
          temporaryPassword: 'Temporary password must be 10+ characters with a number and symbol',
        });
      }
      if (!tempPassword) tempPassword = generateTemporaryPassword(username);

      const allSortOrders = existing.map((u) => Number(u.listSortOrder || 100));
      const topOrder = Math.min(0, ...allSortOrders) - 1;

      const user = {
        id: uid('usr'),
        name,
        username,
        usernameLower: username.toLowerCase(),
        employeeId: username,
        passwordHash: passwordHash(username, tempPassword),
        role,
        villages: role === 'Admin' ? [] : villages,
        scopeLabel,
        reportsTo: reportsTo || null,
        reportsToName: reportsToName || null,
        reportsToRole: reportsToRole || null,
        email: data.email ? String(data.email).trim() : `${username}@karmasetu.gov.in`,
        photo: data.photo || '',
        avatarUrl: data.photo || '',
        phone: normalizePhone(data.phone) || '',
        language: data.language === 'hi' || data.language === 'kn' ? data.language : 'en',
        schemeIds: Array.isArray(data.schemeIds) && data.schemeIds.length ? data.schemeIds : ['sch-vbgramg', 'sch-jjm', 'sch-sbmg'],
        isActive: true,
        mustChangePassword: true,
        failedAttempts: 0,
        lockUntil: 0,
        listSortOrder: topOrder,
        createdAt: nowIso(),
        lastLoginAt: null,
        seedUser: false,
      };
      const createProblems = reportingLineProblems([...existing, user]).filter((problem) => sameRef(problem.id, user.id));
      if (createProblems.length) {
        throw validationError('The new account has an invalid reporting line.', { reportsTo: createProblems[0].reason });
      }
      await db.put('users', user);
      await appendAuditInternal({
        action: 'user.created',
        label: `User ${username} created`,
        entityType: 'User',
        entityId: user.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { username, role, scopeLabel },
      });
      return { user: publicUser(user, 0), temporaryPassword: tempPassword };
    }).then((res) => {
      emitDataChange('user-created');
      return res;
    });
  },

  async updateUser(id, patch = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can edit user accounts.');
      const db = await getDb();
      const u = await db.get('users', id);
      if (!u) throw notFoundError('User not found.');
      const allU = await db.getAll('users');
      const originalRole = u.role;

      const fieldErrors = {};
      if (patch.name !== undefined) {
        if (String(patch.name).trim().length < 2) fieldErrors.name = 'Full name is required';
        else u.name = String(patch.name).trim();
      }
      if (patch.role !== undefined) {
        if (!ROLES.includes(patch.role)) fieldErrors.role = 'Invalid role';
        else if (u.role === 'Admin' && patch.role !== 'Admin') {
          const admins = (await db.getAll('users')).filter((x) => x.role === 'Admin' && x.isActive !== false && x.id !== u.id);
          if (!admins.length) fieldErrors.role = 'Cannot remove the last active Admin';
        } else {
          u.role = patch.role;
        }
      }
      if (patch.villages !== undefined) {
        u.villages = Array.isArray(patch.villages) ? [...patch.villages] : [];
      } else if (patch.scope !== undefined) {
        if (patch.scope === 'Block A') u.villages = [...VILLAGES];
        else if (patch.scope === 'All schemes') u.villages = [];
        else if (VILLAGES.includes(patch.scope)) u.villages = [patch.scope];
        else u.villages = String(patch.scope).split(',').map((s) => s.trim()).filter(Boolean);
      }
      if (patch.scopeLabel !== undefined) u.scopeLabel = patch.scopeLabel;
      else {
        if (u.role === 'Admin') u.scopeLabel = 'All schemes';
        else if (u.role === 'Officer') u.scopeLabel = 'Block A';
        else if (u.role === 'Supervisor' && u.villages.length === VILLAGES.length) u.scopeLabel = '3 villages';
        else u.scopeLabel = u.villages.join(', ') || u.scopeLabel;
      }
      if (patch.username) {
        const clean = String(patch.username).trim();
        const dup = (await db.getAll('users')).find((x) => x.id !== id && x.usernameLower === clean.toLowerCase());
        if (dup) fieldErrors.username = 'Employee ID already exists';
        else if (!/^[A-Za-z0-9._-]{3,50}$/.test(clean)) fieldErrors.username = 'Invalid Employee ID';
        else {
          u.username = clean;
          u.usernameLower = clean.toLowerCase();
          u.employeeId = clean;
        }
      }

      if (patch.reportsTo !== undefined || u.role !== originalRole) {
        if (u.role === 'Admin') {
          u.reportsTo = null; u.reportsToName = null; u.reportsToRole = null;
        } else {
          const expectedRole = managerFor(u.role);
          const requested = patch.reportsTo ? findUser(allU, patch.reportsTo) : findUser(allU, u.reportsTo);
          const requestedIsValid = requested && requested.role === expectedRole && requested.isActive !== false && !sameRef(requested, u);
          if (patch.reportsTo && !requestedIsValid) fieldErrors.reportsTo = `Choose an active ${expectedRole}`;
          const target = !fieldErrors.reportsTo && requestedIsValid
            ? requested
            : (!patch.reportsTo ? allU.find((candidate) => candidate.role === expectedRole && candidate.isActive !== false && !sameRef(candidate, u)) : null);
          if (!target) fieldErrors.reportsTo = `No active ${expectedRole} is available`;
          else {
            u.reportsTo = target.id; u.reportsToName = target.name; u.reportsToRole = target.role;
          }
        }
      }

      if (Object.keys(fieldErrors).length) throw validationError('Please correct the highlighted fields.', fieldErrors);
      const changeProblems = mockChangeProblems(allU, u);
      if (changeProblems.length) {
        throw validationError('This change would invalidate the reporting chain; reassign active reports first.', { reportsTo: changeProblems[0].reason });
      }
      await db.put('users', u);
      await appendAuditInternal({
        action: 'user.updated',
        label: `User ${u.username} updated`,
        entityType: 'User',
        entityId: u.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { username: u.username },
      });
      return publicUser(u, 0);
    }).then((res) => {
      emitDataChange('user-updated');
      return res;
    });
  },

  async unlockUser(id) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can unlock accounts.');
      const db = await getDb();
      const u = await db.get('users', id);
      if (!u) throw notFoundError('User not found.');
      u.lockUntil = 0;
      u.failedAttempts = 0;
      u.isActive = u.isActive !== false;
      await db.put('users', u);

      // Clear login attempt bucket for this username too.
      const attemptsRec = await db.get('meta', 'loginAttempts');
      const attempts = attemptsRec?.map || {};
      delete attempts[u.usernameLower];
      await db.put('meta', { key: 'loginAttempts', map: attempts });

      await appendAuditInternal({
        action: 'user.unlocked',
        label: `User ${u.username} unlocked`,
        entityType: 'User',
        entityId: u.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { username: u.username },
      });
      return publicUser(u, 0);
    }).then((res) => {
      emitDataChange('user-unlocked');
      return res;
    });
  },

  async setUserStatus(id, value) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can change account status.');
      const isActive = typeof value === 'object' && value !== null ? Boolean(value.isActive) : Boolean(value);
      const db = await getDb();
      const u = await db.get('users', id);
      if (!u) throw notFoundError('User not found.');
      if (!isActive && u.id === actor.id) {
        throw validationError('You cannot deactivate your own account.', { status: 'Cannot deactivate your own account' });
      }
      if (!isActive && u.role === 'Admin') {
        const others = (await db.getAll('users')).filter(
          (x) => x.id !== u.id && x.role === 'Admin' && x.isActive !== false
        );
        if (!others.length) {
          throw validationError('The last active Admin cannot be deactivated.', { status: 'Last active Admin' });
        }
      }
      const allUsers = await db.getAll('users');
      u.isActive = isActive;
      const changeProblems = mockChangeProblems(allUsers, u);
      if (changeProblems.length) {
        throw validationError('This status change would invalidate the reporting chain; reassign active reports first.', { status: changeProblems[0].reason });
      }
      if (isActive) {
        u.lockUntil = 0;
        u.failedAttempts = 0;
      }
      await db.put('users', u);
      if (!isActive) {
        // Revoke active sessions of the deactivated account; never delete the user or their history.
        const sessions = await db.getAll('sessions');
        for (const s of sessions) {
          if (s.userId === u.id) await db.delete('sessions', s.token);
        }
      }
      await appendAuditInternal({
        action: isActive ? 'user.activated' : 'user.deactivated',
        label: `User ${u.username} ${isActive ? 'activated' : 'deactivated'}`,
        entityType: 'User',
        entityId: u.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { username: u.username, isActive },
      });
      return publicUser(u, 0);
    }).then((res) => {
      emitDataChange('user-status');
      return res;
    });
  },

  async anonymizeUser(id) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Admin'], 'Only an Admin can anonymize an account.');
      const db = await getDb();
      const u = await db.get('users', id);
      if (!u) throw notFoundError('User not found.');
      if (u.id === actor.id) {
        throw validationError('You cannot anonymize your own account.', { status: 'Cannot anonymize own account' });
      }
      if (String(u.email || '').startsWith('anonymized-')) {
        throw validationError('This account has already been anonymized.', { status: 'Already anonymized' });
      }
      if (u.role === 'Admin' && u.isActive !== false) {
        const others = (await db.getAll('users')).filter(
          (x) => x.id !== u.id && x.role === 'Admin' && x.isActive !== false
        );
        if (!others.length) {
          throw validationError('The last active Admin cannot be anonymized.', { status: 'Last active Admin' });
        }
      }
      const previousRole = u.role;
      const allUsers = await db.getAll('users');
      u.name = 'Anonymized user';
      u.email = `anonymized-${u.id}@invalid.local`;
      u.phone = '';
      u.employeeId = '';
      u.jurisdiction = {};
      u.villages = [];
      u.isActive = false;
      // Unusable credential so the erased account can never sign in again.
      const changeProblems = mockChangeProblems(allUsers, u);
      if (changeProblems.length) {
        throw validationError('This account has active reports; reassign them before anonymizing.', { status: changeProblems[0].reason });
      }
      u.passwordHash = 'anonymized-no-login';
      u.lockUntil = 0;
      u.failedAttempts = 0;
      await db.put('users', u);
      const sessions = await db.getAll('sessions');
      for (const s of sessions) {
        if (s.userId === u.id) await db.delete('sessions', s.token);
      }
      await appendAuditInternal({
        action: 'user.anonymized',
        label: 'User anonymized',
        entityType: 'User',
        entityId: u.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { previousRole },
      });
      return publicUser(u, 0);
    }).then((res) => {
      emitDataChange('user-anonymized');
      return res;
    });
  },

  async activateUser(id) {
    return userMock.setUserStatus(id, true);
  },

  async deactivateUser(id) {
    return userMock.setUserStatus(id, false);
  },

  async listVillages() {
    return [...VILLAGES];
  },
};
