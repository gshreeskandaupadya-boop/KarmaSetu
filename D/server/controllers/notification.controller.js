const Notification = require('../models/Notification');
const { ok, fail, asyncHandler } = require('../../../A/server/utils/response');

const listNotifications = asyncHandler(async (req, res) => {
  const page = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), 100000);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
  const filter = { user: req.user._id };
  if (req.query.unread === 'true') filter.isRead = false;
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ user: req.user._id, isRead: false }),
  ]);
  return ok(res, { items, unread, pagination: { page, limit, total, pages: Math.ceil(total / limit) } }, 'Notifications');
});

const markNotificationRead = asyncHandler(async (req, res) => {
  const item = await Notification.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  ).lean();
  if (!item) return fail(res, 404, 'Notification not found');
  return ok(res, item, 'Notification marked as read');
});

const markAllRead = asyncHandler(async (req, res) => {
  const result = await Notification.updateMany(
    { user: req.user._id, isRead: false },
    { $set: { isRead: true, readAt: new Date() } }
  );
  return ok(res, { modified: result.modifiedCount }, 'Notifications marked as read');
});

module.exports = { listNotifications, markNotificationRead, markAllRead };
