const Notification = require('../models/Notification');
const User = require('../../../A/server/models/User');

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

async function notifyRoleInScope({ role, schemes = [], jurisdiction = {}, notification }) {
  const filter = { role, isActive: true };
  if (schemes.length) filter.schemes = { $in: schemes };
  for (const key of ['district', 'block', 'gramPanchayat']) {
    if (jurisdiction[key]) filter[`jurisdiction.${key}`] = jurisdiction[key];
  }
  const users = await User.find(filter).select('_id').lean();
  return Promise.all(users.map((user) => notifyUser(user._id, notification)));
}

module.exports = { notifyUser, notifyRoleInScope };
