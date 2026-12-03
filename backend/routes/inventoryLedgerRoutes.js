const router = require('express').Router();
const { protect, authorize } = require('../middleware/authMiddleware');
const { requirePermission, PERMISSIONS } = require('../middleware/permissions');
const ledger = require('../services/inventoryLedgerService');
const mongoose = require('mongoose');
const paymentReview = require('../services/inventoryPaymentReviewService');
router.use(protect, requirePermission(PERMISSIONS.INVENTORY_READ));
const wrap = handler => async (req, res) => {
  try { await handler(req, res); }
  catch (error) { res.status(error.statusCode || (error.code === 11000 ? 409 : 500)).json({ success: false, code: error.code, message: error.statusCode ? error.message : 'Không thể xử lý nghiệp vụ sổ kho.' }); }
};
const manage = requirePermission(PERMISSIONS.PRODUCT_MANAGE);
router.get('/status', wrap(async (req, res) => {
  const M = ledger.inventoryModels(req.models.connection);
  const control = await ledger.controlFor(req.models);
  const [backlog, openExceptions, comparison] = await Promise.all([M.InventoryOutbox.countDocuments({ processedAt: null }), M.InventoryException.countDocuments({ status: 'open' }), M.InventoryComparison.findOne().sort({ createdAt: -1 }).lean()]);
  res.json({ success: true, control, backlog, openExceptions, comparison });
}));
router.post('/opening', authorize('admin'), wrap(async (req, res) => res.status(201).json({ success: true, control: await ledger.openShadow(req.models, req.body, req.user._id) })));
router.post('/pause', authorize('admin'), wrap(async (req, res) => {
  if (typeof req.body.paused !== 'boolean' || typeof req.body.reason !== 'string' || !req.body.reason.trim() || req.body.reason.length > 2000) throw ledger.fail('INVALID_PAUSE', 'Cần trạng thái tạm dừng và lý do.', 400);
  const control = await ledger.inventoryTransaction(req.models.connection, async session => {
    const M = ledger.inventoryModels(req.models.connection);
    const previous = await ledger.lockControl(req.models, session, { allowPaused: true });
    if (!previous) throw ledger.fail('NOT_OPENED', 'Chưa khai mở.');
    if (previous.writesPaused === req.body.paused) return previous;
    const updated = await M.InventoryControl.findOneAndUpdate({ _id: 'control', epoch: previous.epoch }, { $set: { writesPaused: req.body.paused }, $inc: { epoch: 1 } }, { session, returnDocument: 'after' });
    await ledger.insert(M.InventoryModeEvent, { from: previous.mode, to: previous.mode, epoch: updated.epoch, actorId: req.user._id, reason: req.body.reason, evidence: { previousPaused: previous.writesPaused, writesPaused: req.body.paused } }, session);
    return updated;
  });
  res.json({ success: true, control });
}));
router.get('/opening-preview', authorize('admin'), wrap(async (req, res) => {
  const products = await req.models.Product.find().select('name stockQuantity isActive').sort({ name: 1 }).limit(5001).lean();
  const pendingOrders = await req.models.SaleOrder.find({ status: 'Chờ thanh toán' }).select('createdAt totalAmount details staff paymentReference').populate('details.product', 'name').limit(5001).lean();
  if (products.length > 5000 || pendingOrders.length > 5000) throw ledger.fail('OPENING_TOO_LARGE', 'Cần công cụ khai mở theo lô có kiểm soát cho cơ sở này.');
  res.json({ success: true, products, pendingOrders });
}));
router.get('/locations', wrap(async (req, res) => res.json({ success: true, locations: await ledger.inventoryModels(req.models.connection).InventoryLocation.find().sort({ code: 1 }).lean() })));
router.post('/locations', manage, wrap(async (req, res) => {
  const { code, name } = req.body;
  if (typeof code !== 'string' || !/^[A-Z0-9_-]{1,30}$/.test(code) || typeof name !== 'string' || !name.trim() || name.length > 100) throw ledger.fail('INVALID_LOCATION', 'Mã hoặc tên vị trí không hợp lệ.', 400);
  res.status(201).json({ success: true, location: await ledger.inventoryModels(req.models.connection).InventoryLocation.create({ code, name: name.trim(), createdBy: req.user._id }) });
}));
router.get('/balances', wrap(async (req, res) => {
  const balances = await ledger.inventoryModels(req.models.connection).InventoryBalance.find().populate('productId', 'name isActive').limit(5000).lean();
  res.json({ success: true, balances: balances.map(row => ({ ...row, availableQuantity: row.physicalQuantity - row.reservedQuantity })) });
}));
router.get('/entries', wrap(async (req, res) => {
  const filter = {};
  for (const key of ['productId', 'locationId']) if (req.query[key]) {
    if (!mongoose.isObjectIdOrHexString(req.query[key])) throw ledger.fail('INVALID_ID', 'Mã không hợp lệ.', 400);
    filter[key] = req.query[key];
  }
  const page = Math.max(1, Math.min(parseInt(req.query.page, 10) || 1, 100000));
  const M = ledger.inventoryModels(req.models.connection);
  res.json({ success: true, entries: await M.InventoryEntry.find(filter).sort({ recordedAt: -1, _id: -1 }).skip((page - 1) * 100).limit(100).lean(), page, total: await M.InventoryEntry.countDocuments(filter) });
}));
router.get('/exceptions', wrap(async (req, res) => res.json({ success: true, exceptions: await ledger.inventoryModels(req.models.connection).InventoryException.find(req.query.status === 'resolved' ? { status: 'resolved' } : { status: 'open' }).sort({ createdAt: -1 }).limit(500).lean() })));
const financeRole = authorize('admin', 'om', 'accountant', 'manager');
router.get('/payments', financeRole, requirePermission(PERMISSIONS.POS_READ_ALL), wrap(async (req, res) => res.json({ success: true, ...await paymentReview.list(req.models, req.query) })));
router.get('/payments/:id/actions', financeRole, requirePermission(PERMISSIONS.POS_READ_ALL), wrap(async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw ledger.fail('INVALID_ID', 'Mã khoản thu không hợp lệ.', 400);
  const actions = await ledger.inventoryModels(req.models.connection).InventoryPaymentAction.find({ observationId: req.params.id }).populate('actorId', 'fullName username').sort({ createdAt: -1 }).limit(100).lean();
  res.json({ success: true, actions });
}));
router.post('/payments/:id/actions', financeRole, requirePermission(PERMISSIONS.PAYMENT_CONFIRM), wrap(async (req, res) => res.json({ success: true, result: await paymentReview.act(req.models, req.params.id, req.body, req.user._id, req.user.fullName || req.user.username) })));
router.post('/exceptions/:id/resolve', manage, wrap(async (req, res) => {
  const { reason, outcome } = req.body;
  if (!mongoose.isObjectIdOrHexString(req.params.id) || typeof reason !== 'string' || !reason.trim() || reason.length > 2000 || !['explained', 'loss_recorded', 'compensated', 'stock_adjusted', 'refunded', 'fulfilled', 'exchanged'].includes(outcome)) throw ledger.fail('INVALID_RESOLUTION', 'Cần kết quả xử lý và giải trình.', 400);
  const existing = await ledger.inventoryModels(req.models.connection).InventoryException.findById(req.params.id).lean();
  if (existing?.type?.startsWith('payment_')) throw ledger.fail('USE_PAYMENT_REVIEW', 'Khoản thanh toán cần xử lý tại mục Khoản thu, kèm chứng từ.');
  const record = await ledger.inventoryModels(req.models.connection).InventoryException.findOneAndUpdate({ _id: req.params.id, status: 'open' }, { $set: { status: 'resolved', assignedTo: req.user._id, resolution: outcome }, $push: { history: { actorId: req.user._id, at: new Date(), reason, outcome } } }, { returnDocument: 'after' });
  if (!record) throw ledger.fail('EXCEPTION_CHANGED', 'Ngoại lệ không còn ở trạng thái mở.');
  res.json({ success: true, record });
}));
router.post('/replay', manage, wrap(async (req, res) => res.json({ success: true, ...await ledger.replayShadow(req.models) })));
router.post('/compare', manage, wrap(async (req, res) => res.json({ success: true, comparison: await ledger.compare(req.models, req.user._id) })));
router.post('/adjustments', manage, wrap(async (req, res) => res.status(201).json({ success: true, result: await ledger.adjust(req.models, req.body, req.user._id) })));
router.post('/transfers', manage, wrap(async (req, res) => res.status(201).json({ success: true, result: await ledger.transfer(req.models, req.body, req.user._id) })));
// Cutover intentionally has no HTTP shortcut: operating evidence, a tested
// rollback adapter and payment-exception acceptance are mandatory release gates.
module.exports = router;
