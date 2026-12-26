const Task = require('../../../B/server/models/Task');
const Evidence = require('../../../B/server/models/Evidence');
const { ok, fail, asyncHandler } = require('../../../A/server/utils/response');

// Intentionally unauthenticated: anyone holding the link can read this
// minimal, non-sensitive status summary. No worker/supervisor names,
// remarks, photos, coordinates or internal references are exposed.
// Tokens are per-task random values (see the Task model), and lookups are
// rate-limited per IP as defence in depth.
const RATE_LIMIT = 60; // requests per minute per IP
const WINDOW_MS = 60_000;
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const entry = hits.get(ip) || { count: 0, resetAt: now + WINDOW_MS };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + WINDOW_MS;
  }
  entry.count += 1;
  hits.set(ip, entry);
  if (hits.size > 10000) {
    for (const [key, value] of hits) {
      if (now > value.resetAt) hits.delete(key);
    }
  }
  return entry.count > RATE_LIMIT;
}

const PUBLIC_STATUSES = ['assigned', 'in_progress', 'evidence_submitted', 'validated', 'closed'];

const getPublicTaskStatus = asyncHandler(async (req, res) => {
  if (rateLimited(req.ip || 'unknown')) {
    res.set('Retry-After', '60');
    return fail(res, 429, 'Too many requests. Please try again shortly.');
  }
  const token = String(req.params.token || '').trim();
  if (!token || token.length > 128) return fail(res, 404, 'Work not found');
  const task = await Task.findOne({ publicToken: token })
    .populate('scheme', 'code name')
    .select('title scheme jurisdiction status currentStage deadline createdAt updatedAt statusHistory')
    .lean();
  if (!task) return fail(res, 404, 'Work not found');
  const evidenceCount = await Evidence.countDocuments({ task: task._id });
  res.set('Cache-Control', 'public, max-age=30');
  return ok(
    res,
    {
      title: task.title,
      scheme: task.scheme ? { code: task.scheme.code, name: task.scheme.name } : null,
      jurisdiction: {
        district: task.jurisdiction?.district || '',
        block: task.jurisdiction?.block || '',
        gramPanchayat: task.jurisdiction?.gramPanchayat || '',
      },
      status: PUBLIC_STATUSES.includes(task.status) ? task.status : 'assigned',
      stageLabel: task.currentStage?.label || '',
      deadline: task.deadline || null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
      evidenceCount,
      // Timeline exposes only status + stage + time — never notes or actors.
      timeline: (task.statusHistory || []).map((entry) => ({
        status: entry.status,
        stageKey: entry.stageKey || '',
        at: entry.at || null,
      })),
    },
    'Work status'
  );
});

module.exports = { getPublicTaskStatus, rateLimited };
