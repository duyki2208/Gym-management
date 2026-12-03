const shifts = require('./operationalShiftService');

async function checkout(models, order, selection, session) {
  const data = { orderId: order._id, actorId: order.staff, counterId: selection.counterId, shiftId: selection.shiftId, occurredAt: order.createdAt, timeBasis: 'server', amount: order.totalAmount, outsideReason: selection.outsideReason, reasonCode: selection.outsideReasonCode };
  await shifts.event(models, { ...data, type: 'order_created', sourceKey: `order:${order._id}` }, session);
  if (order.paymentMethod === 'Tiền mặt') {
    const receipt = await shifts.event(models, { ...data, occurredAt: order.paidAt || order.createdAt, type: 'cash_received', sourceKey: `cash:${order._id}` }, session);
    order.cashReceiptShiftId = receipt.link.shiftId || undefined;
    await order.save({ session });
  }
}
async function bankReceipt(models, order, observation, session) {
  const parsed = shifts.bankTime(observation.originalPayload?.transactionDate, observation.receivedAt);
  const recorded = await shifts.event(models, { orderId: order._id, orderStaffId: order.staff, observationId: observation._id, counterId: order.counterId, type: 'bank_received', sourceKey: `bank:${observation._id}`, ...parsed, amount: observation.amount, autoAssign: true }, session);
  observation.receiptShiftId = recorded.link.shiftId || undefined;
  observation.shiftEventId = recorded.event._id;
  observation.bankOccurredAt = parsed.timeBasis === 'bank_reported' ? parsed.occurredAt : undefined;
  await observation.save({ session });
}
async function manualConfirmation(models, order, staffId, session) {
  if (!order.operationalTrackingVersion) return; // No fabricated history for old orders.
  await shifts.event(models, { orderId: order._id, actorId: staffId, counterId: order.counterId, type: 'manual_confirmation', sourceKey: `manual-confirm:${order._id}`, occurredAt: new Date(), timeBasis: 'server', amount: order.totalAmount, outsideReason: 'Xác nhận thủ công, chưa phải khoản ngân hàng đã nhận.' }, session);
}
async function refund(models, observation, action, session) {
  const order = await models.SaleOrder.findById(observation.orderId).session(session).lean();
  return shifts.event(models, { orderId: observation.orderId, orderStaffId: order?.staff, observationId: observation._id, actorId: action.actorId, counterId: order?.counterId, type: 'bank_refund', sourceKey: `refund:${action._id}`, occurredAt: action.performedAt, timeBasis: 'verified_by_manager', amount: action.amount, autoAssign: true }, session);
}
module.exports = { checkout, bankReceipt, manualConfirmation, refund };
