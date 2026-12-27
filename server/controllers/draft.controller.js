const LocalDraft = require('../models/LocalDraft');
const { ok, fail, asyncHandler } = require('../utils/response');
const { isValidDraftKey, validateDraftPayload } = require('../services/offlineSync');

// Drafts are private to the signed-in user. Another user's draft with the same key is never visible.
function keyProblem(key) {
  return isValidDraftKey(key) ? null : 'Draft key must be 1 to 120 letters, digits, dots, colons, underscores or hyphens';
}

const saveDraft = asyncHandler(async (req, res) => {
  const key = req.params.key;
  const problem = keyProblem(key);
  if (problem) return fail(res, 422, problem);
  if (req.body?.key !== undefined && req.body.key !== key) return fail(res, 422, 'Draft key in the body must match the URL');
  const dataProblem = validateDraftPayload(req.body?.data);
  if (dataProblem) return fail(res, 422, dataProblem);
  const draft = await LocalDraft.findOneAndUpdate(
    { owner: req.user._id, key },
    { $set: { data: req.body.data } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return ok(res, { key, data: draft.data, updatedAt: draft.updatedAt }, 'Draft saved');
});

const getDraft = asyncHandler(async (req, res) => {
  const key = req.params.key;
  const problem = keyProblem(key);
  if (problem) return fail(res, 422, problem);
  const draft = await LocalDraft.findOne({ owner: req.user._id, key }).lean();
  if (!draft) return fail(res, 404, 'No draft saved under this key');
  return ok(res, { key, data: draft.data, updatedAt: draft.updatedAt }, 'Draft');
});

const discardDraft = asyncHandler(async (req, res) => {
  const key = req.params.key;
  const problem = keyProblem(key);
  if (problem) return fail(res, 422, problem);
  const result = await LocalDraft.deleteOne({ owner: req.user._id, key });
  return ok(res, { key, discarded: result.deletedCount === 1 }, result.deletedCount ? 'Draft discarded' : 'No draft was saved under this key');
});

module.exports = { saveDraft, getDraft, discardDraft };
