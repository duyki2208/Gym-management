const ledger = require('./inventoryLedgerService');
const { cancelOrder } = require('./posOrderService');
async function expireReservations(models, now = new Date()) {
  const control = await ledger.controlFor(models);
  // Shadow must observe legacy behavior rather than cancel legacy orders.
  if (!control || control.mode !== 'authoritative' || control.writesPaused) return { expired: 0 };
  const M = ledger.inventoryModels(models.connection);
  const rows = await M.InventoryReservation.find({ status: 'held', expiresAt: { $lte: now } }).sort({ expiresAt: 1 }).limit(100).lean();
  let expired = 0;
  for (const row of rows) {
    try { await cancelOrder({ models, orderId: row.orderId, expired: true, expirationCutoff: now }); expired++; }
    catch (error) { if (error.code !== 'ORDER_NOT_PENDING' && error.code !== 'RESERVATION_NOT_EXPIRED') throw error; }
  }
  return { expired };
}
module.exports = { expireReservations };
