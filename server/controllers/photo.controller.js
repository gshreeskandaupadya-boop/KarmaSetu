const mongoose = require('mongoose');
const Evidence = require('../models/Evidence');
const Task = require('../models/Task');
const { ok, fail, asyncHandler } = require('../utils/response');
const { canAccessTask } = require('../middleware/scope');
const { loadPhoto } = require('../services/photoStore');

/**
 * GET /api/photos/:photoId — a stored evidence photo as a data URL, for lazy
 * rendering. The photo's evidence and task must be inside the caller's scope.
 */
const getPhoto = asyncHandler(async (req, res) => {
  const photoId = String(req.params.photoId || '');
  if (!mongoose.isValidObjectId(photoId)) return fail(res, 404, 'Photo not found');
  const evidence = await Evidence.findOne({ $or: [{ storageKey: photoId }, { extraPhotoKeys: photoId }] })
    .select('+storageKey +extraPhotoKeys')
    .lean();
  if (!evidence) return fail(res, 404, 'Photo not found');
  const task = await Task.findById(evidence.task).lean();
  if (!task) return fail(res, 404, 'Photo not found');
  if (!canAccessTask(req.user, task)) return fail(res, 403, 'This photo is outside your scope');

  const photo = await loadPhoto(photoId);
  if (!photo) return fail(res, 404, 'Photo not found');
  return ok(res, {
    photoId,
    evidenceId: evidence._id,
    taskId: task._id,
    mimeType: photo.contentType,
    sizeBytes: photo.sizeBytes,
    dataUrl: `data:${photo.contentType};base64,${photo.buffer.toString('base64')}`,
  }, 'Photo');
});

module.exports = { getPhoto };
