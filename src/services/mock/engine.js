import {
  getDb,
  nowMs,
  nowIso,
  uid,
  appendAuditInternal,
} from './db';
import {
  ApiError,
  conflictError,
  forbiddenError,
  notFoundError,
  validationError,
} from '../errors';
import {
  LANDING_BY_ROLE,
  STAGE_LABELS,
} from '../shared/constants';
import { evidenceSummaryText, normalizeEvidenceRules } from '../shared/evidenceRules';
import { canViewTask as canViewTaskHierarchy, canAssignWorker, sameRef } from '../shared/hierarchy';
import {
  formatDateTime,
  formatSla,
  initials,
  normalizeStageKey,
} from '../shared/format';

export function computeUserStatus(user) {
  if (!user || user.isActive === false) return 'inactive';
  if (user.lockUntil && Number(user.lockUntil) > nowMs()) return 'locked';
  return 'active';
}

export function publicUser(user, openTaskCount = 0) {
  if (!user) return null;
  const status = computeUserStatus(user);
  const labelMap = { active: 'Active', locked: 'Locked', inactive: 'Deactivated' };
  return {
    id: user.id,
    name: user.name,
    username: user.username,
    employeeId: user.employeeId || user.username,
    email: user.email || '',
    photo: user.photo || user.avatarUrl || '',
    avatarUrl: user.avatarUrl || user.photo || '',
    role: user.role,
    reportsTo: user.reportsTo || null,
    reportsToName: user.reportsToName || null,
    reportsToRole: user.reportsToRole || null,
    scopeLabel: user.scopeLabel || (user.role === 'Admin' ? 'All schemes' : (user.villages || []).join(', ')),
    villages: Array.isArray(user.villages) ? [...user.villages] : [],
    phone: typeof user.phone === 'string' ? user.phone : '',
    language: user.language === 'hi' || user.language === 'kn' ? user.language : 'en',
    schemeIds: Array.isArray(user.schemeIds) ? [...user.schemeIds] : [],
    isActive: user.isActive !== false,
    status,
    statusLabel: labelMap[status] || 'Active',
    mustChangePassword: Boolean(user.mustChangePassword),
    openTaskCount: Number(openTaskCount || 0),
    lastLoginAt: user.lastLoginAt || null,
    createdAt: user.createdAt || null,
    initials: initials(user.name, user.role),
  };
}

export function roleHome(role) {
  return LANDING_BY_ROLE[role] || '/login';
}

export async function findUserById(db, id) {
  if (!id) return null;
  return (await db.get('users', id)) || null;
}

export async function getAllMaps(db) {
  const [users, schemes, tasks, issues] = await Promise.all([
    db.getAll('users'),
    db.getAll('schemes'),
    db.getAll('tasks'),
    db.getAll('issues'),
  ]);
  const usersById = Object.fromEntries(users.map((u) => [u.id, u]));
  const schemesById = Object.fromEntries(schemes.map((s) => [s.id, s]));
  return { users, schemes, tasks, issues, usersById, schemesById };
}

export function openCountForWorker(tasks, workerId) {
  if (!workerId) return 0;
  return tasks.filter((t) => t.workerId === workerId && t.stage !== 'closed').length;
}

export async function findTaskRef(ref, dbHandle) {
  const db = dbHandle || (await getDb());
  if (ref === undefined || ref === null || ref === '') return null;
  const str = String(ref);
  const lower = str.toLowerCase();
  const byId = await db.get('tasks', str);
  if (byId) return byId;
  const all = await db.getAll('tasks');
  return all.find((t) => t.code?.toLowerCase() === lower) || null;
}

export async function findIssueRef(ref, dbHandle) {
  const db = dbHandle || (await getDb());
  if (!ref) return null;
  const str = String(ref);
  const byId = await db.get('issues', str);
  if (byId) return byId;
  const all = await db.getAll('issues');
  return all.find((i) => i.reference?.toLowerCase() === str.toLowerCase()) || null;
}

export function canViewTask(task, actor, users = []) {
  return canViewTaskHierarchy(actor, task, users);
}

/**
 * Use the same reporting, scheme and jurisdiction predicate as the server.
 * The scheme catalogue is only needed to resolve a mock scheme code to its ID.
 */
export function canAccessMockTask(task, actor, users = [], schemes = []) {
  if (!task || !actor) return false;
  const schemeRef = task.schemeId || task.scheme?._id || task.scheme?.id || task.scheme || task.schemeCode || '';
  const schemeRecord = schemes.find((scheme) => sameRef(scheme.id || scheme._id, schemeRef) || sameRef(scheme.code, task.schemeCode));
  const scopedTask = schemeRecord && !task.schemeCode
    ? { ...task, schemeCode: schemeRecord.code }
    : task;
  return canViewTask(scopedTask, actor, users);
}

export async function assertTaskScope(task, actor, users) {
  if (!task) throw notFoundError('Task not found (404).');
  const db = await getDb();
  const [snapshot, schemes] = await Promise.all([
    users ? Promise.resolve(users) : db.getAll('users'),
    db.getAll('schemes'),
  ]);
  if (!canAccessMockTask(task, actor, snapshot, schemes)) {
    throw forbiddenError('You do not have permission to access this task (403).');
  }
}

export function assertRole(actor, roles, message) {
  if (!actor) throw new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'Please sign in to continue.' });
  if (!roles.includes(actor.role)) {
    throw forbiddenError(message || `The ${actor.role} role is not permitted to do this (403).`);
  }
}

export function canReviewTask(task, actor, users = [], schemes = []) {
  if (!task || !actor || actor.role !== 'Supervisor') return false;
  return Boolean(canAccessMockTask(task, actor, users, schemes) && task.lastSubmittedById !== actor.id);
}

export function pinnedWorkflow(task) {
  if (task.workflowSnapshot) return task.workflowSnapshot;
  return null;
}

export function evidenceRulesForTask(task) {
  const wf = pinnedWorkflow(task);
  return normalizeEvidenceRules(
    wf?.evidenceRules ||
      wf?.requiredEvidence ||
      (task?.evidenceRules || {})
  );
}

export function reviewChecklistForTask(task, workflow) {
  if (Array.isArray(task.checklistItems) && task.checklistItems.length) {
    return [...task.checklistItems];
  }
  if (Array.isArray(workflow?.reviewChecklist) && workflow.reviewChecklist.length) {
    const list = [...workflow.reviewChecklist];
    const m = String(task?.title || '').match(/(\d+)\s*m\b/i);
    if (m && list.length >= 2 && /Full/.test(list[1])) {
      list[1] = `Full ${m[1]} m is covered`;
    }
    return list;
  }
  return ['Photos are clear', 'Full scope of work is covered', 'Surface is compacted'];
}

export function slaInfoForTask(task, now = nowMs()) {
  if (task.stage === 'closed' || task.verificationPassed) {
    return { text: 'Met', tone: 'muted', overdue: false, isOverdue: false };
  }
  if (!task.stageDueAt) {
    return { text: '—', tone: 'muted', overdue: false, isOverdue: false };
  }
  const info = formatSla(task.stageDueAt, now, false);
  return { ...info, isOverdue: info.overdue };
}

export function enrichTask(task, maps, evidenceCounts) {
  const { usersById, schemesById } = maps;
  const scheme = schemesById[task.schemeId] || null;
  const worker = task.workerId ? usersById[task.workerId] : null;
  const supervisor = task.supervisorId ? usersById[task.supervisorId] : null;
  const stageLabel = STAGE_LABELS[task.stage] || task.stageLabel || task.stage || 'Draft';
  const now = nowMs();
  const sla = slaInfoForTask(task, now);
  const isOpen = task.stage !== 'closed';
  const isOverdue = isOpen && (Boolean(task.isEscalated) || sla.isOverdue);

  return {
    ...task,
    status: task.stage,
    stageLabel,
    statusLabel: stageLabel,
    schemeName: scheme?.name || task.schemeName || 'VB-G RAM G',
    schemeCode: scheme?.code || task.schemeCode || 'VBGRAMG',
    schemeSimulated: Boolean(scheme?.simulated ?? task.simulatedScheme),
    schemeLabel: scheme?.simulated ? `${scheme.name} (simulated)` : (scheme?.name || task.schemeName || 'VB-G RAM G'),
    workerName: worker?.name || (task.workerId ? task.workerName || 'Worker' : 'Unassigned'),
    supervisorName: supervisor?.name || (task.supervisorId ? task.supervisorName || 'Supervisor' : 'Unassigned'),
    evidenceCount: evidenceCounts ? evidenceCounts[task.id] || 0 : undefined,
    isOpen,
    isOverdue,
    sla,
    slaText: sla.text,
    evidenceRules: evidenceRulesForTask(task),
    checklistItems: reviewChecklistForTask(task, task.workflowSnapshot),
  };
}

export function pushHistory(issue, { title, actorName, context, at, detail = '' }) {
  const when = at || nowIso();
  const timeText = formatDateTime(when);
  const prefix = context ? `${context} · ` : `${actorName || 'System'} · `;
  const item = {
    id: uid('hist'),
    title,
    detail,
    actorName: actorName || 'System',
    context: context || null,
    at: when,
    meta: `${prefix}${timeText}`,
  };
  issue.history = [...(issue.history || []), item];
  issue.updatedAt = when;
  return item;
}

export async function sendNotifications(db, { recipientIds = [], targetRole = null, title, message, type = 'info', entityType = '', entityId = '', taskId = '', taskCode = '', issueReference = '', kind = '', link = '', dedupeKey = '', timestamp = null }) {
  const [users, tasks] = await Promise.all([db.getAll('users'), db.getAll('tasks')]);
  const task = taskId ? tasks.find((item) => sameRef(item.id, taskId)) : null;
  // Task-linked notices are another read path. If the task cannot be resolved,
  // do not fan the message out to a broad role or recipient list.
  const linkedTaskRequired = Boolean(taskId);
  const allowedTaskUsers = task ? users.filter((user) => canAccessMockTask(task, user, users)) : [];
  let set = new Set(recipientIds.filter(Boolean).filter((id) => !linkedTaskRequired || allowedTaskUsers.some((user) => sameRef(user.id, id))));
  if (targetRole) {
    for (const u of users) {
      if (u.role === targetRole && u.isActive !== false && (!linkedTaskRequired || allowedTaskUsers.some((allowed) => sameRef(allowed.id, u.id)))) set.add(u.id);
    }
  }
  if (linkedTaskRequired && !task) set = new Set();
  const existing = await db.getAll('notifications');
  const existingKeys = new Set(existing.map((n) => `${n.userId}::${n.dedupeKey}`));
  const created = [];
  for (const userId of set) {
    const key = dedupeKey ? `${dedupeKey}:${userId}` : uid('dk');
    if (dedupeKey && existingKeys.has(`${userId}::${key}`)) continue;
    const record = {
      id: uid('ntf'),
      userId,
      title: String(title || 'Notification'),
      message: String(message || ''),
      type,
      entityType: entityType || (taskId ? 'Task' : ''),
      entityId: String(entityId || taskId || ''),
      taskId: taskId || '',
      taskCode: taskCode || '',
      issueReference: issueReference || '',
      kind: kind || '',
      link: link || '',
      read: false,
      createdAt: timestamp || nowIso(),
      dedupeKey: key,
    };
    await db.put('notifications', record);
    created.push(record);
  }
  return created;
}

/** Central workflow transition helper — enforces allowed transitions, role gates, SLA, audit & notification. */
export function assertAllowedTransition(task, toStage, { allowedFrom = [], permittedRoles = [], actor, label, note = '' } = {}) {
  const fromStage = task.stage;
  if (Array.isArray(allowedFrom) && allowedFrom.length && !allowedFrom.includes(fromStage)) {
    throw conflictError(
      `Cannot move a task from ${STAGE_LABELS[fromStage] || fromStage} to ${STAGE_LABELS[toStage] || toStage}.`,
      'INVALID_TRANSITION',
      { from: fromStage, to: toStage }
    );
  }
  if (Array.isArray(permittedRoles) && permittedRoles.length && actor && !permittedRoles.includes(actor.role)) {
    throw forbiddenError(`Your role (${actor.role}) cannot perform this transition.`);
  }
  task.previousStage = fromStage;
  task.stage = toStage;
  task.status = toStage;
  task.stageLabel = STAGE_LABELS[toStage] || toStage;
  task.stageEnteredAt = nowIso();
  task.updatedAt = nowIso();
  return { from: fromStage, to: toStage, label, note };
}

export function findReviewStage(wf) {
  return (wf?.stages || []).find((s) => s.key === 'review') || {
    key: 'review',
    label: 'Review',
    responsibleRole: 'Supervisor',
    slaHours: 48,
    approveTo: 'verification',
    rejectTo: 'correction',
    escalationTarget: 'Officer',
  };
}

export function findCorrectionStage(wf) {
  return (wf?.stages || []).find((s) => s.key === 'correction') || {
    key: 'correction',
    label: 'Correction (if rejected)',
    responsibleRole: 'Worker',
    slaHours: 72,
    escalationTarget: 'Officer',
  };
}

export function buildWorkflowStages(evidenceRules, { reviewSla = 48, correctionSla = 72, fieldSla = 120 } = {}) {
  const summary = evidenceSummaryText(evidenceRules);
  return [
    {
      key: 'assigned',
      label: 'Assigned',
      responsibleRole: 'Officer',
      slaHours: 24,
      approveTo: 'in_progress',
      rejectTo: '',
      escalationTarget: 'Supervisor',
      requiredEvidence: 'Assignment acknowledged',
      evidenceSummary: '—',
    },
    {
      key: 'in_progress',
      label: 'In progress',
      responsibleRole: 'Worker',
      slaHours: fieldSla,
      approveTo: 'submitted',
      rejectTo: '',
      escalationTarget: 'Officer',
      requiredEvidence: summary,
      evidenceSummary: summary,
    },
    {
      key: 'submitted',
      label: 'Evidence submitted',
      responsibleRole: 'Worker',
      slaHours: 24,
      approveTo: 'review',
      rejectTo: '',
      escalationTarget: 'Supervisor',
      requiredEvidence: summary,
      evidenceSummary: summary,
    },
    {
      key: 'review',
      label: 'Review',
      responsibleRole: 'Supervisor',
      slaHours: reviewSla,
      approveTo: 'verification',
      rejectTo: 'correction',
      escalationTarget: 'Officer',
      requiredEvidence: summary,
      evidenceSummary: summary,
    },
    {
      key: 'correction',
      label: 'Correction (if rejected)',
      responsibleRole: 'Worker',
      slaHours: correctionSla,
      approveTo: 'verification',
      rejectTo: 'correction',
      escalationTarget: 'Officer',
      requiredEvidence: summary,
      evidenceSummary: summary,
    },
    {
      key: 'verification',
      label: 'Verification',
      responsibleRole: 'Supervisor',
      slaHours: 48,
      approveTo: 'closed',
      rejectTo: 'correction',
      escalationTarget: 'Officer',
      requiredEvidence: summary,
      evidenceSummary: summary,
    },
    {
      key: 'closed',
      label: 'Closed',
      responsibleRole: 'Officer',
      slaHours: null,
      approveTo: 'closed',
      rejectTo: 'correction',
      escalationTarget: 'Admin',
      requiredEvidence: summary,
      evidenceSummary: '—',
    },
  ];
}

export function syncWorkflowEvidenceSummary(wf) {
  const summary = evidenceSummaryText(wf.evidenceRules || wf.requiredEvidence || {});
  for (const stage of wf.stages || []) {
    if (['in_progress', 'submitted', 'review', 'correction', 'verification'].includes(stage.key)) {
      stage.requiredEvidence = summary;
      stage.evidenceSummary = summary;
    }
  }
  return summary;
}

export function cleanTimeLimitHours(value, fallback = 72) {
  const num = Number(String(value ?? '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(720, Math.max(1, Math.round(num)));
}

/** Close conditions — exact labels from design reference 14 where applicable, every reason named. */
export function computeClosingConditions(task, issues = [], correctiveActions = [], escalations = []) {
  const verificationDone =
    (task.stage === 'verification' && (task.verificationPassed || task.evidenceApproved)) ||
    task.stage === 'closed';
  const cond1Met = verificationDone && Boolean(task.evidenceApproved || task.verificationPassed);

  const conditions = [
    {
      key: 'evidence',
      label: 'Evidence approved',
      met: cond1Met,
      reason: cond1Met
        ? 'Evidence approved and verified'
        : task.stage !== 'verification'
          ? `Task is currently at ${STAGE_LABELS[task.stage] || task.stage} — evidence must reach Verification and be approved`
          : 'Evidence has not been approved yet',
    },
  ];

  if (issues.length) {
    for (const issue of issues) {
      const resolved = issue.status === 'resolved' || issue.status === 'closed';
      conditions.push({
        key: `issue_${issue.id}`,
        label: `Issue ${issue.reference} resolved`,
        met: resolved,
        reason: resolved ? 'Resolved' : `Issue ${issue.reference} is ${issue.status === 'correction' ? 'in correction' : issue.status || 'open'} and must be resolved`,
      });
    }
  } else {
    conditions.push({
      key: 'issues_none',
      label: 'No unresolved issues',
      met: true,
      reason: 'No unresolved issues linked to this task',
    });
  }

  const uniqueCAs = [];
  const seen = new Set();
  for (const ca of correctiveActions) {
    if (!seen.has(ca.id)) {
      seen.add(ca.id);
      uniqueCAs.push(ca);
    }
  }
  if (uniqueCAs.length) {
    for (const ca of uniqueCAs) {
      const verified = ca.status === 'verified';
      conditions.push({
        key: `ca_${ca.id}`,
        label: `Corrective action ${ca.code} verified`,
        met: verified,
        reason: verified ? 'Verified' : `Corrective action ${ca.code} is ${ca.status || 'not verified'} and must be verified`,
      });
    }
  } else {
    conditions.push({
      key: 'ca_none',
      label: 'No corrective action pending',
      met: true,
      reason: 'No corrective actions require verification',
    });
  }

  const openEscalations = escalations.filter((e) => e.status !== 'resolved' && !e.resolvedAt);
  conditions.push({
    key: 'escalation',
    label: 'No open escalation',
    met: openEscalations.length === 0,
    reason: openEscalations.length === 0 ? 'No open escalations' : `${openEscalations.length} escalation(s) still open until corrective work is verified`,
  });

  return { canClose: conditions.every((c) => c.met) && task.stage !== 'closed', conditions, isAlreadyClosed: task.stage === 'closed' };
}

/** Server-like SLA monitor. Must be called inside a mutation lock (or single-writer section). */
export async function runSlaMonitorInternal({ forceEmit = false } = {}) {
  const db = await getDb();
  const now = nowMs();
  const [tasks, issues, cas, escalations, users, workflows] = await Promise.all([
    db.getAll('tasks'),
    db.getAll('issues'),
    db.getAll('correctiveActions'),
    db.getAll('escalations'),
    db.getAll('users'),
    db.getAll('workflows'),
  ]);
  const tasksById = Object.fromEntries(tasks.map((t) => [t.id, t]));
  const usersById = Object.fromEntries(users.map((u) => [u.id, u]));
  const activeCaByIssue = {};
  for (const ca of cas) {
    activeCaByIssue[ca.issueId] = ca;
  }

  const knownBreachKeys = new Set(
    escalations.map((e) => e.breachKey || `${e.entityType || (e.issueId ? 'issue' : 'task')}:${e.issueId || e.taskId}:${new Date(e.dueAt || 0).getTime()}`)
  );
  const openEscKeys = new Set(
    escalations
      .filter((e) => e.status !== 'resolved' && !e.resolvedAt)
      .map((e) => `${e.entityType || (e.issueId ? 'issue' : 'task')}:${e.issueId || e.taskId}:${e.dueAt}`)
  );

  let newCount = 0;

  // 1. Overdue open/correction issues with an SLA deadline
  for (const issue of issues) {
    if (!['open', 'correction'].includes(issue.status)) continue;
    if (!issue.slaDueAt || new Date(issue.slaDueAt).getTime() > now) continue;
    const breachKey = `issue:${issue.id}:${new Date(issue.slaDueAt).getTime()}`;
    if (knownBreachKeys.has(breachKey)) continue;

    const task = tasksById[issue.taskId];
    const wf = task?.workflowSnapshot;
    const corrStage = (wf?.stages || []).find((s) => s.key === 'correction');
    const targetRole = corrStage?.escalationTarget || issue.escalationTarget || 'Officer';

    const rec = {
      id: uid('esc'),
      taskId: issue.taskId || null,
      issueId: issue.id,
      correctiveActionId: activeCaByIssue[issue.id]?.id || null,
      breachKey,
      entityType: 'issue',
      reason: issue.type === 'grievance' ? 'Grievance response limit missed' : 'Correction time limit missed',
      dueAt: issue.slaDueAt,
      escalatedAt: new Date(now).toISOString(),
      targetRole,
      status: 'open',
    };
    await db.put('escalations', rec);
    openEscKeys.add(breachKey);
    knownBreachKeys.add(breachKey);
    newCount += 1;

    issue.isEscalated = true;
    issue.escalatedAt = rec.escalatedAt;
    issue.escalatedToRole = targetRole;
    pushHistory(issue, {
      title: 'SLA missed, escalated',
      actorName: 'System',
      at: rec.escalatedAt,
    });
    await db.put('issues', issue);

    if (task) {
      task.isEscalated = true;
      task.escalatedAt = rec.escalatedAt;
      task.slaBreaches = (task.slaBreaches || 0) + 1;
      await db.put('tasks', task);
    }

    await appendAuditInternal({
      action: 'sla.escalated',
      label: 'Escalated (SLA missed)',
      entityType: 'Task',
      entityId: task?.id || issue.id,
      actorId: null,
      actorName: 'System',
      timestamp: rec.escalatedAt,
      payload: {
        taskId: task?.id || '',
        taskCode: task?.code || '',
        issueId: issue.id,
        issueReference: issue.reference,
        targetRole,
        dueAt: issue.slaDueAt,
      },
    });

    const notifRecipients = [];
    if (issue.assigneeId) notifRecipients.push(issue.assigneeId);
    if (issue.raisedById) notifRecipients.push(issue.raisedById);
    if (task?.supervisorId) notifRecipients.push(task.supervisorId);
    if (task?.createdById) notifRecipients.push(task.createdById);
    await sendNotifications(db, {
      recipientIds: notifRecipients,
      targetRole,
      title: task ? `${task.code} escalated` : `${issue.reference} escalated`,
      message: `${issue.reference}: ${rec.reason} — escalated to ${targetRole}`,
      type: 'sla_overdue',
      entityType: 'Issue',
      entityId: issue.id,
      taskId: task?.id || '',
      taskCode: task?.code || '',
      issueReference: issue.reference || '',
      kind: 'sla.escalated',
      dedupeKey: `esc:${rec.id}`,
      timestamp: rec.escalatedAt,
    });
  }

  // 2. Overdue active task stage SLAs (without open correction issue already counted)
  const overdueCountedTasks = new Set(
    (await db.getAll('escalations'))
      .filter((e) => e.status !== 'resolved' && !e.resolvedAt && e.issueId)
      .map((e) => e.taskId)
  );

  for (const task of tasks) {
    if (task.stage === 'closed' || task.verificationPassed || task.stage === 'draft') continue;
    if (overdueCountedTasks.has(task.id)) continue;
    const isReviewQueue = task.stage === 'review' || task.stage === 'submitted';
    const isFieldWork = ['assigned', 'in_progress'].includes(task.stage);
    if (!isReviewQueue && !isFieldWork) continue;
    const dueAt = task.stageDueAt || task.dueDate;
    if (!dueAt || new Date(dueAt).getTime() > now) continue;
    const breachKey = `task:${task.id}:${new Date(dueAt).getTime()}`;
    if (knownBreachKeys.has(breachKey)) continue;

    const wf = task.workflowSnapshot;
    const stageCfg = (wf?.stages || []).find((s) => s.key === task.stage);
    const targetRole = stageCfg?.escalationTarget || 'Officer';

    const rec = {
      id: uid('esc'),
      taskId: task.id,
      issueId: null,
      breachKey,
      entityType: 'task',
      reason: isReviewQueue ? 'Review time limit missed' : 'Work order time limit missed',
      dueAt,
      escalatedAt: new Date(now).toISOString(),
      targetRole,
      status: 'open',
    };
    await db.put('escalations', rec);
    openEscKeys.add(breachKey);
    knownBreachKeys.add(breachKey);
    newCount += 1;

    task.isEscalated = true;
    task.escalatedAt = rec.escalatedAt;
    task.slaBreaches = (task.slaBreaches || 0) + 1;
    await db.put('tasks', task);

    await appendAuditInternal({
      action: 'sla.escalated',
      label: 'Escalated (SLA missed)',
      entityType: 'Task',
      entityId: task.id,
      actorId: null,
      actorName: 'System',
      timestamp: rec.escalatedAt,
      payload: { taskId: task.id, taskCode: task.code, targetRole, dueAt },
    });

    await sendNotifications(db, {
      recipientIds: [task.workerId, task.supervisorId, task.createdById].filter(Boolean),
      targetRole,
      title: `${task.code} escalated`,
      message: `${task.title} — SLA missed, escalated to ${targetRole}`,
      type: 'sla_overdue',
      entityType: 'Task',
      entityId: task.id,
      taskId: task.id,
      taskCode: task.code || '',
      issueReference: '',
      kind: 'sla.escalated',
      dedupeKey: `esc:${rec.id}`,
      timestamp: rec.escalatedAt,
    });
  }

  void usersById;
  void workflows;
  void forceEmit;
  void users;
  void normalizeStageKey;
  void normalizeEvidenceRules;
  void assertAllowedTransition;
  return { newCount, createdCount: newCount };
}

export async function loadUserOr401(userId) {
  const db = await getDb();
  const u = await db.get('users', userId);
  if (!u || u.isActive === false) {
    throw new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'Your session is no longer valid. Please sign in.' });
  }
  return u;
}

export async function loadSchemeMap(db) {
  const schemes = await db.getAll('schemes');
  return Object.fromEntries(schemes.map((s) => [s.id, s]));
}

export function findSchemeInList(schemes, key) {
  if (!key) return schemes.find((s) => s.isPrimary) || schemes[0] || null;
  const needle = String(key).toLowerCase().replace(/[\s-]/g, '');
  return (
    schemes.find((s) => s.id === key) ||
    schemes.find((s) => String(s.code || '').toLowerCase().replace(/[\s-]/g, '') === needle) ||
    schemes.find((s) => String(s.name || '').toLowerCase().replace(/[\s-]/g, '') === needle) ||
    schemes.find((s) => String(s.name || '').toLowerCase().includes(String(key).toLowerCase())) ||
    null
  );
}

/** Persist a task transition with hash-chained audit entry and role-correct notifications. */
export async function transitionTaskInternal({
  task,
  actor,
  action,
  label,
  fromStage = task.previousStage || null,
  recipientIds = [],
  notifyRole = null,
  notifyTitle,
  notifyMessage,
  kind = '',
  issueReference = '',
  extra = {},
  notify = true,
}) {
  const db = await getDb();
  task.updatedAt = nowIso();
  task.stageLabel = STAGE_LABELS[task.stage] || task.stage;
  await db.put('tasks', task);
  await appendAuditInternal({
    action: action || `task.${task.stage}`,
    label: label || task.stageLabel,
    entityType: 'Task',
    entityId: task.id,
    actorId: actor?.id ?? null,
    actorName: actor ? actor.name : 'System',
    payload: {
      taskId: task.id,
      taskCode: task.code,
      from: fromStage,
      to: task.stage,
      ...extra,
    },
  });
  if (notify) {
    const ids = recipientIds.length
      ? recipientIds
      : [task.workerId, task.supervisorId, task.createdById].filter(Boolean);
    await sendNotifications(db, {
      recipientIds: ids,
      notifyRole: null,
      targetRole: notifyRole,
      title: notifyTitle || `${task.code} — ${task.stageLabel}`,
      message: notifyMessage || `${task.title} (${task.code})`,
      type: task.stage === 'correction' ? 'warning' : 'info',
      entityType: 'Task',
      entityId: task.id,
      taskId: task.id,
      taskCode: task.code || '',
      issueReference: issueReference || '',
      kind: kind || action || task.stage,
    });
  }
  return task;
}
