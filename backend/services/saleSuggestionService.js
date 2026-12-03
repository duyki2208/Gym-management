const { QUERY_TIMEOUT_MS } = require('../utils/queryLimits');
const { vietnamDay } = require('./checkInAccessService');

const SALE_ROLES = ['sale'];
const DAY_MS = 86400000;

async function loadSaleSuggestions({ models, user, now = new Date(), limit = 50 }) {
  if (!SALE_ROLES.includes(user.role)) return [];
  const today = new Date(vietnamDay(now) * DAY_MS - 7 * 3600000);
  const match = { status: 'active', transferStatus: { $nin: ['transfer_pending', 'transferred_out'] },
    startDate: { $lt: new Date(today.getTime() + DAY_MS) }, endDate: { $gte: today } };
  const latestActivity = (model, foreignField, extra = {}) => [
    { $match: { $expr: { $eq: [`$${foreignField}`, '$$customer'] }, ...extra } },
    { $sort: { [model === models.CheckIn ? 'time' : 'date']: -1 } }, { $limit: 1 },
  ];
  const rows = await models.CustomerPackage.aggregate([
    { $match: match },
    { $lookup: { from: models.Package.collection.name, localField: 'package', foreignField: '_id', as: 'template' } },
    { $set: { kind: { $ifNull: ['$packageKind', { $ifNull: [{ $arrayElemAt: ['$template.type', 0] },
      { $cond: [{ $or: [{ $gt: ['$remainingSessions', 0] }, { $ne: [{ $ifNull: ['$trainer', null] }, null] }] }, 'session', 'monthly'] }] }] } } },
    { $match: { kind: 'monthly' } },
    { $sort: { endDate: -1, _id: -1 } },
    { $group: { _id: { customer: '$customer', kind: '$kind' }, pkg: { $first: '$$ROOT' } } },
    { $group: { _id: '$_id.customer', packages: { $push: '$pkg' } } },
    { $set: { member: { $arrayElemAt: [{ $filter: { input: '$packages', as: 'p', cond: { $eq: ['$$p.kind', 'monthly'] } } }, 0] } } },
    { $set: { selected: { $ifNull: ['$member', { $arrayElemAt: ['$packages', 0] }] } } },
    ...(user.role === 'sale' ? [{ $match: { 'selected.assignedStaff': user._id } }] : []),
    { $lookup: { from: models.Customer.collection.name, localField: '_id', foreignField: '_id', as: 'customer' } },
    { $unwind: '$customer' }, { $match: { 'customer.isDeleted': { $ne: true } } },
    { $lookup: { from: models.CheckIn.collection.name, let: { customer: '$_id' }, pipeline: latestActivity(models.CheckIn, 'customerId'), as: 'checkin' } },
    { $lookup: { from: models.WorkoutSession.collection.name, let: { customer: '$_id' }, pipeline: latestActivity(models.WorkoutSession, 'customer', { status: 'completed' }), as: 'workout' } },
    { $set: { lastVisit: { $max: [{ $arrayElemAt: ['$checkin.time', 0] }, { $arrayElemAt: ['$workout.date', 0] }] } } },
    { $set: { inactiveSince: { $ifNull: ['$lastVisit', '$selected.startDate'] } } },
    { $set: {
      daysLeft: { $dateDiff: { startDate: now, endDate: '$selected.endDate', unit: 'day', timezone: 'Asia/Ho_Chi_Minh' } },
      inactiveDays: { $dateDiff: { startDate: '$inactiveSince', endDate: now, unit: 'day', timezone: 'Asia/Ho_Chi_Minh' } },
    } },
    { $match: { $or: [{ daysLeft: { $lte: 14 } }, { inactiveDays: { $gte: 14 } }] } },
    { $sort: { daysLeft: 1, inactiveDays: -1, _id: 1 } }, { $limit: limit },
    { $project: { customer: { _id: 1, name: 1, code: 1, phone: 1 }, daysLeft: 1, inactiveDays: 1, lastVisit: 1,
      'selected.packageName': 1, 'selected.endDate': 1 } },
  ]).option({ maxTimeMS: QUERY_TIMEOUT_MS });
  return rows.flatMap(row => {
    const common = { customerId: row.customer._id, title: row.customer.name, code: row.customer.code,
      phone: row.customer.phone, path: `/customers?search=${encodeURIComponent(row.customer.code)}` };
    const suggestions = [];
    if (row.daysLeft <= 14) suggestions.push({ ...common, id: `renewal_${row._id}`, type: 'sale_renewal',
      daysLeft: row.daysLeft, endDate: row.selected.endDate, severity: row.daysLeft <= 3 ? 'high' : 'medium',
      subtitle: `${row.selected.packageName} còn ${row.daysLeft} ngày. Gợi ý liên hệ nhắc gia hạn.` });
    if (row.inactiveDays >= 14) suggestions.push({ ...common, id: `inactive_${row._id}`, type: 'sale_inactive',
      inactiveDays: row.inactiveDays, lastVisit: row.lastVisit, severity: 'medium',
      subtitle: `${row.inactiveDays} ngày ${row.lastVisit ? 'chưa đến tập' : 'chưa ghi nhận tập từ khi gói bắt đầu'}. Gợi ý liên hệ hỏi thăm.` });
    return suggestions;
  });
}

module.exports = { loadSaleSuggestions, SALE_ROLES };
