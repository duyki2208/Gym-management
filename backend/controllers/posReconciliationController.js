const mongoose = require('mongoose');
const SaleOrder = require('../models/SaleOrder');
const { PERMISSIONS, userHasPermission } = require('../middleware/permissions');
const { vietnamRange, cashTotals, reconciliationModel } = require('../services/posReportingService');

const modelsFor = req => req.models || { SaleOrder, connection: mongoose.connection };
const staffFor = async req => {
  const requested = req.method === 'GET' ? req.query.staffId : req.body.staffId;
  if (requested && !mongoose.isObjectIdOrHexString(requested)) throw Object.assign(new Error('Nhân viên không hợp lệ.'), { statusCode: 400 });
  if (requested && String(requested) !== String(req.user._id) && !(await userHasPermission(req, PERMISSIONS.POS_READ_ALL))) throw Object.assign(new Error('Không có quyền đối soát nhân viên khác.'), { statusCode: 403 });
  return new mongoose.Types.ObjectId(String(requested || req.user._id));
};
const paidOrders = (models, staff, range) => models.SaleOrder.find({ staff, status: 'Đã thanh toán', $or: [
  { paidAt: range }, { paidAt: null, createdAt: range },
] }).sort({ createdAt: 1 }).populate('details.product', 'name').lean();

exports.preview = async (req, res) => {
  try {
    const staff = await staffFor(req);
    if (!req.query.startAt || !req.query.endAt) return res.status(400).json({ message: 'Cần chọn giờ bắt đầu và kết thúc ca.' });
    const range = vietnamRange({ startAt: req.query.startAt, endAt: req.query.endAt });
    if (+range.$lt - +range.$gte > 48 * 3600000) return res.status(400).json({ message: 'Ca dài tối đa 48 giờ.' });
    const orders = await paidOrders(modelsFor(req), staff, range);
    res.json({ success: true, orders, totals: cashTotals(orders) });
  } catch (error) { res.status(error.statusCode || 500).json({ message: error.message }); }
};
exports.list = async (req, res) => {
  try {
    const staff = await staffFor(req);
    const records = await reconciliationModel(modelsFor(req)).find({ staff }).sort({ createdAt: -1 }).limit(50).populate('staff', 'fullName username').lean();
    res.json({ success: true, records });
  } catch (error) { res.status(error.statusCode || 500).json({ message: error.message }); }
};
exports.create = async (req, res) => {
  try {
    const models = modelsFor(req), staff = await staffFor(req);
    const range = vietnamRange({ startAt: req.body.startAt, endAt: req.body.endAt });
    if (!req.body.startAt || !req.body.endAt || +range.$lt > Date.now() || +range.$lt - +range.$gte > 48 * 3600000) return res.status(400).json({ message: 'Ca phải đã kết thúc và dài tối đa 48 giờ.' });
    const amounts = {};
    for (const key of ['openingCash', 'cashIn', 'cashOut', 'handedOver', 'cashRefund', 'countedCash']) {
      const amount = Number(req.body[key]);
      if (!Number.isSafeInteger(amount) || amount < 0) return res.status(400).json({ message: 'Số tiền phải là số nguyên không âm.' });
      amounts[key] = amount;
    }
    const orders = await paidOrders(models, staff, range), totals = cashTotals(orders);
    const expectedCash = amounts.openingCash + totals.cashPaid + amounts.cashIn - amounts.cashOut - amounts.handedOver - amounts.cashRefund;
    const difference = amounts.countedCash - expectedCash;
    if (!Number.isSafeInteger(expectedCash) || !Number.isSafeInteger(difference)) return res.status(400).json({ message: 'Số tiền vượt phạm vi cho phép.' });
    const note = String(req.body.note || '').trim();
    if ((difference || amounts.cashIn || amounts.cashOut || amounts.handedOver || amounts.cashRefund) && !note) return res.status(400).json({ message: 'Cần giải trình chênh lệch hoặc các khoản thu/chi/bàn giao/hoàn tiền.' });
    const record = await reconciliationModel(models).create({ staff, createdBy: req.user._id, startAt: range.$gte, endAt: range.$lt, ...amounts, ...totals, expectedCash, difference, note, orderIds: orders.map(order => order._id) });
    res.status(201).json({ success: true, record });
  } catch (error) { res.status(error.code === 11000 ? 409 : error.statusCode || 500).json({ message: error.code === 11000 ? 'Ca này đã được lưu đối soát.' : error.message }); }
};
