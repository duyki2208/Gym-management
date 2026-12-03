const mongoose = require('mongoose');
const ledger = require('./inventoryLedgerService');
const { vietnamRange } = require('./posReportingService');
const isClosed = observation => observation.status === 'settled';
async function allocation(models, observation, session) {
  if (!mongoose.isObjectIdOrHexString(observation.orderId)) return { transaction: null, allocated: 0 };
  const transaction = await models.Transaction.findOne({ saleOrder: observation.orderId, paymentProvider: observation.provider, providerTransactionId: observation.providerTransactionId, status: 'success' }).session(session || null).lean();
  return { transaction, allocated: transaction ? Math.min(observation.amount, transaction.amount) : 0 };
}

async function refreshOrderState(models, orderId, session) {
  const M = ledger.inventoryModels(models.connection);
  const order = await models.SaleOrder.findById(orderId).session(session);
  if (!order) return;
  const outstanding = await M.InventoryPaymentObservation.exists({ orderId, status: { $in: ['received', 'review'] } }).session(session);
  const openException = await M.InventoryException.exists({ sourceId: String(orderId), status: 'open', type: { $in: ['payment_needs_review', 'payment_event_conflict', 'payment_manual_unmatched'] } }).session(session);
  order.paymentState = outstanding || openException ? 'review' : order.status === 'Đã thanh toán' ? 'received' : 'unpaid';
  order.exceptionState = outstanding || openException ? 'open' : 'resolved';
  if (order.status === 'Đã thanh toán') order.fulfillmentState = 'sold';
  else if (!outstanding && !openException && order.fulfillmentState === 'review') {
    const reservation = await M.InventoryReservation.findOne({ orderId }).session(session).lean();
    order.fulfillmentState = reservation?.status === 'held' ? 'reserved' : 'released';
  }
  await order.save({ session });
}

async function act(models, observationId, data, actorId, actorName) {
  if (!mongoose.isObjectIdOrHexString(observationId) || typeof data.operationKey !== 'string' || !data.operationKey.trim() || data.operationKey.length > 200 || !['hold', 'refund_recorded', 'match_manual', 'confirm_original'].includes(data.kind) || typeof data.reason !== 'string' || !data.reason.trim() || data.reason.length > 2000 || data.evidence !== undefined && (typeof data.evidence !== 'string' || data.evidence.length > 2000)) throw ledger.fail('INVALID_PAYMENT_ACTION', 'Cần nghiệp vụ, mã thao tác và lý do hợp lệ.', 400);
  if (data.kind !== 'hold' && !data.evidence?.trim()) throw ledger.fail('EVIDENCE_REQUIRED', 'Cần mã giao dịch hoặc chứng từ để xác nhận.', 400);
  const M = ledger.inventoryModels(models.connection);
  await require('./operationalShiftService').ensure(models.connection);
  await Promise.all([M.InventoryPaymentAction.init(), M.InventoryPaymentObservation.init()]);
  const hash = ledger.fingerprint({ ...data, observationId: String(observationId), actorId: String(actorId) });
  return ledger.inventoryTransaction(models.connection, async session => {
    // Receipt review is independent of physical-inventory opening. POS shift
    // tracking can legitimately receive money before warehouse cutover.
    await ledger.lockControl(models, session, { allowPaused: true });
    const previous = await M.InventoryPaymentAction.findOne({ operationKey: data.operationKey }).session(session).lean();
    if (previous) {
      if (previous.fingerprint !== hash) throw ledger.fail('OPERATION_KEY_REUSED', 'Mã thao tác đã dùng với nội dung khác.');
      return previous.result;
    }
    const observation = await M.InventoryPaymentObservation.findById(observationId).session(session);
    if (!observation) throw ledger.fail('PAYMENT_NOT_FOUND', 'Không tìm thấy khoản thu.', 404);
    if (isClosed(observation) && data.kind !== 'confirm_original') throw ledger.fail('PAYMENT_RECEIPT_CLOSED', 'Khoản thu đã được xử lý; không được ghi lại.');
    const { transaction, allocated } = await allocation(models, observation, session);
    const refundable = observation.amount - allocated;
    let amount = 0, refundReferenceKey, refundObservationId;
    let performedAt = new Date();
    if (data.kind === 'refund_recorded') {
      if (!Number.isSafeInteger(data.amount) || data.amount <= 0 || data.amount !== refundable) throw ledger.fail('INVALID_REFUND_AMOUNT', 'Chỉ ghi hoàn đúng khoản chưa phân bổ hoặc phần chuyển dư; không hoàn lại doanh thu đơn đã bán.', 400);
      if (typeof data.refundReference !== 'string' || !data.refundReference.trim() || data.refundReference.length > 120 || typeof data.performedAt !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(data.performedAt) || !Number.isFinite(+new Date(data.performedAt)) || +new Date(data.performedAt) > Date.now()) throw ledger.fail('INVALID_REFUND_EVIDENCE', 'Cần mã giao dịch hoàn và thời điểm hợp lệ có múi giờ; không nằm trong tương lai.', 400);
      // An unlinked manual confirmation requires matching investigation before
      // refund, otherwise the same money might be treated as extra and returned.
      const manual = await models.Transaction.findOne({ saleOrder: observation.orderId, status: 'success', paymentProvider: 'manual', $or: [{ providerTransactionId: null }, { providerTransactionId: { $exists: false } }] }).session(session);
      if (manual && !transaction) throw ledger.fail('MANUAL_MATCH_REQUIRED', 'Đơn đã xác nhận thủ công; cần xác minh khoản thu trước khi ghi hoàn.');
      amount = data.amount; performedAt = new Date(data.performedAt);
      refundObservationId = observation._id;
      refundReferenceKey = ledger.fingerprint({ account: observation.account, reference: data.refundReference.trim() });
      observation.status = 'settled';
    } else if (data.kind === 'confirm_original') {
      if (data.confirmedAmount !== observation.amount) throw ledger.fail('ORIGINAL_AMOUNT_MISMATCH', 'Số tiền trên sao kê phải khớp khoản gốc đang xác minh.', 400);
    } else if (data.kind === 'match_manual') {
      const order = await models.SaleOrder.findById(observation.orderId).session(session);
      const manual = await models.Transaction.findOne({ saleOrder: observation.orderId, status: 'success' }).session(session);
      if (!order || order.status !== 'Đã thanh toán' || !manual || manual.amount !== observation.amount || manual.paymentMethod !== 'Chuyển khoản QR' || manual.providerTransactionId && manual.providerTransactionId !== observation.providerTransactionId) throw ledger.fail('MANUAL_PAYMENT_MISMATCH', 'Khoản thu không khớp xác nhận thủ công của đơn.');
      if (await M.InventoryPaymentObservation.exists({ _id: { $ne: observation._id }, $or: [{ matchedTransactionId: manual._id }, { 'result.transactionId': String(manual._id), status: { $in: ['completed', 'settled'] } }] }).session(session)) throw ledger.fail('TRANSACTION_ALREADY_MATCHED', 'Xác nhận này đã gắn với khoản ngân hàng khác.');
      manual.paymentProvider = observation.provider; manual.providerTransactionId = observation.providerTransactionId; await manual.save({ session });
      observation.matchedTransactionId = manual._id; observation.status = 'completed';
      observation.result = { ...observation.result, orderId: String(order._id), transactionId: String(manual._id), allocatedAmount: observation.amount, matchedManually: true };
      order.paymentProvider = observation.provider; order.providerTransactionId = observation.providerTransactionId; await order.save({ session });
      await M.InventoryException.updateOne({ key: `manual-bank:${observation.orderId}`, status: 'open' }, { $set: { status: 'resolved', resolution: 'match_manual' }, $push: { history: { actorId, at: new Date(), reason: data.reason.trim(), outcome: 'match_manual' } } }, { session });
    } else {
      if (!refundable && observation.status === 'completed') throw ledger.fail('PAYMENT_ALREADY_COMPLETE', 'Khoản thu đã hoàn tất và khớp đơn.');
      observation.status = 'review';
    }
    const result = { observationId: String(observation._id), kind: data.kind, amount, status: observation.status };
    const action = await ledger.insert(M.InventoryPaymentAction, { operationKey: data.operationKey, fingerprint: hash, observationId: observation._id, actorId, actorName, kind: data.kind, reason: data.reason.trim(), evidence: data.evidence?.trim(), amount, performedAt, refundReferenceKey, refundObservationId, result }, session);
    if (data.kind === 'refund_recorded') await require('./operationalShiftBridge').refund(models, observation, action, session);
    observation.resolution = { actionId: action._id, kind: data.kind, reason: data.reason.trim(), evidence: data.evidence?.trim(), actorId, at: new Date(), refundedAmount: amount };
    await observation.save({ session });
    if (data.kind !== 'hold') await M.InventoryException.updateMany({ status: 'open', type: data.kind === 'confirm_original' ? 'payment_event_conflict' : 'payment_needs_review', 'details.observationId': String(observation._id) }, { $set: { status: 'resolved', resolution: data.kind, assignedTo: actorId }, $push: { history: { actorId, at: new Date(), reason: data.reason.trim(), outcome: data.kind } } }, { session });
    await refreshOrderState(models, observation.orderId, session);
    return result;
  });
}

async function readList(models, query, session) {
  const M = ledger.inventoryModels(models.connection);
  const range = vietnamRange(query);
  const filter = range ? { receivedAt: range } : {};
  if (query.status && query.status !== 'all') {
    if (!['received', 'completed', 'review', 'settled'].includes(query.status)) throw ledger.fail('INVALID_PAYMENT_STATUS', 'Trạng thái không hợp lệ.', 400);
    if (query.status === 'review') {
      const conflicts = await M.InventoryException.find({ type: 'payment_event_conflict', status: 'open' }).select('details.observationId').session(session).lean();
      filter.$or = [{ status: 'review' }, { _id: { $in: conflicts.map(row => row.details?.observationId).filter(mongoose.isObjectIdOrHexString).map(id => new mongoose.Types.ObjectId(id)) } }];
    } else filter.status = query.status;
  }
  const page = Math.max(1, Math.min(parseInt(query.page, 10) || 1, 100000));
  const payments = await M.InventoryPaymentObservation.find(filter).session(session).select('-originalPayload -fingerprint -account').sort({ receivedAt: -1, _id: -1 }).skip((page - 1) * 50).limit(50).populate('orderId', 'status totalAmount createdAt staff paymentState fulfillmentState exceptionState').lean();
  const total = await M.InventoryPaymentObservation.countDocuments(filter).session(session);
  const summaryRows = await M.InventoryPaymentObservation.aggregate([{ $match: range ? { receivedAt: range } : {} }, { $group: { _id: null, received: { $sum: '$amount' }, review: { $sum: { $cond: [{ $in: ['$status', ['received', 'review']] }, '$amount', 0] } }, count: { $sum: 1 } } }]).session(session);
  const refundRows = await M.InventoryPaymentAction.aggregate([{ $match: { kind: 'refund_recorded', ...(range ? { createdAt: range } : {}) } }, { $group: { _id: null, refunded: { $sum: '$amount' } } }]).session(session);
  const orderIds = payments.map(row => row.orderId?._id).filter(Boolean);
  const transactions = await models.Transaction.find({ saleOrder: { $in: orderIds }, status: 'success' }).select('saleOrder amount paymentProvider providerTransactionId').session(session).lean();
  const conflicts = await M.InventoryException.find({ type: 'payment_event_conflict', status: 'open', 'details.observationId': { $in: payments.map(row => String(row._id)) } }).select('details.observationId').session(session).lean();
  const conflictIds = new Set(conflicts.map(row => row.details.observationId));
  for (const payment of payments) {
    const transaction = transactions.find(row => String(row.saleOrder) === String(payment.orderId?._id) && row.paymentProvider === payment.provider && row.providerTransactionId === payment.providerTransactionId);
    payment.allocatedAmount = transaction ? Math.min(payment.amount, transaction.amount) : 0;
    payment.unallocatedAmount = payment.status === 'settled' ? 0 : payment.amount - payment.allocatedAmount;
    payment.hasConflict = conflictIds.has(String(payment._id));
  }
  const received = summaryRows[0]?.received || 0, refunded = refundRows[0]?.refunded || 0;
  if (![received, refunded, received - refunded, summaryRows[0]?.review || 0].every(Number.isSafeInteger)) throw ledger.fail('AMOUNT_OVERFLOW', 'Tổng tiền vượt phạm vi an toàn, cần chia nhỏ khoảng đối chiếu.', 400);
  const manualExceptions = await M.InventoryException.find({ type: 'payment_manual_unmatched', status: 'open' }).select('sourceId').session(session).lean();
  const manualIds = manualExceptions.map(row => row.sourceId).filter(mongoose.isObjectIdOrHexString).map(id => new mongoose.Types.ObjectId(id));
  const manualFilter = { saleOrder: { $in: manualIds }, status: 'success', ...(range ? { createdAt: range } : {}) };
  const manualConfirmations = await models.Transaction.find(manualFilter).session(session).select('saleOrder amount createdAt staff').populate('saleOrder', 'status totalAmount').sort({ createdAt: -1 }).limit(100).lean();
  return { payments, manualConfirmations, manualTotal: await models.Transaction.countDocuments(manualFilter).session(session), summary: { received, refunded, net: received - refunded, needsReview: summaryRows[0]?.review || 0, totalObserved: summaryRows[0]?.count || 0, dateBasis: 'system_received_at' }, pagination: { page, total, totalPages: Math.max(1, Math.ceil(total / 50)) } };
}
const list = (models, query) => ledger.inventoryTransaction(models.connection, session => readList(models, query, session));
module.exports = { act, list, allocation, refreshOrderState, isClosed };
