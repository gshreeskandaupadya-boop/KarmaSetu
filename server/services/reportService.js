const Task = require('../models/Task');
const Issue = require('../models/Issue');
const AuditLog = require('../models/AuditLog');
const { taskScopeFilter, schemeIds } = require('../middleware/scope');

function dateFilter(query) {
  const range = {};
  if (query.from) {
    const date = new Date(query.from);
    if (Number.isNaN(date.getTime())) throw Object.assign(new Error('Invalid from date'), { status: 422 });
    range.$gte = date;
  }
  if (query.to) {
    const date = new Date(query.to);
    if (Number.isNaN(date.getTime())) throw Object.assign(new Error('Invalid to date'), { status: 422 });
    date.setUTCHours(23, 59, 59, 999);
    range.$lte = date;
  }
  if (range.$gte && range.$lte && range.$gte > range.$lte) throw Object.assign(new Error('from date must be before to date'), { status: 422 });
  return Object.keys(range).length ? range : null;
}

/**
 * Report types built from Issue records. Each entry says which issues a type
 * includes and which date field the from/to filter applies to.
 */
const ISSUE_REPORT_RULES = {
  issues: { dateField: 'createdAt' },
  sla: { dateField: 'slaDueAt' },
  escalations: { dateField: 'escalatedAt' },
  grievances: { dateField: 'createdAt', issueType: 'grievance' },
  closures: { dateField: 'closedAt', issueStatus: 'closed' },
};
const TASK_REPORT_TYPES = ['tasks'];
const REPORT_TYPES = [...TASK_REPORT_TYPES, ...Object.keys(ISSUE_REPORT_RULES), 'audit'];

function issueReportFilter(type, dates) {
  const rule = ISSUE_REPORT_RULES[type];
  const filter = {};
  if (rule.issueType) filter.type = rule.issueType;
  if (rule.issueStatus) filter.status = rule.issueStatus;
  if (dates) filter[rule.dateField] = dates;
  return filter;
}

async function reportRows(type, req) {
  const dates = dateFilter(req.query);
  if (type === 'audit') {
    if (req.user.role !== 'Admin') throw Object.assign(new Error('Audit exports are restricted to administrators'), { status: 403 });
    const filter = {};
    if (dates) filter.timestamp = dates;
    if (req.query.action) filter.action = String(req.query.action).slice(0, 100);
    return AuditLog.find(filter).sort({ sequence: 1 }).limit(10000).populate('actor', 'name role').lean();
  }
  if (!REPORT_TYPES.includes(type)) throw Object.assign(new Error(`Report type must be one of: ${REPORT_TYPES.join(', ')}`), { status: 422 });
  const taskFilter = { ...taskScopeFilter(req.user) };
  if (req.query.scheme) {
    if (req.user.role !== 'Admin' && !schemeIds(req.user).map(String).includes(String(req.query.scheme))) throw Object.assign(new Error('You are not assigned to this scheme'), { status: 403 });
    taskFilter.scheme = req.query.scheme;
  }
  if (req.query.status && type === 'tasks') {
    if (!Task.TASK_STATUS.includes(String(req.query.status))) throw Object.assign(new Error('Unknown task status filter'), { status: 422 });
    taskFilter.status = String(req.query.status);
  }
  if (type === 'tasks' && dates) taskFilter.createdAt = dates;
  for (const key of ['district', 'block', 'gramPanchayat']) {
    if (req.query[key]) {
      const own = req.user.jurisdiction?.[key];
      if (req.user.role !== 'Admin' && own && own !== String(req.query[key])) throw Object.assign(new Error(`Requested ${key} is outside your scope`), { status: 403 });
      // Additive match only: cannot broaden the task filter established by RBAC.
      taskFilter[`jurisdiction.${key}`] = String(req.query[key]);
    }
  }
  const tasks = await Task.find(taskFilter).select('title description scheme jurisdiction assignedTo assignedBy status priority deadline externalRefs createdAt updatedAt').populate('scheme', 'code name').populate('assignedTo', 'name role').sort({ createdAt: -1 }).limit(10000).lean();
  if (type === 'tasks') return tasks;
  if (!tasks.length) return [];
  const issueFilter = { task: { $in: tasks.map((task) => task._id) } };
  if (req.query.status) {
    if (!Issue.ISSUE_STATUS.includes(String(req.query.status))) throw Object.assign(new Error('Unknown issue status filter'), { status: 422 });
    issueFilter.status = String(req.query.status);
  }
  // 'closures' is always limited to closed issues, whatever status was asked for.
  Object.assign(issueFilter, issueReportFilter(type, dates));
  const issues = await Issue.find(issueFilter).populate('task', 'title scheme jurisdiction').populate('raisedBy', 'name role').populate('routedTo', 'name role').populate('closedBy', 'name role').sort({ createdAt: -1 }).limit(10000).lean();
  return issues;
}

function toCsv(rows, columns) {
  const safe = (value) => {
    let text = value === null || value === undefined ? '' : String(value);
    if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return [columns.map((column) => safe(column.label)).join(','), ...rows.map((row) => columns.map((column) => safe(column.value(row))).join(','))].join('\r\n');
}

function pdfBuffer(title, rows) {
  const ascii = (value) => String(value ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '?').replace(/[\\()]/g, '\\$&');
  const lines = [title, `Generated ${new Date().toISOString()}`, '', ...rows.map((row, index) => `${index + 1}. ${row}`)];
  const pageLines = [];
  for (let index = 0; index < lines.length; index += 48) pageLines.push(lines.slice(index, index + 48));
  const objects = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  const pageRefs = [];
  const fontId = 3 + pageLines.length * 2;
  pageLines.forEach((page, index) => {
    const pageId = 3 + index * 2;
    const streamId = pageId + 1;
    pageRefs.push(`${pageId} 0 R`);
    const content = page.map((line, lineIndex) => `BT /F1 ${lineIndex === 0 && index === 0 ? 14 : 9} Tf 45 ${790 - lineIndex * 15} Td (${ascii(line).slice(0, 180)}) Tj ET`).join('\n');
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${streamId} 0 R >>`;
    objects[streamId] = `<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}\nendstream`;
  });
  objects[2] = `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pageRefs.length} >>`;
  objects[fontId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, 'ascii');
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'ascii');
}

function columnsFor(type) {
  if (type === 'tasks') return [
    { label: 'Title', value: (row) => row.title }, { label: 'Scheme', value: (row) => row.scheme?.code }, { label: 'Status', value: (row) => row.status }, { label: 'Priority', value: (row) => row.priority }, { label: 'Assignee', value: (row) => row.assignedTo?.name }, { label: 'District', value: (row) => row.jurisdiction?.district }, { label: 'Block', value: (row) => row.jurisdiction?.block }, { label: 'Gram Panchayat', value: (row) => row.jurisdiction?.gramPanchayat }, { label: 'Deadline', value: (row) => row.deadline?.toISOString?.() || '' }, { label: 'Created', value: (row) => row.createdAt?.toISOString?.() || '' },
  ];
  if (type === 'issues') return [
    { label: 'Reference', value: (row) => row.referenceNumber }, { label: 'Type', value: (row) => row.type }, { label: 'Severity', value: (row) => row.severity }, { label: 'Status', value: (row) => row.status }, { label: 'Task', value: (row) => row.task?.title }, { label: 'Raised by', value: (row) => row.raisedBy?.name }, { label: 'SLA due', value: (row) => row.slaDueAt?.toISOString?.() || '' }, { label: 'Created', value: (row) => row.createdAt?.toISOString?.() || '' },
  ];
  if (type === 'sla') return [
    { label: 'Reference', value: (row) => row.referenceNumber }, { label: 'Task', value: (row) => row.task?.title }, { label: 'Severity', value: (row) => row.severity }, { label: 'Status', value: (row) => row.status }, { label: 'SLA due', value: (row) => row.slaDueAt?.toISOString?.() || '' }, { label: 'Escalated at', value: (row) => row.escalatedAt?.toISOString?.() || '' }, { label: 'Closed at', value: (row) => row.closedAt?.toISOString?.() || '' }, { label: 'Routed role', value: (row) => row.routedToRole },
  ];
  if (type === 'grievances') return [
    { label: 'Reference', value: (row) => row.referenceNumber }, { label: 'Severity', value: (row) => row.severity }, { label: 'Status', value: (row) => row.status }, { label: 'Task', value: (row) => row.task?.title }, { label: 'Raised by', value: (row) => row.raisedBy?.name }, { label: 'Routed role', value: (row) => row.routedToRole }, { label: 'Assigned user', value: (row) => row.routedTo?.name }, { label: 'SLA due', value: (row) => row.slaDueAt?.toISOString?.() || '' }, { label: 'Escalated at', value: (row) => row.escalatedAt?.toISOString?.() || '' }, { label: 'Created', value: (row) => row.createdAt?.toISOString?.() || '' },
  ];
  if (type === 'closures') return [
    { label: 'Reference', value: (row) => row.referenceNumber }, { label: 'Type', value: (row) => row.type }, { label: 'Severity', value: (row) => row.severity }, { label: 'Task', value: (row) => row.task?.title }, { label: 'Closed at', value: (row) => row.closedAt?.toISOString?.() || '' }, { label: 'Closed by', value: (row) => row.closedBy?.name }, { label: 'Verification note', value: (row) => row.verificationNote }, { label: 'Created', value: (row) => row.createdAt?.toISOString?.() || '' },
  ];
  if (type === 'escalations') return [
    { label: 'Reference', value: (row) => row.referenceNumber }, { label: 'Task', value: (row) => row.task?.title }, { label: 'Status', value: (row) => row.status }, { label: 'Severity', value: (row) => row.severity }, { label: 'Escalated at', value: (row) => row.escalatedAt?.toISOString?.() || '' }, { label: 'Overdue notified at', value: (row) => row.overdueNotifiedAt?.toISOString?.() || '' }, { label: 'SLA due', value: (row) => row.slaDueAt?.toISOString?.() || '' }, { label: 'Assigned user', value: (row) => row.routedTo?.name }, { label: 'Routed role', value: (row) => row.routedToRole },
  ];
  return [
    { label: 'Sequence', value: (row) => row.sequence }, { label: 'Timestamp', value: (row) => row.timestamp?.toISOString?.() || '' }, { label: 'Actor', value: (row) => row.actor?.name || row.actorName }, { label: 'Action', value: (row) => row.action }, { label: 'Entity type', value: (row) => row.entityType }, { label: 'Entity ID', value: (row) => row.entityId }, { label: 'Previous hash', value: (row) => row.prevHash }, { label: 'Hash', value: (row) => row.hash },
  ];
}

module.exports = { reportRows, toCsv, pdfBuffer, columnsFor, dateFilter, issueReportFilter, REPORT_TYPES, ISSUE_REPORT_RULES };
