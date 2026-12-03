const ledger = require('./inventoryLedgerService');

function orderLines(order, kind, locationId) {
  return order.details.map(item => ({ productId: String(item.product?._id || item.product), locationId: String(locationId), physicalDelta: ['cash_sale', 'consume', 'late_sale'].includes(kind) ? -item.quantity : 0, reservedDelta: kind === 'reserve' ? item.quantity : ['consume', 'release', 'expire'].includes(kind) ? -item.quantity : 0 }));
}

async function checkout(models, order, control, session) {
  if (!control) return;
  const kind = order.status === 'Đã thanh toán' ? 'cash_sale' : 'reserve';
  if (kind === 'reserve') await ledger.insert(ledger.inventoryModels(models.connection).InventoryReservation, {
    orderId: order._id, locationId: control.locationId, lines: order.details.map(line => ({ productId: line.product, quantity: line.quantity })), status: 'held', expiresAt: new Date(Date.now() + control.holdMinutes * 60000),
  }, session);
  await ledger.recordSource(models, { operationKey: `checkout:${order._id}`, kind, sourceId: String(order._id), actorId: String(order.staff), occurredAt: order.createdAt.toISOString(), lines: orderLines(order, kind, control.locationId) }, control, session);
}

async function payment(models, order, control, session, actorId) {
  if (!control) return;
  const M = ledger.inventoryModels(models.connection);
  const reservation = await M.InventoryReservation.findOne({ orderId: order._id }).session(session);
  if (!reservation) {
    // Old, already paid orders must not generate stock movements on invoice repair.
    if (order.status === 'Đã thanh toán' || +order.createdAt < +control.openingAt) return;
    throw ledger.fail('RESERVATION_MISSING', 'Đơn chưa có phiếu giữ hàng, cần kiểm tra.');
  }
  if (reservation.status === 'consumed') return;
  if (reservation.status !== 'held') {
    if (control.mode !== 'authoritative') throw ledger.fail('RESERVATION_RELEASED', 'Hàng đã nhả, cần xử lý thanh toán muộn.');
    // Entire order is reallocated atomically; an insufficient line rolls back
    // all stock movements while the independent payment observation survives.
    await ledger.recordSource(models, { operationKey: `late-payment-stock:${order._id}`, kind: 'late_sale', sourceId: String(order._id), occurredAt: new Date().toISOString(), lines: orderLines(order, 'late_sale', reservation.locationId) }, control, session);
    reservation.status = 'consumed'; await reservation.save({ session }); return;
  }
  await ledger.recordSource(models, { operationKey: `payment-stock:${order._id}`, kind: 'consume', sourceId: String(order._id), actorId: actorId ? String(actorId) : undefined, occurredAt: new Date().toISOString(), lines: orderLines(order, 'consume', reservation.locationId) }, control, session);
  reservation.status = 'consumed'; await reservation.save({ session });
}

async function release(models, order, control, session, expired = false, actorId) {
  if (!control) return;
  const M = ledger.inventoryModels(models.connection);
  const reservation = await M.InventoryReservation.findOne({ orderId: order._id }).session(session);
  if (!reservation || reservation.status !== 'held') return;
  await ledger.recordSource(models, { operationKey: `release:${order._id}`, kind: expired ? 'expire' : 'release', sourceId: String(order._id), actorId: actorId ? String(actorId) : undefined, occurredAt: new Date().toISOString(), lines: orderLines(order, 'release', reservation.locationId) }, control, session);
  reservation.status = expired ? 'expired' : 'released'; await reservation.save({ session });
}

module.exports = { checkout, payment, release };
