const mongoose = require('mongoose');
const SaleOrder = require('../models/SaleOrder');
const Invoice = require('../models/Invoice');
const Setting = require('../models/Setting');
const PosDayReconciliation = require('../models/PosDayReconciliation');
const versions = require('../services/posReconciliationVersionService');
const { userHasPermission, PERMISSIONS } = require('../middleware/permissions');
const { vietnamRange } = require('../services/posReportingService');
const { vietnamDay } = require('../services/teamTaskLifecycle');
const fail = (res, error) => res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Không thể xử lý yêu cầu bán hàng.' });

async function dayScope(req, session) {
  const data = req.method === 'GET' ? req.query : req.body;
  const date = data.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !Number.isFinite(+new Date(`${date}T00:00:00+07:00`)) || vietnamDay(new Date(`${date}T00:00:00+07:00`)) !== date) throw Object.assign(new Error('Ngày không hợp lệ.'), { statusCode: 400 });
  const canReadAll = await userHasPermission(req, PERMISSIONS.POS_READ_ALL);
  const staffId = data.staffId || (canReadAll ? null : String(req.user._id));
  if (staffId && !mongoose.isObjectIdOrHexString(staffId)) throw Object.assign(new Error('Nhân viên không hợp lệ.'), { statusCode: 400 });
  if (!canReadAll && String(staffId) !== String(req.user._id)) throw Object.assign(new Error('Không có quyền đối soát nhân viên khác.'), { statusCode: 403 });
  const orders = await SaleOrder.find({ createdAt: vietnamRange({ preset: 'custom', startDate: date, endDate: date }), status: 'Đã thanh toán', paymentMethod: 'Tiền mặt', ...(staffId && { staff: staffId }) }).select('_id totalAmount').session(session || null).lean();
  const systemCash = orders.reduce((sum, order) => sum + order.totalAmount, 0);
  return { date, staff: staffId || null, scopeKey: staffId ? `staff:${staffId}` : 'all', systemCash, orderIds: orders.map(order => order._id) };
}

exports.getDayReconciliation = async (req, res) => {
  try {
    const scope = await dayScope(req);
    const record = await PosDayReconciliation.findOne({ date: scope.date, scopeKey: scope.scopeKey }).populate('closedBy', 'fullName username').lean();
    res.json({ success: true, systemCash: scope.systemCash, record, stale: !!record && record.systemCash !== scope.systemCash });
  } catch (error) { fail(res, error); }
};

exports.saveDayReconciliation = async (req, res) => {
  try {
    const scope = await dayScope(req);
    const { countedCash, expectedSystemCash } = req.body;
    if (scope.date > vietnamDay() || !Number.isSafeInteger(countedCash) || countedCash < 0) return res.status(400).json({ message: 'Tiền đếm phải là số nguyên không âm; không được chốt ngày trong tương lai.' });
    if (expectedSystemCash !== undefined && expectedSystemCash !== scope.systemCash) return res.status(409).json({ message: 'Doanh thu đã thay đổi. Vui lòng tải lại và kiểm tra tiền mặt.' });
    if (!Number.isSafeInteger(scope.systemCash) || !Number.isSafeInteger(countedCash - scope.systemCash)) return res.status(400).json({ message: 'Số tiền vượt phạm vi cho phép.' });
    const record = await versions.save({ connection: req.models?.connection || mongoose.connection, Record: req.models?.PosDayReconciliation || PosDayReconciliation, actorId: req.user._id, actorName: req.user.fullName || req.user.username, date: scope.date, scopeKey: scope.scopeKey, data: req.body, readScope: session => dayScope(req, session) });
    res.json({ success: true, record });
  } catch (error) { fail(res, error); }
};

exports.getDayReconciliationHistory = async (req, res) => {
  try {
    const scope = await dayScope(req);
    const page = Math.max(1, Math.min(parseInt(req.query.page, 10) || 1, 100000));
    res.json({ success: true, ...await versions.history({ connection: req.models?.connection || mongoose.connection, Record: req.models?.PosDayReconciliation || PosDayReconciliation, date: scope.date, scopeKey: scope.scopeKey, page }) });
  } catch (error) { fail(res, error); }
};

async function readableOrder(req) {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw Object.assign(new Error('Đơn hàng không hợp lệ.'), { statusCode: 400 });
  const order = await SaleOrder.findById(req.params.id).populate('staff', 'fullName username role').populate('details.product', 'name category').populate('customer', 'name phone').lean();
  if (!order) throw Object.assign(new Error('Không tìm thấy đơn hàng.'), { statusCode: 404 });
  if (!(await userHasPermission(req, PERMISSIONS.POS_READ_ALL)) && String(order.staff?._id || order.staff) !== String(req.user._id)) throw Object.assign(new Error('Không có quyền truy cập đơn này.'), { statusCode: 403 });
  return order;
}

exports.receipt = async (req, res) => {
  try {
    const order = await readableOrder(req);
    if (order.status !== 'Đã thanh toán') return res.status(409).json({ message: 'Chỉ in lại hóa đơn đã thanh toán.' });
    const [invoice, setting] = await Promise.all([
      Invoice.findOne({ type: 'pos', referenceId: order._id }).lean(),
      Setting.findOne().select('gymName address').lean(),
    ]);
    res.json({ success: true, order, invoice, store: { name: setting?.gymName || 'Cửa hàng', address: setting?.address || '' } });
  } catch (error) { fail(res, error); }
};

exports.requestCancellation = async (req, res) => {
  try {
    const order = await readableOrder(req);
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    if (!reason || reason.length > 1000) return res.status(400).json({ message: 'Vui lòng nhập lý do đề xuất hủy (tối đa 1000 ký tự).' });
    if (order.status === 'Đã huỷ') return res.status(409).json({ message: 'Đơn này đã hủy.' });
    const updated = await SaleOrder.findOneAndUpdate({ _id: order._id, status: { $ne: 'Đã huỷ' }, 'cancelRequest.status': { $ne: 'pending' } }, { $set: { cancelRequest: { status: 'pending', reason, requestedBy: req.user._id, requestedAt: new Date() } } }, { returnDocument: 'after' });
    res.json({ success: true, order: updated || await SaleOrder.findById(order._id), message: 'Đã ghi nhận đề xuất hủy, chờ quản lý xử lý.' });
  } catch (error) { fail(res, error); }
};
