const mongoose = require('mongoose');
const SaleOrder = require('../models/SaleOrder');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const Transaction = require('../models/Transaction');
const Invoice = require('../models/Invoice');
const posOrderService = require('../services/posOrderService');
const Setting = require('../models/Setting');
const { getBranchModels, getCentralModels } = require('../db/branchConnectionManager');
const {
  completePosPayment,
  PaymentCompletionError,
} = require('../services/posPaymentService');
const { PERMISSIONS, userHasPermission } = require('../middleware/permissions');
const { groupedSales, enrichOrders } = require('../services/posDayReportService');
const { parseSepayEvent, assertSepayOrder } = require('../services/sepayWebhookService');


const getPosModels = (req) => req.models || { SaleOrder, Product, Customer, Transaction, Invoice, Setting, connection: mongoose.connection };

exports.createCheckout = async (req, res) => {
  try {
    const saleOrder = await posOrderService.createCheckout({
      models: getPosModels(req), data: req.body, actorId: req.user?._id,
      idempotencyKey: req.headers?.['idempotency-key'],
    });
    res.status(201).json({ success: true, saleOrder });
  } catch (error) {
    res.status(error.statusCode || (error.code === 11000 ? 409 : 500)).json({ success: false, code: error.code, message: error.message });
  }
};

// @desc    Lấy trạng thái đơn hàng hiện tại
// @route   GET /api/v1/pos/order-status/:id
exports.getOrderStatus = async (req, res) => {
  try {
    const saleOrder = await SaleOrder.findById(req.params.id);
    if (!saleOrder) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng' });
    }
    const canReadAll = await userHasPermission(req, PERMISSIONS.POS_READ_ALL);
    if (!canReadAll && String(saleOrder.staff || '') !== String(req.user?._id || '')) {
      return res.status(403).json({
        success: false,
        code: 'OBJECT_ACCESS_DENIED',
        message: 'Bạn không có quyền truy cập đơn hàng này',
      });
    }
    res.status(200).json({ success: true, status: saleOrder.status });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi lấy trạng thái đơn hàng', error: error.message });
  }
};

// @desc    Webhook nhận giao dịch tiền vào từ SePay
// @route   POST /api/v1/pos/webhook
exports.handleWebhook = async (req, res) => {
  try {
    const event = parseSepayEvent(req.body);
    const branchCode = req.branchCode || req.query?.branchCode || 'HN01';

    // SePay truyền thông tin giao dịch ở root (content, transferAmount, referenceCode...)
    const { content, amount, id: sepayTxId } = event;

    console.log(`[Webhook SePay] [Chi nhánh ${branchCode}] Mã GD SePay: ${sepayTxId} | Nội dung: "${content}" | Số tiền: ${amount}`);

    // New orders use the complete ID; legacy QR references still match without a date limit.
    const match = content.match(/GYM[\s\-_]*([a-f0-9]{24}|[a-f0-9]{8})(?![a-z0-9])/i);
    if (!match) return res.status(200).json({ success: false, message: 'Nội dung chuyển khoản không có mã đơn hợp lệ' });
    const orderCode = match[1].toLowerCase();
    const filter = orderCode.length === 24
      ? { paymentReference: `GYM${orderCode.toUpperCase()}` }
      : { $expr: { $eq: [{ $substrBytes: [{ $toString: '$_id' }, 16, 8] }, orderCode] } };
    const central = req.centralModels || await getCentralModels();
    const branches = await central.Branch.find({ isActive: { $ne: false } }).select('code').lean();
    const codes = [...new Set([branchCode, ...branches.map(branch => branch.code)])];
    const matches = [];
    for (const code of codes) {
      const branchModels = code === branchCode ? getPosModels(req) : await getBranchModels(code);
      const orders = await branchModels.SaleOrder.find(filter).limit(2);
      orders.forEach(order => matches.push({ order, models: branchModels }));
    }
    if (matches.length > 1) return res.status(409).json({ success: false, code: 'AMBIGUOUS_PAYMENT_REFERENCE', message: 'Mã thanh toán trùng, cần đối soát thủ công.' });
    const matchedOrder = matches[0]?.order;
    const activeModels = matches[0]?.models;

    if (!matchedOrder) {
      console.warn(`[Webhook SePay] Không tìm thấy đơn hàng nào có 8 ký tự cuối là GYM${orderCode.toUpperCase()}`);
      return res.status(200).json({
        success: false,
        message: `Không tìm thấy đơn hàng tương ứng với mã GYM${orderCode.toUpperCase()}`
      });
    }

    assertSepayOrder(event, matchedOrder);

    // Không thoát sớm khi order đã paid: service sẽ kiểm tra và repair
    // Transaction/Invoice còn thiếu từ một lần xử lý bị gián đoạn.
    const paymentResult = await completePosPayment({
      models: activeModels,
      orderId: matchedOrder._id,
      amount,
      paymentMethod: 'Chuyển khoản QR',
      paymentProvider: 'sepay',
      providerTransactionId: sepayTxId,
      eventPayload: req.body,
    });

    console.log(`[Webhook SePay] [Chi nhánh ${branchCode}] Đối soát thành công đơn hàng ${matchedOrder._id}, hóa đơn ${paymentResult.invoice?.code || "đã đối soát"}`);

    return res.status(200).json({
      success: true,
      message: paymentResult.receiptClosed ? 'Khoản thu đã được đối soát, không xử lý lại' : paymentResult.repaired
        ? 'Đã khôi phục đầy đủ dữ liệu thanh toán còn thiếu'
        : paymentResult.duplicate
          ? 'Giao dịch đã được xử lý trước đó'
          : 'Thanh toán thành công và đã tạo hóa đơn',
      orderId: matchedOrder._id,
      invoiceCode: paymentResult.invoice?.code || null,
      idempotent: paymentResult.duplicate,
      repaired: paymentResult.repaired,
      atomic: paymentResult.usedTransaction,
    });
  } catch (error) {
    console.error('[Webhook SePay Error] Lỗi xử lý Webhook:', error);
    if (error instanceof PaymentCompletionError) {
      const providerStatus = [
        'ORDER_CANCELLED',
        'PAYMENT_AMOUNT_MISMATCH',
      ].includes(error.code)
        ? 200
        : error.statusCode;
      return res.status(providerStatus).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Lỗi hệ thống khi xử lý webhook SePay',
      error: error.message
    });
  }
};

exports.getSales = async (req, res) => {
  try {
    const { vietnamRange } = require('../services/posReportingService');
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const filter = {};
    if (!(await userHasPermission(req, PERMISSIONS.POS_READ_ALL))) filter.staff = new mongoose.Types.ObjectId(String(req.user._id));
    else if (req.query.staffId) {
      if (!mongoose.isObjectIdOrHexString(req.query.staffId)) return res.status(400).json({ message: 'Nhân viên không hợp lệ.' });
      filter.staff = new mongoose.Types.ObjectId(req.query.staffId);
    }
    const range = vietnamRange(req.query);
    if (range) filter.createdAt = range;
    if (req.query.paymentMethod && req.query.paymentMethod !== 'all') filter.paymentMethod = req.query.paymentMethod;
    if (req.query.status && req.query.status !== 'all') filter.status = req.query.status;
    if (req.query.search?.trim()) {
      const q = req.query.search.trim().slice(0, 100);
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const [products, customers, staff, invoices] = await Promise.all([
        Product.find({ name: regex }).select('_id').lean(), Customer.find({ $or: [{ name: regex }, { phone: regex }] }).select('_id').lean(),
        (req.models?.User || require('../models/User')).find({ $or: [{ fullName: regex }, { username: regex }] }).select('_id').lean(),
        Invoice.find({ type: 'pos', $or: [{ code: regex }, { 'items.name': regex }] }).select('referenceId').lean(),
      ]);
      const code = q.replace(/^XBH/i, '');
      filter.$or = [{ _id: { $in: invoices.map(invoice => invoice.referenceId) } }, { 'details.product': { $in: products.map(p => p._id) } }, { customer: { $in: customers.map(c => c._id) } }, { staff: { $in: staff.map(u => u._id) } }, { paymentReference: regex }];
      if (/^[a-f0-9]{8}$/i.test(code)) filter.$or.push({ $expr: { $regexMatch: { input: { $toString: '$_id' }, regex: code + '$', options: 'i' } } });
      if (mongoose.isObjectIdOrHexString(q)) filter.$or.push({ _id: new mongoose.Types.ObjectId(q) });
    }
    if (req.query.groupBy === 'day') return res.json(await groupedSales({ SaleOrder, Invoice, filter, page, limit: Math.min(limit, 10) }));
    const [sales, totalOrders, sums, products] = await Promise.all([
      SaleOrder.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate('customer', 'name phone').populate('staff', 'fullName username role').populate('details.product', 'name category').lean(),
      SaleOrder.countDocuments(filter),
      SaleOrder.aggregate([{ $match: { $and: [filter, { status: 'Đã thanh toán' }] } }, { $group: { _id: '$paymentMethod', amount: { $sum: '$totalAmount' } } }]),
      req.query.view === 'products' ? SaleOrder.aggregate([{ $match: { $and: [filter, { status: 'Đã thanh toán' }] } }, { $unwind: '$details' }, { $group: { _id: { product: '$details.product', sellPrice: '$details.sellPrice' }, quantity: { $sum: '$details.quantity' }, totalAmount: { $sum: { $multiply: ['$details.quantity', '$details.sellPrice'] } } } }, { $lookup: { from: Product.collection.name, localField: '_id.product', foreignField: '_id', as: 'product' } }, { $sort: { totalAmount: -1 } }]) : [],
    ]);
    const totalPaid = sums.reduce((sum, row) => sum + row.amount, 0);
    res.json({ success: true, sales: await enrichOrders({ orders: sales, Invoice }), products, summary: { totalOrders, totalAmount: totalPaid, totalPaid, cashPaid: sums.find(s => s._id === 'Tiền mặt')?.amount || 0, bankPaid: sums.find(s => s._id === 'Chuyển khoản QR')?.amount || 0 }, pagination: { page, limit, totalItems: totalOrders, totalPages: Math.max(1, Math.ceil(totalOrders / limit)) } });
  } catch (error) { res.status(error.statusCode || 500).json({ message: error.message }); }
};

// @desc    Xác nhận thanh toán thủ công cho đơn hàng POS VietQR
// @route   PATCH /api/v1/pos/orders/:id/confirm
exports.confirmPayment = async (req, res) => {
  try {
    const paymentResult = await completePosPayment({
      models: req.models || { SaleOrder, Transaction, Invoice, Product },
      orderId: req.params.id,
      paymentMethod: 'Chuyển khoản QR',
      paymentProvider: 'manual',
      staffId: req.user?._id,
    });

    res.status(200).json({
      success: true,
      message: paymentResult.receiptClosed ? 'Khoản thu đã được đối soát, không xử lý lại' : paymentResult.repaired
        ? 'Đã khôi phục đầy đủ dữ liệu thanh toán còn thiếu'
        : paymentResult.duplicate
          ? 'Đơn hàng đã được xác nhận thanh toán trước đó'
          : 'Đã xác nhận thanh toán đơn hàng thành công',
      saleOrder: paymentResult.order,
    });
  } catch (error) {
    if (error instanceof PaymentCompletionError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    res.status(500).json({ success: false, message: 'Lỗi xác nhận thanh toán', error: error.message });
  }
};

// @desc    Hủy đơn hàng chờ thanh toán và hoàn trả tồn kho
// @route   PATCH /api/v1/pos/orders/:id/cancel
exports.cancelOrder = async (req, res) => {
  try {
    const saleOrder = await posOrderService.cancelOrder({ models: getPosModels(req), orderId: req.params.id, actorId: req.user?._id });
    res.json({ success: true, saleOrder, message: 'Đã hủy đơn hàng và hoàn trả tồn kho thành công' });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, code: error.code, message: error.message });
  }
};
