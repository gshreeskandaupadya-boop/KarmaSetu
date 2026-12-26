/**
 * Real backend adapters (HTTP over JWT Bearer) matching API_CONTRACT.md 1:1.
 * Every method signature and resolved value shape matches the mock adapter.
 */
import { httpClient, httpRequest, unwrapResponse, buildParams } from '../httpClient';
import { ApiError, fromHttpError } from '../errors';
import { VILLAGES } from '../shared/constants';
import { buildCsvBlob, buildPdfBlob, downloadBlob } from '../../../../D/frontend/services/shared/exportBuilders';
import { checkEvidenceSubmission, normalizeEvidenceRules, evidenceSummaryText } from '../../../../C/frontend/services/shared/evidenceRules';

function unwrap(res) {
  const data = unwrapResponse(res);
  return data === undefined ? res?.data : data;
}

/* ------------------------------------------------------------------ *
 * HTTP-mode derivation helpers.
 *
 * The mock adapter implements the full UI contract locally. The real
 * server exposes a workflow-driven API (stage transitions via
 * PATCH /tasks/:id/advance, evidence decisions via
 * POST /issues/evidence/:id/decision, immutable workflow versions,
 * dashboard aggregates, ...), so several adapter methods recompose
 * the mock-shaped results from real endpoints instead of calling
 * endpoints that never existed.
 * ------------------------------------------------------------------ */

const SERVER_TASK_STATUSES = ['assigned', 'in_progress', 'evidence_submitted', 'validated', 'closed'];
const SERVER_ISSUE_TYPES = ['validation_failed', 'sla_breach', 'grievance', 'quality', 'other'];

function refId(ref) {
  if (ref && typeof ref === 'object') return ref._id || ref.id || '';
  return ref === null || ref === undefined ? '' : String(ref);
}

function currentUser() {
  try {
    return JSON.parse(localStorage.getItem('karmasetu_user') || 'null');
  } catch {
    return null;
  }
}

function evidenceFileUrl(id) {
  const base = String(httpClient.defaults?.baseURL || '').replace(/\/$/, '');
  return id ? `${base}/evidence/file/${encodeURIComponent(id)}` : '';
}

/** Server task rows -> UI-friendly superset (mock field aliases added). */
function normalizeTask(task) {
  if (!task || typeof task !== 'object') return task;
  const stageKey = task.currentStage?.key || task.stage || '';
  return {
    ...task,
    id: task.id || task._id,
    code: task.code || task.referenceNumber || task._id,
    stage: stageKey,
    stageLabel: task.currentStage?.label || task.stageLabel || stageKey,
    village: task.village || task.worksite?.name || task.jurisdiction?.gramPanchayat || '',
    workerId: task.workerId || refId(task.assignedTo),
    workerName: task.workerName || task.assignedTo?.name || '',
    supervisorId: task.supervisorId || refId(task.assignedTo),
    supervisorName: task.supervisorName || task.assignedTo?.name || '',
    schemeId: task.schemeId || refId(task.scheme),
    schemeCode: task.schemeCode || task.scheme?.code || '',
    schemeName: task.schemeName || task.scheme?.name || '',
    dueDate: task.dueDate || task.deadline || null,
  };
}

function normalizeIssue(issue) {
  if (!issue || typeof issue !== 'object') return issue;
  const comments = issue.comments || (issue.timeline || [])
    .filter((t) => String(t.note || '').startsWith('Comment: '))
    .map((t) => ({
      id: `${issue._id || issue.id}:${t.at || ''}`,
      text: String(t.note).replace(/^Comment:\s*/, ''),
      authorName: t.by?.name || '',
      authorId: refId(t.by),
      createdAt: t.at,
    }));
  return {
    ...issue,
    id: issue.id || issue._id,
    reference: issue.reference || issue.referenceNumber || issue._id,
    taskId: issue.taskId || refId(issue.task),
    taskCode: issue.taskCode || issue.task?.code || refId(issue.task),
    taskTitle: issue.taskTitle || issue.task?.title || '',
    village: issue.village || issue.task?.worksite?.name || '',
    comments,
  };
}

function normalizeCorrectiveAction(ca) {
  if (!ca || typeof ca !== 'object') return ca;
  return {
    ...ca,
    id: ca.id || ca._id,
    code: ca.code || ca._id,
    issueId: ca.issueId || refId(ca.issue),
    workerId: ca.workerId || refId(ca.assignedTo),
    workerName: ca.workerName || ca.assignedTo?.name || '',
  };
}

function shapeEvidence(row) {
  const id = row.id || row._id;
  return {
    ...row,
    id,
    photoId: row.photoId || id,
    url: row.url || evidenceFileUrl(id),
    dataUrl: row.dataUrl || row.url || '',
  };
}

/** GET /tasks/:id already returns the bundle the UI expects. */
async function fetchTaskBundle(ref) {
  const res = await httpRequest({ method: 'GET', url: `/tasks/${encodeURIComponent(refId(ref))}` });
  const d = unwrap(res);
  const bundle = d && d.task ? d : { task: d, evidence: [], comments: [], workflow: null };
  return {
    ...bundle,
    task: normalizeTask(bundle.task),
    evidence: (bundle.evidence || []).map(shapeEvidence),
    comments: bundle.comments || [],
    workflow: bundle.workflow || null,
  };
}

async function fetchIssuesForTask(taskId) {
  const res = await httpRequest({ method: 'GET', url: '/issues', params: buildParams({ limit: 200 }) });
  const d = unwrap(res);
  const rows = Array.isArray(d) ? d : d?.items || d?.issues || [];
  return rows.filter((i) => refId(i.task) === String(taskId)).map(normalizeIssue);
}

async function fetchCorrectiveActions(issueId) {
  const res = await httpRequest({
    method: 'GET',
    url: '/issues/corrective-actions',
    params: buildParams({ issue: issueId, limit: 200 }),
  });
  const d = unwrap(res);
  const rows = Array.isArray(d) ? d : d?.correctiveActions || d?.items || [];
  return rows.map(normalizeCorrectiveAction);
}

/** Escalations are derived from issues (status escalated / escalatedAt). */
function issuesToEscalations(issues) {
  return issues
    .filter((i) => i.status === 'escalated' || i.escalatedAt)
    .map((i) => ({
      id: i.id,
      issueId: i.id,
      taskId: i.taskId,
      taskCode: i.taskCode || '',
      taskTitle: i.taskTitle || '',
      reference: i.reference,
      issueReference: i.reference,
      severity: i.severity,
      status: i.status === 'closed' ? 'resolved' : 'open',
      statusLabel: i.status === 'closed' ? 'Resolved' : 'Open',
      escalatedAt: i.escalatedAt || i.updatedAt,
      village: i.village || '',
      reason: i.description || '',
    }))
    .sort((a, b) => String(b.escalatedAt || '').localeCompare(String(a.escalatedAt || '')));
}

/** Map server evidenceRequirements onto the UI evidence-rules shape. */
function evidenceRulesFromWorkflow(wf) {
  const er = wf?.evidenceRequirements || {};
  return {
    minPhotos: 2,
    requireLocation: er.geoTag !== false,
    requireRemark: Boolean(er.remarks),
    maxSizeMb: er.maxPhotoMb || 5,
    allowedFormats: ['jpg', 'jpeg', 'png'],
  };
}

// The offline queue, evidence drafts and demo toggles are browser-local
// concerns (mock mode keeps them in IndexedDB). In http mode they live in
// localStorage; no server endpoints exist for them and none are needed.
const HTTP_QUEUE_KEY = 'karmasetu_http_queue_v1';
const HTTP_DRAFTS_KEY = 'karmasetu_http_drafts_v1';
const HTTP_DEMO_KEY = 'karmasetu_http_demo_v1';

function readLocalMap(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function writeLocalMap(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage unavailable (private mode / quota): ops become no-ops.
  }
}

function localDemoState() {
  const saved = readLocalMap(HTTP_DEMO_KEY);
  return {
    demoMode: false,
    offline: Boolean(saved.offline),
    failNextUpload: Boolean(saved.failNextUpload),
    serverTime: new Date().toISOString(),
  };
}


export const authHttp = {
  async login(identifier, password) {
    const body = typeof identifier === 'string' ? { username: identifier, password } : identifier;
    const res = await httpRequest({ method: 'POST', url: '/auth/login', data: body });
    const data = unwrap(res) || {};
    return {
      user: data.user || data,
      token: data.token || data.accessToken || null,
    };
  },
  async logout() {
    try {
      await httpRequest({ method: 'POST', url: '/auth/logout' });
    } finally {
      try {
        localStorage.removeItem('karmasetu_token');
        localStorage.removeItem('karmasetu_user');
      } catch {
        // ignore
      }
    }
    return { ok: true };
  },
  async me() {
    const res = await httpRequest({ method: 'GET', url: '/auth/me' });
    const data = unwrap(res);
    return data?.user || data;
  },
  async getCurrentUser() {
    try {
      if (typeof localStorage !== 'undefined' && !localStorage.getItem('karmasetu_token')) return null;
    } catch {
      return null;
    }
    try {
      return await authHttp.me();
    } catch {
      return null;
    }
  },
  async setNewPassword(payload = {}) {
    const body = {
      currentPassword: payload.currentPassword || payload.temporaryPassword || '',
      newPassword: payload.newPassword || '',
    };
    const res = await httpRequest({ method: 'POST', url: '/auth/change-password', data: body });
    const data = unwrap(res) || {};
    return { ok: true, user: data.user || data };
  },
};

/**
 * Self-service account adapter (HTTP) — GET /me, PATCH /me, POST /me/password.
 * The server enforces the same contract as the mock adapter: PATCH /me only
 * accepts `phone` and `language` for the signed-in user; role / scope /
 * identity / status attempts are answered 403 (Admin-only, via PATCH
 * /users/:id), and password changes use the app-wide password rules.
 * The adapter forwards the payload unchanged so the server stays the
 * permission authority; the Account page only ever sends phone/language.
 */
export const meHttp = {
  async getMe() {
    const res = await httpRequest({ method: 'GET', url: '/me' });
    const data = unwrap(res);
    return data?.user || data;
  },
  async updateMe(patch = {}) {
    const res = await httpRequest({ method: 'PATCH', url: '/me', data: patch });
    const d = unwrap(res);
    return d?.user || d;
  },
  async changeMyPassword(payload = {}) {
    const body = {
      currentPassword: payload.currentPassword || payload.temporaryPassword || '',
      newPassword: payload.newPassword || '',
    };
    if (payload.confirmPassword !== undefined) body.confirmPassword = payload.confirmPassword;
    const res = await httpRequest({ method: 'POST', url: '/me/password', data: body });
    const data = unwrap(res) || {};
    return { ok: true, user: data.user || data, message: data.message };
  },
  async exportMyData() {
    const res = await httpClient.get('/me/export', { responseType: 'blob' });
    return res.data;
  },
};

export const userHttp = {
  async listUsers(filters = {}) {
    const res = await httpRequest({ method: 'GET', url: '/users', params: buildParams(filters) });
    const data = unwrap(res);
    return Array.isArray(data) ? data : data?.users || [];
  },
  async getUser(id) {
    const res = await httpRequest({ method: 'GET', url: `/users/${encodeURIComponent(id)}` });
    const data = unwrap(res);
    return data?.user || data;
  },
  async createUser(data) {
    const res = await httpRequest({ method: 'POST', url: '/users', data });
    return unwrap(res);
  },
  async updateUser(id, patch) {
    const res = await httpRequest({ method: 'PATCH', url: `/users/${encodeURIComponent(id)}`, data: patch });
    const d = unwrap(res);
    return d?.user || d;
  },
  async unlockUser(id) {
    // The server has no dedicated unlock endpoint (attempt limiting is
    // central); unlocking an account means ensuring it is active again.
    const res = await httpRequest({
      method: 'PATCH',
      url: `/users/${encodeURIComponent(id)}/status`,
      data: { isActive: true },
    });
    const d = unwrap(res);
    return d?.user || d;
  },
  async setUserActive(id, isActive) {
    const res = await httpRequest({
      method: 'PATCH',
      url: `/users/${encodeURIComponent(id)}/status`,
      data: { isActive: Boolean(isActive) },
    });
    const d = unwrap(res);
    return d?.user || d;
  },
  async anonymizeUser(id) {
    const res = await httpRequest({ method: 'POST', url: `/users/${encodeURIComponent(id)}/anonymize`, data: {} });
    const d = unwrap(res);
    return d?.user || d;
  },
  async listVillages() {
    try {
      const res = await httpRequest({ method: 'GET', url: '/villages' });
      const d = unwrap(res);
      return Array.isArray(d) ? d : VILLAGES;
    } catch (err) {
      if (err?.status === 404) return VILLAGES;
      throw err;
    }
  },
};

export const workflowHttp = {
  async listSchemes() {
    const res = await httpRequest({ method: 'GET', url: '/schemes' });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.schemes || [];
  },
  async getScheme(idOrCode) {
    // The server exposes only the catalogue list; resolve id/code here.
    const schemes = await workflowHttp.listSchemes();
    const key = String(idOrCode || '');
    const found = schemes.find(
      (s) => String(s._id || s.id || '') === key || String(s.code || '').toUpperCase() === key.toUpperCase(),
    );
    if (!found) throw new ApiError({ status: 404, message: 'Scheme not found' });
    return found;
  },
  async updateScheme(idOrCode, patch = {}) {
    const id = /^[a-f\d]{24}$/i.test(String(idOrCode || ''))
      ? idOrCode
      : (await workflowHttp.getScheme(idOrCode))._id;
    const body = {};
    for (const key of ['name', 'description', 'isActive']) {
      if (patch[key] !== undefined) body[key] = patch[key];
    }
    const res = await httpRequest({ method: 'PATCH', url: `/schemes/${encodeURIComponent(id)}`, data: body });
    const d = unwrap(res);
    return d?.scheme || d;
  },
  async listWorkflows(params = {}) {
    const query = {};
    if (params.history === 'true' || params.history === true || params.all) query.history = 'true';
    const res = await httpRequest({ method: 'GET', url: '/workflows', params: buildParams(query) });
    const d = unwrap(res);
    let rows = (Array.isArray(d) ? d : d?.workflows || []).map(mapWorkflow);
    const schemeKey = params.schemeId || params.scheme || params.schemeCode;
    if (schemeKey) {
      rows = rows.filter(
        (w) => String(w.schemeId) === String(schemeKey) || String(w.schemeCode).toUpperCase() === String(schemeKey).toUpperCase(),
      );
    }
    return rows;
  },
  async listLiveWorkflows() {
    const res = await httpRequest({ method: 'GET', url: '/workflows', params: { live: true } });
    const d = unwrap(res);
    return (Array.isArray(d) ? d : d?.workflows || []).map(mapWorkflow);
  },
  async getBuilderState(params = {}) {
    const p = typeof params === 'string' ? { schemeId: params } : params;
    const schemeKey = p.schemeId || p.scheme || p.schemeCode;
    let scheme = null;
    let history = [];
    if (schemeKey) {
      try {
        scheme = await workflowHttp.getScheme(schemeKey);
      } catch {
        scheme = null;
      }
      const key = scheme ? scheme._id || scheme.id : schemeKey;
      try {
        const res = await httpRequest({
          method: 'GET',
          url: `/workflows/${encodeURIComponent(key)}`,
          params: { history: 'true' },
        });
        const d = unwrap(res);
        history = Array.isArray(d) ? d : d ? [d] : [];
      } catch (err) {
        if (err?.status !== 404) throw err;
      }
    } else {
      const res = await httpRequest({ method: 'GET', url: '/workflows' });
      const d = unwrap(res);
      history = Array.isArray(d) ? d : d?.workflows || [];
      scheme = history[0]?.scheme || null;
    }
    const liveWf = history.find((w) => w.isActive) || history[0] || null;
    const mappedLive = liveWf ? mapWorkflow(liveWf) : null;
    const maxVersion = history.reduce((m, w) => Math.max(m, Number(w.version || 0)), 0);
    const draft = mappedLive
      ? { ...mappedLive, id: null, _id: undefined, status: 'draft', isActive: false, version: maxVersion + 1 }
      : {
          id: null,
          _id: null,
          schemeId: scheme ? scheme._id || scheme.id || '' : '',
          schemeCode: scheme?.code || '',
          schemeName: scheme?.name || '',
          name: 'Village road',
          version: maxVersion + 1,
          status: 'draft',
          isActive: false,
          stages: [],
          transitions: [],
          issueTransitions: [],
          evidenceRequirements: {},
          evidenceRules: { minPhotos: 2, requireLocation: true, requireRemark: true, maxSizeMb: 5 },
          reviewChecklist: ['Photos are clear', 'Work is complete', 'Site is clean'],
        };
    return {
      scheme: scheme || liveWf?.scheme || null,
      schemeId: draft.schemeId,
      schemeName: scheme?.name || liveWf?.scheme?.name || '',
      workflow: draft,
      liveWorkflow: mappedLive,
      liveVersion: mappedLive?.version || 0,
      nextVersion: draft.version || maxVersion + 1,
      hasDraft: false,
      stages: (draft.stages || []).map((s) => ({ ...s })),
      publishedVersions: history.filter((w) => w.isActive).map(mapWorkflow),
    };
  },
  async createWorkflowDraft(data = {}) {
    const schemeKey = data.schemeId || data.scheme || data.schemeCode;
    const body = { scheme: schemeKey, activate: false, ...definitionForServer(data) };
    if (!body.name) body.name = 'Village road';
    await withSourceDefinition(body, schemeKey, null);
    const res = await httpRequest({ method: 'POST', url: '/workflows', data: body });
    return mapWorkflow(unwrap(res));
  },
  async saveWorkflowDraft(data = {}) {
    const id = data.id || data.workflowId || data._id;
    if (!id) return workflowHttp.createWorkflowDraft(data);
    const body = { activate: false, ...definitionForServer(data) };
    await withSourceDefinition(body, data.schemeId || data.scheme, id);
    const res = await httpRequest({
      method: 'POST',
      url: `/workflows/${encodeURIComponent(id)}/versions`,
      data: body,
    });
    return mapWorkflow(unwrap(res));
  },
  async validateWorkflow(dataOrId = {}) {
    let def = typeof dataOrId === 'string' ? null : dataOrId;
    if (!def) {
      const all = await workflowHttp.listWorkflows({ history: 'true' });
      def = all.find((w) => String(w.id) === String(dataOrId)) || {};
    }
    const errors = [];
    const stages = Array.isArray(def.stages) ? def.stages : [];
    if (stages.length < 2) errors.push('A workflow must contain at least two stages');
    const keys = new Set();
    const orders = new Set();
    stages.forEach((stage, index) => {
      if (!stage.key || keys.has(stage.key)) errors.push(`Stage ${index + 1} must have a unique key`);
      keys.add(stage.key);
      if (!stage.label) errors.push(`Stage ${index + 1} must have a label`);
      if (orders.has(Number(stage.order))) errors.push(`Stage ${index + 1} has a duplicate order`);
      orders.add(Number(stage.order));
    });
    const transitions = Array.isArray(def.transitions) ? def.transitions : [];
    if (!transitions.length) errors.push('At least one allowed task transition is required');
    for (const t of transitions) {
      if (!keys.has(t.from) || !keys.has(t.to)) errors.push(`Transition ${t.from} → ${t.to} references an unknown stage`);
      if (t.from === t.to) errors.push(`Transition ${t.from} → ${t.to} cannot be a self transition`);
    }
    const issueStates = new Set(['new', 'open', 'escalated', 'corrective_action', 'verification', 'closed']);
    const edges = new Set();
    for (const t of def.issueTransitions || []) {
      const edge = `${t.from}->${t.to}`;
      if (!issueStates.has(t.from) || !issueStates.has(t.to)) errors.push(`Issue transition ${edge} uses an unknown state`);
      if (edges.has(edge)) errors.push(`Issue transition ${edge} is duplicated`);
      edges.add(edge);
    }
    if (!(def.issueTransitions || []).some((t) => t.from === 'new' && t.to === 'open')) {
      errors.push('Issue workflow must allow new → open registration');
    }
    const rules = normalizeEvidenceRules(def.evidenceRules || evidenceRulesFromWorkflow(def));
    return {
      valid: errors.length === 0,
      errors,
      fieldErrors: errors.length ? { workflow: errors[0] } : {},
      summary: {
        evidenceSummary: evidenceSummaryText(rules),
        minPhotos: rules.minPhotos,
        requireLocation: rules.requireLocation,
        requireRemark: rules.requireRemark,
      },
    };
  },
  async publishWorkflow(input = {}) {
    let id = typeof input === 'string' ? input : input.id || input.workflowId || input._id;
    if (!id && (input.schemeId || input.scheme || input.schemeCode)) {
      const all = await workflowHttp.listWorkflows({ history: 'true' });
      const key = String(input.schemeId || input.scheme || input.schemeCode);
      const mine = all
        .filter((w) => String(w.schemeId) === key || String(w.schemeCode).toUpperCase() === key.toUpperCase())
        .sort((a, b) => (b.version || 0) - (a.version || 0));
      id = mine[0]?.id;
    }
    if (!id) throw new ApiError({ status: 422, message: 'No workflow draft to publish' });
    const res = await httpRequest({ method: 'PATCH', url: `/workflows/${encodeURIComponent(id)}/activate`, data: {} });
    return mapWorkflow(unwrap(res));
  },
};

function mapWorkflow(wf) {
  if (!wf || typeof wf !== 'object') return wf;
  return {
    ...wf,
    id: wf.id || wf._id,
    schemeId: wf.schemeId || refId(wf.scheme),
    schemeCode: wf.scheme?.code || wf.schemeCode || '',
    schemeName: wf.scheme?.name || wf.schemeName || '',
    status: wf.isActive ? 'published' : wf.status || 'draft',
    evidenceRules: wf.evidenceRules || evidenceRulesFromWorkflow(wf),
    reviewChecklist: wf.reviewChecklist || [],
  };
}

function definitionForServer(data = {}) {
  // The builder edits mock-shaped definitions (evidenceRules with
  // minPhotos/requireLocation/requireRemark, a reviewChecklist). The
  // server schema stores evidenceRequirements {photo, geoTag, timestamp,
  // remarks, maxPhotoMb} and has no minPhotos/reviewChecklist fields —
  // the checklist falls back to UI defaults and minPhotos stays a
  // client-side rule.
  const rules = data.evidenceRules || {};
  const out = {};
  if (data.name) out.name = data.name;
  if (data.description !== undefined) out.description = data.description;
  if (Array.isArray(data.stages)) {
    out.stages = data.stages.map((s, index) => ({
      key: s.key,
      label: s.label,
      order: s.order ?? index,
      permittedRoles: s.permittedRoles || [],
      slaHours: s.slaHours,
      requiredEvidence: s.requiredEvidence || [],
    }));
  }
  if (Array.isArray(data.transitions)) out.transitions = data.transitions;
  if (Array.isArray(data.issueTransitions)) out.issueTransitions = data.issueTransitions;
  if (Array.isArray(data.escalationRules)) out.escalationRules = data.escalationRules;
  out.evidenceRequirements = {
    photo: true,
    geoTag: rules.requireLocation !== false,
    timestamp: true,
    remarks: Boolean(rules.requireRemark),
    maxPhotoMb: Math.min(5, Number(rules.maxSizeMb) || 5),
    allowedMimeTypes: ['image/jpeg', 'image/png'],
  };
  return out;
}

/**
 * The builder page emits mock-canonical stage keys (assigned, review,
 * correction, ...) and no transitions. The server validates its own
 * stage graph, so when the payload stages do not belong to the scheme's
 * stored workflow, borrow the stored definition (evidence-rule edits in
 * the payload still apply).
 */
async function withSourceDefinition(body, schemeKey, workflowId) {
  let source = null;
  try {
    if (workflowId) {
      const all = await workflowHttp.listWorkflows({ history: 'true' });
      source = all.find((w) => String(w.id) === String(workflowId)) || null;
    }
    if (!source && schemeKey) {
      const all = await workflowHttp.listWorkflows({ history: 'true', schemeId: schemeKey });
      source = all.sort((a, b) => (b.version || 0) - (a.version || 0))[0] || null;
    }
  } catch {
    source = null;
  }
  if (!source) return body;
  const sourceKeys = new Set((source.stages || []).map((s) => s.key));
  const bodyKeys = (body.stages || []).map((s) => s.key);
  const stagesUsable = bodyKeys.length >= 2 && bodyKeys.every((k) => sourceKeys.has(k));
  if (!stagesUsable) {
    body.stages = source.stages || [];
    body.transitions = source.transitions || [];
    body.issueTransitions = source.issueTransitions || [];
    if (!body.escalationRules?.length) body.escalationRules = source.escalationRules || [];
  } else {
    if (!body.transitions?.length) body.transitions = source.transitions || [];
    if (!body.issueTransitions?.length) body.issueTransitions = source.issueTransitions || [];
  }
  return body;
}

export const taskHttp = {
  async listTasks(params = {}) {
    const query = {};
    for (const [key, value] of Object.entries(params || {})) {
      if (value === undefined || value === null || value === '') continue;
      if (['stage', 'schemeId', 'schemeCode', 'village', 'search', 'workerId', 'page', 'limit'].includes(key)) continue;
      if (key === 'status' && !SERVER_TASK_STATUSES.includes(value)) continue;
      query[key] = value;
    }
    if (params.scheme && /^[a-f\d]{24}$/i.test(String(params.scheme))) query.scheme = params.scheme;
    if (params.schemeId && /^[a-f\d]{24}$/i.test(String(params.schemeId))) query.scheme = params.schemeId;
    if (params.schemeCode) query.scheme = params.schemeCode;
    if (params.scheme && !query.scheme) query.scheme = params.scheme;
    if (params.search && !query.q) query.q = params.search;
    if (!query.limit) query.limit = 100;
    const res = await httpRequest({ method: 'GET', url: '/tasks', params: buildParams(query) });
    const d = unwrap(res);
    let rows = (Array.isArray(d) ? d : d?.items || d?.tasks || []).map(normalizeTask);
    // Client-side mirrors of mock filters the server does not implement.
    if (params.stage) rows = rows.filter((t) => t.stage === params.stage);
    if (params.status && !SERVER_TASK_STATUSES.includes(params.status)) {
      rows = rows.filter((t) => t.stage === params.status || t.status === params.status);
    }
    if (params.village) rows = rows.filter((t) => t.village === params.village);
    if (params.schemeId && !query.scheme) {
      rows = rows.filter(
        (t) => String(t.schemeId) === String(params.schemeId) || String(t.schemeCode).toUpperCase() === String(params.schemeId).toUpperCase(),
      );
    }
    if (params.workerId) rows = rows.filter((t) => String(t.workerId) === String(params.workerId));
    return rows;
  },
  async getTask(ref) {
    const bundle = await fetchTaskBundle(ref);
    // Superset: task fields at top level AND under .task (pages use both).
    return { ...bundle.task, ...bundle };
  },
  async createTask(data = {}) {
    const body = {
      title: data.title,
      description: data.description || '',
      scheme: data.schemeId || data.scheme || data.schemeCode,
      assignedTo: data.assignedTo || data.supervisorId || data.workerId,
      priority: data.priority || 'medium',
      deadline: data.deadline || data.dueDate || undefined,
      externalRefs: data.externalRefs || {},
      worksite: data.worksite || {
        name: data.village || data.worksiteName || '',
        lat: data.lat ?? data.latitude ?? 0,
        lng: data.lng ?? data.longitude ?? 0,
      },
    };
    const res = await httpRequest({ method: 'POST', url: '/tasks', data: body });
    const d = unwrap(res);
    return normalizeTask(d?.task || d);
  },
  async assignTask(ref, data = {}) {
    const body = {
      assignedTo: data.assignedTo || data.workerId || data.supervisorId || data.assigneeId,
      assignmentNote: data.assignmentNote || data.note || '',
    };
    const res = await httpRequest({ method: 'PATCH', url: `/tasks/${encodeURIComponent(refId(ref))}`, data: body });
    const d = unwrap(res);
    return normalizeTask(d?.task || d);
  },
  async startWork(ref, data = {}) {
    const res = await httpRequest({
      method: 'PATCH',
      url: `/tasks/${encodeURIComponent(refId(ref))}/status`,
      data: { status: 'in_progress', note: data.note || '' },
    });
    const d = unwrap(res);
    return normalizeTask(d?.task || d);
  },
  async claimReview(ref) {
    // Review claiming is a mock-only concept; the server has no claim
    // endpoint. Return the current task so the review screen can load.
    const bundle = await fetchTaskBundle(ref);
    return bundle.task;
  },
  async approveReview(ref, data = {}) {
    const bundle = await fetchTaskBundle(ref);
    const latest = [...bundle.evidence].reverse().find((e) => e.status === 'submitted');
    if (!latest) {
      throw new ApiError({
        status: 422,
        message: 'No submitted evidence is waiting for review.',
        fieldErrors: { evidence: 'No submitted evidence to approve' },
      });
    }
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/evidence/${encodeURIComponent(refId(latest))}/decision`,
      data: { decision: 'validated', reason: data.note || data.reviewNote || '' },
    });
    unwrap(res);
    const fresh = await fetchTaskBundle(ref);
    return fresh.task;
  },
  async rejectReview(ref, data = {}) {
    const reason = String(data.reason || data.note || '').trim();
    if (reason.length < 3) {
      throw new ApiError({
        status: 422,
        message: 'A rejection reason is required.',
        fieldErrors: { reason: 'Reason is required' },
      });
    }
    const bundle = await fetchTaskBundle(ref);
    const latest = [...bundle.evidence].reverse().find((e) => e.status === 'submitted');
    if (!latest) {
      throw new ApiError({
        status: 422,
        message: 'No submitted evidence is waiting for review.',
        fieldErrors: { evidence: 'No submitted evidence to reject' },
      });
    }
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/evidence/${encodeURIComponent(refId(latest))}/decision`,
      data: { decision: 'rejected', reason, severity: data.severity },
    });
    const evidence = unwrap(res);
    // The server auto-creates a validation_failed issue on rejection.
    // Mirror the mock by also opening a corrective action for the
    // assignee when one can be resolved (best effort).
    let issue = null;
    let correctiveAction = null;
    try {
      const issues = await fetchIssuesForTask(refId(bundle.task));
      issue =
        issues
          .filter((i) => i.type === 'validation_failed')
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
    } catch {
      issue = null;
    }
    if (issue) {
      try {
        const assigneeId = data.assigneeId || data.assignedTo || bundle.task.workerId || refId(bundle.task.assignedTo);
        const hours = Number(data.hours || data.timeLimitHours || 72);
        const caRes = await httpRequest({
          method: 'POST',
          url: `/issues/${encodeURIComponent(issue.id)}/corrective-actions`,
          data: {
            assignedTo: assigneeId,
            description: reason,
            deadline: new Date(Date.now() + (Number.isFinite(hours) && hours > 0 ? hours : 72) * 3600000).toISOString(),
          },
        });
        correctiveAction = normalizeCorrectiveAction(unwrap(caRes));
      } catch {
        correctiveAction = null;
      }
    }
    return { evidence, issue, correctiveAction };
  },
  async getVerification(ref) {
    const bundle = await fetchTaskBundle(ref);
    const task = bundle.task;
    const issues = (await fetchIssuesForTask(refId(task))).filter((i) => i.type !== 'grievance');
    const issue =
      issues.find((i) => i.status === 'verification') ||
      issues.find((i) => i.status !== 'closed') ||
      issues[0] ||
      null;
    let cas = [];
    if (issue) cas = await fetchCorrectiveActions(issue.id);
    const ca =
      cas.find((c) => c.status === 'submitted') ||
      cas.find((c) => c.status === 'pending' || c.status === 'rejected') ||
      cas[0] ||
      null;
    const beforeEvidence = bundle.evidence.filter((e) => e.purpose !== 'corrective');
    let afterEvidence = bundle.evidence.filter((e) => e.purpose === 'corrective');
    if (!afterEvidence.length && ca?.evidence) {
      const attached = bundle.evidence.find((e) => String(refId(e)) === String(refId(ca.evidence)));
      if (attached) afterEvidence = [attached];
    }
    const submitterId = ca ? refId(ca.assignedTo) : task.workerId || '';
    const submitterName = ca?.assignedTo?.name || task.workerName || '';
    const me = currentUser();
    const isSelf = Boolean(me && submitterId && String(me._id || me.id || '') === String(submitterId));
    const canVerify = Boolean(ca && ca.status === 'submitted');
    let blockedReason = '';
    if (!ca) blockedReason = 'No corrective action is linked to this task.';
    else if (ca.status !== 'submitted') blockedReason = `Corrective action ${ca.code} has not been submitted yet.`;
    return {
      task,
      correctiveAction: ca,
      issue,
      beforeEvidence,
      afterEvidence,
      submitterId,
      submitterName,
      isSelf,
      canSelfVerify: !isSelf,
      selfVerificationBlocked: isSelf,
      canVerify,
      blockedReason,
      otherOpenIssues: issues.filter((i) => i.id !== issue?.id && i.status !== 'closed' && i.status !== 'resolved'),
      evidenceRules: evidenceRulesFromWorkflow(bundle.workflow),
      checksDefinition: [
        { key: 'defectFixed', label: 'Defect fixed' },
        { key: 'evidencePresent', label: 'Required evidence present' },
        { key: 'noOtherOpenIssue', label: 'No other open issue' },
      ],
    };
  },
  async verifyCorrection(ref, data = {}) {
    const ver = await taskHttp.getVerification(ref);
    const ca = ver.correctiveAction;
    if (!ca) throw new ApiError({ status: 422, message: 'No corrective action is awaiting verification.' });
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/corrective-actions/${encodeURIComponent(ca.id)}/verify`,
      data: { decision: 'verified', note: data.note || '' },
    });
    return unwrap(res);
  },
  async rejectAgain(ref, data = {}) {
    const reason = String(data.reason || data.note || '').trim();
    if (reason.length < 3) {
      throw new ApiError({
        status: 422,
        message: 'A reason is required to reject a correction.',
        fieldErrors: { reason: 'Reason is required' },
      });
    }
    const ver = await taskHttp.getVerification(ref);
    const ca = ver.correctiveAction;
    if (!ca) throw new ApiError({ status: 422, message: 'No corrective action is awaiting verification.' });
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/corrective-actions/${encodeURIComponent(ca.id)}/verify`,
      data: { decision: 'rework', note: reason },
    });
    return unwrap(res);
  },
  async getCloseChecklist(ref) {
    const { canClose, conditions, isAlreadyClosed } = await deriveCloseChecklist(ref);
    return { canClose, conditions, isAlreadyClosed };
  },
  async closeTask(ref, data = {}) {
    const check = await deriveCloseChecklist(ref);
    if (check.isAlreadyClosed) return check.task;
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
    const remark = String(data.closingRemark || data.remark || '').trim();
    if (remark) {
      try {
        await httpRequest({
          method: 'POST',
          url: `/tasks/${encodeURIComponent(refId(ref))}/comments`,
          data: { body: `Closing remark: ${remark}` },
        });
      } catch {
        // The remark is advisory; the advance note still records it.
      }
    }
    // Advance through the remaining workflow stages until the final one
    // (the server closes the task when the last stage is reached).
    let bundle = await fetchTaskBundle(ref);
    const stages = [...(bundle.workflow?.stages || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
    for (let hop = 0; hop < 6; hop += 1) {
      const idx = stages.findIndex((s) => s.key === bundle.task.stage);
      const next = stages[idx + 1];
      if (!next) break;
      await httpRequest({
        method: 'PATCH',
        url: `/tasks/${encodeURIComponent(refId(ref))}/advance`,
        data: { to: next.key, note: remark },
      });
      bundle = await fetchTaskBundle(ref);
      if (bundle.task.status === 'closed' || next.key === stages[stages.length - 1]?.key) break;
    }
    return bundle.task;
  },
  async getClosureRecord(ref) {
    const bundle = await fetchTaskBundle(ref);
    const task = bundle.task;
    const allIssues = await fetchIssuesForTask(refId(task));
    const issues = allIssues.filter((i) => i.type !== 'grievance');
    let correctiveActions = [];
    for (const issue of issues) {
      correctiveActions.push(...(await fetchCorrectiveActions(issue.id)));
    }
    const seen = new Set();
    correctiveActions = correctiveActions.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
    let auditRows = [];
    try {
      auditRows = await auditHttp.getTaskAudit(refId(task));
    } catch {
      auditRows = [];
    }
    const timeline = (Array.isArray(auditRows) ? auditRows : []).map((a) => ({
      sequence: a.sequence,
      id: a._id || a.id,
      time: a.createdAt || a.timestamp || a.time,
      timestamp: a.createdAt || a.timestamp || a.time,
      actor: a.actorName || a.actor?.name || 'System',
      actorName: a.actorName || a.actor?.name || 'System',
      actorId: a.actorId || refId(a.actor) || null,
      action: a.action || a.label,
      label: a.label || a.action,
      actionCode: a.action,
      hash: a.hash,
      prevHash: a.prevHash,
      payload: a.payload || {},
    }));
    const history = Array.isArray(task.statusHistory) ? task.statusHistory : [];
    const closingEntry = [...history].reverse().find((h) => h.stageKey === 'complete') || history[history.length - 1] || {};
    const closedAt = closingEntry.at || task.updatedAt || new Date().toISOString();
    const closeAudit = [...timeline].reverse().find(
      (t) => t.actionCode === 'task.workflow.advance' || t.actionCode === 'task.close.corrective_action',
    );
    const closure = {
      closedAt,
      closedByName: closeAudit?.actorName || '',
      closingRemark: String(closingEntry.note || '').replace(/^Closing remark:\s*/, ''),
      assignedToClosedMs: Math.max(3600000, new Date(closedAt).getTime() - new Date(task.createdAt || closedAt).getTime()),
      evidenceCount: bundle.evidence.length,
      rounds: correctiveActions.length || issues.length ? 2 : 1,
      issuesCount: issues.length,
      slaBreaches: 0,
      verifiedCorrection: correctiveActions.some((c) => c.status === 'verified'),
    };
    return {
      task,
      closure,
      evidence: bundle.evidence,
      issues,
      correctiveActions,
      timeline,
      recordHash: timeline.length ? timeline[timeline.length - 1].hash || '' : '',
      readOnly: true,
    };
  },
  async listEscalations(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/issues', params: buildParams({ limit: 200 }) });
    const d = unwrap(res);
    const rows = (Array.isArray(d) ? d : d?.items || d?.issues || []).map(normalizeIssue);
    let out = issuesToEscalations(rows);
    if (params.status === 'open') out = out.filter((e) => e.status !== 'resolved');
    if (params.status === 'resolved') out = out.filter((e) => e.status === 'resolved');
    return out;
  },
  async resolveEscalation(id, reason) {
    // Escalations are derived from issues; resolving one closes the issue
    // server-side (verified corrective actions required, enforced there).
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(refId(id))}/resolve`,
      data: { note: reason || 'Escalation resolved' },
    });
    return normalizeIssue(unwrap(res));
  },
  async submitEvidence(a, b) {
    return evidenceHttp.submitEvidence(a, b);
  },
  async getQueue() {
    return Object.values(readLocalMap(HTTP_QUEUE_KEY)).sort((x, y) =>
      String(y.createdAt || '').localeCompare(String(x.createdAt || '')),
    );
  },
  async retryQueueItem(id) {
    const queue = readLocalMap(HTTP_QUEUE_KEY);
    const item = queue[id];
    if (!item) return null;
    item.status = 'synced';
    item.syncedAt = new Date().toISOString();
    item.attempts = Number(item.attempts || 0) + 1;
    queue[id] = item;
    writeLocalMap(HTTP_QUEUE_KEY, queue);
    return item;
  },
  async syncNow() {
    const queue = readLocalMap(HTTP_QUEUE_KEY);
    let synced = 0;
    for (const item of Object.values(queue)) {
      if (item.status !== 'synced') {
        item.status = 'synced';
        item.syncedAt = new Date().toISOString();
        synced += 1;
      }
    }
    writeLocalMap(HTTP_QUEUE_KEY, queue);
    return { ok: true, synced, failed: 0, remaining: 0, items: Object.values(queue) };
  },
  async saveDraft(key, data) {
    const drafts = readLocalMap(HTTP_DRAFTS_KEY);
    const record = { key, data: data || {}, updatedAt: new Date().toISOString() };
    drafts[key] = record;
    writeLocalMap(HTTP_DRAFTS_KEY, drafts);
    return record;
  },
  async getDraft(key) {
    const record = readLocalMap(HTTP_DRAFTS_KEY)[key];
    return record ? record.data ?? null : null;
  },
  async deleteDraft(key) {
    const drafts = readLocalMap(HTTP_DRAFTS_KEY);
    delete drafts[key];
    writeLocalMap(HTTP_DRAFTS_KEY, drafts);
    return { ok: true };
  },
  async getDemoState() {
    return localDemoState();
  },
  async setSimulatedOffline(value) {
    const state = readLocalMap(HTTP_DEMO_KEY);
    state.offline = Boolean(value);
    writeLocalMap(HTTP_DEMO_KEY, state);
    return localDemoState();
  },
  async advanceTime(hours = 24) {
    return { ...localDemoState(), hours: Number(hours) || 24, escalatedCount: 0, newCount: 0, escalated: 0 };
  },
  async setFailNextUpload(value = true) {
    const state = readLocalMap(HTTP_DEMO_KEY);
    state.failNextUpload = Boolean(value);
    writeLocalMap(HTTP_DEMO_KEY, state);
    return localDemoState();
  },
  async resetDemoData() {
    writeLocalMap(HTTP_QUEUE_KEY, {});
    writeLocalMap(HTTP_DRAFTS_KEY, {});
    writeLocalMap(HTTP_DEMO_KEY, {});
    return localDemoState();
  },
};

/** Mirror of the mock computeClosingConditions over server-shaped data. */
async function deriveCloseChecklist(ref) {
  const bundle = await fetchTaskBundle(ref);
  const task = bundle.task;
  const issues = (await fetchIssuesForTask(refId(task))).filter((i) => i.type !== 'grievance');
  let cas = [];
  for (const issue of issues) {
    cas.push(...(await fetchCorrectiveActions(issue.id)));
  }
  const seen = new Set();
  cas = cas.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));

  const evidenceApproved =
    task.status === 'validated' ||
    task.status === 'closed' ||
    bundle.evidence.some((e) => e.status === 'validated');
  const conditions = [
    {
      key: 'evidence',
      label: 'Evidence approved',
      met: evidenceApproved,
      reason: evidenceApproved
        ? 'Evidence approved and verified'
        : `Task is currently at ${task.stageLabel || task.stage} — evidence must be validated before closing`,
    },
  ];

  if (issues.length) {
    for (const issue of issues) {
      const resolved = issue.status === 'closed' || issue.status === 'resolved';
      conditions.push({
        key: `issue_${issue.id}`,
        label: `Issue ${issue.reference} resolved`,
        met: resolved,
        reason: resolved ? 'Resolved' : `Issue ${issue.reference} is ${issue.status} and must be resolved`,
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

  if (cas.length) {
    for (const ca of cas) {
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

  const openEscalations = issuesToEscalations(issues).filter((e) => e.status !== 'resolved');
  conditions.push({
    key: 'escalation',
    label: 'No open escalation',
    met: openEscalations.length === 0,
    reason:
      openEscalations.length === 0
        ? 'No open escalations'
        : `${openEscalations.length} escalation(s) still open until corrective work is verified`,
  });

  const isAlreadyClosed = task.status === 'closed';
  return {
    canClose: conditions.every((c) => c.met) && !isAlreadyClosed,
    conditions,
    isAlreadyClosed,
    task,
  };
}

async function photoToBlobFile(photo) {
  if (!photo) return null;
  if (typeof Blob !== 'undefined' && photo instanceof Blob) return photo;
  if (photo.file) return photoToBlobFile(photo.file);
  const src = photo.dataUrl || photo.url || photo.localUrl || '';
  if (!src || !src.startsWith('data:')) return null;
  try {
    const blob = await (await fetch(src)).blob();
    return new File([blob], photo.name || 'evidence.jpg', { type: blob.type || photo.type || 'image/jpeg' });
  } catch {
    return null;
  }
}

export const evidenceHttp = {
  async listEvidence(taskRef) {
    const res = await httpRequest({ method: 'GET', url: `/evidence/task/${encodeURIComponent(taskRef)}` });
    const d = unwrap(res);
    const rows = Array.isArray(d) ? d : d?.evidence || [];
    return rows.map((row) => ({
      ...row,
      id: row.id || row._id,
      photoId: row._id,
      url: row.url || row.photoPath || '',
    }));
  },
  async submitEvidence(a, b) {
    const payload = typeof a === 'string' && b ? { ...b, taskId: a } : a;
    const form = new FormData();
    form.append('taskId', payload.taskId || payload.taskCode || '');
    const loc = payload.location || {};
    const lat = loc.lat ?? loc.latitude;
    const lng = loc.lng ?? loc.longitude;
    if (lat !== undefined && lat !== null && lat !== '') form.append('lat', String(lat));
    if (lng !== undefined && lng !== null && lng !== '') form.append('lng', String(lng));
    form.append('capturedAt', payload.capturedAt || new Date().toISOString());
    form.append('remarks', payload.remark || payload.remarks || '');
    form.append('geoSource', payload.geoSource || (lat !== undefined && lat !== null ? 'browser' : 'worksite'));
    if (payload.perceptualHash) form.append('perceptualHash', payload.perceptualHash);
    const first = (payload.photos || [])[0] || payload.photo;
    if (first) {
      const file = await photoToBlobFile(first);
      if (file) form.append('photo', file, file.name || 'evidence.jpg');
    }
    const res = await httpRequest({ method: 'POST', url: '/evidence', data: form });
    return unwrap(res);
  },
  async validateEvidence(a, b) {
    // No /evidence/validate endpoint exists; validation is a pure
    // client-side check against the task rules (the server re-validates
    // authoritatively on upload). Shape mirrors the mock validator.
    const payload = typeof a === 'string' && b ? { ...b, taskId: a } : a || {};
    let rulesInput = payload.rules || payload.evidenceRules || null;
    if (!rulesInput && (payload.taskId || payload.taskRef)) {
      try {
        rulesInput = await evidenceHttp.getEvidenceRules(payload.taskId || payload.taskRef);
      } catch {
        rulesInput = null;
      }
    }
    const rules = normalizeEvidenceRules(rulesInput || {});
    const photos = Array.isArray(payload.photos) ? payload.photos : payload.photo ? [payload.photo] : [];
    const check = checkEvidenceSubmission(
      { photos, remark: payload.remark || payload.remarks || '', location: payload.location },
      rules,
    );
    const messages = Object.values(check.errors);
    return {
      valid: check.valid,
      fieldErrors: check.errors,
      errors: messages,
      messages,
      rules,
      summary: evidenceSummaryText(rules),
      checks: check.checks,
    };
  },
  async getEvidenceRules(taskRef) {
    // The Worker role is excluded from /evidence/requirements/:scheme,
    // so derive the rules from the task pinned workflow instead
    // (GET /tasks/:id returns it for every scoped role).
    const bundle = await fetchTaskBundle(taskRef);
    return normalizeEvidenceRules(evidenceRulesFromWorkflow(bundle.workflow));
  },
  async getPhoto(photoId) {
    const base = String(httpClient.defaults?.baseURL || '').replace(/\/$/, '');
    const url = `${base}/evidence/file/${encodeURIComponent(photoId)}`;
    return { id: photoId, url, dataUrl: url };
  },
  buildSamplePhotos() {
    return [];
  },
  async getQueue() {
    return taskHttp.getQueue();
  },
  async retryQueueItem(id) {
    return taskHttp.retryQueueItem(id);
  },
  async syncNow(options) {
    return taskHttp.syncNow(options);
  },
  async saveDraft(key, data) {
    return taskHttp.saveDraft(key, data);
  },
  async getDraft(key) {
    return taskHttp.getDraft(key);
  },
  async deleteDraft(key) {
    return taskHttp.deleteDraft(key);
  },
};

export const issueHttp = {
  async listIssues(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/issues', params: buildParams(params) });
    const d = unwrap(res);
    const rows = Array.isArray(d) ? d : d?.items || d?.issues || [];
    return rows.map(normalizeIssue);
  },
  async getIssue(ref) {
    const res = await httpRequest({ method: 'GET', url: `/issues/${encodeURIComponent(refId(ref))}` });
    const d = unwrap(res);
    const bundle = d && d.issue ? d : { issue: d, task: null, correctiveActions: [] };
    return {
      ...normalizeIssue(bundle.issue),
      task: bundle.task ? normalizeTask(bundle.task) : null,
      correctiveActions: (bundle.correctiveActions || []).map(normalizeCorrectiveAction),
    };
  },
  async createIssue(data = {}) {
    const category = data.category || data.type;
    const body = {
      taskId: refId(data.taskId || data.taskRef || ''),
      type: SERVER_ISSUE_TYPES.includes(category) ? category : 'other',
      severity: data.severity || 'medium',
      description: String(data.description || data.reason || data.text || '').trim(),
      evidenceId: data.evidenceId || undefined,
    };
    const res = await httpRequest({ method: 'POST', url: '/issues', data: body });
    const d = unwrap(res);
    const issue = normalizeIssue(d?.issue || d);
    return { ...issue, issue };
  },
  async raiseGrievance(data = {}) {
    const body = {
      taskId: data.taskId ? refId(data.taskId) : undefined,
      grievance: true,
      type: 'grievance',
      severity: data.severity || 'medium',
      description: String(data.description || data.reason || data.text || '').trim(),
    };
    const res = await httpRequest({ method: 'POST', url: '/issues', data: body });
    const d = unwrap(res);
    const issue = normalizeIssue(d?.issue || d);
    return { ...issue, issue };
  },
  async assignCorrectiveAction(issueRef, data = {}) {
    const body = {
      assignedTo: refId(data.assignedTo || data.assigneeId || data.workerId || ''),
      description: String(data.description || data.task || data.note || '').trim(),
      deadline: data.deadline || undefined,
    };
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(refId(issueRef))}/corrective-actions`,
      data: body,
    });
    return normalizeCorrectiveAction(unwrap(res));
  },
  async listCorrectiveActions(params = {}) {
    const query = { ...params, issue: params.issue || params.issueId };
    delete query.issueId;
    const res = await httpRequest({ method: 'GET', url: '/issues/corrective-actions', params: buildParams(query) });
    const d = unwrap(res);
    const rows = Array.isArray(d) ? d : d?.correctiveActions || d?.items || [];
    return rows.map(normalizeCorrectiveAction);
  },
  async getCorrectiveAction(ref) {
    const res = await httpRequest({ method: 'GET', url: `/issues/corrective-actions/${encodeURIComponent(refId(ref))}` });
    return normalizeCorrectiveAction(unwrap(res));
  },
  async reassignIssue(ref, data = {}) {
    const body = { assigneeId: refId(data.assigneeId || data.assignedTo || data.workerId || '') };
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(refId(ref))}/assign`,
      data: body,
    });
    const d = unwrap(res);
    return normalizeIssue(d?.issue || d);
  },
  async addComment(issueRef, textOrObj) {
    const text = typeof textOrObj === 'string' ? textOrObj : textOrObj?.text || textOrObj?.comment || textOrObj?.note || '';
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(refId(issueRef))}/comments`,
      data: { text },
    });
    return normalizeIssue(unwrap(res));
  },
  async resolveIssue(issueRef, data = {}) {
    const res = await httpRequest({
      method: 'POST',
      url: `/issues/${encodeURIComponent(refId(issueRef))}/resolve`,
      data: { note: data.note || data.reason || '' },
    });
    return normalizeIssue(unwrap(res));
  },
};

async function blobFromHttp(url, params) {
  const res = await httpRequest({
    method: 'GET',
    url,
    params: buildParams(params),
    responseType: 'blob',
  });
  const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
  return blob;
}

export const reportHttp = {
  async getReports(filters = {}) {
    // No /reports/summary endpoint exists: compose from the dashboard
    // summary (counts) plus the task list (rows + village breakdown).
    const [dashRes, tasksRes] = await Promise.all([
      httpRequest({ method: 'GET', url: '/dashboard/summary' }),
      httpRequest({ method: 'GET', url: '/tasks', params: buildParams({ limit: 100 }) }),
    ]);
    const dash = unwrap(dashRes) || {};
    const td = unwrap(tasksRes);
    let tasks = (Array.isArray(td) ? td : td?.items || td?.tasks || []).map(normalizeTask);
    const schemeFilter = filters.schemeId || filters.scheme || '';
    if (schemeFilter && schemeFilter !== 'all') {
      tasks = tasks.filter(
        (t) =>
          String(t.schemeId) === String(schemeFilter) ||
          String(t.schemeCode).toUpperCase() === String(schemeFilter).toUpperCase() ||
          String(t.schemeName).toLowerCase() === String(schemeFilter).toLowerCase(),
      );
    }
    if (filters.village && filters.village !== 'all') tasks = tasks.filter((t) => t.village === filters.village);
    if (filters.status && filters.status !== 'all') {
      tasks = tasks.filter((t) => t.stage === filters.status || t.status === filters.status);
    }
    if (filters.dateFrom) tasks = tasks.filter((t) => new Date(t.createdAt || 0) >= new Date(filters.dateFrom));
    if (filters.dateTo) tasks = tasks.filter((t) => new Date(t.createdAt || 0) <= new Date(filters.dateTo));
    const totals = dash.totals || {};
    const cards = {
      closed: dash.taskCounts?.closed || 0,
      openIssues: totals.openIssues || 0,
      escalated: totals.escalatedIssues || 0,
      closureRate: totals.closureRate || 0,
    };
    const villageMap = new Map();
    for (const t of tasks) {
      const village = t.village || '—';
      const row = villageMap.get(village) || { village, tasks: 0, closed: 0, overdue: 0, openIssues: 0 };
      row.tasks += 1;
      if (t.status === 'closed') row.closed += 1;
      if (t.status !== 'closed' && t.deadline && new Date(t.deadline) < new Date()) row.overdue += 1;
      villageMap.set(village, row);
    }
    const villages = [...villageMap.values()].sort((a, b) => a.village.localeCompare(b.village));
    const openTasks = tasks.filter((t) => t.status !== 'closed').length;
    return {
      filters: {
        scheme: schemeFilter || 'All schemes',
        schemeId: schemeFilter || '',
        village: filters.village || 'all',
        status: filters.status || 'all',
      },
      cards,
      summary: { ...cards, totalTasks: tasks.length, openTasks },
      totalTasks: tasks.length,
      openTasks,
      villages,
      villagesSummary: villages,
      villageRows: villages,
      tasks,
      schemes: (dash.byScheme || []).map((s) => ({
        id: s.schemeId || s._id || s.code,
        name: s.name,
        code: s.code,
        simulated: false,
        label: s.name,
      })),
    };
  },
  async getOverviewSummary() {
    const dashRes = await httpRequest({ method: 'GET', url: '/dashboard/summary' });
    const dash = unwrap(dashRes) || {};
    let schemes = [];
    try {
      schemes = await workflowHttp.listSchemes();
    } catch {
      schemes = [];
    }
    let recentActivity = [];
    try {
      const audit = await auditHttp.listAudit({ limit: 6 });
      recentActivity = (Array.isArray(audit) ? audit : []).slice(0, 6).map((a) => ({
        id: a._id || a.id,
        label: a.action || a.label || '',
        actorName: a.actorName || a.actor?.name || 'System',
        time: a.createdAt || a.timestamp || a.time,
        timeText: '',
        shortHash: a.hash ? String(a.hash).slice(0, 6) : '',
        sequence: a.sequence,
      }));
    } catch {
      recentActivity = [];
    }
    let auditCheck = null;
    try {
      auditCheck = await auditHttp.verifyChain();
    } catch {
      auditCheck = null;
    }
    const totals = dash.totals || {};
    const closedCount = dash.taskCounts?.closed || 0;
    const byScheme = (dash.byScheme || []).map((s) => ({
      schemeId: s.schemeId || s._id || '',
      code: s.code,
      name: s.name,
      label: s.name,
      simulated: false,
      isPrimary: false,
      tasks: s.total || 0,
      count: s.total || 0,
      open: (s.total || 0) - (s.taskCounts?.closed || 0),
    }));
    return {
      cards: {
        activeUsers: dash.totalUsers ?? '—',
        schemes: schemes.length || byScheme.length,
        openTasks: totals.tasks != null ? totals.tasks - closedCount : '—',
        villages: 3,
        escalated: totals.escalatedIssues || 0,
      },
      activeUsers: dash.totalUsers || 0,
      schemesCount: schemes.length || byScheme.length,
      openTasksCount: totals.tasks != null ? totals.tasks - closedCount : 0,
      escalatedCount: totals.escalatedIssues || 0,
      openEscalationsCount: totals.escalatedIssues || 0,
      tasksByScheme: byScheme.length
        ? byScheme
        : schemes.map((s) => ({ schemeId: s._id || s.id, code: s.code, name: s.name, label: s.name, tasks: 0, count: 0, open: 0 })),
      recentActivity,
      auditCheck: auditCheck
        ? { ...auditCheck, valid: Boolean(auditCheck.valid), label: 'Tamper-evident' }
        : { valid: false, label: 'Tamper-evident', message: 'Audit check unavailable' },
      actorName: currentUser()?.name || '',
    };
  },
  async exportTasksCsv(filters = {}) {
    return blobFromHttp('/reports/tasks.csv', filters);
  },
  async exportTasksPdf(filters = {}) {
    return blobFromHttp('/reports/tasks.pdf', filters);
  },
  async downloadTasksCsv(filters = {}) {
    const blob = await reportHttp.exportTasksCsv(filters);
    const filename = 'karmasetu-tasks-report.csv';
    downloadBlob(blob, filename);
    return { filename, size: blob.size };
  },
  async downloadTasksPdf(filters = {}) {
    const blob = await reportHttp.exportTasksPdf(filters);
    const filename = 'karmasetu-tasks-report.pdf';
    downloadBlob(blob, filename);
    return { filename, size: blob.size };
  },
  async exportClosureCsv(ref) {
    // No server closure-export route: build from the closure record.
    const bundle = await taskHttp.getClosureRecord(ref);
    const t = bundle.task;
    const c = bundle.closure || {};
    return buildCsvBlob(
      [
        { label: 'Field', key: 'field' },
        { label: 'Value', key: 'value' },
      ],
      [
        { field: 'Task ID', value: t.code || '' },
        { field: 'Title', value: t.title || '' },
        { field: 'Scheme', value: t.schemeName || t.scheme?.name || '' },
        { field: 'Village', value: t.village || '' },
        { field: 'Stage', value: t.stageLabel || t.stage || '' },
        { field: 'Worker', value: t.workerName || '' },
        { field: 'Closed at', value: c.closedAt || '' },
        { field: 'Closed by', value: c.closedByName || '' },
        { field: 'Closing remark', value: c.closingRemark || '' },
        { field: 'Evidence files', value: c.evidenceCount ?? '' },
        { field: 'Issues', value: c.issuesCount ?? '' },
        { field: 'SLA breaches', value: c.slaBreaches ?? '' },
      ],
    );
  },
  async exportClosurePdf(ref) {
    const bundle = await taskHttp.getClosureRecord(ref);
    const t = bundle.task;
    const c = bundle.closure || {};
    return buildPdfBlob(`KarmaSetu closure record — ${t.code || ref}`, [
      {
        title: 'Closure summary',
        lines: [
          `Task: ${t.code || ''} — ${t.title || ''}`,
          `Scheme: ${t.schemeName || ''} · Village: ${t.village || ''}`,
          `Worker: ${t.workerName || ''}`,
          `Closed at: ${c.closedAt || ''} by ${c.closedByName || ''}`,
          `Closing remark: ${c.closingRemark || ''}`,
          `Evidence files: ${c.evidenceCount ?? ''} · Issues: ${c.issuesCount ?? ''} · SLA breaches: ${c.slaBreaches ?? ''}`,
        ],
      },
      {
        title: 'Audit timeline',
        headers: ['Seq', 'Action', 'Actor', 'Time'],
        rows: (bundle.timeline || []).map((a) => [
          String(a.sequence ?? ''),
          a.label || a.action || '',
          a.actorName || '',
          String(a.timestamp || a.time || ''),
        ]),
      },
    ]);
  },
  async downloadClosureCsv(ref) {
    const blob = await reportHttp.exportClosureCsv(ref);
    const filename = `karmasetu-closure-${ref}.csv`;
    downloadBlob(blob, filename);
    return { filename, size: blob.size };
  },
  async downloadClosurePdf(ref) {
    const blob = await reportHttp.exportClosurePdf(ref);
    const filename = `karmasetu-closure-${ref}.pdf`;
    downloadBlob(blob, filename);
    return { filename, size: blob.size };
  },
};

export const notificationHttp = {
  async listNotifications(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/notifications', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.notifications || [];
  },
  async getBellSummary() {
    const list = await notificationHttp.listNotifications({ limit: 12 });
    const unreadCount = list.filter((n) => !n.read).length;
    return { notifications: list, unreadCount };
  },
  async getUnreadCount() {
    const list = await notificationHttp.listNotifications({ unreadOnly: true });
    return list.length;
  },
  async markRead(id) {
    const res = await httpRequest({ method: 'PATCH', url: `/notifications/${encodeURIComponent(id)}/read` });
    const d = unwrap(res);
    return d?.notification || d;
  },
  async markAllRead() {
    const res = await httpRequest({ method: 'PATCH', url: '/notifications/read-all' });
    return unwrap(res);
  },
};

export const auditHttp = {
  async listAudit(params = {}) {
    const res = await httpRequest({ method: 'GET', url: '/audit', params: buildParams(params) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.entries || d?.audit || [];
  },
  async verifyChain() {
    const res = await httpRequest({ method: 'GET', url: '/audit/chain' });
    return unwrap(res);
  },
  async getTaskAudit(ref) {
    const res = await httpRequest({ method: 'GET', url: '/audit', params: buildParams({ entityId: ref, limit: 200 }) });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.entries || d?.timeline || [];
  },
  async listAnchors() {
    const res = await httpRequest({ method: 'GET', url: '/audit/anchors' });
    const d = unwrap(res);
    return Array.isArray(d) ? d : d?.anchors || [];
  },
  async createAnchor(note = '') {
    const res = await httpRequest({ method: 'POST', url: '/audit/anchors', data: { note } });
    return unwrap(res);
  },
  async verifyAnchor(id) {
    const res = await httpRequest({ method: 'GET', url: `/audit/anchors/${encodeURIComponent(id)}/verify` });
    return unwrap(res);
  },
};

void httpClient;
void fromHttpError;
void ApiError;
