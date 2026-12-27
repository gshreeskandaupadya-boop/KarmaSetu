import {
  appendAuditInternal,
  emitDataChange,
  getDb,
  mockDelay,
  nowIso,
  nowMs,
  uid,
  withMutex,
} from './db';
import { requireActor } from './session';
import {
  assertRole,
  buildWorkflowStages,
  canViewTask,
  cleanTimeLimitHours,
  computeClosingConditions,
  enrichTask,
  evidenceRulesForTask,
  getAllMaps,
  openCountForWorker,
  pushHistory,
  reviewChecklistForTask,
  runSlaMonitorInternal,
  sendNotifications,
} from './engine';
import { assertTaskScope, canAccessMockTask } from './engine';
import { canAssignWorker, canAssignUser, sameRef } from '../shared/hierarchy';
import { localizeRecord } from '../shared/i18nCore';
import { ApiError, conflictError, forbiddenError, notFoundError, validationError } from '../errors';
import { STAGE_LABELS, VILLAGES, PRIORITIES } from '../shared/constants';
import { normalizeStageKey } from '../shared/format';
import { evidenceSummaryText, normalizeEvidenceRules } from '../shared/evidenceRules';
import { makeSampleDataUrl } from './placeholders';
import { findIssueRef, findTaskRef } from './engine';

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

async function getCounters(db) {
  const rec = (await db.get('meta', 'counters')) || {};
  const tasks = await db.getAll('tasks');
  const issues = await db.getAll('issues');
  const cas = await db.getAll('correctiveActions');

  let maxTask = Number(rec.task || 1059);
  for (const t of tasks) {
    const m = String(t.code || '').match(/KS-(\d+)/i);
    if (m) maxTask = Math.max(maxTask, Number(m[1]));
  }
  let maxIssue = Number(rec.issue || 206);
  for (const i of issues) {
    const m = String(i.reference || '').match(/^ISS-(\d+)$/i);
    if (m) maxIssue = Math.max(maxIssue, Number(m[1]));
  }
  let maxGrv = Number(rec.grievance || 101);
  for (const i of issues) {
    const m = String(i.reference || '').match(/^GR-(\d+)$/i);
    if (m) maxGrv = Math.max(maxGrv, Number(m[1]));
  }
  let maxCa = Number(rec.ca || 87);
  for (const c of cas) {
    const m = String(c.code || '').match(/CA-(\d+)/i);
    if (m) maxCa = Math.max(maxCa, Number(m[1]));
  }
  return {
    record: rec,
    maxTask,
    maxIssue,
    maxGrv,
    maxCa,
  };
}

async function reserveCode(db, kind) {
  const c = await getCounters(db);
  const next = { ...c.record, key: 'counters' };
  if (kind === 'task') {
    next.task = c.maxTask + 1;
    await db.put('meta', next);
    return `KS-${next.task}`;
  }
  if (kind === 'issue') {
    next.issue = c.maxIssue + 1;
    await db.put('meta', next);
    return `ISS-${next.issue}`;
  }
  if (kind === 'grievance') {
    next.grievance = c.maxGrv + 1;
    await db.put('meta', next);
    return `GR-${next.grievance}`;
  }
  if (kind === 'ca') {
    next.ca = c.maxCa + 1;
    await db.put('meta', next);
    return `CA-${next.ca}`;
  }
  return uid('code');
}

function priorityRank(p) {
  return { Urgent: 0, High: 1, Medium: 2, Low: 3 }[p] ?? 2;
}

function toEndOfDayIso(dateInput, fallbackDays = 5) {
  if (!dateInput) return new Date(nowMs() + fallbackDays * 86400000).toISOString();
  const str = String(dateInput).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d, 18, 0, 0).toISOString();
  }
  const dt = new Date(str);
  if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  return new Date(nowMs() + fallbackDays * 86400000).toISOString();
}

function matchStatusFilter(task, statusInput) {
  if (!statusInput || statusInput === 'all') return true;
  if (Array.isArray(statusInput)) return statusInput.some((s) => matchStatusFilter(task, s));
  const s = String(statusInput).toLowerCase();
  if (s === 'open') return task.stage !== 'closed' && task.stage !== 'draft';
  if (s === 'overdue') return task.isOverdue;
  if (s === 'escalated') return Boolean(task.isEscalated);
  if (s === 'correction') return task.stage === 'correction';
  const key = normalizeStageKey(s);
  return task.stage === key;
}

export async function isSupervisorInScope(task, actor, users) {
  if (!task || !actor || actor.role !== 'Supervisor') return false;
  const db = await getDb();
  const [snapshot, schemes] = await Promise.all([
    users ? Promise.resolve(users) : db.getAll('users'),
    db.getAll('schemes'),
  ]);
  return canAccessMockTask(task, actor, snapshot, schemes);
}

export const taskMock = {
  async listTasks(params = {}) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const [all, users, schemes, evidence] = await Promise.all([
      db.getAll('tasks'),
      db.getAll('users'),
      db.getAll('schemes'),
      db.getAll('evidence'),
    ]);
    const maps = {
      usersById: Object.fromEntries(users.map((u) => [u.id, u])),
      schemesById: Object.fromEntries(schemes.map((s) => [s.id, s])),
    };
    const counts = {};
    for (const ev of evidence) counts[ev.taskId] = (counts[ev.taskId] || 0) + 1;

    let list = all.map((t) => enrichTask(t, maps, counts));

    // Server-side role, reporting-chain, scheme and village scope on every list.
    list = list.filter((t) => {
      if (actor.role === 'Admin') return true;
      if (actor.role === 'Worker' && t.stage === 'draft') return false;
      return canAccessMockTask(t, actor, users, schemes);
    });

    if (params.mine) {
      if (actor.role === 'Worker') list = list.filter((t) => t.workerId === actor.id);
      else if (actor.role === 'Supervisor') list = list.filter((t) => t.supervisorId === actor.id);
    }

    if (params.reviewQueue) {
      list = list.filter((t) => t.stage === 'submitted' || t.stage === 'review');
    }

    const stageFilter = params.stage || params.stageFilter;
    if (stageFilter) {
      list = list.filter((t) => matchStatusFilter(t, stageFilter));
    }
    if (params.status || params.stageGroup) {
      list = list.filter((t) => matchStatusFilter(t, params.status || params.stageGroup));
    }
    if (params.schemeId || params.scheme) {
      const wanted = String(params.schemeId || params.scheme);
      const sc = schemes.find(
        (s) =>
          s.id === wanted ||
          s.code.toLowerCase() === wanted.toLowerCase() ||
          s.name.toLowerCase() === wanted.toLowerCase()
      );
      if (sc) list = list.filter((t) => t.schemeId === sc.id);
      else list = list.filter((t) => t.schemeId === wanted);
    }
    if (params.village) list = list.filter((t) => t.village === params.village);
    if (params.priority) list = list.filter((t) => t.priority === params.priority);
    if (params.workerId) list = list.filter((t) => t.workerId === params.workerId);
    if (params.supervisorId) list = list.filter((t) => t.supervisorId === params.supervisorId);

    const q = String(params.q || params.search || '').trim().toLowerCase();
    if (q) {
      list = list.filter((t) =>
        [t.code, t.title, t.village, t.workerName, t.schemeName, t.stageLabel]
          .map((x) => String(x || '').toLowerCase())
          .some((v) => v.includes(q))
      );
    }

    // Urgency sort for Officer dashboard & review queue by default.
    const sortByUrgency = params.sort !== 'newest' && (params.urgency !== false);
    list.sort((a, b) => {
      if (sortByUrgency) {
        const aEsc = a.isEscalated ? 1 : 0;
        const bEsc = b.isEscalated ? 1 : 0;
        if (aEsc !== bEsc) return bEsc - aEsc;
        const aOver = a.sla.overdue ? 1 : 0;
        const bOver = b.sla.overdue ? 1 : 0;
        if (aOver !== bOver) return bOver - aOver;
        if (a.stage !== 'closed' && b.stage !== 'closed' && a.stageDueAt && b.stageDueAt) {
          const diff = new Date(a.stageDueAt).getTime() - new Date(b.stageDueAt).getTime();
          if (Math.abs(diff) > 1000) return diff;
        }
        const p = priorityRank(a.priority) - priorityRank(b.priority);
        if (p !== 0) return p;
      }
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });

    void openCountForWorker;
    return list.map((task) => localizeRecord(task, actor.language || 'en'));
  },

  async getTask(ref) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const task = await findTaskRef(ref, db);
    const scopeUsers = await db.getAll('users');
    await assertTaskScope(task, actor, scopeUsers);

    const [allEv, allIssues, allCAs, allEsc] = await Promise.all([
      db.getAll('evidence'),
      db.getAll('issues'),
      db.getAll('correctiveActions'),
      db.getAll('escalations'),
    ]);

    const taskEvidence = [];
    for (const e of allEv.filter((x) => x.taskId === task.id).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))) {
      let dataUrl = e.dataUrl || '';
      if (!dataUrl && e.photoId) {
        const ph = await db.get('photos', e.photoId);
        dataUrl = ph?.dataUrl || '';
      }
      taskEvidence.push({ ...e, dataUrl, url: dataUrl, locationText: e.location ? `${Number(e.location.lat || 0).toFixed(4)}, ${Number(e.location.lng || 0).toFixed(4)}` : '' });
    }

    const issues = allIssues.filter((i) => i.taskId === task.id && i.type !== 'grievance');
    const grievances = allIssues.filter((i) => i.taskId === task.id && i.type === 'grievance');
    const correctiveActions = allCAs.filter((c) => c.taskId === task.id);
    const escalations = allEsc.filter((e) => e.taskId === task.id || issues.some((i) => i.id === e.issueId));

    const enriched = enrichTask(task, {
      usersById: Object.fromEntries((await db.getAll('users')).map((u) => [u.id, u])),
      schemesById: Object.fromEntries((await db.getAll('schemes')).map((s) => [s.id, s])),
    });
    enriched.evidenceApprovedFlag = task.evidenceApproved;

    return localizeRecord({
      task: enriched,
      evidence: taskEvidence,
      issues,
      grievances,
      correctiveActions,
      escalations,
      closing: computeClosingConditions(
        task,
        issues,
        dedupeLatestCAs(correctiveActions),
        escalations
      ),
    }, actor.language || 'en');
  },

  async getTaskBundle(ref) {
    return taskMock.getTask(ref);
  },

  async createTask(data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Officer', 'Admin'], 'Only an Officer or Admin can create tasks.');
      const db = await getDb();

      const fieldErrors = {};
      const title = String(data.title || '').trim();
      if (!title) fieldErrors.title = 'Task title is required';

      const village = data.village || 'Rampur';
      if (!VILLAGES.includes(village)) fieldErrors.village = 'Choose one of Rampur, Sitapur or Devpur';

      const users = await db.getAll('users');
      const schemes = await db.getAll('schemes');
      const wfs = await db.getAll('workflows');

      const schemeKey = data.schemeId || data.scheme || 'VB-G RAM G';
      const scheme =
        schemes.find((s) => s.id === schemeKey || s.code === schemeKey) ||
        schemes.find((s) => String(s.name).toLowerCase() === String(schemeKey).toLowerCase()) ||
        schemes.find((s) => s.isPrimary);
      if (!scheme) fieldErrors.schemeId = 'Choose a valid scheme';
      if (scheme && actor.role !== 'Admin') {
        const schemeGrants = (actor.schemeIds || actor.schemes || []).map((item) => String(item?.id || item?._id || item));
        if (!schemeGrants.includes(String(scheme.id))) fieldErrors.schemeId = 'You are not assigned to this scheme';
        if (!VILLAGES.includes(village) || !(actor.villages || []).includes(village)) fieldErrors.village = 'You are not assigned to this village';
      }

      const asDraft =
        data.action === 'draft' ||
        data.saveAsDraft === true ||
        data.mode === 'draft' ||
        data.status === 'draft' ||
        data.stage === 'draft';

      let workerId = data.workerId || null;
      let worker = workerId ? users.find((u) => u.id === workerId) : null;
      if (workerId && (!worker || worker.role !== 'Worker')) {
        fieldErrors.workerId = 'Select a valid worker';
      }
      if (!worker && workerId) workerId = null;
      if (!asDraft && !workerId) fieldErrors.workerId = 'Select a worker to assign this task';
      if (!asDraft && worker && worker.isActive === false) {
        fieldErrors.workerId = 'This worker account is deactivated';
      }
      if (worker && !canAssignWorker(actor, worker, users)) {
        throw forbiddenError('Selected worker is outside your reporting chain (403).');
      }

      if (Object.keys(fieldErrors).length) {
        throw validationError('Please correct the highlighted fields before saving.', fieldErrors);
      }

      // Freeze pinned workflowSnapshot from PUBLISHED live workflow.
      const schemeWfs = wfs.filter((w) => w.schemeId === scheme.id);
      let wf = null;
      if (data.workflowId || data.workflowVersionId) {
        const wantedId = data.workflowId || data.workflowVersionId;
        wf = schemeWfs.find((w) => w.id === wantedId || String(w.version) === String(wantedId));
        if (!wf) {
          throw validationError('Selected workflow was not found for this scheme.', { workflowId: 'Choose a workflow for this scheme' });
        }
        if (wf.status !== 'published') {
          throw validationError('Only published workflow versions can be used for tasks.', {
            workflowId: 'Draft workflows must be published before assigning tasks',
          });
        }
      } else {
        wf = schemeWfs.find((w) => w.status === 'published' && w.isActive);
      }
      if (!wf) {
        throw validationError('This scheme has no published workflow. Publish one first.', { workflowId: 'No published workflow for this scheme' });
      }

      const supervisorId = worker?.reportsTo || data.supervisorId || null;
      const supervisor = supervisorId ? users.find((u) => u.id === supervisorId || u.username === supervisorId) : null;
      if (worker && supervisor && !sameRef(supervisor.id, worker.reportsTo)) throw forbiddenError('The selected Supervisor is outside the worker reporting chain (403).');

      const code = await reserveCode(db, 'task');
      const createdAt = nowIso();
      const dueDate = toEndOfDayIso(data.dueDate, 5);
      const snapshot = deepClone(wf);
      const evidenceRules = normalizeEvidenceRules(wf.evidenceRules || {});
      const assignedStage = (wf.stages || []).find((s) => s.key === 'assigned');
      const assignedSla = Number(assignedStage?.slaHours || 24);

      const lat = Number.isFinite(Number(data.latitude)) ? Number(data.latitude) : 26.8467;
      const lng = Number.isFinite(Number(data.longitude)) ? Number(data.longitude) : 80.9462;
      const kindForScheme = scheme.code === 'JJM' ? 'tap' : scheme.code === 'SBMG' ? 'soakpit' : 'road-before';

      const task = {
        id: data.id && String(data.id).length > 8 && !(await db.get('tasks', data.id)) ? data.id : `task_${code.replace('-', '_').toLowerCase()}_${Date.now().toString(36).slice(-4)}`,
        code,
        publicToken: uid('ptk'),
        title,
        description: String(data.description || '').trim(),
        landmark: String(data.landmark || data.locationLabel || '').trim() || `${village} work site`,
        schemeId: scheme.id,
        schemeCode: scheme.code,
        schemeName: scheme.name,
        simulatedScheme: Boolean(scheme.simulated),
        workflowId: wf.id,
        workflowVersionId: wf.id,
        workflowVersion: wf.version,
        workflowName: wf.name,
        workflowSnapshot: snapshot,
        evidenceRules: evidenceRules,
        checklistItems: Array.isArray(wf.reviewChecklist) ? [...wf.reviewChecklist] : reviewChecklistForTask({ title }, wf),
        stage: asDraft ? 'draft' : 'assigned',
        status: asDraft ? 'draft' : 'assigned',
        stageLabel: asDraft ? 'Draft' : 'Assigned',
        workerId: workerId || null,
        supervisorId: supervisorId || null,
        officerId: supervisor?.reportsTo || actor.id,
        createdById: actor.id,
        createdByName: actor.name,
        village,
        priority: PRIORITIES.includes(data.priority) ? data.priority : 'Medium',
        dueDate,
        stageDueAt: asDraft ? null : new Date(nowMs() + assignedSla * 3600000).toISOString(),
        latitude: lat,
        longitude: lng,
        progress: 0,
        referencePhotoUrl: makeSampleDataUrl(kindForScheme, 3),
        createdAt,
        updatedAt: createdAt,
        assignedAt: asDraft ? null : createdAt,
        startedAt: null,
        stageEnteredAt: createdAt,
        submittedAt: null,
        isEscalated: false,
        escalatedAt: null,
        slaBreaches: 0,
        evidenceApproved: false,
        verificationPassed: false,
        reviewApproved: false,
        hadCorrection: false,
        activeIssueId: null,
        activeCorrectiveActionId: null,
        lastRejection: null,
        lastSubmittedById: null,
        lastSubmittedByName: null,
        lastCorrectionSubmittedById: null,
        lastCorrectionSubmittedByName: null,
        closedAt: null,
        closedById: null,
        closedByName: null,
        closingRemark: null,
        closure: null,
        pinnedEvidenceSummary: evidenceSummaryText(evidenceRules),
      };
      void assignedSla;
      await db.put('tasks', task);

      await appendAuditInternal({
        action: asDraft ? 'task.draft' : 'task.assigned',
        label: asDraft
          ? `Draft ${code} created`
          : `Assigned to ${worker?.name || 'worker'}`,
        entityType: 'Task',
        entityId: task.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {
          taskId: task.id,
          taskCode: code,
          to: task.stage,
          from: null,
          schemeId: scheme.id,
          workflowVersion: wf.version,
          workerId,
          pinnedEvidenceRules: evidenceRules,
        },
      });

      if (!asDraft) {
        await sendNotifications(db, {
          recipientIds: [workerId, supervisorId].filter(Boolean),
          title: `${code} assigned`,
          message: `${title} in ${village} assigned to ${worker?.name || 'worker'}`,
          type: 'info',
          entityType: 'Task',
          entityId: task.id,
          taskId: task.id,
          taskCode: code,
          kind: 'task.assigned',
        });
      }

      return task;
    }).then(async (task) => {
      emitDataChange('task-created');
      const db = await getDb();
      return enrichTask(task, {
        usersById: Object.fromEntries((await db.getAll('users')).map((u) => [u.id, u])),
        schemesById: Object.fromEntries((await db.getAll('schemes')).map((s) => [s.id, s])),
      });
    });
  },

  async assignTask(ref, data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Officer', 'Admin', 'Supervisor'], 'Only authorized roles can assign tasks.');
      const db = await getDb();
      const task = await findTaskRef(ref, db);
      if (!task) throw notFoundError('Task not found.');
      if (!['draft', 'assigned'].includes(task.stage)) {
        throw conflictError(`Task in ${STAGE_LABELS[task.stage]} cannot be assigned here.`, 'INVALID_TRANSITION');
      }
      const workerId = data.workerId || task.workerId;
      const worker = await db.get('users', workerId || '');
      const allUsersForAssignment = await db.getAll('users');
      await assertTaskScope(task, actor, allUsersForAssignment);
      if (worker && !canAssignUser(actor, worker, allUsersForAssignment)) throw forbiddenError('Selected assignee is outside your reporting chain (403).');
      if (!worker || !['Worker', 'Supervisor'].includes(worker.role)) {
        throw validationError('Choose a valid worker or supervisor to assign.', { workerId: 'Assignee is required' });
      }
      if (worker.isActive === false) {
        throw validationError('Selected worker is deactivated.', { workerId: 'Worker account is deactivated' });
      }

      if (actor.role === 'Officer') {
        if (worker.role === 'Supervisor') {
          task.supervisorId = worker.reportsTo || null;
        } else {
          const sup = await db.get('users', worker.reportsTo || '');
          if (sup && sup.reportsTo !== actor.id && sup.reportsTo !== actor.username) {
            throw forbiddenError('Selected worker is outside your reporting chain (403).');
          }
          if (sup) task.supervisorId = sup.id;
        }
      } else if (actor.role === 'Supervisor') {
        if (worker.reportsTo !== actor.id && worker.reportsTo !== actor.username) {
          throw forbiddenError('Selected worker is outside your team (403).');
        }
        task.supervisorId = actor.id;
      }

      const prev = task.stage;
      task.workerId = worker.id;
      task.supervisorId = worker.reportsTo || task.supervisorId;
      if (data.supervisorId && !sameRef(data.supervisorId, task.supervisorId)) throw forbiddenError('Supervisor does not match the worker reporting chain (403).');
      const assignedSupervisor = allUsersForAssignment.find((u) => sameRef(u.id, task.supervisorId));
      task.officerId = assignedSupervisor?.reportsTo || task.officerId;
      if (data.priority && PRIORITIES.includes(data.priority)) task.priority = data.priority;
      if (data.dueDate) task.dueDate = toEndOfDayIso(data.dueDate, 5);
      task.stage = 'assigned';
      task.status = 'assigned';
      task.stageLabel = 'Assigned';
      task.assignedAt = nowIso();
      task.stageEnteredAt = nowIso();
      task.stageDueAt = new Date(nowMs() + 24 * 3600000).toISOString();

      await db.put('tasks', task);
      await appendAuditInternal({
        action: 'task.assigned',
        label: `Assigned to ${worker.name}`,
        entityType: 'Task',
        entityId: task.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { taskId: task.id, taskCode: task.code, from: prev, to: 'assigned', workerId: worker.id },
      });
      await sendNotifications(db, {
        recipientIds: [worker.id, task.supervisorId].filter(Boolean),
        title: `${task.code} assigned`,
        message: `${task.title} in ${task.village} assigned to you`,
        type: 'info',
        entityType: 'Task',
        entityId: task.id,
        taskId: task.id,
        taskCode: task.code,
        kind: 'task.assigned',
      });
      return task;
    }).then((task) => {
      emitDataChange('task-assigned');
      return task;
    });
  },

  async startWork(ref) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Worker', 'Supervisor', 'Officer', 'Admin'], 'You cannot start this task.');
      const db = await getDb();
      const task = await findTaskRef(ref, db);
      if (!task) throw notFoundError('Task not found.');
      await assertTaskScope(task, actor);
      if (['Worker', 'Supervisor'].includes(actor.role) && task.workerId !== actor.id && task.assignedTo !== actor.id) {
        throw forbiddenError('This task is assigned to a different user.');
      }
      if (task.stage !== 'assigned') {
        if (task.stage === 'in_progress') return task;
        throw conflictError(`Work can only be started from Assigned stage (current: ${task.stageLabel || task.stage}).`, 'INVALID_TRANSITION');
      }
      const wf = task.workflowSnapshot || {};
      const st = (wf.stages || []).find((s) => s.key === 'in_progress');
      const slaH = Number(st?.slaHours || 120);

      task.previousStage = 'assigned';
      task.stage = 'in_progress';
      task.status = 'in_progress';
      task.stageLabel = 'In progress';
      task.startedAt = nowIso();
      task.stageEnteredAt = nowIso();
      task.stageDueAt = new Date(nowMs() + slaH * 3600000).toISOString();
      task.progress = Math.max(Number(task.progress || 0), 20);
      await db.put('tasks', task);

      await appendAuditInternal({
        action: 'task.started',
        label: 'Started work',
        entityType: 'Task',
        entityId: task.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { taskId: task.id, taskCode: task.code, from: 'assigned', to: 'in_progress' },
      });

      await sendNotifications(db, {
        recipientIds: [task.supervisorId, task.createdById].filter(Boolean),
        title: `${task.code} started`,
        message: `${actor.name} started work on ${task.title}`,
        type: 'info',
        entityType: 'Task',
        entityId: task.id,
        taskId: task.id,
        taskCode: task.code,
        kind: 'task.started',
      });
      return task;
    }).then((task) => {
      emitDataChange('task-started');
      return task;
    });
  },

  async claimReview(ref) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Supervisor'], 'Only a Supervisor can open a review.');
      const db = await getDb();
      const task = await findTaskRef(ref, db);
      if (!task) throw notFoundError('Task not found.');
      if (!(await isSupervisorInScope(task, actor))) throw forbiddenError('This task is outside your supervisor scope.');
      if (task.stage === 'submitted') {
        task.previousStage = 'submitted';
        task.stage = 'review';
        task.status = 'review';
        task.stageLabel = 'Review';
        task.stageEnteredAt = nowIso();
        task.stageDueAt = task.stageDueAt || new Date(nowMs() + 48 * 3600000).toISOString();
        await db.put('tasks', task);
        await appendAuditInternal({
          action: 'task.review_started',
          label: `Review started by ${actor.name}`,
          entityType: 'Task',
          entityId: task.id,
          actorId: actor.id,
          actorName: actor.name,
          payload: { taskId: task.id, taskCode: task.code, from: 'submitted', to: 'review' },
        });
        await sendNotifications(db, {
          recipientIds: [task.workerId, task.createdById].filter(Boolean),
          title: `${task.code} in review`,
          message: `${actor.name} started reviewing ${task.code}`,
          type: 'info',
          entityType: 'Task',
          entityId: task.id,
          taskId: task.id,
          taskCode: task.code,
          kind: 'review_started',
        });
      }
      return task;
    }).then(async (t) => {
      emitDataChange('review-started');
      return enrichTask(t, await buildMapsSimple());
    });
  },

  async approveReview(ref, payload = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Supervisor'], 'Only a Supervisor can approve submitted evidence.');
      const db = await getDb();
      const task = await findTaskRef(ref, db);
      if (!task) throw notFoundError('Task not found.');
      if (!(await isSupervisorInScope(task, actor))) throw forbiddenError('This task is outside your supervisor scope.');
      if (!['submitted', 'review'].includes(task.stage)) {
        throw conflictError(`Task is at ${STAGE_LABELS[task.stage]} stage, not awaiting review.`, 'INVALID_TRANSITION');
      }
      if (task.lastSubmittedById === actor.id) {
        throw forbiddenError('You cannot approve evidence you submitted yourself.');
      }

      const items = reviewChecklistForTask(task, task.workflowSnapshot);
      const checks = payload.checks ?? payload.checklist ?? [];
      const allTicked = countTicked(items, checks);
      if (!allTicked) {
        throw new ApiError({
          status: 422,
          code: 'CHECKLIST_INCOMPLETE',
          message: 'Tick all review checks before approving.',
          fieldErrors: { checklist: 'All review checks must be ticked' },
        });
      }

      // Move submitted -> review first in audit chain if still submitted, then review -> verification.
      const prevStage = task.stage;
      const fromStage = task.stage;
      task.previousStage = fromStage;
      task.stage = 'verification';
      task.status = 'verification';
      task.stageLabel = 'Verification';
      task.verificationPassed = true;
      task.evidenceApproved = true;
      task.reviewApproved = true;
      task.reviewedById = actor.id;
      task.reviewedByName = actor.name;
      task.reviewedAt = nowIso();
      task.stageEnteredAt = nowIso();
      task.updatedAt = nowIso();
      task.stageDueAt = null;
      task.progress = 100;
      await db.put('tasks', task);

      const allEv = await db.getAll('evidence');
      for (const ev of allEv) {
        if (ev.taskId === task.id && ev.status === 'submitted') {
          ev.status = 'approved';
          ev.approvedAt = nowIso();
          await db.put('evidence', ev);
        }
      }

      if (prevStage === 'submitted') {
        await appendAuditInternal({
          action: 'task.review_started',
          label: `Reviewed by ${actor.name}`,
          entityType: 'Task',
          entityId: task.id,
          actorId: actor.id,
          actorName: actor.name,
          payload: { taskId: task.id, taskCode: task.code, from: 'submitted', to: 'review' },
        });
        await sendNotifications(db, {
          recipientIds: [task.workerId, task.createdById].filter(Boolean),
          title: `${task.code} in review`,
          message: `${actor.name} reviewed ${task.code}`,
          type: 'info',
          entityType: 'Task',
          entityId: task.id,
          taskId: task.id,
          taskCode: task.code,
          kind: 'review_started',
        });
      }

      await appendAuditInternal({
        action: 'task.review_approved',
        label: 'Evidence approved',
        entityType: 'Task',
        entityId: task.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { taskId: task.id, taskCode: task.code, from: prevStage, to: 'verification' },
      });

      await sendNotifications(db, {
        recipientIds: [task.createdById, task.workerId].filter(Boolean),
        title: `${task.code} evidence approved`,
        message: `${task.title} approved — ready for closure`,
        type: 'info',
        entityType: 'Task',
        entityId: task.id,
        taskId: task.id,
        taskCode: task.code,
        kind: 'review_approved',
      });

      return task;
    }).then(async (t) => {
      emitDataChange('review-approved');
      return enrichTask(t, await buildMapsSimple());
    });
  },

  async rejectReview(ref, payload = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Supervisor'], 'Only a Supervisor can reject evidence.');
      const db = await getDb();
      const task = await findTaskRef(ref, db);
      if (!task) throw notFoundError('Task not found.');
      if (!(await isSupervisorInScope(task, actor))) throw forbiddenError('This task is outside your supervisor scope.');
      if (!['submitted', 'review'].includes(task.stage)) {
        throw conflictError(`Evidence can only be rejected from Review (current stage: ${STAGE_LABELS[task.stage]}).`, 'INVALID_TRANSITION');
      }

      const reason = String(payload.reason || '').trim();
      if (reason.length < 3) {
        throw validationError('Enter a reason for rejection.', {
          reason: 'Rejection reason is required',
        });
      }

      const category = String(payload.category || 'Incomplete work');
      const severity = String(payload.severity || 'High');
      const assigneeId = payload.assigneeId || task.workerId;
      const [allUsersForReview, schemesForReview] = await Promise.all([db.getAll('users'), db.getAll('schemes')]);
      const assignee = allUsersForReview.find((user) => sameRef(user.id, assigneeId));
      if (!assignee || !assignee.isActive || (assignee.role !== 'Worker' && assignee.role !== 'Supervisor')) {
        throw validationError('Choose a valid assignee.', { assigneeId: 'Select a valid assignee' });
      }
      if (!canAccessMockTask(task, assignee, allUsersForReview, schemesForReview)) {
        throw forbiddenError('The selected assignee is outside the task reporting chain (403).');
      }

      const corrStage = (task.workflowSnapshot?.stages || []).find((s) => s.key === 'correction');
      const fallbackH = Number(corrStage?.slaHours || 72);
      const hrs = cleanHoursInput(payload.hours ?? payload.timeLimitHours ?? payload.correctionHours, fallbackH);
      const deadlineMs = nowMs() + hrs * 3600000;
      const deadlineIso = new Date(deadlineMs).toISOString();
      const at = nowIso();

      const prevStage = task.stage;
      const allEv = await db.getAll('evidence');
      const taskSubmittedEv = allEv.filter((e) => e.taskId === task.id && e.status === 'submitted');
      const beforeIds = taskSubmittedEv.length
        ? taskSubmittedEv.map((e) => e.id)
        : allEv.filter((e) => e.taskId === task.id).map((e) => e.id);

      for (const eid of beforeIds) {
        const ev = await db.get('evidence', eid);
        if (ev && ev.round !== 'correction') {
          ev.status = 'rejected';
          await db.put('evidence', ev);
        } else if (ev) {
          ev.status = 'rejected';
          await db.put('evidence', ev);
        }
      }

      const issueRefCode = await reserveCode(db, 'issue');
      const caCode = await reserveCode(db, 'ca');

      const issue = {
        id: `iss_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        reference: issueRefCode,
        type: 'issue',
        category,
        severity,
        status: 'open',
        title: category,
        reason,
        description: reason,
        instruction: payload.instruction || reason,
        taskId: task.id,
        taskCode: task.code,
        taskTitle: task.title,
        village: task.village,
        raisedById: actor.id,
        raisedByName: actor.name,
        assigneeId: assignee.id,
        assigneeName: assignee.name,
        workerId: assignee.role === 'Worker' ? assignee.id : task.workerId,
        correctionHours: hrs,
        timeLimitHours: hrs,
        slaDueAt: deadlineIso,
        deadline: deadlineIso,
        escalationTarget: corrStage?.escalationTarget || 'Officer',
        isEscalated: false,
        beforeEvidenceIds: beforeIds,
        createdAt: at,
        updatedAt: at,
        resolvedAt: null,
        comments: [],
        history: [],
      };
      pushHistory(issue, { title: `Issue raised by ${actor.name}`, actorName: actor.name, at });
      pushHistory(issue, {
        title: `Assigned to ${assignee.name}`,
        actorName: actor.name,
        context: `${formatHoursLabel(hrs)} limit`,
        at,
      });
      await db.put('issues', issue);

      const ca = {
        id: `ca_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        code: caCode,
        reference: caCode,
        issueId: issue.id,
        issueReference: issue.reference,
        taskId: task.id,
        taskCode: task.code,
        taskTitle: task.title,
        village: task.village,
        assigneeId: assignee.id,
        assigneeName: assignee.name,
        instruction: payload.instruction || reason,
        status: 'assigned',
        deadlineAt: deadlineIso,
        slaDueAt: deadlineIso,
        timeLimitHours: hrs,
        createdAt: at,
        updatedAt: at,
        beforeEvidenceIds: beforeIds,
        afterEvidenceIds: [],
        submittedBy: null,
        submittedAt: null,
        verifiedAt: null,
        round: 1,
        roundsHistory: [],
      };
      await db.put('correctiveActions', ca);

      task.previousStage = prevStage;
      task.stage = 'correction';
      task.status = 'correction';
      task.stageLabel = 'Correction';
      task.hadCorrection = true;
      task.stageEnteredAt = at;
      task.updatedAt = at;
      task.activeIssueId = issue.id;
      task.activeCorrectiveActionId = ca.id;
      task.stageDueAt = deadlineIso;
      task.verificationPassed = false;
      task.evidenceApproved = false;
      task.lastRejection = {
        reason,
        category,
        byId: actor.id,
        byName: actor.name,
        at,
        issueId: issue.id,
        issueReference: issue.reference,
      };
      await db.put('tasks', task);

      await appendAuditInternal({
        action: 'task.rejected',
        label: `Rejected evidence · ${issue.reference}`,
        entityType: 'Task',
        entityId: task.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {
          taskId: task.id,
          taskCode: task.code,
          from: prevStage,
          to: 'correction',
          issueId: issue.id,
          issueReference: issue.reference,
          caCode,
          reason,
          category,
          severity,
          hours: hrs,
        },
      });
      await appendAuditInternal({
        action: 'issue.created',
        label: `Issue ${issue.reference} raised`,
        entityType: 'Issue',
        entityId: issue.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {
          taskId: task.id,
          taskCode: task.code,
          issueReference: issue.reference,
          caCode,
          assigneeName: assignee.name,
        },
      });

      await sendNotifications(db, {
        recipientIds: [assignee.id, task.workerId, task.createdById].filter(Boolean),
        title: `Rejected ${task.code} (${issue.reference})`,
        message: `${actor.name}: ${reason} — time limit ${formatHoursLabel(hrs)}`,
        type: 'warning',
        entityType: 'Issue',
        entityId: issue.id,
        taskId: task.id,
        taskCode: task.code || '',
        issueReference: issue.reference || '',
        kind: 'issue_raised',
      });

      return { task, issue, correctiveAction: ca };
    }).then(async (res) => {
      emitDataChange('review-rejected');
      const maps = await buildMapsSimple();
      return { ...res, task: enrichTask(res.task, maps) };
    });
  },

  async getVerification(ref) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const task = await findTaskRef(ref, db);
    if (!task) throw notFoundError('Task not found.');
    await assertTaskScope(task, actor);

    const [allCAs, allIssues, allEv] = await Promise.all([
      db.getAll('correctiveActions'),
      db.getAll('issues'),
      db.getAll('evidence'),
    ]);
    const cas = allCAs
      .filter((c) => c.taskId === task.id)
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const ca =
      cas.find((c) => c.status === 'submitted') ||
      (task.activeCorrectiveActionId ? cas.find((c) => c.id === task.activeCorrectiveActionId) : null) ||
      cas[0] ||
      null;

    const issue = ca
      ? allIssues.find((i) => i.id === ca.issueId) || null
      : allIssues.find((i) => i.id === task.activeIssueId) || null;

    const taskEvAll = [];
    for (const e of allEv.filter((x) => x.taskId === task.id)) {
      let dataUrl = e.dataUrl || '';
      if (!dataUrl && e.photoId) {
        const ph = await db.get('photos', e.photoId);
        dataUrl = ph?.dataUrl || '';
      }
      taskEvAll.push({ ...e, dataUrl, url: dataUrl, locationText: e.location ? `${Number(e.location.lat || 0).toFixed(4)}, ${Number(e.location.lng || 0).toFixed(4)}` : '' });
    }

    const beforeIds = ca?.beforeEvidenceIds?.length
      ? ca.beforeEvidenceIds
      : taskEvAll.filter((e) => e.round !== 'correction').map((e) => e.id);
    const afterIds = ca?.afterEvidenceIds?.length
      ? ca.afterEvidenceIds
      : taskEvAll.filter((e) => e.round === 'correction' || e.status === 'submitted').map((e) => e.id);

    const beforeEvidence = taskEvAll.filter((e) => beforeIds.includes(e.id));
    const afterSet = new Set(afterIds);
    const beforeFinal = beforeEvidence.filter((b) => !afterSet.has(b.id));
    const afterFromIds = taskEvAll.filter((e) => afterSet.has(e.id));
    const afterFinal = afterFromIds.length
      ? afterFromIds
      : taskEvAll.filter((e) => (e.round === 'correction' || e.isCorrection) && !beforeIds.includes(e.id));

    const otherOpenIssues = allIssues.filter(
      (i) => i.taskId === task.id && i.type !== 'grievance' && i.id !== issue?.id && i.status !== 'resolved'
    );

    const submitterId = ca?.submittedBy || task.lastCorrectionSubmittedById || task.lastSubmittedById || null;
    const submitterName = ca?.submittedByName || task.lastCorrectionSubmittedByName || task.lastSubmittedByName || '';
    const isSelf = Boolean(submitterId && submitterId === actor.id);
    const rules = evidenceRulesForTask(task);
    const canVerify =
      actor.role === 'Supervisor' &&
      task.stage === 'verification' &&
      (ca ? ca.status === 'submitted' : !task.verificationPassed) &&
      !isSelf;

    let blockedReason = '';
    if (actor.role !== 'Supervisor') blockedReason = 'Only a Supervisor can verify corrections.';
    else if (isSelf) blockedReason = 'You cannot verify a correction you submitted yourself.';
    else if (task.stage !== 'verification') blockedReason = `This task is at ${STAGE_LABELS[task.stage] || task.stage} stage.`;
    else if (ca && ca.status !== 'submitted' && !task.verificationPassed) blockedReason = `Corrective action ${ca.code} has not been submitted by the worker yet.`;
    else if (task.verificationPassed) blockedReason = 'Correction already verified.';

    return {
      task: enrichTask(task, await buildMapsSimple()),
      correctiveAction: ca,
      issue,
      beforeEvidence: beforeFinal,
      afterEvidence: afterFinal,
      submitterId,
      submitterName,
      isSelf,
      canSelfVerify: !isSelf,
      selfVerificationBlocked: isSelf,
      canVerify,
      blockedReason,
      otherOpenIssues,
      evidenceRules: rules,
      checksDefinition: [
        { key: 'defectFixed', label: 'Defect fixed' },
        { key: 'evidencePresent', label: 'Required evidence present' },
        { key: 'noOtherOpenIssue', label: 'No other open issue' },
      ],
    };
  },

  async verifyCorrection(ref, payload = {}) {
    await mockDelay();
    const decision = String(payload.decision || payload.action || (payload.approved === false ? 'reject' : 'approve')).toLowerCase();
    if (decision === 'reject' || decision === 'reject_again') {
      return taskMock.rejectAgain(ref, payload);
    }

    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Supervisor'], 'Only a Supervisor can verify corrections.');
      const db = await getDb();
      const task = await findTaskRef(ref, db);
      if (!task) throw notFoundError('Task not found.');
      if (!(await isSupervisorInScope(task, actor))) throw forbiddenError('This task is outside your supervisor scope.');
      if (task.stage !== 'verification') {
        throw conflictError(`Task must be in Verification stage to verify a correction (currently ${STAGE_LABELS[task.stage]}).`, 'INVALID_TRANSITION');
      }

      const allCAs = (await db.getAll('correctiveActions')).filter((c) => c.taskId === task.id);
      const ca =
        allCAs.find((c) => c.status === 'submitted') ||
        (task.activeCorrectiveActionId ? allCAs.find((c) => c.id === task.activeCorrectiveActionId) : null) ||
        allCAs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] ||
        null;

      const submitterId = ca?.submittedBy || task.lastCorrectionSubmittedById || task.lastSubmittedById || null;
      if (submitterId && submitterId === actor.id) {
        throw new ApiError({
          status: 403,
          code: 'FORBIDDEN_SELF_VERIFICATION',
          message: 'You cannot verify your own correction.',
          fieldErrors: {},
        });
      }

      const otherOpen = (await db.getAll('issues')).filter(
        (i) => i.taskId === task.id && i.type !== 'grievance' && i.id !== ca?.issueId && i.status !== 'resolved'
      );

      const checksInput = payload.checks ?? payload.checklist ?? {};
      const allThreeTicked =
        isTicked(checksInput, ['defectFixed', 'defect_fixed', 'Defect fixed'], 0) &&
        isTicked(checksInput, ['evidencePresent', 'evidence_present', 'Required evidence present'], 1) &&
        isTicked(checksInput, ['noOtherOpenIssue', 'no_open_issue', 'No other open issue'], 2);

      if (!allThreeTicked) {
        throw new ApiError({
          status: 422,
          code: 'CHECKLIST_INCOMPLETE',
          message: 'Tick all verification checks before verifying.',
          fieldErrors: { checks: 'All three verification checks must be ticked' },
        });
      }
      if (otherOpen.length) {
        throw validationError('There is another open issue on this task.', {
          noOtherOpenIssue: `Another issue (${otherOpen.map((i) => i.reference).join(', ')}) is still open on this task`,
        });
      }

      const allEv = await db.getAll('evidence');
      const afterIds = ca?.afterEvidenceIds?.length
        ? ca.afterEvidenceIds
        : allEv.filter((e) => e.taskId === task.id && e.round === 'correction' && e.status === 'submitted').map((e) => e.id);
      const minPhotos = evidenceRulesForTask(task).minPhotos || 0;
      if (minPhotos > 0 && afterIds.length < minPhotos) {
        throw validationError('Required evidence is missing.', {
          evidencePresent: `At least ${minPhotos} new evidence photos are required`,
        });
      }

      const at = nowIso();
      let issue = ca ? await db.get('issues', ca.issueId) : task.activeIssueId ? await db.get('issues', task.activeIssueId) : null;

      if (ca) {
        ca.roundsHistory = Array.isArray(ca.roundsHistory) ? ca.roundsHistory : [];
        ca.status = 'verified';
        ca.afterEvidenceIds = afterIds;
        ca.verifiedById = actor.id;
        ca.verifiedByName = actor.name;
        ca.verifiedAt = at;
        ca.updatedAt = at;
        await db.put('correctiveActions', ca);
      }

      if (issue) {
        issue.status = 'resolved';
        issue.resolvedAt = at;
        issue.resolvedById = actor.id;
        issue.resolvedByName = actor.name;
        pushHistory(issue, { title: 'Issue resolved', actorName: actor.name, context: ca ? ca.code : '', at });
        await db.put('issues', issue);
      }

      for (const id of afterIds) {
        const ev = await db.get('evidence', id);
        if (ev) {
          ev.status = 'approved';
          ev.approvedAt = at;
          await db.put('evidence', ev);
        }
      }

      // Verification of corrective work resolves escalations linked to this task/issue (keeps slaBreaches count).
      const allEsc = await db.getAll('escalations');
      for (const esc of allEsc) {
        if ((esc.taskId === task.id || (issue && esc.issueId === issue.id)) && esc.status !== 'resolved' && !esc.resolvedAt) {
          esc.status = 'resolved';
          esc.resolvedAt = at;
          esc.resolvedReason = 'Corrective action verified';
          await db.put('escalations', esc);
        }
      }

      task.previousStage = 'verification';
      task.verificationPassed = true;
      task.evidenceApproved = true;
      task.verifiedAt = at;
      task.verifiedById = actor.id;
      task.verifiedByName = actor.name;
      task.verifiedNote = payload.note || '';
      task.stageDueAt = null;
      task.isEscalated = false;
      task.progress = 100;
      task.updatedAt = at;
      await db.put('tasks', task);

      await appendAuditInternal({
        action: 'task.correction_verified',
        label: ca ? `Verified ${ca.code}` : 'Verified correction',
        entityType: 'Task',
        entityId: task.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {
          taskId: task.id,
          taskCode: task.code,
          from: 'verification',
          to: 'verification',
          caId: ca?.id || '',
          caCode: ca?.code || '',
          issueId: issue?.id || '',
          issueReference: issue?.reference || '',
        },
      });

      await sendNotifications(db, {
        recipientIds: [task.createdById, task.workerId].filter(Boolean),
        title: `${task.code} verified — ready to close`,
        message: `${ca ? ca.code : 'Correction'} verified by ${actor.name}`,
        type: 'info',
        entityType: 'Task',
        entityId: task.id,
        taskId: task.id,
        taskCode: task.code || '',
        issueReference: issue?.reference || '',
        kind: 'correction_verified',
      });

      return { task, issue, correctiveAction: ca };
    }).then(async (res) => {
      emitDataChange('correction-verified');
      const maps = await buildMapsSimple();
      return { ...res, task: enrichTask(res.task, maps) };
    });
  },

  async approveCorrection(ref, payload = {}) {
    return taskMock.verifyCorrection(ref, { ...payload, decision: 'approve' });
  },

  async rejectAgain(ref, payload = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Supervisor'], 'Only a Supervisor can reject a correction.');
      const db = await getDb();
      const task = await findTaskRef(ref, db);
      if (!task) throw notFoundError('Task not found.');
      if (!(await isSupervisorInScope(task, actor))) throw forbiddenError('This task is outside your supervisor scope.');
      if (task.stage !== 'verification') {
        throw conflictError('Correction can only be rejected again during Verification.', 'INVALID_TRANSITION');
      }

      const allCAs = (await db.getAll('correctiveActions')).filter((c) => c.taskId === task.id);
      const ca = allCAs.find((c) => c.status === 'submitted') || allCAs[allCAs.length - 1] || null;
      const submitterId = ca?.submittedBy || task.lastCorrectionSubmittedById || task.lastSubmittedById;
      if (submitterId && submitterId === actor.id) {
        throw new ApiError({
          status: 403,
          code: 'FORBIDDEN_SELF_VERIFICATION',
          message: 'You cannot verify or reject your own correction.',
        });
      }

      const reason = String(payload.reason || '').trim();
      if (reason.length < 3) {
        throw validationError('Reason is required to reject again.', { reason: 'Reason is required' });
      }

      const at = nowIso();
      const hrs = cleanHoursInput(
        payload.hours ?? payload.timeLimitHours,
        Number(ca?.timeLimitHours || task.correctionHours || 72)
      );
      const deadlineIso = new Date(nowMs() + hrs * 3600000).toISOString();

      let issue = ca?.issueId
        ? await db.get('issues', ca.issueId)
        : task.activeIssueId
          ? await db.get('issues', task.activeIssueId)
          : null;

      if (ca) {
        ca.roundsHistory = [
          ...(Array.isArray(ca.roundsHistory) ? ca.roundsHistory : []),
          {
            round: ca.round || 1,
            afterEvidenceIds: ca.afterEvidenceIds || [],
            submittedAt: ca.submittedAt || at,
            rejectedReason: reason,
            rejectedAt: at,
          },
        ];
        ca.status = 'assigned';
        ca.afterEvidenceIds = [];
        ca.submittedAt = null;
        ca.submittedBy = null;
        ca.round = (Number(ca.round) || 1) + 1;
        ca.timeLimitHours = hrs;
        ca.deadlineAt = deadlineIso;
        ca.slaDueAt = deadlineIso;
        ca.updatedAt = at;
        await db.put('correctiveActions', ca);
      }

      if (issue) {
        issue.status = 'open';
        issue.slaDueAt = deadlineIso;
        issue.correctionHours = hrs;
        issue.isEscalated = false;
        pushHistory(issue, {
          title: 'Rejected again',
          detail: reason,
          actorName: actor.name,
          context: `Back to ${issue.assigneeName || 'worker'}`,
          at,
        });
        await db.put('issues', issue);
      }

      const allEsc = await db.getAll('escalations');
      for (const esc of allEsc) {
        if ((esc.taskId === task.id || (issue && esc.issueId === issue.id)) && esc.status !== 'resolved') {
          esc.status = 'resolved';
          esc.resolvedAt = at;
          esc.resolvedReason = 'New correction deadline assigned';
          await db.put('escalations', esc);
        }
      }

      task.previousStage = 'verification';
      task.stage = 'correction';
      task.status = 'correction';
      task.stageLabel = 'Correction';
      task.verificationPassed = false;
      task.evidenceApproved = false;
      task.hadCorrection = true;
      task.isEscalated = false;
      task.stageDueAt = deadlineIso;
      task.stageEnteredAt = at;
      task.updatedAt = at;
      task.lastRejection = {
        reason,
        byId: actor.id,
        byName: actor.name,
        at,
        issueId: issue?.id || '',
        issueReference: issue?.reference || '',
      };
      await db.put('tasks', task);

      await appendAuditInternal({
        action: 'task.correction_rejected',
        label: 'Rejected again',
        entityType: 'Task',
        entityId: task.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {
          taskId: task.id,
          taskCode: task.code,
          from: 'verification',
          to: 'correction',
          caCode: ca?.code || '',
          issueReference: issue?.reference || '',
          reason,
          hours: hrs,
        },
      });

      await sendNotifications(db, {
        recipientIds: [issue?.assigneeId || task.workerId, task.createdById].filter(Boolean),
        title: `${task.code} rejected again`,
        message: `${actor.name}: ${reason}`,
        type: 'warning',
        entityType: 'Task',
        entityId: task.id,
        taskId: task.id,
        taskCode: task.code || '',
        issueReference: issue?.reference || '',
        kind: 'correction_rejected',
      });

      return { task, issue, correctiveAction: ca };
    }).then(async (res) => {
      emitDataChange('rejected-again');
      const maps = await buildMapsSimple();
      return { ...res, task: enrichTask(res.task, maps) };
    });
  },

  async getCloseChecklist(ref) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const task = await findTaskRef(ref, db);
    const scopeUsers = await db.getAll('users');
    await assertTaskScope(task, actor, scopeUsers);
    const [allIssues, allCAs, allEsc] = await Promise.all([
      db.getAll('issues'),
      db.getAll('correctiveActions'),
      db.getAll('escalations'),
    ]);
    const issues = allIssues.filter((i) => i.taskId === task.id && i.type !== 'grievance');
    const cas = dedupeLatestCAs(allCAs.filter((c) => c.taskId === task.id));
    const escalations = allEsc.filter((e) => e.taskId === task.id || issues.some((i) => i.id === e.issueId));
    return computeClosingConditions(task, issues, cas, escalations);
  },

  async closeTask(ref, payload = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      assertRole(actor, ['Officer'], 'Only an Officer can close a task.');
      const db = await getDb();
      const task = await findTaskRef(ref, db);
      if (!task) throw notFoundError('Task not found.');
      await assertTaskScope(task, actor, await db.getAll('users'));
      if (task.stage === 'closed') return task;

      const [allIssues, allCAs, allEsc, allEv] = await Promise.all([
        db.getAll('issues'),
        db.getAll('correctiveActions'),
        db.getAll('escalations'),
        db.getAll('evidence'),
      ]);
      const issues = allIssues.filter((i) => i.taskId === task.id && i.type !== 'grievance');
      const cas = dedupeLatestCAs(allCAs.filter((c) => c.taskId === task.id));
      const escalations = allEsc.filter((e) => e.taskId === task.id || issues.some((i) => i.id === e.issueId));
      const check = computeClosingConditions(task, issues, cas, escalations);
      if (!check.canClose) {
        const firstUnmet = check.conditions.find((c) => !c.met);
        throw new ApiError({
          status: 422,
          code: 'CLOSE_BLOCKED',
          message: firstUnmet ? `Cannot close task: ${firstUnmet.reason}` : 'Close conditions are not met.',
          fieldErrors: { close: 'All close conditions must be met before closing' },
          details: { conditions: check.conditions, canClose: false },
        });
      }

      const at = nowIso();
      const remark = String(payload.remark || payload.closingRemark || '').trim() || 'Work completed and verified.';
      const taskEv = allEv.filter((e) => e.taskId === task.id);
      const assignedToClosedMs = Math.max(3600000, new Date(at).getTime() - new Date(task.assignedAt || task.createdAt).getTime());
      const totalEscCount = new Set(escalations.map((e) => `${e.issueId || ''}:${e.dueAt}`)).size || task.slaBreaches || 0;
      const breachCount = Math.max(Number(task.slaBreaches || 0), totalEscCount);

      task.previousStage = task.stage;
      task.stage = 'closed';
      task.status = 'closed';
      task.stageLabel = 'Closed';
      task.closedAt = at;
      task.closedById = actor.id;
      task.closedByName = actor.name;
      task.closingRemark = remark;
      task.stageDueAt = null;
      task.updatedAt = at;
      task.progress = 100;
      task.closure = {
        closedAt: at,
        closedByName: actor.name,
        closingRemark: remark,
        assignedToClosedMs,
        evidenceCount: taskEv.length,
        approvedEvidenceCount: taskEv.filter((e) => e.status === 'approved').length,
        rounds: task.hadCorrection ? 2 : 1,
        issuesCount: issues.length,
        resolvedIssuesCount: issues.filter((i) => i.status === 'resolved').length,
        correctiveActionsCount: cas.length,
        verifiedCaCodes: cas.filter((c) => c.status === 'verified').map((c) => c.code),
        slaBreaches: breachCount,
        verifiedCorrection: Boolean(task.hadCorrection || cas.length),
      };

      await db.put('tasks', task);

      await appendAuditInternal({
        action: 'task.closed',
        label: 'Closed task',
        entityType: 'Task',
        entityId: task.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {
          taskId: task.id,
          taskCode: task.code,
          from: 'verification',
          to: 'closed',
          closingRemark: remark,
          verifiedCorrection: Boolean(task.hadCorrection || cas.length),
        },
      });

      await sendNotifications(db, {
        recipientIds: [task.workerId, task.supervisorId].filter(Boolean),
        title: `Closed ${task.code}`,
        message: `${task.title} closed by ${actor.name}`,
        type: 'info',
        entityType: 'Task',
        entityId: task.id,
        taskId: task.id,
        taskCode: task.code || '',
        kind: 'task.closed',
      });

      return task;
    }).then(async (t) => {
      emitDataChange('task-closed');
      return enrichTask(t, await buildMapsSimple());
    });
  },

  async getClosureRecord(ref) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const task = await findTaskRef(ref, db);
    const scopeUsers = await db.getAll('users');
    await assertTaskScope(task, actor, scopeUsers);

    const [allEv, allIssues, allCAs, allAudit] = await Promise.all([
      db.getAll('evidence'),
      db.getAll('issues'),
      db.getAll('correctiveActions'),
      db.getAll('audit'),
    ]);
    const issueIds = new Set(allIssues.filter((i) => i.taskId === task.id).map((i) => i.id));
    const taskAudit = allAudit
      .filter(
        (a) =>
          a.entityId === task.id ||
          a.payload?.taskId === task.id ||
          (a.entityType === 'Issue' && issueIds.has(a.entityId)) ||
          (a.payload?.taskCode && a.payload.taskCode === task.code)
      )
      .sort((a, b) => a.sequence - b.sequence);

    const taskEv = allEv.filter((e) => e.taskId === task.id);
    const issues = allIssues.filter((i) => i.taskId === task.id);
    const correctiveActions = allCAs.filter((c) => c.taskId === task.id);

    const timeline = taskAudit.map((a) => ({
      sequence: a.sequence,
      id: a.id,
      time: a.timestamp,
      timestamp: a.timestamp,
      actor: a.actorName || 'System',
      actorName: a.actorName || 'System',
      actorId: a.actorId || null,
      action: a.label || a.action,
      label: a.label || a.action,
      actionCode: a.action,
      hash: a.hash,
      prevHash: a.prevHash,
      payload: a.payload || {},
    }));

    const closure = task.closure || {
      closedAt: task.closedAt || task.updatedAt,
      closedByName: task.closedByName || task.lastSupervisorName || 'Priya Sharma',
      closingRemark: task.closingRemark || task.reviewNote || 'Work completed and verified.',
      assignedToClosedMs: Math.max(
        3600000,
        new Date(task.closedAt || task.updatedAt).getTime() - new Date(task.assignedAt || task.createdAt).getTime()
      ),
      evidenceCount: taskEv.length,
      rounds: task.hadCorrection ? 2 : 1,
      issuesCount: issues.filter((i) => i.type !== 'grievance').length,
      slaBreaches: Number(task.slaBreaches || 0),
      verifiedCorrection: Boolean(task.hadCorrection || correctiveActions.length),
    };

    return {
      task: enrichTask(task, await buildMapsSimple()),
      closure,
      evidence: taskEv.map((e) => ({
        ...e,
        url: e.dataUrl || '',
      })),
      issues: issues.filter((i) => i.type !== 'grievance'),
      correctiveActions,
      timeline,
      recordHash: taskAudit.length ? taskAudit[taskAudit.length - 1].hash : '',
      readOnly: true,
    };
  },

  async listEscalations(params = {}) {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin', 'Officer', 'Supervisor'], 'You do not have access to escalations.');
    const db = await getDb();
    const [allEsc, tasks, issues, users, schemes] = await Promise.all([
      db.getAll('escalations'),
      db.getAll('tasks'),
      db.getAll('issues'),
      db.getAll('users'),
      db.getAll('schemes'),
    ]);
    const tMap = Object.fromEntries(tasks.map((t) => [t.id, t]));
    const iMap = Object.fromEntries(issues.map((i) => [i.id, i]));
    let out = allEsc.map((e) => {
      const issue = iMap[e.issueId];
      const task = tMap[e.taskId] || (issue?.taskId ? tMap[issue.taskId] : tasks.find((item) => item.code === issue?.taskCode)) || null;
      return {
        ...e,
        statusLabel: e.status === 'resolved' || e.resolvedAt ? 'Resolved' : 'Open',
        taskCode: task?.code || issue?.taskCode || '',
        taskTitle: task?.title || issue?.taskTitle || '',
        issueReference: e.issueId ? issue?.reference || '' : '',
        village: task?.village || issue?.village || '',
        scopedTask: task,
      };
    }).filter((e) => actor.role === 'Admin' || Boolean(e.scopedTask && canAccessMockTask(e.scopedTask, actor, users, schemes)))
      .map(({ scopedTask, ...e }) => e);
    if (params.status === 'open') out = out.filter((e) => e.status !== 'resolved');
    if (params.status === 'resolved') out = out.filter((e) => e.status === 'resolved');
    out.sort((a, b) => String(b.escalatedAt || '').localeCompare(String(a.escalatedAt || '')));
    return out;
  },

  async resolveEscalation(id, reason = 'Resolved manually') {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Officer', 'Supervisor', 'Admin'], 'Your role cannot resolve escalations.');
    const db = await getDb();
    const esc = await db.get('escalations', id);
    if (!esc) throw notFoundError('Escalation not found.');
    const issue = esc.issueId ? await db.get('issues', esc.issueId) : null;
    const task = esc.taskId ? await db.get('tasks', esc.taskId) : (issue?.taskId ? await db.get('tasks', issue.taskId) : null);
    if (actor.role !== 'Admin') {
      const [users, schemes] = await Promise.all([db.getAll('users'), db.getAll('schemes')]);
      if (!task || !canAccessMockTask(task, actor, users, schemes)) throw forbiddenError('This escalation is outside your reporting scope (403).');
    }
    esc.status = 'resolved';
    esc.resolvedAt = nowIso();
    esc.resolvedByName = actor.name;
    esc.resolvedReason = String(reason || 'Resolved manually');
    await db.put('escalations', esc);
    await appendAuditInternal({
      action: 'escalation.resolved',
      label: 'Escalation resolved',
      entityType: 'Task',
      entityId: esc.taskId || esc.id,
      actorId: actor.id,
      actorName: actor.name,
      payload: { taskId: esc.taskId || '', issueId: esc.issueId || '', reason },
    });
    emitDataChange('escalation-resolved');
    return esc;
  },

  async listWorkflowStagesTemplate() {
    await mockDelay();
    await requireActor();
    return buildWorkflowStages({ minPhotos: 2, requireLocation: true, requireRemark: true });
  },
};

function dedupeLatestCAs(list) {
  const byIssue = new Map();
  const sorted = [...list].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  for (const ca of sorted) byIssue.set(ca.issueId || ca.id, ca);
  return [...byIssue.values()];
}

function cleanHoursInput(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(720, Math.max(0.25, n));
}

function formatHoursLabel(h) {
  return `${Number.isInteger(h) ? h : Number(h.toFixed(1))} h`;
}

function countTicked(items, checks) {
  if (!items.length) return true;
  for (let i = 0; i < items.length; i += 1) {
    const label = items[i];
    let ok = false;
    if (Array.isArray(checks)) {
      if (typeof checks[i] === 'boolean') ok = checks[i] === true;
      else ok = checks.some((c) => c === label || c === i || (typeof c === 'object' && c?.label === label && c.checked));
    } else if (checks && typeof checks === 'object') {
      ok = Boolean(
        checks[i] ||
        checks[String(i)] ||
        checks[label] ||
        checks[`item_${i}`]
      );
    }
    if (!ok) return false;
  }
  return true;
}

function isTicked(checks, keys, index) {
  if (Array.isArray(checks)) {
    if (typeof checks[index] === 'boolean') return checks[index];
    return checks.some((v) => keys.includes(v) || v === index);
  }
  if (checks && typeof checks === 'object') {
    return keys.some((k) => Boolean(checks[k])) || Boolean(checks[index] || checks[String(index)]);
  }
  return false;
}

async function buildMapsSimple() {
  const db = await getDb();
  const [users, schemes] = await Promise.all([db.getAll('users'), db.getAll('schemes')]);
  return {
    usersById: Object.fromEntries(users.map((u) => [u.id, u])),
    schemesById: Object.fromEntries(schemes.map((s) => [s.id, s])),
  };
}

void findIssueRef;
void getAllMaps;
void normalizeEvidenceRules;
