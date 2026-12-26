import { IS_MOCK } from '../config';
import { ensureMockReady } from './mock/boot';
import { getDb } from './mock/db';
import { httpRequest, unwrapResponse } from './httpClient';

// Public QR status lookup — intentionally unauthenticated. In http mode
// this calls GET /api/public/tasks/:token (see server/public.controller).
// In mock mode it reads the local IndexedDB demo data. Only general work
// progress is exposed — never names, remarks or photos.

const STAGE_TO_STATUS = {
  assigned: 'assigned',
  in_progress: 'in_progress',
  started: 'in_progress',
  submitted: 'evidence_submitted',
  review: 'evidence_submitted',
  evidence_submitted: 'evidence_submitted',
  verification: 'validated',
  validated: 'validated',
  closed: 'closed',
  complete: 'closed',
};

async function mockGetPublicTaskStatus(token) {
  await ensureMockReady();
  const db = await getDb();
  const tasks = await getDb().then((d) => d.getAll('tasks'));
  // Mock tasks carry publicToken when created through the UI; seeded demo
  // tasks may not, so fall back to the task id (demo convenience only —
  // http mode always requires the unguessable token).
  const task = tasks.find((t) => t.publicToken === token) || tasks.find((t) => t.id === token) || null;
  if (!task) {
    const err = new Error('Work not found');
    err.status = 404;
    throw err;
  }
  const evidence = (await db.getAll('evidence')).filter((e) => e.taskId === task.id);
  const schemes = await db.getAll('schemes');
  const scheme = schemes.find((s) => s.id === task.schemeId) || null;
  const status = STAGE_TO_STATUS[task.status] || STAGE_TO_STATUS[task.stage] || 'assigned';
  const updatedAt = task.updatedAt || task.submittedAt || task.createdAt || null;
  return {
    title: task.title || task.code || 'Work',
    scheme: scheme
      ? { code: scheme.code || task.schemeCode || '', name: scheme.name || task.schemeLabel || '' }
      : { code: task.schemeCode || '', name: task.schemeLabel || task.schemeName || '' },
    jurisdiction: {
      district: task.jurisdiction?.district || task.district || '',
      block: task.jurisdiction?.block || task.block || '',
      gramPanchayat: task.jurisdiction?.gramPanchayat || task.village || '',
    },
    status,
    stageLabel: task.stageLabel || task.statusLabel || '',
    deadline: task.deadline || task.slaDueAt || null,
    createdAt: task.createdAt || null,
    updatedAt,
    evidenceCount: evidence.length,
    timeline: [{ status, stageKey: task.stage || '', at: updatedAt }],
  };
}

async function httpGetPublicTaskStatus(token) {
  const res = await httpRequest({ method: 'GET', url: `/public/tasks/${encodeURIComponent(token)}` });
  const body = res?.data;
  if (body && typeof body === 'object' && 'data' in body) return body.data;
  return unwrapResponse(res);
}

export const publicService = {
  async getPublicTaskStatus(token) {
    if (IS_MOCK) return mockGetPublicTaskStatus(token);
    return httpGetPublicTaskStatus(token);
  },
};

export default publicService;
