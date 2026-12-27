import { getDb, mockDelay, nowIso, uid, withMutex, appendAuditInternal, emitDataChange } from './db';
import { requireActor } from './session';
import { assertRole } from './engine';
import { userMock } from './authUsersMock';
import { conflictError, forbiddenError, notFoundError, validationError } from '../errors';
import { workerUsername } from '../shared/constants';

/*
 * Small add-worker workflow (demo / mock mode):
 *   1. Supervisor requests "worker number x" for their team.
 *   2. The Officer above that Supervisor accepts or rejects.
 *   3. Admin creates the worker account (worker<x>.demo) with a generated
 *      temporary password and hands the credentials to the Officer.
 * Credentials are only returned to the Admin and to the Officer who accepted.
 */

const OPEN_STATUSES = ['requested', 'accepted'];

function viewFor(actor, request) {
  const { credentials, ...rest } = request;
  const canSeeCredentials =
    credentials && (actor.role === 'Admin' || (actor.role === 'Officer' && request.officerId === actor.id));
  return canSeeCredentials ? { ...rest, credentials } : rest;
}

async function loadRequest(db, id) {
  const request = await db.get('workerRequests', id);
  if (!request) throw notFoundError('Worker request not found.');
  return request;
}

export const workerRequestMock = {
  async list() {
    await mockDelay(120, 240);
    const actor = await requireActor();
    assertRole(actor, ['Admin', 'Officer', 'Supervisor'], 'Only Admin, Officer and Supervisor roles can view worker requests.');
    const db = await getDb();
    const all = await db.getAll('workerRequests');
    const visible = all.filter((r) => {
      if (actor.role === 'Admin') return true;
      if (actor.role === 'Officer') return r.officerId === actor.id;
      return r.requestedById === actor.id;
    });
    return visible
      .sort((a, b) => String(b.requestedAt).localeCompare(String(a.requestedAt)))
      .map((r) => viewFor(actor, r));
  },

  async requestAddition({ workerNumber, name } = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Supervisor'], 'Only a Supervisor can request a new worker.');
      const db = await getDb();
      const number = Number(workerNumber);
      const fieldErrors = {};
      if (!Number.isInteger(number) || number < 1 || number > 999) fieldErrors.workerNumber = 'Enter a worker number from 1 to 999';
      const trimmedName = String(name || '').trim();
      if (trimmedName.length < 2) fieldErrors.name = 'Worker name is required';
      if (Object.keys(fieldErrors).length) throw validationError('Please correct the highlighted fields.', fieldErrors);

      const username = workerUsername(number);
      const users = await db.getAll('users');
      if (users.some((u) => u.usernameLower === username.toLowerCase())) {
        throw conflictError(`${username} already has an account.`, 'DUPLICATE_USERNAME', { fieldErrors: { workerNumber: 'This worker number is already in use' } });
      }
      const requests = await db.getAll('workerRequests');
      if (requests.some((r) => r.username === username && OPEN_STATUSES.includes(r.status))) {
        throw conflictError(`A request for ${username} is already open.`, 'REQUEST_OPEN');
      }
      const supervisor = users.find((u) => u.id === actor.id);
      const officer = supervisor?.reportsTo ? users.find((u) => u.id === supervisor.reportsTo) : null;
      if (!officer || officer.role !== 'Officer') {
        throw validationError('Your account has no Officer above it, so the request cannot be routed.', {});
      }

      const record = {
        id: uid('wrq'),
        workerNumber: number,
        username,
        name: trimmedName,
        villages: Array.isArray(supervisor.villages) ? [...supervisor.villages] : [],
        status: 'requested',
        requestedById: actor.id,
        requestedByName: actor.name,
        requestedAt: nowIso(),
        officerId: officer.id,
        officerName: officer.name,
        decidedAt: null,
        decidedByName: null,
        decisionNote: '',
        workerUserId: null,
        credentials: null,
      };
      await db.put('workerRequests', record);
      await appendAuditInternal({
        action: 'workerRequest.created',
        label: `Requested ${username} from ${actor.name}`,
        entityType: 'WorkerRequest',
        entityId: record.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { username, officerId: officer.id },
      });
      emitDataChange('worker-request');
      return viewFor(actor, record);
    });
  },

  async decide(id, { decision, note = '' } = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Officer'], 'Only the Officer can accept or reject a worker request.');
      const db = await getDb();
      const record = await loadRequest(db, id);
      if (record.officerId !== actor.id) throw forbiddenError('This request is not assigned to you (403).');
      if (record.status !== 'requested') throw conflictError('This request has already been decided.', 'REQUEST_DECIDED');
      if (decision !== 'accept' && decision !== 'reject') throw validationError('Choose accept or reject.', {});
      const next = {
        ...record,
        status: decision === 'accept' ? 'accepted' : 'rejected',
        decidedAt: nowIso(),
        decidedByName: actor.name,
        decisionNote: String(note || '').trim(),
      };
      await db.put('workerRequests', next);
      await appendAuditInternal({
        action: decision === 'accept' ? 'workerRequest.accepted' : 'workerRequest.rejected',
        label: `${decision === 'accept' ? 'Accepted' : 'Rejected'} request for ${record.username}`,
        entityType: 'WorkerRequest',
        entityId: record.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { username: record.username },
      });
      emitDataChange('worker-request');
      return viewFor(actor, next);
    });
  },

  async provision(id) {
    await mockDelay();
    // Account creation takes its own mutex, so it runs outside this one.
    const actor = await requireActor();
    assertRole(actor, ['Admin'], 'Only an Admin can create worker accounts.');
    const db = await getDb();
    const record = await loadRequest(db, id);
    if (record.status !== 'accepted') throw conflictError('Only an accepted request can be provisioned.', 'REQUEST_NOT_ACCEPTED');

    const created = await userMock.createUser({
      name: record.name,
      username: record.username,
      role: 'Worker',
      reportsTo: record.requestedById,
      villages: record.villages,
    });
    const credentials = { username: record.username, temporaryPassword: created.temporaryPassword };
    return withMutex(async () => {
      const latest = await loadRequest(db, id);
      const next = {
        ...latest,
        status: 'issued',
        workerUserId: created.user?.id || null,
        issuedAt: nowIso(),
        issuedByName: actor.name,
        credentials,
      };
      await db.put('workerRequests', next);
      await appendAuditInternal({
        action: 'workerRequest.issued',
        label: `Created ${record.username} and handed credentials to ${record.officerName}`,
        entityType: 'WorkerRequest',
        entityId: record.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { username: record.username, officerId: record.officerId },
      });
      emitDataChange('worker-request');
      return viewFor(actor, next);
    });
  },
};

export default workerRequestMock;
