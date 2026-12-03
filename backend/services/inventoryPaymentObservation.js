const ledger = require('./inventoryLedgerService');
const shifts = require('./operationalShiftService');
const shiftBridge = require('./operationalShiftBridge');

// This is a receipt/investigation record, not another financial Transaction.
// It survives a rejected/late/partial payment completion and never adds revenue.
async function observe(models, { orderId, amount, paymentProvider, providerTransactionId, eventPayload }) {
  if (!models?.connection || paymentProvider === 'manual') return null;
  const tracking = await shifts.modelsFor(models.connection).ShiftTrackingControl.exists({ _id: 'control' });
  if (!tracking && !await ledger.controlFor(models)) return null;
  await shifts.ensure(models.connection);
  return ledger.inventoryTransaction(models.connection, async session => {
    const M = ledger.inventoryModels(models.connection);
    await ledger.lockControl(models, session, { allowPaused: true });
    const order = await models.SaleOrder.findById(orderId).session(session).lean();
    if (!order) return null;
    const account = `${order.paymentAccount?.bank || 'legacy'}:${order.paymentAccount?.accountNo || 'unverified'}`;
    const key = ledger.fingerprint({ paymentProvider, account, providerTransactionId });
    const originalPayload = Object.fromEntries(['content', 'gateway', 'accountNumber', 'transactionDate', 'transferType', 'transferAmount', 'id'].filter(field => eventPayload?.[field] !== undefined).map(field => [field, eventPayload[field]]));
    const hash = ledger.fingerprint({ orderId: String(orderId), amount, paymentProvider, account, providerTransactionId, originalPayload });
    const existing = await M.InventoryPaymentObservation.findOne({ key }).session(session).lean();
    if (existing) {
      if (existing.fingerprint !== hash) {
        await ledger.exception(models, { key: `payment-conflict:${key}:${hash}`, type: 'payment_event_conflict', sourceId: orderId, details: { observationId: String(existing._id), originalAmount: existing.amount, receivedAmount: amount, fingerprint: hash } }, session);
        await models.SaleOrder.updateOne({ _id: orderId }, { $set: { paymentState: 'review', exceptionState: 'open' } }, { session });
        return { conflict: true, _id: existing._id };
      }
      return existing;
    }
    const observation = await ledger.insert(M.InventoryPaymentObservation, { key, fingerprint: hash, provider: paymentProvider, account, providerTransactionId, orderId, amount, receivedAt: new Date(), originalPayload }, session);
    await shiftBridge.bankReceipt(models, order, observation, session);
    return observation;
  });
}

async function markReview(models, observation, error) {
  if (!observation || observation.conflict) return;
  const M = ledger.inventoryModels(models.connection);
  await ledger.inventoryTransaction(models.connection, async session => {
    await ledger.lockControl(models, session, { allowPaused: true });
    const current = await M.InventoryPaymentObservation.findById(observation._id).session(session).lean();
    if (!current || current.status === 'settled' || current.status === 'completed') return;
    await M.InventoryPaymentObservation.updateOne({ _id: observation._id, status: { $in: ['received', 'review'] } }, { $set: { status: 'review' }, $push: { history: { at: new Date(), code: String(error.code || 'PAYMENT_FAILED') } } }, { session });
    await ledger.exception(models, { key: `payment-review:${observation._id}:${error.code || 'failed'}`, type: 'payment_needs_review', sourceId: observation.orderId, details: { observationId: String(observation._id), amount: observation.amount, code: String(error.code || 'PAYMENT_FAILED') } }, session);
    await models.SaleOrder.updateOne({ _id: observation.orderId }, { $set: { paymentState: 'review', exceptionState: 'open' } }, { session });
    await models.SaleOrder.updateOne({ _id: observation.orderId, status: { $ne: 'Đã thanh toán' } }, { $set: { fulfillmentState: 'review' } }, { session });
  });
}

async function markCompleted(models, observation, result) {
  const M = ledger.inventoryModels(models.connection);
  await ledger.inventoryTransaction(models.connection, async session => {
    await ledger.lockControl(models, session, { allowPaused: true });
    const current = await M.InventoryPaymentObservation.findById(observation._id).session(session);
    if (!current || current.status === 'settled') return;
    if (current.result?.transactionId === String(result.transaction._id)) return;
    const excess = current.amount - result.transaction.amount;
    current.status = excess > 0 ? 'review' : 'completed';
    current.matchedTransactionId = result.transaction._id;
    current.result = { orderId: String(result.order._id), invoiceId: String(result.invoice._id), transactionId: String(result.transaction._id), allocatedAmount: result.transaction.amount, duplicate: result.duplicate, repaired: result.repaired };
    await current.save({ session });
    await M.InventoryException.updateOne({ key: `manual-bank:${observation.orderId}`, status: 'open' }, { $set: { status: 'resolved', resolution: 'provider_matched' }, $push: { history: { at: new Date(), reason: 'Giao dịch ngân hàng đã khớp xác nhận thủ công.', outcome: 'provider_matched' } } }, { session });
    if (excess > 0) await ledger.exception(models, { key: `payment-review:${observation._id}:OVERPAID`, type: 'payment_needs_review', sourceId: observation.orderId, details: { observationId: String(observation._id), amount: excess, code: 'OVERPAID' } }, session);
    await require('./inventoryPaymentReviewService').refreshOrderState(models, observation.orderId, session);
  });
}
module.exports = { observe, markReview, markCompleted };
