const mongoose = require('mongoose');

const vietnamRange = (query, now = new Date()) => {
  if (query.startAt || query.endAt) {
    const start = new Date(query.startAt), end = new Date(query.endAt);
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || start >= end) throw Object.assign(new Error('Khoảng thời gian không hợp lệ.'), { statusCode: 400 });
    return { $gte: start, $lt: end };
  }
  const vn = new Date(+now + 7 * 3600000);
  const day = vn.toISOString().slice(0, 10);
  const midnight = new Date(`${day}T00:00:00+07:00`);
  let start = midnight, end = new Date(+midnight + 86400000);
  if (query.preset === 'all') return undefined;
  if (query.preset === 'yesterday') { end = midnight; start = new Date(+midnight - 86400000); }
  if (query.preset === 'thisWeek') start = new Date(+midnight - ((vn.getUTCDay() + 6) % 7) * 86400000);
  if (['7days', '30days'].includes(query.preset)) start = new Date(+midnight - (query.preset === '7days' ? 7 : 30) * 86400000);
  if (query.preset === 'thisMonth') { start = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), 1, -7)); end = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() + 1, 1, -7)); }
  if (query.preset === 'custom' || (!query.preset && (query.startDate || query.endDate))) {
    start = query.startDate ? new Date(`${query.startDate}T00:00:00+07:00`) : undefined;
    end = query.endDate ? new Date(+new Date(`${query.endDate}T00:00:00+07:00`) + 86400000) : undefined;
    if ((!start && !end) || (start && !Number.isFinite(+start)) || (end && !Number.isFinite(+end)) || (start && end && start >= end)) throw Object.assign(new Error('Khoảng ngày không hợp lệ.'), { statusCode: 400 });
  }
  return { ...(start && { $gte: start }), ...(end && { $lt: end }) };
};

const cashTotals = orders => orders.reduce((totals, order) => {
  if (order.status !== 'Đã thanh toán') return totals;
  totals.totalPaid += order.totalAmount;
  totals[order.paymentMethod === 'Tiền mặt' ? 'cashPaid' : 'bankPaid'] += order.totalAmount;
  totals.totalOrders += 1;
  return totals;
}, { totalPaid: 0, cashPaid: 0, bankPaid: 0, totalOrders: 0 });

const reconciliationSchema = new mongoose.Schema({
  staff: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  startAt: { type: Date, required: true }, endAt: { type: Date, required: true },
  openingCash: Number, cashIn: Number, cashOut: Number, handedOver: Number, cashRefund: Number,
  countedCash: Number, expectedCash: Number, difference: Number,
  cashPaid: Number, bankPaid: Number, totalPaid: Number, totalOrders: Number,
  orderIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'SaleOrder' }],
  note: { type: String, maxlength: 2000 },
}, { timestamps: true });
reconciliationSchema.index({ staff: 1, startAt: 1, endAt: 1 }, { unique: true });
const reconciliationModel = models => models.connection.models.CashReconciliation || models.connection.model('CashReconciliation', reconciliationSchema);
module.exports = { vietnamRange, cashTotals, reconciliationModel };
