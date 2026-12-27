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
import { findIssueRef, findTaskRef, pushHistory, sendNotifications, canAccessMockTask, assertTaskScope } from './engine';
import { ApiError, conflictError, forbiddenError, notFoundError, validationError } from '../errors';
import { GRIEVANCE_CATEGORIES, ISSUE_CATEGORIES, SEVERITIES, VILLAGES } from '../shared/constants';
import { formatDateNoYear, formatDateTime, formatSla } from '../shared/format';
import { canAssignUser, visibleUsers, sameRef } from '../shared/hierarchy';
import { localizeRecord } from '../shared/i18nCore';

async function nextReference(db, kind) {
  const rec = (await db.get('meta', 'counters')) || {};
  const issues = await db.getAll('issues');
  const cas = await db.getAll('correctiveActions');
  const next = { ...rec, key: 'counters' };

  if (kind === 'grievance') {
    let maxG = Number(rec.grievance || 101);
    for (const i of issues) {
      const m = String(i.reference || '').match(/^GR-(\d+)$/i);
      if (m) maxG = Math.max(maxG, Number(m[1]));
    }
    next.grievance = maxG + 1;
    await db.put('meta', next);
    return `GR-${next.grievance}`;
  }

  if (kind === 'ca') {
    let maxCa = Number(rec.ca || 87);
    for (const c of cas) {
      const m = String(c.code || '').match(/CA-(\d+)/i);
      if (m) maxCa = Math.max(maxCa, Number(m[1]));
    }
    next.ca = maxCa + 1;
    await db.put('meta', next);
    return `CA-${next.ca}`;
  }

  let maxI = Number(rec.issue || 206);
  for (const i of issues) {
    const m = String(i.reference || '').match(/^ISS-(\d+)$/i);
    if (m) maxI = Math.max(maxI, Number(m[1]));
  }
  next.issue = maxI + 1;
  await db.put('meta', next);
  return `ISS-${next.issue}`;
}

function decorateIssue(issue, taskById, caByIssue) {
  const ca = caByIssue[issue.id] || null;
  const task = issue.taskId ? taskById[issue.taskId] : null;
  const deadline = issue.slaDueAt || ca?.deadlineAt || null;
  const sla = formatSla(
    deadline ? new Date(deadline).getTime() : null,
    nowMs(),
    issue.status === 'resolved'
  );
  const statusLabels = {
    open: 'Open',
    correction: 'In correction',
    verification: 'Verification',
    resolved: 'Resolved',
  };
  return {
    ...issue,
    kind: issue.type || 'issue',
    statusLabel: statusLabels[issue.status] || issue.status,
    taskCode: issue.taskCode || task?.code || '',
    taskTitle: issue.taskTitle || task?.title || '',
    taskStage: task?.stage || null,
    taskStageLabel: task?.stageLabel || task?.stage || '',
    assigneeName: issue.assigneeName || (issue.type === 'grievance' ? 'Officer' : 'Unassigned'),
    sla: {
      text: issue.status === 'resolved' ? 'Met' : sla.text,
      tone: issue.status === 'resolved' ? 'success' : sla.tone,
      overdue: issue.status !== 'resolved' && sla.overdue,
    },
    slaText: issue.status === 'resolved' ? 'Met' : sla.text,
    correctiveAction: ca ? { ...ca } : null,
    commentCount: Array.isArray(issue.comments) ? issue.comments.length : 0,
  };
}

function canAccessIssueRecord(issue, task, actor, users = []) {
  if (!issue || !actor) return false;
  if (actor.role === 'Admin') return true;
  const personId = actor.id || actor._id;
  const visible = visibleUsers(actor, users);
  const involved = [issue.raisedById, issue.assigneeId, issue.workerId].filter(Boolean);
  if (issue.taskId && !task) return false;
  if (issue.village && !(actor.villages || []).includes(issue.village)
    && ![actor.jurisdiction?.district, actor.jurisdiction?.block, actor.jurisdiction?.gramPanchayat].filter(Boolean).map(String).includes(String(issue.village))) return false;
  if (task) {
    // An issue inherits its task's chain. Being mentioned on an outside-team
    // issue must not make it visible through a creator/assignee metadata match.
    if (!canAccessMockTask(task, actor, users)) return false;
    if (actor.role === 'Worker') return involved.some((id) => sameRef(id, personId)) || sameRef(task.workerId, personId);
    return true;
  }
  if (actor.role === 'Worker') return involved.some((id) => sameRef(id, personId));
  // Without a task, visibility is limited to people in the actor's team;
  // there is no village-wide fallback for Supervisors or Officers.
  return involved.some((id) => visible.some((user) => sameRef(user.id || user._id, id)));
}

function canManageIssue(issue, task, actor, users = []) {
  if (!canAccessIssueRecord(issue, task, actor, users)) return false;
  if (actor.role === 'Officer' || actor.role === 'Admin') return true;
  if (actor.role === 'Supervisor') {
    if (sameRef(issue.raisedById, actor.id) || sameRef(issue.assigneeId, actor.id)) return true;
    return Boolean(task && canAccessMockTask(task, actor, users));
  }
  return false;
}

export const issueMock = {
  async listIssues(params = {}) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const [rows, tasks, cas, users] = await Promise.all([
      db.getAll('issues'),
      db.getAll('tasks'),
      db.getAll('correctiveActions'),
      db.getAll('users'),
    ]);
    const taskById = Object.fromEntries(tasks.map((t) => [t.id, t]));
    const caByIssue = {};
    for (const c of cas.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))) {
      if (!caByIssue[c.issueId]) caByIssue[c.issueId] = c;
    }

    const typeParam = params.type || params.kind;
    let out = [];
    for (const issue of rows) {
      if (typeParam === 'issue' && issue.type !== 'issue') continue;
      if (typeParam === 'grievance' && issue.type !== 'grievance') continue;
      const task = issue.taskId ? taskById[issue.taskId] : null;

      if (!canAccessIssueRecord(issue, task, actor, users)) continue;

      const enriched = decorateIssue(issue, taskById, caByIssue);
      if (params.status && params.status !== 'all') {
        const st = String(params.status).toLowerCase();
        if (st === 'open' && issue.status === 'resolved') continue;
        else if (st !== 'open' && issue.status !== st) continue;
      }
      if (params.severity && issue.severity !== params.severity) continue;
      if (params.village && issue.village !== params.village) continue;
      if (params.assigneeId && issue.assigneeId !== params.assigneeId) continue;
      if (params.taskId && issue.taskId !== params.taskId) continue;
      if (params.mineOnly && issue.assigneeId !== actor.id) continue;
      const q = String(params.q || params.search || '').trim().toLowerCase();
      if (
        q &&
        ![
          issue.reference,
          issue.title,
          issue.reason,
          issue.category,
          issue.village,
          issue.taskCode,
          issue.assigneeName,
          issue.raisedByName,
        ]
          .map((v) => String(v || '').toLowerCase())
          .some((v) => v.includes(q))
      ) {
        continue;
      }
      out.push(enriched);
    }

    out.sort((a, b) => {
      if ((a.status === 'resolved') !== (b.status === 'resolved')) return a.status === 'resolved' ? 1 : -1;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
    return out.map((issue) => localizeRecord(issue, actor.language || 'en'));
  },

  async getIssue(ref) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const issue = await findIssueRef(ref, db);
    if (!issue) throw notFoundError('Issue not found.');
    const task = issue.taskId ? await db.get('tasks', issue.taskId) : null;
    const users = await db.getAll('users');
    if (!canAccessIssueRecord(issue, task, actor, users)) {
      throw forbiddenError('You do not have permission to view this issue.');
    }
    const allCAs = (await db.getAll('correctiveActions')).filter((c) => c.issueId === issue.id);
    const cas = allCAs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const allEv = (await db.getAll('evidence')).filter((e) => task && e.taskId === task.id);

    const beforeIds = cas[0]?.beforeEvidenceIds || issue.beforeEvidenceIds || [];
    const afterIds = cas[0]?.afterEvidenceIds || [];
    const beforeEvidence = [];
    for (const id of beforeIds) {
      const ev = allEv.find((e) => e.id === id);
      if (ev) {
        const ph = ev.photoId ? await db.get('photos', ev.photoId) : null;
        beforeEvidence.push({ ...ev, dataUrl: ev.dataUrl || ph?.dataUrl || '', url: ev.dataUrl || ph?.dataUrl || '' });
      }
    }
    const afterEvidence = [];
    for (const id of afterIds) {
      const ev = allEv.find((e) => e.id === id);
      if (ev) {
        const ph = ev.photoId ? await db.get('photos', ev.photoId) : null;
        afterEvidence.push({ ...ev, dataUrl: ev.dataUrl || ph?.dataUrl || '', url: ev.dataUrl || ph?.dataUrl || '' });
      }
    }

    const taskById = task ? { [task.id]: task } : {};
    const caByIssue = cas[0] ? { [cas[0].issueId]: cas[0] } : {};
    const enriched = decorateIssue(issue, taskById, caByIssue);

    return localizeRecord({
      issue: enriched,
      task: task
        ? {
            id: task.id,
            code: task.code,
            title: task.title,
            stage: task.stage,
            stageLabel: task.stageLabel || task.stage,
            village: task.village,
            workerId: task.workerId,
            supervisorId: task.supervisorId,
          }
        : null,
      correctiveActions: cas,
      correctiveAction: cas[0] || null,
      beforeEvidence,
      afterEvidence,
      comments: Array.isArray(issue.comments) ? [...issue.comments].reverse() : [],
      canManage: canManageIssue(issue, task, actor, users),
    }, actor.language || 'en');
  },

  async createIssue(data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      if (!['Worker', 'Supervisor', 'Officer'].includes(actor.role)) {
        throw forbiddenError('Your role cannot raise an issue from a task.');
      }
      const reason = String(data.reason || data.description || data.text || '').trim();
      if (reason.length < 3) {
        throw validationError('Describe the problem before reporting it.', {
          reason: 'Please describe the problem',
        });
      }
      const db = await getDb();
      let task = null;
      if (data.taskId || data.taskCode || data.taskRef) {
        task = await findTaskRef(data.taskId || data.taskCode || data.taskRef, db);
        if (!task) throw notFoundError('Linked task not found.');
        await assertTaskScope(task, actor);
      }

      const category = ISSUE_CATEGORIES.includes(data.category) ? data.category : data.category ? String(data.category) : 'Other';
      const severity = SEVERITIES.includes(data.severity) ? data.severity : 'Medium';
      const village = task?.village || data.village || VILLAGES[0];

      // Assign to a user who can access the same task and scheme/village scope.
      const users = await db.getAll('users');
      let assigneeId = data.assigneeId || task?.supervisorId || actor.id || 'u_officer';
      let assignee = users.find((u) => u.id === assigneeId);
      if (!assignee || assignee.isActive === false) throw validationError('Choose an active issue assignee.');
      if (task && !canAccessMockTask(task, assignee, users)) throw forbiddenError('The selected issue assignee is outside the task reporting chain (403).');
      if (!task && actor.role !== 'Admin' && !visibleUsers(actor, users).some((user) => sameRef(user.id, assignee.id))) {
        throw forbiddenError('The selected issue assignee is outside your reporting chain (403).');
      }
      if (!task && actor.role !== 'Admin' && !(actor.villages || []).includes(village)) throw forbiddenError('You are not assigned to this village (403).');
      assigneeId = assignee.id;

      const reference = await nextReference(db, 'issue');
      const at = nowIso();
      const slaHours = Number(data.slaHours || 72);
      const dueIso = new Date(nowMs() + slaHours * 3600000).toISOString();

      const issue = {
        id: uid('iss'),
        reference,
        type: 'issue',
        category,
        severity,
        status: 'open',
        title: String(data.title || category),
        reason,
        description: reason,
        taskId: task?.id || null,
        taskCode: task?.code || '',
        taskTitle: task?.title || '',
        village,
        raisedById: actor.id,
        raisedByName: actor.name,
        raisedByRole: actor.role,
        assigneeId,
        assigneeName: assignee.name,
        workerId: assignee.role === 'Worker' ? assignee.id : task?.workerId || null,
        slaDueAt: dueIso,
        deadline: dueIso,
        isEscalated: false,
        reportedProblem: true,
        createdAt: at,
        updatedAt: at,
        resolvedAt: null,
        comments: [],
        history: [],
      };
      pushHistory(issue, { title: 'Problem reported', actorName: actor.name, at });
      pushHistory(issue, { title: `Assigned to ${assignee.name}`, actorName: actor.name, context: '72 h review target', at });
      await db.put('issues', issue);

      await appendAuditInternal({
        action: 'issue.created',
        label: `Issue ${reference} reported`,
        entityType: 'Issue',
        entityId: issue.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { issueId: issue.id, issueReference: reference, taskId: task?.id || '', taskCode: task?.code || '', reason, category },
      });

      await sendNotifications(db, {
        recipientIds: [assigneeId].filter(Boolean),
        title: `${reference} reported on ${task?.code || village}`,
        message: `${actor.name}: ${reason}`,
        type: 'warning',
        entityType: 'Issue',
        entityId: issue.id,
        taskId: task?.id || '',
        taskCode: task?.code || '',
        issueReference: reference,
        kind: 'issue_reported',
      });

      const taskById = task ? { [task.id]: task } : {};
      return { issue: decorateIssue(issue, taskById, {}), task };
    }).then(async (res) => {
      emitDataChange('issue-created');
      return res;
    });
  },

  async raiseGrievance(data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      if (!['Worker', 'Supervisor', 'Officer'].includes(actor.role)) {
        throw forbiddenError('Your role cannot register a grievance.');
      }
      const reason = String(data.reason || data.description || '').trim();
      if (reason.length < 3) {
        throw validationError('Describe the grievance.', { reason: 'Grievance description is required' });
      }
      const db = await getDb();
      let task = null;
      if (data.taskId || data.taskCode) {
        task = await findTaskRef(data.taskId || data.taskCode, db);
        if (!task) throw notFoundError('Linked task not found.');
        await assertTaskScope(task, actor);
      }
      const village = task?.village || data.village || '';
      if (!task && !village) {
        throw validationError('Choose a village or task.', { village: 'Village is required' });
      }
      const category = GRIEVANCE_CATEGORIES.includes(data.category) ? data.category : data.category ? String(data.category) : 'Other';
      const reference = await nextReference(db, 'grievance');
      const users = await db.getAll('users');
      const officer = users.find((u) => u.id === (data.assigneeId || task?.supervisorId || actor.id));
      if (!officer || officer.isActive === false) throw validationError('Choose an active grievance assignee.');
      if (task && !canAccessMockTask(task, officer, users)) throw forbiddenError('The selected grievance assignee is outside the task reporting chain (403).');
      if (!task && actor.role !== 'Admin') {
        if (!(actor.villages || []).includes(village)) throw forbiddenError('You are not assigned to this village (403).');
        if (!visibleUsers(actor, users).some((user) => sameRef(user.id, officer.id))) throw forbiddenError('The selected grievance assignee is outside your reporting chain (403).');
      }
      const at = nowIso();
      const dueIso = new Date(nowMs() + 48 * 3600000).toISOString();

      const g = {
        id: uid('grv'),
        reference,
        type: 'grievance',
        category,
        severity: SEVERITIES.includes(data.severity) ? data.severity : 'Medium',
        status: 'open',
        title: category,
        reason,
        description: reason,
        taskId: task?.id || null,
        taskCode: task?.code || '',
        taskTitle: task?.title || '',
        village: village || 'Rampur',
        raisedById: actor.id,
        raisedByName: actor.name,
        raisedByRole: actor.role,
        assigneeId: officer?.id || 'u_officer',
        assigneeName: officer?.name || 'Priya Sharma',
        slaDueAt: dueIso,
        deadline: dueIso,
        isEscalated: false,
        createdAt: at,
        updatedAt: at,
        resolvedAt: null,
        comments: [],
        history: [],
      };
      pushHistory(g, { title: 'Grievance registered', actorName: actor.name, at });
      pushHistory(g, { title: `Assigned to ${g.assigneeName}`, actorName: actor.name, context: '48 h response target', at });
      await db.put('issues', g);

      await appendAuditInternal({
        action: 'grievance.created',
        label: `Grievance ${reference} registered`,
        entityType: 'Issue',
        entityId: g.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { issueReference: reference, taskId: task?.id || '', taskCode: task?.code || '', category },
      });

      await sendNotifications(db, {
        recipientIds: [g.assigneeId],
        title: `Grievance ${reference}`,
        message: `${g.village}: ${category} — reported by ${actor.name}`,
        type: 'info',
        entityType: 'Issue',
        entityId: g.id,
        taskId: task?.id || '',
        taskCode: task?.code || '',
        issueReference: reference,
        kind: 'grievance_created',
      });

      return { issue: decorateIssue(g, task ? { [task.id]: task } : {}, {}), task };
    }).then((res) => {
      emitDataChange('grievance-created');
      return res;
    });
  },

  async createGrievance(data = {}) {
    return issueMock.raiseGrievance(data);
  },

  async assignCorrectiveAction(issueRef, data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      if (!['Officer', 'Supervisor', 'Admin'].includes(actor.role)) {
        throw forbiddenError('Only Officer, Supervisor or Admin roles can assign corrective actions.');
      }
      const db = await getDb();
      const issue = await findIssueRef(issueRef, db);
      if (!issue) throw notFoundError('Issue not found.');
      const task = issue.taskId ? await db.get('tasks', issue.taskId) : null;
      const users = await db.getAll('users');
      if (!canManageIssue(issue, task, actor, users)) throw forbiddenError('You cannot manage this issue.');
      const assigneeId = data.assigneeId || issue.assigneeId || task?.workerId;
      const assignee = users.find((u) => u.id === assigneeId);
      if (!assignee || !assignee.isActive) {
        throw validationError('Choose an active user to assign.', { assigneeId: 'Select a valid assignee' });
      }
      if (task && !canAccessMockTask(task, assignee, users)) throw forbiddenError('The selected corrective-action assignee is outside the task reporting chain (403).');
      if (!task && actor.role !== 'Admin' && !visibleUsers(actor, users).some((user) => sameRef(user.id, assignee.id))) throw forbiddenError('The selected corrective-action assignee is outside your reporting chain (403).');
      if (task && task.stage === 'correction' && assignee.role === 'Worker' && task.workerId !== assignee.id && !canAssignUser(actor, assignee, users)) {
        throw forbiddenError('The selected worker cannot be assigned to this task (403).');
      }

      const hrs = Number(data.hours || data.timeLimitHours || issue.correctionHours || 72) || 72;
      const deadlineIso = new Date(nowMs() + hrs * 3600000).toISOString();
      const instruction = String(data.instruction || data.note || issue.instruction || issue.reason || '').trim();

      const allCAs = (await db.getAll('correctiveActions')).filter((c) => c.issueId === issue.id);
      const openCa = allCAs.find((c) => c.status !== 'verified');
      const at = nowIso();
      let ca;

      if (openCa) {
        ca = openCa;
        ca.assigneeId = assignee.id;
        ca.assigneeName = assignee.name;
        ca.deadlineAt = deadlineIso;
        ca.slaDueAt = deadlineIso;
        ca.timeLimitHours = hrs;
        ca.instruction = instruction;
        ca.status = 'assigned';
        ca.updatedAt = at;
        await db.put('correctiveActions', ca);
      } else {
        const code = await nextReference(db, 'ca');
        ca = {
          id: uid('ca'),
          code,
          reference: code,
          issueId: issue.id,
          issueReference: issue.reference,
          taskId: task?.id || issue.taskId || '',
          taskCode: issue.taskCode || task?.code || '',
          taskTitle: issue.taskTitle || task?.title || '',
          village: issue.village || task?.village || '',
          assigneeId: assignee.id,
          assigneeName: assignee.name,
          instruction,
          status: 'assigned',
          deadlineAt: deadlineIso,
          slaDueAt: deadlineIso,
          timeLimitHours: hrs,
          createdAt: at,
          updatedAt: at,
          beforeEvidenceIds: issue.beforeEvidenceIds || [],
          afterEvidenceIds: [],
          submittedBy: null,
          submittedAt: null,
          verifiedAt: null,
          round: 1,
          roundsHistory: [],
        };
        await db.put('correctiveActions', ca);
      }

      issue.status = 'open';
      issue.assigneeId = assignee.id;
      issue.assigneeName = assignee.name;
      issue.slaDueAt = deadlineIso;
      issue.correctionHours = hrs;
      issue.instruction = instruction;
      pushHistory(issue, {
        title: `Corrective action ${ca.code} assigned to ${assignee.name}`,
        actorName: actor.name,
        context: `${formatHours(hrs)} limit`,
        at,
      });
      await db.put('issues', issue);

      if (task && task.stage !== 'closed') {
        task.activeIssueId = issue.id;
        task.activeCorrectiveActionId = ca.id;
        if (task.stage === 'correction' && assignee.role === 'Worker') {
          task.workerId = assignee.id;
        }
        task.stageDueAt = deadlineIso;
        await db.put('tasks', task);
      }

      await appendAuditInternal({
        action: 'ca.assigned',
        label: `Assigned ${ca.code} to ${assignee.name}`,
        entityType: 'Issue',
        entityId: issue.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { taskId: task?.id || '', taskCode: task?.code || '', issueReference: issue.reference, caCode: ca.code, hours: hrs },
      });

      await sendNotifications(db, {
        recipientIds: [assignee.id].filter(Boolean),
        title: `${ca.code} assigned`,
        message: `${issue.reference}: ${instruction}`,
        type: 'info',
        entityType: 'Issue',
        entityId: issue.id,
        taskId: task?.id || '',
        taskCode: task?.code || issue.taskCode || '',
        issueReference: issue.reference || '',
        kind: 'ca_assigned',
      });

      return { correctiveAction: ca, issue: decorateIssue(issue, task ? { [task.id]: task } : {}, { [issue.id]: ca }), task };
    }).then((res) => {
      emitDataChange('ca-assigned');
      return res;
    });
  },

  async listCorrectiveActions(params = {}) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const [cas, issues, tasks, users] = await Promise.all([
      db.getAll('correctiveActions'),
      db.getAll('issues'),
      db.getAll('tasks'),
      db.getAll('users'),
    ]);
    const issueMap = Object.fromEntries(issues.map((i) => [i.id, i]));
    const taskMap = Object.fromEntries(tasks.map((t) => [t.id, t]));

    let list = cas.filter((ca) => {
      const iss = issueMap[ca.issueId] || {};
      const taskId = ca.taskId || iss.taskId || '';
      const task = taskMap[taskId] || null;
      const scopedIssue = {
        ...iss,
        taskId,
        assigneeId: ca.assigneeId || iss.assigneeId,
        workerId: ca.workerId || iss.workerId,
      };
      return canAccessIssueRecord(scopedIssue, task, actor, users);
    }).map((ca) => {
      const iss = issueMap[ca.issueId] || {};
      const t = taskMap[ca.taskId] || {};
      const sla = formatSla(ca.deadlineAt ? new Date(ca.deadlineAt).getTime() : null, nowMs(), ca.status === 'verified');
      const labelMap = { assigned: 'Pending', submitted: 'Verification', verified: 'Verified' };
      return {
        ...ca,
        statusLabel: labelMap[ca.status] || ca.status,
        issueStatus: iss.status || null,
        taskTitle: ca.taskTitle || t.title || '',
        village: ca.village || t.village || '',
        sla: {
          text: ca.status === 'verified' ? 'Met' : sla.text,
          tone: ca.status === 'verified' ? 'success' : sla.tone,
          overdue: ca.status !== 'verified' && sla.overdue,
        },
      };
    });

    if (params.status && params.status !== 'all') list = list.filter((c) => c.status === params.status);
    if (params.taskId) list = list.filter((c) => c.taskId === params.taskId);
    if (params.issueId) list = list.filter((c) => c.issueId === params.issueId);
    list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return list;
  },

  async getCorrectiveAction(ref) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const all = await db.getAll('correctiveActions');
    const ca = all.find((c) => c.id === ref || String(c.code).toLowerCase() === String(ref).toLowerCase());
    if (!ca) throw notFoundError('Corrective action not found.');
    const [issue, task, users] = await Promise.all([
      db.get('issues', ca.issueId),
      ca.taskId ? db.get('tasks', ca.taskId) : Promise.resolve(null),
      db.getAll('users'),
    ]);
    const scopedIssue = issue || { taskId: ca.taskId, assigneeId: ca.assigneeId, workerId: ca.workerId, village: ca.village };
    if (!canAccessIssueRecord(scopedIssue, task, actor, users)) throw forbiddenError('You do not have access to this corrective action.');
    return { correctiveAction: ca, issue, task };
  },

  async reassignIssue(issueRef, data = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      if (!['Officer', 'Supervisor', 'Admin'].includes(actor.role)) {
        throw forbiddenError('Only Officer, Supervisor or Admin roles can reassign issues.');
      }
      const db = await getDb();
      const issue = await findIssueRef(issueRef, db);
      if (!issue) throw notFoundError('Issue not found.');

      const assigneeId = data.assigneeId || data.toUserId || data.userId;
      if (!assigneeId) {
        throw validationError('Choose a user to reassign to.', { assigneeId: 'Select a person to reassign to' });
      }
      const [users, task] = await Promise.all([db.getAll('users'), issue.taskId ? db.get('tasks', issue.taskId) : Promise.resolve(null)]);
      const assignee = users.find((u) => u.id === assigneeId);
      if (!assignee || assignee.isActive === false) {
        throw validationError('Selected user is unavailable.', { assigneeId: 'Choose an active user' });
      }
      if (!canManageIssue(issue, task, actor, users)) throw forbiddenError('You cannot reassign this issue (403).');
      if (task && !canAccessMockTask(task, assignee, users)) throw forbiddenError('The selected reassignment recipient is outside the task reporting chain (403).');
      if (!task && actor.role !== 'Admin' && !visibleUsers(actor, users).some((user) => sameRef(user.id, assignee.id))) throw forbiddenError('The selected reassignment recipient is outside your reporting chain (403).');
      if (task && assignee.role === 'Worker' && task.workerId !== assignee.id && !canAssignUser(actor, assignee, users)) {
        throw forbiddenError('The selected worker cannot be assigned to this task (403).');
      }

      // Compute new deadline (explicit ISO or hours from now).
      let deadlineMs;
      const rawDeadline = data.deadlineAt || data.dueAt || data.newDeadline;
      if (rawDeadline) {
        deadlineMs = typeof rawDeadline === 'number' ? rawDeadline : new Date(rawDeadline).getTime();
        if (Number.isNaN(deadlineMs)) deadlineMs = nowMs() + 72 * 3600000;
      } else {
        const hrs = Number(data.hours || data.timeLimitHours || 72) || 72;
        deadlineMs = nowMs() + hrs * 3600000;
      }
      const deadlineIso = new Date(deadlineMs).toISOString();
      const at = nowIso();

      issue.assigneeId = assignee.id;
      issue.assigneeName = assignee.name;
      issue.slaDueAt = deadlineIso;
      issue.deadline = deadlineIso;
      if (assignee.role === 'Worker') issue.workerId = assignee.id;
      if (issue.status === 'resolved') issue.status = 'open';
      issue.isEscalated = false;

      const hrs = Math.round((deadlineMs - nowMs()) / 3600000);
      pushHistory(issue, {
        title: `Reassigned to ${assignee.name}`,
        detail: data.note || data.reason || '',
        actorName: actor.name,
        context: `New deadline ${formatDateTime(deadlineIso)}`,
        at,
      });
      await db.put('issues', issue);

      const cas = (await db.getAll('correctiveActions')).filter((c) => c.issueId === issue.id && c.status !== 'verified');
      for (const ca of cas) {
        ca.assigneeId = assignee.id;
        ca.assigneeName = assignee.name;
        ca.deadlineAt = deadlineIso;
        ca.slaDueAt = deadlineIso;
        ca.timeLimitHours = hrs > 0 ? hrs : issue.timeLimitHours || 72;
        ca.status = 'assigned';
        ca.updatedAt = at;
        await db.put('correctiveActions', ca);
      }

      if (task && task.stage !== 'closed') {
        task.activeIssueId = issue.id;
        if (issue.type === 'issue') {
          if (assignee.role === 'Worker') task.workerId = assignee.id;
          if (task.stage === 'review' || task.stage === 'submitted' || task.stage === 'correction') {
            task.previousStage = task.stage;
            task.stage = 'correction';
            task.status = 'correction';
            task.stageLabel = 'Correction';
            task.hadCorrection = true;
            task.verificationPassed = false;
            task.evidenceApproved = false;
          }
          task.stageDueAt = deadlineIso;
        }
        task.isEscalated = false;
        task.stageEnteredAt = at;
        await db.put('tasks', task);
      }

      await appendAuditInternal({
        action: 'issue.reassigned',
        label: `Reassigned ${issue.reference} to ${assignee.name}`,
        entityType: 'Issue',
        entityId: issue.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: {
          issueReference: issue.reference,
          taskId: task?.id || issue.taskId || '',
          taskCode: issue.taskCode || task?.code || '',
          to: assignee.name,
          newDeadline: deadlineIso,
        },
      });

      await sendNotifications(db, {
        recipientIds: [assignee.id].filter(Boolean),
        title: `${issue.reference} assigned to you`,
        message: `New deadline ${formatDateNoYear(deadlineIso)} · ${issue.reason || issue.title}`,
        type: 'info',
        entityType: 'Issue',
        entityId: issue.id,
        taskId: issue.taskId || '',
        taskCode: issue.taskCode || task?.code || '',
        issueReference: issue.reference || '',
        kind: 'issue_reassigned',
      });

      return { issue: decorateIssue(issue, task ? { [task.id]: task } : {}, {}), task, deadlineAt: deadlineIso };
    }).then((res) => {
      emitDataChange('issue-reassigned');
      return res;
    });
  },

  async addComment(issueRef, textOrObj) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      const db = await getDb();
      const issue = await findIssueRef(issueRef, db);
      if (!issue) throw notFoundError('Issue not found.');
      const task = issue.taskId ? await db.get('tasks', issue.taskId) : null;
      const users = await db.getAll('users');
      if (!canAccessIssueRecord(issue, task, actor, users)) {
        throw forbiddenError('You cannot comment on this issue.');
      }
      const text = String(typeof textOrObj === 'string' ? textOrObj : textOrObj?.text || textOrObj?.body || textOrObj?.comment || '').trim();
      if (!text) {
        throw validationError('Comment cannot be empty.', { comment: 'Write a comment first' });
      }
      const at = nowIso();
      const comment = {
        id: uid('cm'),
        text,
        authorId: actor.id,
        authorName: actor.name,
        role: actor.role,
        at,
      };
      issue.comments = [...(Array.isArray(issue.comments) ? issue.comments : []), comment];
      pushHistory(issue, { title: 'Comment added', detail: text, actorName: actor.name, at });
      await db.put('issues', issue);

      await appendAuditInternal({
        action: 'issue.commented',
        label: `Comment on ${issue.reference}`,
        entityType: 'Issue',
        entityId: issue.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { issueReference: issue.reference, taskId: issue.taskId || '', taskCode: issue.taskCode || '' },
      });

      const notifyIds = [issue.raisedById, issue.assigneeId].filter((x) => x && x !== actor.id);
      if (notifyIds.length) {
        await sendNotifications(db, {
          recipientIds: notifyIds,
          title: `Comment on ${issue.reference}`,
          message: `${actor.name}: ${text}`,
          type: 'info',
          entityType: 'Issue',
          entityId: issue.id,
          taskId: issue.taskId || '',
          taskCode: issue.taskCode || '',
          issueReference: issue.reference || '',
          kind: 'issue_comment',
        });
      }

      return { comment, issue };
    }).then((res) => {
      emitDataChange('issue-comment');
      return res;
    });
  },

  async resolveIssue(issueRef, payload = {}) {
    await mockDelay();
    return withMutex(async () => {
      const actor = await requireActor();
      if (!['Officer', 'Supervisor', 'Admin'].includes(actor.role)) {
        throw forbiddenError('Only Officer, Supervisor or Admin can mark an issue resolved.');
      }
      const db = await getDb();
      const issue = await findIssueRef(issueRef, db);
      if (!issue) throw notFoundError('Issue not found.');
      const [task, users] = await Promise.all([
        issue.taskId ? db.get('tasks', issue.taskId) : Promise.resolve(null),
        db.getAll('users'),
      ]);
      if (!canManageIssue(issue, task, actor, users)) throw forbiddenError('You cannot resolve this issue (403).');

      if (issue.type !== 'grievance') {
        const cas = (await db.getAll('correctiveActions')).filter((c) => c.issueId === issue.id);
        const unverified = cas.filter((c) => c.status !== 'verified');
        if (unverified.length) {
          throw new ApiError({
            status: 422,
            code: 'CA_NOT_VERIFIED',
            message: `Verify corrective action ${unverified.map((c) => c.code).join(', ')} before resolving this issue.`,
            fieldErrors: { status: 'Linked corrective action must be verified first' },
          });
        }
      }

      const at = nowIso();
      issue.status = 'resolved';
      issue.resolvedAt = at;
      issue.resolvedById = actor.id;
      issue.resolvedByName = actor.name;
      pushHistory(issue, {
        title: 'Resolved',
        actorName: actor.name,
        detail: String(payload.note || ''),
        at,
      });
      await db.put('issues', issue);

      await appendAuditInternal({
        action: issue.type === 'grievance' ? 'grievance.resolved' : 'issue.resolved',
        label: `${issue.reference} resolved`,
        entityType: 'Issue',
        entityId: issue.id,
        actorId: actor.id,
        actorName: actor.name,
        payload: { issueReference: issue.reference, taskId: issue.taskId || '', taskCode: issue.taskCode || '' },
      });

      await sendNotifications(db, {
        recipientIds: [issue.raisedById, issue.assigneeId].filter(Boolean),
        title: `${issue.reference} resolved`,
        message: `${issue.title || issue.category} marked resolved by ${actor.name}`,
        type: 'info',
        entityType: 'Issue',
        entityId: issue.id,
        taskId: issue.taskId || '',
        taskCode: issue.taskCode || '',
        issueReference: issue.reference || '',
        kind: 'issue_resolved',
      });

      return { issue };
    }).then((res) => {
      emitDataChange('issue-resolved');
      return res;
    });
  },
};

function tWorker(task, actor) {
  return Boolean(task && task.workerId === actor.id);
}

function formatHours(h) {
  return `${Number.isInteger(h) ? h : Number(h.toFixed(1))} h`;
}

void conflictError;
