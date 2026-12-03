const { createHash } = require('crypto');
const notificationKey = item => createHash('sha256').update(JSON.stringify([
  item.type, String(item.id), item.subtitle, item.severity, item.endDate,
])).digest('hex');
const presentNotificationState = (feed, readAt = {}, hiddenAt = {}) => {
  const visible = feed.notifications.filter(item => {
    const key = notificationKey(item);
    return !(hiddenAt instanceof Map ? hiddenAt.get(key) : hiddenAt[key]);
  });
  return ({ ...feed, total: visible.length,
  notifications: visible.map(item => {
    const key = notificationKey(item);
    return { ...item, key, readAt: readAt instanceof Map ? readAt.get(key) || null : readAt[key] || null };
  }),
});
};
module.exports = { notificationKey, presentNotificationState };
