const Notification = require('../models/Notification');
const User = require('../models/User');
const { canAccessTask } = require('../middleware/scope');

/** Create an in-app notification once per recipient + business event. */
async function notifyUser(userId, notification) {
  if (!userId) return null;
  const record = {
    user: userId,
    type: notification.type || 'system',
    title: String(notification.title || 'KarmaSetu update').slice(0, 160),
    message: String(notification.message || '').slice(0, 1000),
    entityType: String(notification.entityType || ''),
    entityId: String(notification.entityId || ''),
    link: String(notification.link || ''),
  };
  if (notification.dedupeKey) {
    return Notification.findOneAndUpdate(
      { user: userId, dedupeKey: String(notification.dedupeKey) },
      { $setOnInsert: record },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }
  return Notification.create(record);
}

/**
 * Notify a role only when each recipient can access the related task. Task
 * context is required for task/issue/escalation fan-out; omitting it retains
 * the old scheme/jurisdiction behavior only for non-task system notices.
 */
async function notifyRoleInScope({ role, schemes = [], jurisdiction = {}, task = null, notification }) {
  const filter = { role, isActive: true };
  if (schemes.length) filter.schemes = { $in: schemes };
  for (const key of ['district', 'block', 'gramPanchayat']) {
    if (jurisdiction[key]) filter[`jurisdiction.${key}`] = jurisdiction[key];
  }
  const selection = '_id name role reportsTo reportsToName reportsToRole employeeId schemes jurisdiction isActive';
  let users = await User.find(filter).select(selection).lean();
  if (task) {
    const allUsers = await User.find({}).select(selection).lean();
    users = users.filter((user) => canAccessTask(user, task, allUsers));
  }
  return Promise.all(users.map((user) => notifyUser(user._id, notification)));
}

module.exports = { notifyUser, notifyRoleInScope };
