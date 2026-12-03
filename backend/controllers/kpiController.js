const mongoose = require('mongoose');
const { staffKpi, monthRange } = require('../services/staffKpiService');
const User = require('../models/User');
const KPITarget = require('../models/KPITarget');
const Setting = require('../models/Setting');
const WorkoutSession = require('../models/WorkoutSession');
const Transaction = require('../models/Transaction');
const Customer = require('../models/Customer');
const CustomerPackage = require('../models/CustomerPackage');
const models = { Setting, KPITarget, CustomerPackage, Transaction, WorkoutSession };
const canAccessKpi = (actor, target) => String(actor._id) === String(target._id) || (actor.role === 'sm' ? ['sale', 'sm'].includes(target.role) : actor.role === 'pm' ? ['pt', 'pm'].includes(target.role) : true);
const period = query => {
  const now = new Date(Date.now() + 7 * 3600000);
  const month = Number(query.month ?? now.getUTCMonth() + 1), year = Number(query.year ?? now.getUTCFullYear());
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2200) throw Object.assign(new Error('Tháng hoặc năm không hợp lệ.'), { statusCode: 400 });
  return { month, year };
};
const getKPIProgress = async (req, res) => {
  try {
    const { month, year } = period(req.query);
    if (!mongoose.isObjectIdOrHexString(req.params.userId)) return res.status(400).json({ message: 'Nhân viên không hợp lệ.' });
    const staff = await User.findById(req.params.userId).select('fullName username role');
    if (!staff) return res.status(404).json({ message: 'Không tìm thấy nhân viên.' });
    if (!canAccessKpi(req.user, staff)) return res.status(403).json({ message: 'Chỉ được xem KPI trong bộ phận phụ trách.' });
    if (!['pt', 'sale', 'sm'].includes(staff.role)) return res.json({ success: true, data: { staff, month, year, role: staff.role, message: 'Chức vụ này chưa có KPI cá nhân.' } });
    const kpi = await staffKpi({ models, staffId: staff._id, role: staff.role, month, year });
    if (staff.role === 'pt') {
      const { start, end } = monthRange(month, year);
      const [assigned, taught, newClients, ever] = await Promise.all([
        Customer.distinct('_id', { assignedStaff: staff._id, endDate: { $gte: new Date() } }),
        WorkoutSession.distinct('customer', { pt: staff._id, date: { $gte: start, $lte: end } }),
        Customer.countDocuments({ assignedStaff: staff._id, createdAt: { $gte: start, $lte: end } }),
        WorkoutSession.distinct('customer', { pt: staff._id }),
      ]);
      const retained = await Customer.countDocuments({ _id: { $in: ever }, endDate: { $gte: new Date() } });
      Object.assign(kpi, { activeClients: new Set([...assigned, ...taught].map(String)).size, newClients, retentionRate: ever.length ? Math.round(retained / ever.length * 100) : 100 });
    }
    const { end } = monthRange(month, year);
    const vnNow = new Date(Date.now() + 7 * 3600000);
    const daysLeft = vnNow.getUTCMonth() + 1 === month && vnNow.getUTCFullYear() === year ? Math.max(0, Math.ceil((end - Date.now()) / 86400000)) : 0;
    res.json({ success: true, data: { staff, month, year, role: staff.role, daysLeft, kpi } });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.message }); }
};

const updateKPITarget = async (req, res) => {
  try {
    const { staffId, month, year, ptSessionTarget, ptRevenueTarget, saleRevenueTarget, saleNewContractTarget, saleRenewTarget, note } = req.body;

    if (!staffId || !month || !year) {
      return res.status(400).json({ success: false, message: "Thiếu staffId, month hoặc year" });
    }

    if (!Number.isInteger(Number(month)) || Number(month) < 1 || Number(month) > 12 || !Number.isInteger(Number(year)) || Number(year) < 2000 || Number(year) > 2200) return res.status(400).json({ success: false, message: "Tháng hoặc năm không hợp lệ." });
    for (const value of [ptSessionTarget, ptRevenueTarget, saleRevenueTarget, saleNewContractTarget, saleRenewTarget]) {
      if (value !== undefined && (!Number.isSafeInteger(Number(value)) || Number(value) < 0)) return res.status(400).json({ success: false, message: "Chỉ tiêu phải là số không âm." });
    }
    if (!mongoose.isObjectIdOrHexString(staffId)) return res.status(400).json({ message: 'Nhân viên không hợp lệ.' });
    const staff = await User.findById(staffId);
    if (!staff) {
      return res.status(404).json({ success: false, message: "Không tìm thấy nhân viên" });
    }

    if (!canAccessKpi(req.user, staff)) return res.status(403).json({ success: false, message: 'Chỉ được cập nhật KPI trong bộ phận phụ trách.' });
    let target = await KPITarget.findOne({ staff: staffId, month, year });
    if (!target) {
      target = new KPITarget({
        staff: staffId,
        month,
        year,
        setBy: req.user._id,
      });
    }

    if (ptRevenueTarget !== undefined) target.ptRevenueTarget = Number(ptRevenueTarget);
    if (ptSessionTarget !== undefined) target.ptSessionTarget = Number(ptSessionTarget);
    if (saleRevenueTarget !== undefined) target.saleRevenueTarget = Number(saleRevenueTarget);
    if (saleNewContractTarget !== undefined) target.saleNewContractTarget = Number(saleNewContractTarget);
    if (saleRenewTarget !== undefined) target.saleRenewTarget = Number(saleRenewTarget);
    if (note !== undefined) target.note = note;

    target.setBy = req.user._id;
    await target.save();

    res.json({
      success: true,
      data: target,
      message: "Cập nhật chỉ tiêu KPI thành công",
    });
  } catch (error) {
    console.error("Lỗi cập nhật KPI Target:", error);
    res.status(500).json({ success: false, message: "Lỗi máy chủ" });
  }
};

const getKPILeaderboard = async (req, res) => {
  try {
    const { month, year } = period(req.query);
    if (req.user.role === 'pm') return res.status(403).json({ message: 'Bảng xếp hạng này chỉ dành cho nhóm Sale.' });
    const staff = await User.find({ role: { $in: ['sale', 'sm'] }, isActive: { $ne: false } }).select('fullName username role');
    const data = await Promise.all(staff.map(async member => {
      const kpi = await staffKpi({ models, staffId: member._id, role: member.role, month, year });
      return { staff: member, totalRevenue: kpi.revenue.achieved, targetRevenue: kpi.revenue.target, percentage: kpi.revenue.percentage };
    }));
    data.sort((a, b) => b.totalRevenue - a.totalRevenue);
    res.json({ success: true, data });
  } catch (error) { res.status(error.statusCode || 500).json({ success: false, message: error.message }); }
};
module.exports = { getKPIProgress, updateKPITarget, getKPILeaderboard };
