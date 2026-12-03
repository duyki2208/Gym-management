const { QUERY_TIMEOUT_MS } = require('../utils/queryLimits');
async function loadTeamKpi({ models, role, now = new Date() }) {
  const metric = role === 'pm' ? 'pt' : 'sale';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', month: 'numeric', year: 'numeric' }).formatToParts(now);
  const month = Number(parts.find(p => p.type === 'month').value);
  const year = Number(parts.find(p => p.type === 'year').value);
  const start = new Date(Date.UTC(year, month - 1, 1, -7));
  const end = new Date(Date.UTC(year, month, 1, -7) - 1);
  const members = await models.User.find({ role: metric, isActive: { $ne: false } }).select('_id fullName username').maxTimeMS(QUERY_TIMEOUT_MS).lean();
  const ids = members.map(member => member._id);
  const { progress } = require('./staffKpiService');
  const [setting, targets, packages] = await Promise.all([
    models.Setting.findOne().lean(), models.KPITarget.find({ staff: { $in: ids }, month, year }).lean(),
    models.CustomerPackage.find({ assignedStaff: { $in: ids }, isDeleted: { $ne: true }, ...(metric === 'pt' ? { packageKind: 'session' } : {}) }).select('_id createdAt contractType paymentStatus status').lean(),
  ]);
  const sumTarget = (field, fallback) => members.reduce((sum, member) => sum + Number(targets.find(row => String(row.staff) === String(member._id))?.[field] ?? fallback), 0);
  const [revenue, sessions] = await Promise.all([
    models.Transaction.aggregate([{ $match: { customerPackage: { $in: packages.map(pkg => pkg._id) }, status: 'success', type: { $in: ['package_purchase', 'refund'] }, createdAt: { $gte: start, $lte: end } } }, { $group: { _id: null, total: { $sum: { $cond: [{ $eq: ['$type', 'refund'] }, { $multiply: [-1, { $abs: '$amount' }] }, '$amount'] } } } }]),
    metric === 'pt' && ids.length ? models.WorkoutSession.countDocuments({ pt: { $in: ids }, status: 'completed', date: { $gte: start, $lte: end } }) : 0,
  ]);
  const actualRevenue = revenue[0]?.total || 0;
  const currentPackages = packages.filter(pkg => pkg.createdAt >= start && pkg.createdAt <= end && pkg.paymentStatus !== 'unpaid' && pkg.status !== 'pending');
  const metrics = metric === 'pt' ? {
    sessions: progress(sumTarget('ptSessionTarget', setting?.ptMonthlySessionTarget ?? 80), sessions),
    revenue: progress(sumTarget('ptRevenueTarget', setting?.ptMonthlyRevenueTarget ?? 0), actualRevenue),
  } : {
    revenue: progress(sumTarget('saleRevenueTarget', setting?.saleMonthlyRevenueTarget ?? 100000000), actualRevenue),
    newContracts: progress(sumTarget('saleNewContractTarget', setting?.saleMonthlyContractTarget ?? 20), currentPackages.filter(pkg => pkg.contractType === 'new').length),
    renewContracts: progress(sumTarget('saleRenewTarget', setting?.saleMonthlyRenewTarget ?? 15), currentPackages.filter(pkg => pkg.contractType === 'renew').length),
  };
  return { metric, month, year, memberCount: ids.length, ...(metric === 'pt' ? metrics.sessions : metrics.revenue), metrics };
}
module.exports = { loadTeamKpi };
