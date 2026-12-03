const { packageKind, vietnamDay } = require('./checkInAccessService');
const { QUERY_TIMEOUT_MS } = require('../utils/queryLimits');

const canReceiveExpiry = role => ['sm', 'sale', 'pm', 'pt'].includes(role);
const expiryKindForRole = role => ['sale', 'sm'].includes(role) ? 'monthly' : ['pt', 'pm'].includes(role) ? 'session' : null;
const canReceiveStock = role => ['admin', 'om', 'accountant', 'reception'].includes(role);
const inExpiryScope = (pkg, user) => {
  if (!canReceiveExpiry(user.role)) return false;
  const kind = packageKind(pkg);
  const required = expiryKindForRole(user.role);
  if (required && kind !== required) return false;
  const id = value => String(value?._id || value || '');
  if (user.role === 'sale') return id(pkg.assignedStaff) === id(user._id);
  if (user.role === 'pt') return id(pkg.trainer) === id(user._id);
  return true;
};

async function loadExpiringContracts({ models, user, now = new Date(), days = 14 }) {
  if (!canReceiveExpiry(user.role)) return [];
  const query = { isDeleted: { $ne: true }, status: 'active',
    transferStatus: { $nin: ['transfer_pending', 'transferred_out'] },
    startDate: { $lte: now }, endDate: { $gte: now } };
  if (user.role === 'sale') query.assignedStaff = user._id;
  if (user.role === 'pt') query.trainer = user._id;
  const rows = await models.CustomerPackage.find(query)
    .select('customer package packageKind packageName endDate remainingSessions trainer assignedStaff')
    .populate('package', 'type').populate('customer', 'name phone code isDeleted')
    .maxTimeMS(QUERY_TIMEOUT_MS).lean();
  // A later active monthly renewal supersedes the earlier monthly expiry.
  const latestMonthly = new Map();
  for (const pkg of rows) {
    if (packageKind(pkg) !== 'monthly') continue;
    const key = String(pkg.customer?._id);
    if (!latestMonthly.has(key) || new Date(pkg.endDate) > new Date(latestMonthly.get(key).endDate)) latestMonthly.set(key, pkg);
  }
  return rows.filter(pkg => pkg.customer && !pkg.customer.isDeleted && inExpiryScope(pkg, user)
    && (packageKind(pkg) !== 'monthly' || latestMonthly.get(String(pkg.customer._id)) === pkg))
    .map(pkg => ({ ...pkg, kind: packageKind(pkg), daysLeft: vietnamDay(pkg.endDate) - vietnamDay(now) }))
    .filter(pkg => pkg.daysLeft <= days || (pkg.kind === 'session' && Number(pkg.remainingSessions) <= 3))
    .sort((a, b) => a.daysLeft - b.daysLeft || String(a._id).localeCompare(String(b._id)));
}
module.exports = { canReceiveExpiry, expiryKindForRole, canReceiveStock, inExpiryScope, loadExpiringContracts };
