const { QUERY_TIMEOUT_MS } = require('../utils/queryLimits');

const DAY_MS = 86400000;
const vietnamDay = date => Math.floor((new Date(date).getTime() + 7 * 3600000) / DAY_MS);
const packageKind = pkg => pkg.packageKind || pkg.package?.type ||
  (pkg.trainer || pkg.remainingSessions > 0 || /\bpt\b|buổi/iu.test(pkg.packageName || '') ? 'session' : 'monthly');

function packageState(pkg, now = new Date()) {
  if (!pkg) return 'missing';
  if (pkg.transferStatus === 'transferred_out') return 'transferred';
  if (pkg.transferStatus === 'transfer_pending') return 'transfer_pending';
  if (pkg.status !== 'active') return pkg.status;
  if (!pkg.startDate || !pkg.endDate || !Number.isFinite(new Date(pkg.startDate).getTime()) || !Number.isFinite(new Date(pkg.endDate).getTime())) return 'missing';
  if (vietnamDay(pkg.startDate) > vietnamDay(now)) return 'pending';
  if (vietnamDay(pkg.endDate) < vietnamDay(now)) return 'expired';
  if (packageKind(pkg) === 'session' && pkg.remainingSessions <= 0) return 'exhausted';
  return 'active';
}

function evaluateAccess(packages, now = new Date()) {
  const visible = packages.filter(pkg => !pkg.isDeleted);
  const members = visible.filter(pkg => packageKind(pkg) === 'monthly');
  const pts = visible.filter(pkg => packageKind(pkg) === 'session');
  const choose = list => list.find(pkg => packageState(pkg, now) === 'active') || list[0];
  const member = choose(members);
  const pt = choose(pts);
  // A previous member contract must not be bypassed using a remaining PT contract.
  const selected = member || pt;
  const state = packageState(selected, now);
  const ptOnly = !member && Boolean(pt);
  const allowed = Boolean(member && state === 'active');
  const reason = ptOnly && state === 'active' ? 'pt_confirmation_required' : state;
  const labels = {
    active: 'Gói member còn hiệu lực. Cho phép vào phòng.',
    missing: 'Chưa có gói tập hợp lệ. Cần nhân viên xử lý.',
    expired: 'Check-in không thành công.',
    frozen: 'Check-in không thành công.',
    exhausted: 'Gói PT đã hết buổi. Từ chối vào phòng.',
    pending: 'Gói tập chưa có hiệu lực. Từ chối vào phòng.',
    transferred: 'Hợp đồng đã chuyển nhượng. Từ chối vào phòng.',
    upgraded: 'Hợp đồng đã nâng cấp. Cần kiểm tra gói thay thế.',
    transfer_pending: 'Gói tập đang chờ chuyển cơ sở. Cần nhân viên xử lý.',
    pt_confirmation_required: 'Khách chỉ có gói PT. Cần nhân viên xác nhận PT hướng dẫn 1:1 trước khi vào phòng.',
  };
  const ptWarning = member && state !== 'active' && pt && packageState(pt, now) === 'active'
    ? `Gói member không đủ điều kiện vào phòng; gói PT còn ${pt.remainingSessions} buổi. Cần nhân viên xử lý.` : null;
  return { allowed, doorAction: allowed ? 'open' : 'deny', reason, message: labels[reason] || 'Gói tập không đủ điều kiện vào phòng.',
    ptWarning, ptOnly, selected, pt, daysLeft: selected ? Math.max(0, vietnamDay(selected.endDate) - vietnamDay(now)) : 0 };
}

async function loadPackages(models, customerIds) {
  const packages = await models.CustomerPackage.find({ customer: { $in: customerIds }, isDeleted: { $ne: true } })
    .select('customer package packageKind packageName startDate endDate status transferStatus remainingSessions trainer assignedStaff createdAt')
    .populate('package', 'type').populate('assignedStaff', 'fullName username role')
    .populate('trainer', 'fullName username role').sort({ createdAt: -1, _id: -1 }).maxTimeMS(QUERY_TIMEOUT_MS).lean();
  // Older contracts can lack a template reference; resolve their original name too.
  const names = [...new Set(packages.filter(pkg => !pkg.packageKind && !pkg.package).map(pkg => pkg.packageName))];
  if (names.length) {
    const templates = await models.Package.find({ name: { $in: names } }).select('name type').maxTimeMS(QUERY_TIMEOUT_MS).lean();
    const byName = new Map(templates.map(template => [template.name, template]));
    for (const pkg of packages) if (!pkg.package) pkg.package = byName.get(pkg.packageName);
  }
  return packages;
}

function presentMember(customer, access, now = new Date()) {
  const { selected, pt, ...decision } = access;
  return { _id: customer._id, name: customer.name, code: customer.code, phone: customer.phone,
    avatar: customer.avatar, avatarUrl: customer.avatarUrl,
    packageType: selected?.packageName || 'Chưa có gói tập', startDate: selected?.startDate, endDate: selected?.endDate,
    status: access.reason, activePackage: selected ? { _id: selected._id, status: selected.status } : null,
    assignedStaff: selected?.assignedStaff, trainer: pt?.trainer,
    remainingSessions: pt?.remainingSessions || 0, checkInTime: now, access: decision };
}

module.exports = { evaluateAccess, packageKind, packageState, loadPackages, presentMember, vietnamDay };
