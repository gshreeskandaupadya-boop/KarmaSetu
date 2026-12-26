const PermissionMatrix = require('../models/PermissionMatrix');
const { defaultMatrix, normalizeMatrix } = require('../config/permissionMatrix');
const { ok, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../../../D/server/utils/audit');

const getPermissionMatrix = asyncHandler(async (req, res) => {
  const record = await PermissionMatrix.findById(PermissionMatrix.GLOBAL_ID).lean();
  return ok(res, { permissions: record?.permissions || defaultMatrix(), updatedAt: record?.updatedAt || null }, 'Permission matrix');
});

const updatePermissionMatrix = asyncHandler(async (req, res) => {
  let permissions;
  try { permissions = normalizeMatrix(req.body?.permissions); }
  catch (error) { return fail(res, 422, error.message); }
  const previous = await PermissionMatrix.findById(PermissionMatrix.GLOBAL_ID).lean();
  const updated = await PermissionMatrix.findOneAndUpdate(
    { _id: PermissionMatrix.GLOBAL_ID },
    { $set: { permissions, updatedBy: req.user._id } },
    { upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true },
  ).lean();
  const changes = [];
  const before = previous?.permissions || defaultMatrix();
  for (const [role, resources] of Object.entries(permissions)) {
    for (const [resource, actions] of Object.entries(resources)) {
      for (const [action, enabled] of Object.entries(actions)) {
        if (before?.[role]?.[resource]?.[action] !== enabled) changes.push(`${role}.${resource}.${action}`);
      }
    }
  }
  await logAudit('permissions.matrix.update', 'PermissionMatrix', PermissionMatrix.GLOBAL_ID, { changedPermissions: changes }, req.user);
  return ok(res, { permissions: updated.permissions, updatedAt: updated.updatedAt }, 'Permission matrix saved');
});

module.exports = { getPermissionMatrix, updatePermissionMatrix };
