const router = require('express').Router();
const mongoose = require('mongoose');
const { protect } = require('../middleware/authMiddleware');
const shifts = require('../services/operationalShiftService');
const { userHasPermission, PERMISSIONS } = require('../middleware/permissions');
router.use(protect);
const wrap = handler => async (req, res) => {
  try { await handler(req, res); }
  catch (error) { res.status(error.statusCode || (error.code === 11000 ? 409 : 500)).json({ success: false, code: error.code, message: error.statusCode ? error.message : 'Không thể xử lý ca vận hành.' }); }
};
router.get('/counters', wrap(async (req, res) => res.json({ success: true, counters: await shifts.modelsFor(req.models.connection).PosCounter.find({ isActive: true }).sort({ code: 1 }).lean() })));
router.post('/counters', wrap(async (req, res) => {
  if (!shifts.isManager(req.user)) throw Object.assign(new Error('Không có quyền tạo quầy.'), { statusCode: 403 });
  if (typeof req.body.code !== 'string' || !/^[A-Z0-9_-]{1,30}$/.test(req.body.code) || typeof req.body.name !== 'string' || !req.body.name.trim() || req.body.name.length > 100) throw Object.assign(new Error('Mã hoặc tên quầy không hợp lệ.'), { statusCode: 400 });
  res.status(201).json({ success: true, counter: await shifts.modelsFor(req.models.connection).PosCounter.create({ code: req.body.code, name: req.body.name.trim(), createdBy: req.user._id }) });
}));
router.get('/mine/open', wrap(async (req, res) => res.json({ success: true, shifts: await shifts.modelsFor(req.models.connection).OperationalShift.find({ staffId: req.user._id, status: 'open' }).sort({ openedAt: -1 }).limit(100).lean() })));
router.get('/staff', wrap(async (req, res) => {
  if (!shifts.isManager(req.user)) throw Object.assign(new Error('Không có quyền xem nhân sự để mở ca.'), { statusCode: 403 });
  res.json({ success: true, staff: await req.models.User.find({ isActive: { $ne: false } }).select('fullName username role').sort({ fullName: 1 }).limit(1000).lean() });
}));
router.get('/', wrap(async (req, res) => {
  const filter = {};
  if (!shifts.canReadAll(req.user) || req.query.view !== 'all') filter.staffId = req.user._id;
  if (req.query.status && req.query.status !== 'all') {
    if (!['open', 'closed'].includes(req.query.status)) throw Object.assign(new Error('Trạng thái ca không hợp lệ.'), { statusCode: 400 });
    filter.status = req.query.status;
  }
  if (req.query.businessDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.query.businessDate)) throw Object.assign(new Error('Ngày nghiệp vụ không hợp lệ.'), { statusCode: 400 });
    filter.businessDate = req.query.businessDate;
  }
  const page = Math.max(1, Math.min(parseInt(req.query.page, 10) || 1, 100000));
  const M = shifts.modelsFor(req.models.connection);
  res.json({ success: true, shifts: await M.OperationalShift.find(filter).sort({ openedAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50).lean(), total: await M.OperationalShift.countDocuments(filter), page });
}));
router.post('/', wrap(async (req, res) => res.status(201).json({ success: true, shift: await shifts.open(req.models, req.body, req.user) })));
router.get('/outside', wrap(async (req, res) => {
  if (!shifts.canReadAll(req.user)) throw Object.assign(new Error('Chỉ quản lý được xem giao dịch ngoài ca.'), { statusCode: 403 });
  const M = shifts.modelsFor(req.models.connection);
  const page = Math.max(1, Math.min(parseInt(req.query.page, 10) || 1, 100000));
  const outsideStatus = req.query.status === 'confirmed' ? 'outside_confirmed' : 'outside';
  const links = await M.ShiftEventLink.find({ status: outsideStatus }).sort({ effectiveOccurredAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50).lean();
  const events = await M.ShiftEvent.find({ _id: { $in: links.map(row => row._id) } }).populate('orderId', 'totalAmount status staff creationShiftId').populate('counterId', 'name code').lean();
  res.json({ success: true, events: links.map(link => ({ ...events.find(event => String(event._id) === String(link._id)), allocation: link })), total: await M.ShiftEventLink.countDocuments({ status: outsideStatus }), page });
}));
router.get('/orders/:id/events', wrap(async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw Object.assign(new Error('Mã đơn không hợp lệ.'), { statusCode: 400 });
  const order = await req.models.SaleOrder.findById(req.params.id).lean();
  if (!order) throw Object.assign(new Error('Không tìm thấy đơn.'), { statusCode: 404 });
  if (String(order.staff) !== String(req.user._id) && !await userHasPermission(req, PERMISSIONS.POS_READ_ALL)) throw Object.assign(new Error('Không có quyền xem đơn này.'), { statusCode: 403 });
  const M = shifts.modelsFor(req.models.connection);
  const events = await M.ShiftEvent.find({ orderId: order._id }).sort({ occurredAt: 1 }).limit(200).lean();
  const links = await M.ShiftEventLink.find({ _id: { $in: events.map(row => row._id) } }).populate('shiftId', 'staffName counterName businessDate openedAt closedAt status').lean();
  res.json({ success: true, trackingVersion: order.operationalTrackingVersion || 0, events: events.map(event => ({ ...event, allocation: links.find(link => String(link._id) === String(event._id)) })) });
}));
router.post('/events/:id/allocate', wrap(async (req, res) => res.json({ success: true, result: await shifts.allocate(req.models, req.params.id, req.body, req.user) })));
router.get('/events/:id/candidates', wrap(async (req, res) => {
  if (!shifts.canReadAll(req.user)) throw Object.assign(new Error('Không có quyền xem ca để phân bổ.'), { statusCode: 403 });
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw Object.assign(new Error('Mã giao dịch không hợp lệ.'), { statusCode: 400 });
  const M = shifts.modelsFor(req.models.connection);
  const event = await M.ShiftEvent.findById(req.params.id).lean();
  if (!event) throw Object.assign(new Error('Không tìm thấy giao dịch.'), { statusCode: 404 });
  let occurredAt = event.occurredAt;
  if (req.query.verifiedOccurredAt) {
    if (!['bank_received', 'bank_refund'].includes(event.type) || typeof req.query.verifiedOccurredAt !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(req.query.verifiedOccurredAt)) throw Object.assign(new Error('Giờ xác minh phải là giờ giao dịch ngân hàng có múi giờ.'), { statusCode: 400 });
    const parsed = shifts.bankTime(req.query.verifiedOccurredAt);
    if (parsed.timeBasis !== 'bank_reported') throw Object.assign(new Error('Ngày giờ xác minh không hợp lệ.'), { statusCode: 400 });
    occurredAt = parsed.occurredAt;
  } else if (event.timeBasis === 'unverified') return res.json({ success: true, shifts: [], needsVerifiedTime: true });
  if (!Number.isFinite(+occurredAt) || +occurredAt > Date.now()) throw Object.assign(new Error('Giờ xác minh không hợp lệ.'), { statusCode: 400 });
  res.json({ success: true, shifts: await M.OperationalShift.find({ ...(event.counterId ? { counterId: event.counterId } : {}), openedAt: { $lte: occurredAt }, $or: [{ status: 'open' }, { closedAt: { $gt: occurredAt } }] }).sort({ openedAt: -1 }).limit(100).lean() });
}));
router.get('/events/:id/history', wrap(async (req, res) => {
  if (!shifts.canReadAll(req.user)) throw Object.assign(new Error('Không có quyền xem lịch sử phân bổ.'), { statusCode: 403 });
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw Object.assign(new Error('Mã giao dịch không hợp lệ.'), { statusCode: 400 });
  const M = shifts.modelsFor(req.models.connection);
  res.json({ success: true, allocations: await M.ShiftAllocation.find({ eventId: req.params.id }).sort({ version: -1 }).limit(100).populate({ path: 'toShiftId', model: M.OperationalShift, select: 'staffName counterName businessDate' }).lean() });
}));
router.get('/:id', wrap(async (req, res) => {
  const result = await require('../services/inventoryTransaction').inventoryTransaction(req.models.connection, async session => {
    const shift = await shifts.visibleShift(req.models, req.params.id, req.user, session);
    const summary = await shifts.summarize(req.models, shift, session);
    const snapshot = shift.closingSnapshotId ? await shifts.modelsFor(req.models.connection).ShiftClosingSnapshot.findById(shift.closingSnapshotId).session(session).lean() : null;
    return { shift, ...summary, snapshot };
  });
  res.json({ success: true, ...result });
}));
router.post('/:id/close', wrap(async (req, res) => res.json({ success: true, ...await shifts.close(req.models, req.params.id, req.body, req.user) })));
module.exports = router;
