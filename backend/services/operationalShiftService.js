const mongoose = require('mongoose');
const modelsFor = require('../models/operationalShiftModels');
const { inventoryTransaction, fail } = require('./inventoryTransaction');
const { fingerprint, insert } = require('./inventoryLedgerService');
const { resolveRolePermissionsFromSetting, PERMISSIONS } = require('../middleware/permissions');
const businessDate = value => new Date(+new Date(value) + 7 * 3600000).toISOString().slice(0, 10);
const isManager = actor => ['admin', 'om', 'manager'].includes(actor.role);
const canReadAll = actor => isManager(actor) || actor.role === 'accountant';
const validId = mongoose.isObjectIdOrHexString;
function text(value, name, required = false) {
  if (value !== undefined && (typeof value !== 'string' || value.length > 2000) || required && !value?.trim()) throw fail('INVALID_SHIFT_INPUT', `${name} không hợp lệ.`, 400);
  return value?.trim() || '';
}
async function lock(models, session) {
  if (!session) throw fail('SHIFT_TRANSACTION_REQUIRED', 'Ca vận hành cần giao dịch an toàn.', 503);
  await modelsFor(models.connection).ShiftFence.findOneAndUpdate({ _id: 'writer' }, { $inc: { revision: 1 } }, { session, upsert: true });
}
async function defaultCounter(models, session, actorId) {
  return modelsFor(models.connection).PosCounter.findOneAndUpdate({ code: 'MAIN' }, { $setOnInsert: { code: 'MAIN', name: 'Quầy chính', isActive: true, createdBy: actorId } }, { session, upsert: true, returnDocument: 'after' });
}
async function activate(models, session, actorId) {
  return modelsFor(models.connection).ShiftTrackingControl.findOneAndUpdate({ _id: 'control' }, { $setOnInsert: { activatedAt: new Date(), activatedBy: actorId } }, { upsert: true, session, returnDocument: 'after' });
}
async function visibleShift(models, id, actor, session) {
  if (!validId(id)) throw fail('INVALID_SHIFT_ID', 'Mã ca không hợp lệ.', 400);
  const shift = await modelsFor(models.connection).OperationalShift.findById(id).session(session || null).lean();
  if (!shift) throw fail('SHIFT_NOT_FOUND', 'Không tìm thấy ca.', 404);
  if (String(shift.staffId) !== String(actor._id) && !canReadAll(actor)) throw fail('SHIFT_FORBIDDEN', 'Không có quyền xem ca này.', 403);
  return shift;
}
async function open(models, data, actor) {
  await modelsFor.ensure(models.connection);
  if (typeof data.operationKey !== 'string' || !data.operationKey.trim() || data.operationKey.length > 200 || !Number.isSafeInteger(data.openingCash) || data.openingCash < 0) throw fail('INVALID_SHIFT_INPUT', 'Cần mã thao tác và tiền đầu ca nguyên không âm.', 400);
  const staffId = data.staffId || String(actor._id);
  if (!validId(staffId) || data.counterId && !validId(data.counterId)) throw fail('INVALID_SHIFT_INPUT', 'Nhân viên hoặc quầy không hợp lệ.', 400);
  if (String(staffId) !== String(actor._id) && !isManager(actor)) throw fail('SHIFT_FORBIDDEN', 'Chỉ quản lý vận hành được mở ca cho người khác.', 403);
  const note = text(data.note, 'Ghi chú');
  const hash = fingerprint({ actorId: String(actor._id), staffId: String(staffId), counterId: data.counterId || null, openingCash: data.openingCash, note });
  return inventoryTransaction(models.connection, async session => {
    const M = modelsFor(models.connection); await lock(models, session);
    const previous = await M.OperationalShift.findOne({ openingKey: data.operationKey }).session(session).lean();
    if (previous) { if (previous.requestFingerprint !== hash) throw fail('OPERATION_KEY_REUSED', 'Mã mở ca đã dùng với nội dung khác.'); return previous; }
    const staff = String(staffId) === String(actor._id) ? actor : await models.User.findById(staffId).session(session).lean();
    if (!staff || staff.isActive === false) throw fail('STAFF_UNAVAILABLE', 'Nhân viên không hoạt động.', 400);
    const counter = data.counterId ? await M.PosCounter.findOne({ _id: data.counterId, isActive: true }).session(session) : await defaultCounter(models, session, actor._id);
    if (!counter || counter.isActive === false) throw fail('COUNTER_UNAVAILABLE', 'Quầy không hoạt động.');
    const openedAt = new Date();
    await activate(models, session, actor._id);
    return insert(M.OperationalShift, { staffId, staffName: staff.fullName || staff.username, staffRole: staff.role, counterId: counter._id, counterName: counter.name, businessDate: businessDate(openedAt), openedAt, openedBy: actor._id, openingCash: data.openingCash, openingNote: note, openingKey: data.operationKey, requestFingerprint: hash }, session);
  });
}

async function selectForSale(models, actorId, data, session) {
  const M = modelsFor(models.connection); await lock(models, session);
  await activate(models, session, actorId);
  if (data.shiftId) {
    if (!validId(data.shiftId)) throw fail('INVALID_SHIFT_ID', 'Mã ca không hợp lệ.', 400);
    const shift = await M.OperationalShift.findById(data.shiftId).session(session).lean();
    if (!shift || String(shift.staffId) !== String(actorId)) throw fail('SHIFT_FORBIDDEN', 'Chỉ được chọn ca của chính mình.', 403);
    if (shift.status !== 'open' || +shift.openedAt > Date.now()) throw fail('SHIFT_CLOSED', 'Ca đã kết thúc. Chọn ca khác hoặc ghi rõ giao dịch ngoài ca.');
    return { shiftId: shift._id, counterId: shift.counterId, businessDate: shift.businessDate };
  }
  if (data.counterId && !validId(data.counterId)) throw fail('INVALID_COUNTER', 'Quầy không hợp lệ.', 400);
  const counter = data.counterId ? await M.PosCounter.findOne({ _id: data.counterId, isActive: true }).session(session) : await defaultCounter(models, session, actorId);
  if (!counter || counter.isActive === false) throw fail('COUNTER_UNAVAILABLE', 'Quầy không hoạt động.');
  return { shiftId: null, counterId: counter._id, outsideReason: text(data.outsideReason, 'Lý do ngoài ca') || 'Chưa chọn ca khi tạo đơn', outsideReasonCode: data.outsideReason?.trim() ? 'explicit_outside' : 'missing_shift_selection', businessDate: businessDate(new Date()) };
}

// No source is ever assigned to the nearest shift. A bank receipt may be
// allocated automatically only with a verified-format timestamp and one
// unique shift at its counter for that exact time (including closed shifts).
function bankTime(raw, fallback = new Date()) {
  if (typeof raw !== 'string') return { occurredAt: fallback, timeBasis: 'unverified' };
  let value = raw;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw)) value = raw.replace(' ', 'T') + '+07:00';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return { occurredAt: fallback, timeBasis: 'unverified' };
  const occurredAt = new Date(value);
  // Also reject calendar overflow (e.g. 31 February).
  const local = value.slice(0, 10);
  const offset = value.endsWith('Z') ? 0 : (value.at(-6) === '-' ? -1 : 1) * (Number(value.slice(-5, -3)) * 60 + Number(value.slice(-2)));
  if (!Number.isFinite(+occurredAt) || +occurredAt > Date.now() || new Date(+occurredAt + offset * 60000).toISOString().slice(0, 10) !== local) return { occurredAt: fallback, timeBasis: 'unverified' };
  return { occurredAt, timeBasis: 'bank_reported' };
}

async function event(models, data, session) {
  const M = modelsFor(models.connection); await lock(models, session);
  const previous = await M.ShiftEvent.findOne({ sourceKey: data.sourceKey }).session(session).lean();
  if (previous) return { event: previous, link: await M.ShiftEventLink.findById(previous._id).session(session).lean() };
  if (!Number.isSafeInteger(data.amount) || data.amount < 0 || !Number.isFinite(+new Date(data.occurredAt))) throw fail('INVALID_SHIFT_EVENT', 'Dữ liệu giao dịch ca không hợp lệ.', 400);
  let shiftId = data.shiftId || null, reasonCode = data.reasonCode || (data.outsideReason ? 'explicit_outside' : 'no_matching_shift');
  if (!shiftId && data.autoAssign && data.counterId && data.timeBasis !== 'unverified') {
    const candidates = await M.OperationalShift.find({ counterId: data.counterId, openedAt: { $lte: data.occurredAt }, $or: [{ status: 'open' }, { closedAt: { $gt: data.occurredAt } }] }).session(session).limit(101).lean();
    const User = models.User || models.connection.models.User;
    const people = User ? await User.find({ _id: { $in: candidates.map(row => row.staffId) } }).select('role isActive').session(session).lean() : [];
    const setting = models.Setting ? await models.Setting.findOne().select('rolePermissions rolePermissionsVersion').session(session).lean() : null;
    const eligible = candidates.filter(candidate => {
      const person = people.find(row => String(row._id) === String(candidate.staffId));
      if (person?.isActive === false) return false;
      if (data.orderStaffId && String(candidate.staffId) === String(data.orderStaffId)) return true;
      const permissions = resolveRolePermissionsFromSetting(person?.role || candidate.staffRole, setting);
      return permissions.includes('*') || permissions.includes(PERMISSIONS.POS_READ_ALL);
    });
    if (candidates.length > 100 || eligible.length > 1) reasonCode = 'overlapping_shifts';
    else if (eligible.length === 1) shiftId = eligible[0]._id;
    else if (candidates.length) reasonCode = 'no_receipt_authorized_shift';
  }
  if (data.timeBasis === 'unverified') reasonCode = 'unverified_payment_time';
  else if (!data.counterId) reasonCode = 'counter_unknown';
  const created = await insert(M.ShiftEvent, { sourceKey: data.sourceKey, type: data.type, orderId: data.orderId, observationId: data.observationId, actorId: data.actorId, counterId: data.counterId, initialShiftId: shiftId, occurredAt: data.occurredAt, recordedAt: new Date(), timeBasis: data.timeBasis, amount: data.amount, sourceReason: data.outsideReason }, session);
  const link = await insert(M.ShiftEventLink, { _id: created._id, shiftId, counterId: data.counterId, effectiveOccurredAt: data.occurredAt, timeBasis: data.timeBasis, status: shiftId ? 'assigned' : 'outside', reasonCode: shiftId ? undefined : reasonCode }, session);
  return { event: created, link };
}

async function summarize(models, shift, session) {
  const M = modelsFor(models.connection);
  const links = await M.ShiftEventLink.find({ shiftId: shift._id }).session(session).limit(10001).lean();
  if (links.length > 10000) throw fail('SHIFT_TOO_LARGE', 'Ca có quá nhiều giao dịch; cần công cụ kết ca theo lô có kiểm soát.');
  const events = await M.ShiftEvent.find({ _id: { $in: links.map(row => row._id) } }).session(session).sort({ occurredAt: 1 }).lean();
  const totals = { orders: 0, orderValue: 0, cashReceived: 0, bankReceived: 0, bankRefunded: 0, manualConfirmed: 0, lateChanges: 0 };
  for (const row of events) {
    if (row.type === 'order_created') { totals.orders++; totals.orderValue += row.amount; }
    if (row.type === 'cash_received') totals.cashReceived += row.amount;
    if (row.type === 'bank_received') totals.bankReceived += row.amount;
    if (row.type === 'bank_refund') totals.bankRefunded += row.amount;
    if (row.type === 'manual_confirmation') totals.manualConfirmed += row.amount;
    const link = links.find(item => String(item._id) === String(row._id));
    if (shift.closedAt && (+row.recordedAt > +shift.closedAt || link.version > 0 && +link.updatedAt > +shift.closedAt)) totals.lateChanges++;
  }
  if (shift.closingSnapshotId) {
    const snapshot = await M.ShiftClosingSnapshot.findById(shift.closingSnapshotId).session(session).lean();
    const currentIds = new Set(links.map(row => String(row._id)));
    totals.lateChanges += (snapshot?.eventLinks || []).filter(row => !currentIds.has(String(row.eventId))).length;
  }
  if (!Object.values(totals).every(Number.isSafeInteger)) throw fail('SHIFT_AMOUNT_OVERFLOW', 'Tổng tiền vượt phạm vi an toàn.', 400);
  const pendingOrders = await models.SaleOrder.find({ _id: { $in: events.filter(row => row.type === 'order_created').map(row => row.orderId) }, status: 'Chờ thanh toán' }).select('_id').session(session).lean();
  return { totals, eventLinks: links.map(row => ({ eventId: row._id, version: row.version })), pendingOrderIds: pendingOrders.map(row => row._id) };
}

async function close(models, shiftId, data, actor) {
  await modelsFor.ensure(models.connection);
  if (typeof data.operationKey !== 'string' || !data.operationKey.trim() || data.operationKey.length > 200) throw fail('INVALID_OPERATION_KEY', 'Cần mã thao tác kết ca.', 400);
  const note = text(data.note, 'Ghi chú kết ca');
  const hash = fingerprint({ shiftId, actorId: String(actor._id), note });
  return inventoryTransaction(models.connection, async session => {
    const M = modelsFor(models.connection); await lock(models, session);
    const shift = await visibleShift(models, shiftId, actor, session);
    if (String(shift.staffId) !== String(actor._id) && !isManager(actor)) throw fail('SHIFT_FORBIDDEN', 'Không có quyền kết ca này.', 403);
    if (String(shift.staffId) !== String(actor._id) && !note) throw fail('CLOSE_REASON_REQUIRED', 'Kết ca thay cần lý do.', 400);
    if (shift.status === 'closed') {
      const snapshot = await M.ShiftClosingSnapshot.findById(shift.closingSnapshotId).session(session).lean();
      if (snapshot?.closingKey === data.operationKey && snapshot.requestFingerprint === hash) return { shift, snapshot };
      throw fail('SHIFT_ALREADY_CLOSED', 'Ca đã kết thúc; bản kết ca ban đầu được giữ nguyên.');
    }
    const closedAt = new Date();
    const summary = await summarize(models, shift, session);
    const snapshot = await insert(M.ShiftClosingSnapshot, { shiftId: shift._id, businessDate: shift.businessDate, closedAt, actorId: actor._id, actorName: actor.fullName || actor.username, note, ...summary, closingKey: data.operationKey, requestFingerprint: hash }, session);
    const updated = await M.OperationalShift.findOneAndUpdate({ _id: shiftId, status: 'open' }, { $set: { status: 'closed', closedAt, closedBy: actor._id, closingNote: note, closingSnapshotId: snapshot._id } }, { session, returnDocument: 'after' });
    return { shift: updated, snapshot };
  });
}

async function allocate(models, eventId, data, actor) {
  if (!isManager(actor)) throw fail('SHIFT_FORBIDDEN', 'Chỉ OM/Admin/Quản lý được phân bổ giao dịch.', 403);
  const kind = data.kind || 'assign';
  if (!['assign', 'confirm_outside'].includes(kind) || !validId(eventId) || kind === 'assign' && !validId(data.shiftId) || !Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0 || typeof data.operationKey !== 'string' || !data.operationKey.trim() || data.operationKey.length > 200) throw fail('INVALID_ALLOCATION', 'Dữ liệu phân bổ không hợp lệ.', 400);
  const reason = text(data.reason, 'Lý do', true), evidence = text(data.evidence, 'Chứng từ', true);
  const hash = fingerprint({ ...data, eventId: String(eventId), actorId: String(actor._id) });
  return inventoryTransaction(models.connection, async session => {
    const M = modelsFor(models.connection); await lock(models, session);
    const previous = await M.ShiftAllocation.findOne({ operationKey: data.operationKey }).session(session).lean();
    if (previous) { if (previous.fingerprint !== hash) throw fail('OPERATION_KEY_REUSED', 'Mã thao tác đã dùng với nội dung khác.'); return previous.result; }
    const source = await M.ShiftEvent.findById(eventId).session(session).lean(), current = await M.ShiftEventLink.findById(eventId).session(session).lean();
    if (!source || !current) throw fail('SHIFT_EVENT_NOT_FOUND', 'Không tìm thấy giao dịch.', 404);
    if (current.version !== data.expectedVersion) throw fail('ALLOCATION_CHANGED', 'Giao dịch đã được phân bổ lại; cần tải mới.');
    const shift = kind === 'assign' ? await visibleShift(models, data.shiftId, actor, session) : null;
    if (shift && source.counterId && String(source.counterId) !== String(shift.counterId)) throw fail('COUNTER_MISMATCH', 'Ca phải thuộc đúng quầy của giao dịch.');
    let occurredAt = source.occurredAt;
    if (data.verifiedOccurredAt) {
      if (!['bank_received', 'bank_refund'].includes(source.type) || typeof data.verifiedOccurredAt !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(data.verifiedOccurredAt)) throw fail('INVALID_VERIFIED_TIME', 'Chỉ giao dịch ngân hàng được xác minh lại giờ bằng chứng từ.', 400);
      const parsed = bankTime(data.verifiedOccurredAt);
      if (parsed.timeBasis !== 'bank_reported') throw fail('INVALID_VERIFIED_TIME', 'Ngày giờ xác minh không hợp lệ hoặc nằm trong tương lai.', 400);
      occurredAt = parsed.occurredAt;
    } else if (source.timeBasis === 'unverified') throw fail('PAYMENT_TIME_REQUIRED', 'Cần xác minh giờ ngân hàng trước khi phân bổ.', 400);
    if (!Number.isFinite(+occurredAt) || +occurredAt > Date.now() || shift && (+occurredAt < +shift.openedAt || shift.closedAt && +occurredAt >= +shift.closedAt)) throw fail('SHIFT_TIME_MISMATCH', 'Giờ giao dịch không nằm trong khoảng hoạt động của ca.');
    const version = current.version + 1;
    const result = { eventId: String(eventId), shiftId: shift ? String(shift._id) : null, version, kind };
    await insert(M.ShiftAllocation, { eventId, version, fromShiftId: current.shiftId, toShiftId: shift?._id, kind, originalOccurredAt: source.occurredAt, effectiveOccurredAt: occurredAt, actorId: actor._id, actorName: actor.fullName || actor.username, reason, evidence, operationKey: data.operationKey, fingerprint: hash, result }, session);
    await M.ShiftEventLink.updateOne({ _id: eventId, version: current.version }, { $set: { shiftId: shift?._id || null, counterId: shift?.counterId || source.counterId, version, status: shift ? 'assigned' : 'outside_confirmed', ...(shift ? {} : { reasonCode: 'confirmed_outside' }), effectiveOccurredAt: occurredAt, timeBasis: 'verified_by_manager' }, ...(shift ? { $unset: { reasonCode: '' } } : {}) }, { session });
    return result;
  });
}
module.exports = { modelsFor, ensure: modelsFor.ensure, businessDate, isManager, canReadAll, lock, defaultCounter, visibleShift, open, close, selectForSale, bankTime, event, summarize, allocate };
