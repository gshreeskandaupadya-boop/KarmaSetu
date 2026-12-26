const mongoose = require('mongoose');
const Task = require('../models/Task');
const SyncQueueItem = require('../models/SyncQueueItem');
const { ok, created, fail, asyncHandler } = require('../utils/response');
const { canAccessTask } = require('../middleware/scope');
const { savePhoto, loadPhoto, deletePhoto } = require('../services/photoStore');
const { hasValidImageSignature, submitEvidence } = require('./evidence.controller');
const { countByStatus, claimableStatuses, outcomeFor } = require('../services/offlineSync');
const { consumeFailNextUpload } = require('../services/demoState');

const MAX_BATCH = 50;

function publicItem(item) {
  return {
    id: String(item._id),
    clientId: item.clientId,
    kind: item.kind,
    taskId: String(item.task),
    status: item.status,
    attempts: item.attempts,
    lastError: item.lastError,
    photoCount: item.photoKeys.length,
    evidenceId: item.evidence ? String(item.evidence) : null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

/**
 * Queues an offline evidence submission. Photos go to GridFS now so they survive a reload;
 * the rules themselves are applied when the item is synced.
 */
const enqueueEvidence = asyncHandler(async (req, res) => {
  const { clientId, taskId, lat, lng, capturedAt, remarks = '', geoSource = 'browser', perceptualHash = '' } = req.body || {};
  if (!clientId || typeof clientId !== 'string' || clientId.length > 80) return fail(res, 422, 'A client id of up to 80 characters is required', [{ field: 'clientId', message: 'Client id is required' }]);
  if (!taskId || !mongoose.isValidObjectId(taskId)) return fail(res, 422, 'A valid task id is required', [{ field: 'taskId', message: 'Task is required' }]);

  const existing = await SyncQueueItem.findOne({ owner: req.user._id, clientId }).lean();
  if (existing) return ok(res, publicItem(existing), 'This upload is already queued');

  const task = await Task.findById(taskId).lean();
  if (!task) return fail(res, 404, 'Task not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This task is outside your scope');
  if (String(task.assignedTo) !== String(req.user._id)) return fail(res, 403, 'Only the assigned supervisor can submit evidence');

  const photos = req.photoFiles || [];
  for (const file of photos) {
    if (!(await hasValidImageSignature(file))) return fail(res, 422, 'Photo content does not match a supported JPG or PNG image');
  }
  const photoKeys = [];
  for (const file of photos) {
    photoKeys.push(String(await savePhoto(file.buffer, { filename: file.originalname, contentType: file.mimetype })));
  }
  const item = await SyncQueueItem.create({
    owner: req.user._id,
    clientId,
    kind: 'evidence',
    task: task._id,
    payload: {
      lat: lat === undefined || lat === '' ? null : Number(lat),
      lng: lng === undefined || lng === '' ? null : Number(lng),
      capturedAt: capturedAt || null,
      remarks: String(remarks).slice(0, 2000),
      geoSource: String(geoSource),
      perceptualHash: String(perceptualHash).slice(0, 64),
      photos: photos.map((file) => ({ originalname: file.originalname, mimetype: file.mimetype, size: file.size })),
    },
    photoKeys,
  });
  return created(res, publicItem(item.toObject()), 'Upload queued');
});

const listQueue = asyncHandler(async (req, res) => {
  const items = await SyncQueueItem.find({ owner: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
  return ok(res, { items: items.map(publicItem), counts: countByStatus(items) }, 'Offline queue');
});

const retryItem = asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return fail(res, 404, 'Queue item not found');
  const item = await SyncQueueItem.findOne({ _id: req.params.id, owner: req.user._id });
  if (!item) return fail(res, 404, 'Queue item not found');
  if (item.status !== 'failed') return fail(res, 409, 'Only failed uploads can be retried');
  item.status = 'queued';
  item.lastError = '';
  await item.save();
  return ok(res, publicItem(item.toObject()), 'Upload queued for retry');
});

/** Applies one queued item by running the same evidence submission the online form uses. */
async function applyItem(item, user) {
  const photoFiles = [];
  for (const key of item.photoKeys) {
    const stored = await loadPhoto(key);
    if (!stored) return { status: 422, body: { message: 'A queued photo is no longer stored' } };
    photoFiles.push({ buffer: stored.buffer, mimetype: stored.contentType, originalname: 'queued-photo', size: stored.sizeBytes });
  }
  const body = { taskId: String(item.task), ...item.payload, photos: undefined };
  if (body.lat === null) delete body.lat;
  if (body.lng === null) delete body.lng;
  if (!body.capturedAt) delete body.capturedAt;
  const req = { body, photoFiles, file: photoFiles[0], user };
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(payload) { resolve({ status: this.statusCode, body: payload }); return this; },
    };
    submitEvidence(req, res, (err) => resolve({ status: err?.status || 500, body: { message: err?.message || 'Upload failed' } }));
  });
}

const syncQueue = asyncHandler(async (req, res) => {
  const options = req.body?.options && typeof req.body.options === 'object' ? req.body.options : {};
  const statuses = claimableStatuses(options);
  const candidates = await SyncQueueItem.find({ owner: req.user._id, status: { $in: statuses } }).sort({ createdAt: 1 }).limit(MAX_BATCH).select('_id').lean();
  let synced = 0;
  let failed = 0;
  const results = [];
  for (const candidate of candidates) {
    // Claim the item atomically so two overlapping sync runs cannot apply it twice.
    const item = await SyncQueueItem.findOneAndUpdate(
      { _id: candidate._id, owner: req.user._id, status: { $in: statuses } },
      { $set: { status: 'uploading' }, $inc: { attempts: 1 } },
      { new: true }
    );
    if (!item) continue;
    // The demo's one-shot failure leaves the item failed with the same reason a dropped connection gives.
    const injected = await consumeFailNextUpload();
    const outcome = injected ? { status: 'failed', lastError: 'Network lost', evidenceId: null } : outcomeFor(await applyItem(item, req.user));
    item.status = outcome.status;
    item.lastError = outcome.lastError;
    item.evidence = outcome.evidenceId ? new mongoose.Types.ObjectId(outcome.evidenceId) : null;
    if (outcome.status === 'synced') {
      synced += 1;
      // The evidence record now holds its own copy of the photos, so the queue copies are removed.
      await Promise.all(item.photoKeys.map((key) => deletePhoto(key)));
      item.photoKeys = [];
    } else {
      failed += 1;
    }
    await item.save();
    results.push(publicItem(item.toObject()));
  }
  const counts = countByStatus(await SyncQueueItem.find({ owner: req.user._id }).select('status').lean());
  return ok(res, { processed: results.length, synced, failed, items: results, counts }, 'Sync finished');
});

module.exports = { enqueueEvidence, listQueue, retryItem, syncQueue };
