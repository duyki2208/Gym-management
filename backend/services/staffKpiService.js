const progress = (target, achieved) => ({ target, achieved, percentage: target > 0 ? Math.round(achieved / target * 100) : 0, remaining: Math.max(0, target - achieved), configured: target > 0 });
const monthRange = (month, year) => ({ start: new Date(Date.UTC(year, month - 1, 1, -7)), end: new Date(Date.UTC(year, month, 1, -7) - 1) });

// Credit follows the package seller, never the cashier or the assigned trainer.
async function staffKpi({ models, staffId, role, month, year }) {
  const { start, end } = monthRange(month, year);
  const [setting, target, packages] = await Promise.all([
    models.Setting.findOne().lean(), models.KPITarget.findOne({ staff: staffId, month, year }).lean(),
    models.CustomerPackage.find({ assignedStaff: staffId, isDeleted: { $ne: true }, ...(role === 'pt' ? { packageKind: 'session' } : {}) }).select('_id createdAt contractType paymentStatus status').lean(),
  ]);
  const revenueRows = await models.Transaction.aggregate([
    { $match: { customerPackage: { $in: packages.map(pkg => pkg._id) }, status: 'success', type: { $in: ['package_purchase', 'refund'] }, createdAt: { $gte: start, $lte: end } } },
    { $group: { _id: null, amount: { $sum: { $cond: [{ $eq: ['$type', 'refund'] }, { $multiply: [-1, { $abs: '$amount' }] }, '$amount'] } } } },
  ]);
  const actualRevenue = revenueRows[0]?.amount || 0;
  if (role === 'pt') {
    const actualSessions = await models.WorkoutSession.countDocuments({ pt: staffId, status: 'completed', date: { $gte: start, $lte: end } });
    return { ...progress(target?.ptSessionTarget ?? setting?.ptMonthlySessionTarget ?? 80, actualSessions), revenue: progress(target?.ptRevenueTarget ?? setting?.ptMonthlyRevenueTarget ?? 0, actualRevenue) };
  }
  const currentPackages = packages.filter(pkg => pkg.createdAt >= start && pkg.createdAt <= end && pkg.paymentStatus !== 'unpaid' && pkg.status !== 'pending');
  return {
    revenue: progress(target?.saleRevenueTarget ?? setting?.saleMonthlyRevenueTarget ?? 100000000, actualRevenue),
    newContracts: progress(target?.saleNewContractTarget ?? setting?.saleMonthlyContractTarget ?? 20, currentPackages.filter(pkg => pkg.contractType === 'new').length),
    renewContracts: progress(target?.saleRenewTarget ?? setting?.saleMonthlyRenewTarget ?? 15, currentPackages.filter(pkg => pkg.contractType === 'renew').length),
  };
}
module.exports = { staffKpi, progress, monthRange };
