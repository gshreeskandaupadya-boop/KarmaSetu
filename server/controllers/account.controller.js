const bcrypt = require('bcrypt');
const User = require('../models/User');
const Session = require('../models/Session');
const Task = require('../models/Task');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const { savePhoto, deletePhoto, loadPhoto } = require('../services/photoStore');
const { hasValidImageSignature } = require('../utils/imageSignature');
const { ok, fail, asyncHandler } = require('../utils/response');
const { logAudit } = require('../utils/audit');
const {
  validateAccountPatch,
  validatePasswordChange,
  accountShape,
  validateProfilePhoto,
  PROFILE_PHOTO_MAX_BYTES,
} = require('../utils/account');

/**
 * Self-service account endpoints (GET /api/me, PATCH /api/me,
 * POST /api/me/password). Every handler acts only on `req.user` — there is
 * no `:id` variant here. Role, village/block scope (jurisdiction), name,
 * employee ID and status are Admin-only: PATCH /api/me rejects attempts to
 * change them with 403 (Admin changes go through PATCH /api/users/:id).
 * Password changes use the app-wide rules (>= 10 characters, a number and a
 * symbol, different from the current password) and keep the caller's own
 * session alive while revoking any other active sessions.
 */

async function persistProfilePhoto(user, value) {
  const previousId = user.photoGridFsId || null;
  if (!value) {
    if (previousId) await deletePhoto(previousId);
    user.photoGridFsId = null;
    user.photo = '';
    user.avatarUrl = '';
    return;
  }
  const check = validateProfilePhoto(value);
  if (!check.ok) throw Object.assign(new Error(check.error), { status: 422 });
  if (String(value).startsWith('/api/')) {
    const match = String(value).match(/\/api\/me\/photo\/([a-f\d]{24})/i);
    if (match && String(previousId) === match[1]) {
      user.photo = value;
      user.avatarUrl = value;
      return;
    }
    throw Object.assign(new Error('Profile photo reference is not valid'), { status: 422 });
  }
  const match = String(value).match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) throw Object.assign(new Error('Profile photo must be a JPG or PNG image'), { status: 422 });
  const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!buffer.length || buffer.length > PROFILE_PHOTO_MAX_BYTES) {
    throw Object.assign(new Error('Profile photo must be 2 MB or smaller'), { status: 422 });
  }
  const mimetype = match[1].toLowerCase() === 'png' ? 'image/png' : 'image/jpeg';
  if (!hasValidImageSignature({ buffer, mimetype })) {
    throw Object.assign(new Error('Profile photo content does not match a supported JPG or PNG image'), { status: 422 });
  }
  const id = await savePhoto(buffer, {
    filename: `profile-${user._id}.${match[1] === 'png' ? 'png' : 'jpg'}`,
    contentType: mimetype,
  });
  if (previousId && String(previousId) !== String(id)) await deletePhoto(previousId);
  user.photoGridFsId = id;
  user.photo = `/api/me/photo/${id}`;
  user.avatarUrl = user.photo;
}

const getMe = asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return ok(res, accountShape(req.user), 'Current user');
});

const updateMe = asyncHandler(async (req, res) => {
  const { clean, fieldErrors, privileged } = validateAccountPatch(req.body || {});
  if (privileged.length) {
    return fail(
      res,
      403,
      'Only an Admin can change your role or scope. Your role, village/block scope, name, employee ID and account status cannot be changed here.',
      privileged.map((field) => ({ field, message: 'Admin-only field' }))
    );
  }
  if (Object.keys(fieldErrors).length) {
    return fail(
      res,
      422,
      'Please check your account details.',
      Object.entries(fieldErrors).map(([field, message]) => ({ field, message }))
    );
  }

  const user = await User.findById(req.user._id);
  if (!user || !user.isActive) return fail(res, 404, 'Active user not found');
  if (clean.email && clean.email !== user.email) {
    const duplicate = await User.exists({ email: clean.email, _id: { $ne: user._id } });
    if (duplicate) return fail(res, 409, 'Email address is already in use', [{ field: 'email', message: 'Email address is already in use' }]);
  }

  const changedFields = [];
  for (const field of ['name', 'email', 'phone', 'language']) {
    if (field in clean && clean[field] !== user[field]) {
      user[field] = clean[field];
      changedFields.push(field);
    }
  }
  if (('photo' in clean || 'avatarUrl' in clean) && (clean.photo || clean.avatarUrl) !== (user.photo || user.avatarUrl || '')) {
    await persistProfilePhoto(user, clean.photo || clean.avatarUrl || '');
    changedFields.push('photo');
  }
  await user.save();
  await logAudit('account.updated', 'User', user._id, { changedFields }, req.user);
  res.setHeader('Cache-Control', 'no-store');
  return ok(res, accountShape(user), 'Account updated');
});

const changeMyPassword = asyncHandler(async (req, res) => {
  const { fieldErrors } = validatePasswordChange(req.body || {});
  if (Object.keys(fieldErrors).length) {
    return fail(
      res,
      422,
      'Please check your password details.',
      Object.entries(fieldErrors).map(([field, message]) => ({ field, message }))
    );
  }

  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!user) return fail(res, 404, 'Active user not found');
  if (!(await bcrypt.compare(String(req.body.currentPassword), user.passwordHash))) {
    return fail(res, 422, 'Current password is incorrect', [
      { field: 'currentPassword', message: 'Current password is incorrect' },
    ]);
  }
  const requestedName = String(req.body.name || user.name || '').trim();
  if (requestedName.length < 2 || requestedName.length > 120) {
    return fail(res, 422, 'Full name is required', [{ field: 'name', message: 'Full name must contain 2–120 characters' }]);
  }

  user.name = requestedName;
  user.passwordHash = await bcrypt.hash(String(req.body.newPassword), 12);
  user.mustChangePassword = false;
  await user.save();
  // Keep the current session; revoke every other active session for safety.
  await Session.updateMany(
    { user: user._id, revokedAt: null, tokenId: { $ne: req.tokenId } },
    { $set: { revokedAt: new Date() } }
  );
  await logAudit('account.password.change', 'User', user._id, {}, req.user);
  res.setHeader('Cache-Control', 'no-store');
  return ok(res, accountShape(user), 'Password changed');
});

const uploadProfilePhoto = asyncHandler(async (req, res) => {
  const file = req.file || req.photoFiles?.[0];
  if (!file) return fail(res, 422, 'Choose a JPG or PNG profile photo', [{ field: 'photo', message: 'Photo is required' }]);
  if (!['image/jpeg', 'image/png'].includes(file.mimetype)) return fail(res, 422, 'Profile photo must be JPG or PNG');
  if (file.size > PROFILE_PHOTO_MAX_BYTES) return fail(res, 422, 'Profile photo must be 2 MB or smaller');
  if (!hasValidImageSignature(file)) {
    return fail(res, 422, 'Profile photo content does not match a supported JPG or PNG image', [{ field: 'photo', message: 'Choose a genuine JPG or PNG image' }]);
  }
  const user = await User.findById(req.user._id);
  if (!user) return fail(res, 404, 'Active user not found');
  await persistProfilePhoto(user, `data:${file.mimetype};base64,${file.buffer.toString('base64')}`);
  await user.save();
  await logAudit('account.photo_updated', 'User', user._id, {}, req.user);
  return ok(res, accountShape(user), 'Profile photo updated');
});

const getProfilePhoto = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).lean();
  if (!user?.photoGridFsId || String(user.photoGridFsId) !== String(req.params.id)) return fail(res, 404, 'Profile photo not found');
  const photo = await loadPhoto(req.params.id);
  if (!photo) return fail(res, 404, 'Profile photo not found');
  res.setHeader('Content-Type', photo.contentType);
  res.setHeader('Cache-Control', 'private, max-age=300');
  return res.send(photo.buffer);
});

/**
 * GET /api/me/export — the caller's own personal data as a JSON download
 * (access right). Deliberately excludes password hashes, photo files and
 * any other user's personal data; task/notification/audit rows are
 * limited to records involving the caller.
 */
const exportMyData = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).lean();
  if (!user) return fail(res, 404, 'Active user not found');
  const [assignedToMe, assignedByMe, notifications, auditEntries] = await Promise.all([
    Task.find({ assignedTo: user._id }).select('title status scheme deadline createdAt updatedAt').sort({ createdAt: -1 }).limit(1000).lean(),
    Task.find({ assignedBy: user._id }).select('title status scheme deadline createdAt updatedAt').sort({ createdAt: -1 }).limit(1000).lean(),
    Notification.find({ user: user._id }).select('type title message entityType entityId createdAt readAt').sort({ createdAt: -1 }).limit(500).lean(),
    AuditLog.find({ actor: user._id }).select('action entityType entityId timestamp').sort({ timestamp: -1 }).limit(1000).lean(),
  ]);
  const payload = {
    exportedAt: new Date().toISOString(),
    profile: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      employeeId: user.employeeId || '',
      phone: user.phone || '',
      language: user.language,
      jurisdiction: user.jurisdiction || {},
      schemes: (user.schemes || []).map(String),
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
    tasksAssignedToMe: assignedToMe,
    tasksAssignedByMe: assignedByMe,
    notifications,
    auditEntries,
    note: 'Export of personal data held in KarmaSetu. Password hashes, photo files and other users\u2019 personal data are not included.',
  };
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', 'attachment; filename="karmasetu-my-data.json"');
  return res.json(payload);
});

module.exports = { getMe, updateMe, changeMyPassword, uploadProfilePhoto, getProfilePhoto, exportMyData };
