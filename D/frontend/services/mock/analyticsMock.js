import {
  appendAuditInternal,
  emitDataChange,
  getDb,
  mockDelay,
  nowIso,
  nowMs,
  verifyAuditChainInternal,
} from '../../../../A/frontend/services/mock/db';
import { requireActor } from '../../../../A/frontend/services/mock/session';
import { assertRole, enrichTask } from '../../../../A/frontend/services/mock/engine';
import { forbiddenError, notFoundError, validationError } from '../../../../A/frontend/services/errors';
import { VILLAGES } from '../../../../A/frontend/services/shared/constants';
import { normalizeStageKey } from '../../../../A/frontend/services/shared/format';
import { formatDurationDays, formatFullDateTime, formatRecentTime, formatTime, relativeTime } from '../../../../A/frontend/services/shared/format';
import { taskMock } from '../../../../B/frontend/services/mock/taskMock';
import { buildCsvBlob, buildPdfBlob, downloadBlob } from '../shared/exportBuilders';

function shortHash(hex, len = 8) {
  const s = String(hex || '');
  if (s.length <= len * 2 + 3) return s;
  return `${s.slice(0, len)}...${s.slice(-4)}`;
}

export { shortHash };

export function publicAuditRow(a, maps = null) {
  void maps;
  return {
    id: a.id,
    sequence: a.sequence,
    time: a.timestamp,
    timestamp: a.timestamp,
    timeLabel: formatFullDateTime(a.timestamp),
    timeShort: formatTime(a.timestamp),
    actor: a.actorName || 'System',
    actorName: a.actorName || 'System',
    actorId: a.actorId ?? null,
    action: a.label || a.action,
    label: a.label || a.action,
    actionCode: a.action,
    entity: a.entityType || '',
    entityType: a.entityType || '',
    entityId: a.entityId || '',
    hash: a.hash || '',
    shortHash: shortHash(a.hash),
    prevHash: a.prevHash || '',
    payload: a.payload || {},
  };
}

export const auditMock = {
  async listAudit(params = {}) {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin', 'Officer'], 'Only Admin and Officer roles can view the audit log.');
    const db = await getDb();
    const all = await db.getAll('audit');
    const q = String(params.q || params.search || '').trim().toLowerCase();
    const actionFilter = params.actionCode || params.actionFilter || '';

    let list = all.map((a) => publicAuditRow(a));
    if (params.entityType) list = list.filter((a) => a.entityType === params.entityType);
    if (actionFilter) list = list.filter((a) => a.actionCode === actionFilter || a.action === actionFilter);
    if (q) {
      list = list.filter((a) =>
        [a.actorName, a.action, a.actionCode, a.entityType, a.entityId, a.hash, JSON.stringify(a.payload)]
          .map((x) => String(x || '').toLowerCase())
          .some((v) => v.includes(q))
      );
    }
    list.sort((a, b) => b.sequence - a.sequence);
    if (Number(params.limit) > 0) list = list.slice(0, Number(params.limit));
    return list;
  },

  async verifyChain() {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin', 'Officer'], 'Only Admin and Officer roles can run the audit chain check.');
    const res = await verifyAuditChainInternal();
    return {
      ...res,
      valid: Boolean(res.valid),
      shortHeadHash: shortHash(res.headHash || '', 10),
      message: res.valid
        ? `Audit chain verified · ${res.checked} entries`
        : `Audit chain broken at #${res.firstInvalidSequence}`,
      label: 'Tamper-evident',
    };
  },

  async getTaskAudit(ref) {
    await mockDelay();
    const actor = await requireActor();
    const db = await getDb();
    const tasks = await db.getAll('tasks');
    const lower = String(ref || '').toLowerCase();
    const task = tasks.find((t) => t.id === ref || t.code?.toLowerCase() === lower);
    if (!task) throw notFoundError('Task not found.');
    const isWorkerOnTask = task.workerId === actor.id;
    const canView =
      actor.role === 'Admin' ||
      actor.role === 'Officer' ||
      (actor.role === 'Supervisor' && (task.supervisorId === actor.id || (actor.villages || []).includes(task.village))) ||
      isWorkerOnTask;
    if (!canView) throw forbiddenError('You cannot view the audit history for this task.');

    const all = (await db.getAll('audit'))
      .filter((a) => a.entityId === task.id || a.payload?.taskId === task.id || a.payload?.taskCode === task.code)
      .sort((a, b) => a.sequence - b.sequence);
    return all.map((a) => publicAuditRow(a));
  },

  async listAnchors() {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin'], 'Only an Admin can view audit anchors.');
    const db = await getDb();
    const all = await db.getAll('audit');
    return all
      .filter((a) => a.action === 'audit.anchor.created')
      .sort((a, b) => b.sequence - a.sequence)
      .map((a) => ({
        id: a.id,
        sequence: a.payload?.sequence ?? a.sequence,
        hash: a.payload?.hash || a.hash,
        anchoredBy: a.actorName || 'System',
        auto: Boolean(a.payload?.auto),
        note: a.payload?.note || '',
        createdAt: a.timestamp,
      }));
  },

  async createAnchor(note = '') {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin'], 'Only an Admin can create audit anchors.');
    const db = await getDb();
    const all = await db.getAll('audit');
    if (!all.length) throw new Error('Cannot anchor an empty audit chain.');
    const head = all.reduce((acc, a) => (a.sequence > acc.sequence ? a : acc), all[0]);
    const entry = await appendAuditInternal({
      action: 'audit.anchor.created',
      label: 'Audit chain anchored',
      entityType: 'AuditAnchor',
      entityId: '',
      actorId: actor.id,
      actorName: actor.name,
      payload: { sequence: head.sequence, hash: head.hash, auto: false, note: String(note || '').slice(0, 500) },
    });
    return { id: entry.id, sequence: head.sequence, hash: head.hash, createdAt: entry.timestamp };
  },

  async verifyAnchor(id) {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin'], 'Only an Admin can verify audit anchors.');
    const db = await getDb();
    const entry = await db.get('audit', id);
    const anchorSeq = entry?.payload?.sequence;
    const anchorHash = entry?.payload?.hash;
    if (!entry || entry.action !== 'audit.anchor.created' || !anchorSeq) {
      return { valid: false, reason: 'anchor-not-found', sequence: anchorSeq || null };
    }
    const chain = await verifyAuditChainInternal();
    const all = await db.getAll('audit');
    const atSeq = all.find((a) => a.sequence === anchorSeq);
    const valid = Boolean(chain.valid && atSeq && atSeq.hash === anchorHash);
    return {
      valid,
      sequence: anchorSeq,
      anchoredHash: anchorHash,
      recomputedHeadHash: chain.headHash || null,
      checked: chain.checked,
      ...(valid ? {} : { reason: 'head-hash-mismatch' }),
    };
  },
};

export const notificationMock = {
  async listNotifications(params = {}) {
    await mockDelay(150, 280);
    const actor = await requireActor();
    const db = await getDb();
    const all = (await db.getAll('notifications')).filter((n) => n.userId === actor.id);
    let list = all;
    if (params.unreadOnly) list = list.filter((n) => !n.read);
    const nowIsoVal = nowIso();
    list = list
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .map((n) => ({
        ...n,
        isRead: Boolean(n.read),
        timeText: relativeTime(n.createdAt, nowIsoVal),
        meta: relativeTime(n.createdAt, nowIsoVal),
      }));
    if (Number(params.limit) > 0) list = list.slice(0, Number(params.limit));
    return list;
  },

  async getBellSummary() {
    const list = await notificationMock.listNotifications({ limit: 12 });
    const unreadCount = list.filter((n) => !n.read).length;
    return { notifications: list, unreadCount };
  },

  async getUnreadCount() {
    const list = await notificationMock.listNotifications({ unreadOnly: true });
    return list.length;
  },

  async markRead(id) {
    await mockDelay(120, 200);
    const actor = await requireActor();
    const db = await getDb();
    const n = await db.get('notifications', id);
    if (!n) throw notFoundError('Notification not found.');
    if (n.userId !== actor.id) throw forbiddenError('You can only mark your own notifications.');
    n.read = true;
    await db.put('notifications', n);
    emitDataChange('notification-read');
    return n;
  },

  async markAllRead() {
    await mockDelay(120, 220);
    const actor = await requireActor();
    const db = await getDb();
    const all = await db.getAll('notifications');
    let updated = 0;
    for (const n of all) {
      if (n.userId === actor.id && !n.read) {
        n.read = true;
        await db.put('notifications', n);
        updated += 1;
      }
    }
    emitDataChange('notification-read-all');
    return { updated, unreadCount: 0 };
  },
};

function taskMatchesDateFilter(task, filters = {}) {
  const from = filters.dateFrom || filters.from || filters.startDate;
  const to = filters.dateTo || filters.to || filters.endDate;
  if (!from && !to) return true;
  const created = new Date(task.createdAt || task.dueDate || 0);
  if (from) {
    const fromDate = new Date(`${String(from).slice(0, 10)}T00:00:00`);
    if (created.getTime() < fromDate.getTime()) return false;
  }
  if (to) {
    const toDate = new Date(`${String(to).slice(0, 10)}T23:59:59.999`);
    if (created.getTime() > toDate.getTime()) return false;
  }
  return true;
}

function taskMatchesStatusFilter(task, statusParam, openIssueTaskIds) {
  if (!statusParam || statusParam === 'all' || statusParam === 'All') return true;
  const s = String(statusParam).trim().toLowerCase();
  if (s === 'closed') return task.stage === 'closed';
  if (s === 'open') return task.stage !== 'closed' && task.stage !== 'draft';
  if (s === 'escalated') return Boolean(task.isEscalated) && task.stage !== 'closed';
  if (s === 'overdue') return task.sla.overdue || task.isOverdue;
  if (s === 'issue' || s === 'has_issue') return openIssueTaskIds.has(task.id);
  const key = normalizeStageKey(s);
  if (key) return task.stage === key;
  return true;
}

export const reportMock = {
  async getReports(filters = {}) {
    await mockDelay();
    await requireActor();
    const db = await getDb();
    const [allTasks, allUsers, allSchemes, allIssues, allEsc, allEvidence] = await Promise.all([
      db.getAll('tasks'),
      db.getAll('users'),
      db.getAll('schemes'),
      db.getAll('issues'),
      db.getAll('escalations'),
      db.getAll('evidence'),
    ]);
    const usersById = Object.fromEntries(allUsers.map((u) => [u.id, u]));
    const schemesById = Object.fromEntries(allSchemes.map((s) => [s.id, s]));
    const tasksById = Object.fromEntries(allTasks.map((t) => [t.id, t]));

    const evCounts = {};
    for (const ev of allEvidence) evCounts[ev.taskId] = (evCounts[ev.taskId] || 0) + 1;

    const schemeFilter = filters.schemeId || filters.scheme || '';
    const villageFilter = filters.village || '';
    const statusFilter = filters.status || '';

    let selectedScheme = null;
    if (schemeFilter && schemeFilter !== 'all') {
      selectedScheme =
        allSchemes.find((s) => s.id === schemeFilter || s.code === schemeFilter) ||
        allSchemes.find((s) => String(s.name).toLowerCase() === String(schemeFilter).toLowerCase()) ||
        null;
    }

    const openIssuesRaw = allIssues.filter((i) => i.type !== 'grievance' && i.status !== 'resolved');
    const openIssueTaskIds = new Set(openIssuesRaw.map((i) => i.taskId).filter(Boolean));

    const matchedTasksRaw = allTasks.filter((t) => {
      if (selectedScheme && t.schemeId !== selectedScheme.id) return false;
      if (villageFilter && villageFilter !== 'all' && t.village !== villageFilter) return false;
      if (!taskMatchesDateFilter(t, filters)) return false;
      const enriched = enrichTask(t, { usersById, schemesById }, evCounts);
      return taskMatchesStatusFilter(enriched, statusFilter, openIssueTaskIds);
    });

    const matchedTasks = matchedTasksRaw.map((t) => enrichTask(t, { usersById, schemesById }, evCounts));

    // Issues matching scheme/village/date filters for Open issues card.
    const matchedOpenIssues = allIssues.filter((i) => {
      if (i.type === 'grievance' || i.status === 'resolved') return false;
      const linked = i.taskId ? tasksById[i.taskId] : null;
      if (selectedScheme && (!linked || linked.schemeId !== selectedScheme.id)) return false;
      if (villageFilter && villageFilter !== 'all' && i.village !== villageFilter) return false;
      if (!taskMatchesDateFilter({ createdAt: i.createdAt }, filters)) return false;
      return true;
    });

    // Count overdue per task considering task.isEscalated OR SLA overdue OR dueDate in past for non-closed tasks.
    const enrichedWithOverdue = matchedTasks.map((t) => {
      const isOverdueFlag =
        t.stage !== 'closed' &&
        (t.sla.overdue ||
          t.isOverdue ||
          (t.dueDate ? new Date(t.dueDate).getTime() < nowMs() : false) ||
          t.isEscalated);
      return { ...t, isOverdue: isOverdueFlag };
    });

    const closedList = enrichedWithOverdue.filter((t) => t.stage === 'closed');
    const openList = enrichedWithOverdue.filter((t) => t.stage !== 'closed' && t.stage !== 'draft');
    const escalatedList = enrichedWithOverdue.filter((t) => t.stage !== 'closed' && t.isEscalated);
    const closureRate = enrichedWithOverdue.length
      ? Math.round((closedList.length / enrichedWithOverdue.length) * 100)
      : 0;

    const villagesList = VILLAGES.filter((v) => !villageFilter || villageFilter === 'all' || villageFilter === v).map((v) => {
      const vt = enrichedWithOverdue.filter((t) => t.village === v);
      const vc = vt.filter((t) => t.stage === 'closed');
      const vo = vt.filter((t) => t.stage !== 'closed' && (t.isOverdue || t.sla.overdue));
      const vOpenIssues = matchedOpenIssues.filter((i) => (i.village || tasksById[i.taskId]?.village) === v);
      return {
        village: v,
        tasks: vt.length,
        closed: vc.length,
        overdue: vo.length,
        openIssues: vOpenIssues.length,
      };
    });

    const cards = {
      closed: closedList.length,
      openIssues: matchedOpenIssues.length,
      escalated: escalatedList.length,
      closureRate,
    };

    void appendAuditInternal;

    return {
      filters: {
        scheme: selectedScheme ? selectedScheme.name : 'All schemes',
        schemeId: selectedScheme?.id || '',
        village: villageFilter || 'all',
        status: statusFilter || 'all',
      },
      cards,
      summary: {
        ...cards,
        totalTasks: enrichedWithOverdue.length,
        openTasks: openList.length,
      },
      totalTasks: enrichedWithOverdue.length,
      openTasks: openList.length,
      villages: villagesList,
      villagesSummary: villagesList,
      tasks: enrichedWithOverdue,
      villageRows: villagesList,
      schemes: allSchemes.map((s) => ({
        id: s.id,
        name: s.name,
        code: s.code,
        simulated: Boolean(s.simulated),
        label: s.simulated ? `${s.name} (simulated)` : s.name,
      })),
    };
  },

  async getOverviewSummary() {
    await mockDelay();
    const actor = await requireActor();
    assertRole(actor, ['Admin'], 'Only Admin overview uses admin-wide summary.');
    const db = await getDb();
    const [users, schemes, tasks, audit, escalations] = await Promise.all([
      db.getAll('users'),
      db.getAll('schemes'),
      db.getAll('tasks'),
      db.getAll('audit'),
      db.getAll('escalations'),
    ]);
    const usersById = Object.fromEntries(users.map((u) => [u.id, u]));
    const schemesById = Object.fromEntries(schemes.map((s) => [s.id, s]));
    void schemesById;

    const activeUsers = users.filter((u) => u.isActive !== false);
    const openTasks = tasks.filter((t) => t.stage !== 'closed');
    const primarySchemes = schemes.filter((s) => s.isPrimary);
    const simSchemes = schemes.filter((s) => s.simulated);

    const nowRef = nowMs();
    const tasksByScheme = schemes.map((s) => {
      const st = tasks.filter((t) => t.schemeId === s.id);
      return {
        schemeId: s.id,
        code: s.code,
        name: s.name,
        label: s.simulated ? `${s.name} (simulated)` : s.name,
        simulated: Boolean(s.simulated),
        isPrimary: Boolean(s.isPrimary),
        tasks: st.length,
        count: st.length,
        open: st.filter((t) => t.stage !== 'closed').length,
      };
    });

    const auditSorted = [...audit].sort((a, b) => b.sequence - a.sequence);
    const recentActivity = auditSorted.slice(0, 6).map((a) => ({
      id: a.id,
      label: a.label || a.action,
      actorName: a.actorName || 'System',
      time: a.timestamp,
      timeText: formatRecentTime(a.timestamp, new Date(nowRef).toISOString()),
      shortHash: shortHash(a.hash, 6),
      sequence: a.sequence,
    }));

    const auditCheck = await verifyAuditChainInternal();

    return {
      cards: {
        activeUsers: activeUsers.length,
        rolesCount: new Set(users.map((u) => u.role)).size,
        schemes: schemes.length,
        primaryCount: primarySchemes.length,
        simulatedCount: simSchemes.length,
        openTasks: openTasks.length,
        villages: 3,
        escalated: openTasks.filter((t) => t.isEscalated).length,
      },
      activeUsers: activeUsers.length,
      schemesCount: schemes.length,
      openTasksCount: openTasks.length,
      escalatedCount: openTasks.filter((t) => t.isEscalated).length,
      openEscalationsCount: escalations.filter((e) => e.status !== 'resolved').length,
      tasksByScheme,
      recentActivity,
      auditCheck: {
        ...auditCheck,
        valid: Boolean(auditCheck.valid),
        label: 'Tamper-evident',
      },
      actorName: actor.name,
    };
  },
};

function taskExportRows(report) {
  return report.tasks.map((t) => ({
    code: t.code,
    title: t.title,
    scheme: t.schemeLabel || t.schemeName,
    village: t.village,
    worker: t.workerName || 'Unassigned',
    stage: t.stageLabel,
    priority: t.priority || '',
    overdue: t.isOverdue ? 'Yes' : 'No',
    closedAt: t.closedAt ? formatFullDateTime(t.closedAt) : '',
  }));
}

const TASK_CSV_HEADERS = [
  { label: 'Task ID', key: 'code' },
  { label: 'Title', key: 'title' },
  { label: 'Scheme', key: 'scheme' },
  { label: 'Village', key: 'village' },
  { label: 'Worker', key: 'worker' },
  { label: 'Stage', key: 'stage' },
  { label: 'Priority', key: 'priority' },
  { label: 'Overdue', key: 'overdue' },
  { label: 'Closed at', key: 'closedAt' },
];

function buildTasksPdf(report) {
  const vRows = report.villages.map((v) => [v.village, String(v.tasks), String(v.closed), String(v.overdue), String(v.openIssues)]);
  const tRows = report.tasks.map((t) => [
    t.code,
    t.stageLabel,
    t.village,
    t.workerName || 'Unassigned',
  ]);
  return buildPdfBlob('KarmaSetu Closure and Task Report', [
    {
      title: 'Filters',
      lines: [
        `Scheme: ${report.filters.scheme}`,
        `Village: ${report.filters.village === 'all' ? 'All villages' : report.filters.village}`,
        `Status: ${report.filters.status}`,
        `Summary: Closed ${report.cards.closed} | Open issues ${report.cards.openIssues} | Escalated ${report.cards.escalated} | Closure rate ${report.cards.closureRate}%`,
      ],
    },
    {
      title: 'Village summary',
      headers: ['Village', 'Tasks', 'Closed', 'Overdue', 'Open issues'],
      rows: vRows,
    },
    {
      title: `Tasks (${report.tasks.length})`,
      headers: ['Task ID', 'Stage', 'Village', 'Worker'],
      rows: tRows,
    },
  ]);
}

export async function exportTasksCsvCore(filters = {}) {
  const report = await reportMock.getReports(filters);
  return buildCsvBlob(TASK_CSV_HEADERS, taskExportRows(report));
}

export async function exportTasksPdfCore(filters = {}) {
  const report = await reportMock.getReports(filters);
  return buildTasksPdf(report);
}

export async function downloadTasksCsvCore(filters = {}) {
  const blob = await exportTasksCsvCore(filters);
  const filename = `karmasetu-tasks-report.csv`;
  downloadBlob(blob, filename);
  return { blob, filename, size: blob.size };
}

export async function downloadTasksPdfCore(filters = {}) {
  const blob = await exportTasksPdfCore(filters);
  const filename = `karmasetu-tasks-report.pdf`;
  downloadBlob(blob, filename);
  return { blob, filename, size: blob.size };
}

export async function exportClosureCsvCore(ref, bundleArg = null) {
  const bundle = bundleArg || (await taskMock.getClosureRecord(ref));
  const t = bundle.task;
  const summaryBlob = buildCsvBlob(
    [
      { label: 'Field', key: 'field' },
      { label: 'Value', key: 'value' },
    ],
    [
      { field: 'Task ID', value: t.code },
      { field: 'Title', value: t.title },
      { field: 'Scheme', value: t.schemeLabel || t.schemeName },
      { field: 'Village', value: t.village },
      { field: 'Stage', value: t.stageLabel },
      { field: 'Worker', value: t.workerName },
      { field: 'Closed at', value: bundle.closure.closedAt ? formatFullDateTime(bundle.closure.closedAt) : '' },
      { field: 'Closed by', value: bundle.closure.closedByName || '' },
      { field: 'Closing remark', value: bundle.closure.closingRemark || '' },
      { field: 'Evidence files', value: bundle.closure.evidenceCount },
      { field: 'Issues', value: bundle.closure.issuesCount },
      { field: 'SLA breaches', value: bundle.closure.slaBreaches },
    ]
  );

  // Append audit trail rows into a second CSV section for a single coherent CSV.
  const timelineBlob = buildCsvBlob(
    [
      { label: 'Sequence', key: 'sequence' },
      { label: 'Time', key: 'time' },
      { label: 'Who', key: 'who' },
      { label: 'Action', key: 'action' },
      { label: 'Record hash (SHA-256)', key: 'hash' },
    ],
    bundle.timeline.map((item) => ({
      sequence: item.sequence,
      time: item.time ? formatFullDateTime(item.time) : '',
      who: item.actor || item.actorName,
      action: item.action || item.label,
      hash: item.hash,
    }))
  );

  const sText = await summaryBlob.text();
  const tText = (await timelineBlob.text()).replace(/^\uFEFF/, '');
  const combined = `${sText}\r\n\r\n${tText}`;
  return new Blob([combined], { type: 'text/csv;charset=utf-8;' });
}

export async function exportClosurePdfCore(ref, bundleArg = null) {
  const bundle = bundleArg || (await taskMock.getClosureRecord(ref));
  const t = bundle.task;
  const c = bundle.closure;
  const timeRows = bundle.timeline.map((item) => [
    item.time ? formatDateFullShort(item.time) : '',
    item.actor || item.actorName,
    item.action || item.label,
  ]);
  const hashLines = bundle.timeline.map((item) => `Seq ${item.sequence} hash: ${item.hash}`);

  return buildPdfBlob(`Closure record ${t.code}`, [
    {
      title: `Task ${t.code}: ${t.title}`,
      lines: [
        `Status: ${t.stageLabel} (read-only closure record)`,
        `Village: ${t.village} | Scheme: ${t.schemeName || t.schemeLabel}`,
        `Worker: ${t.workerName} | Closed by: ${c.closedByName || t.closedByName || ''}`,
        `Closed at: ${c.closedAt ? formatFullDateTime(c.closedAt) : '-'}`,
        `Closing remark: ${c.closingRemark || ''}`,
        `Stats — Evidence files: ${c.evidenceCount} | Issues: ${c.issuesCount} | SLA breaches: ${c.slaBreaches} | Total time ms: ${c.assignedToClosedMs || 0}`,
      ],
    },
    {
      title: 'Tamper-evident audit timeline (SHA-256 hash chain)',
      lines: [
        `Chain head SHA-256: ${bundle.recordHash || 'n/a'}`,
        ...hashLines,
      ],
      headers: ['Time', 'Who', 'Action'],
      rows: timeRows,
    },
  ]);
}

function formatDateFullShort(val) {
  return formatFullDateTime(val);
}

export async function downloadClosureCsvCore(ref) {
  const blob = await exportClosureCsvCore(ref);
  const code = String(ref);
  const filename = `karmasetu-closure-${code}.csv`;
  downloadBlob(blob, filename);
  return { blob, filename, size: blob.size };
}

export async function downloadClosurePdfCore(ref) {
  const blob = await exportClosurePdfCore(ref);
  const code = String(ref);
  const filename = `karmasetu-closure-${code}.pdf`;
  downloadBlob(blob, filename);
  return { blob, filename, size: blob.size };
}

export { formatDurationDays, validationError };
