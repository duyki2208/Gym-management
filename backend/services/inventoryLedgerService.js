const crypto = require('node:crypto');
const mongoose = require('mongoose');
const inventoryModels = require('./inventoryModels');
const { inventoryTransaction, fail } = require('./inventoryTransaction');
const canonical = value => value === undefined ? null : value === null || typeof value !== 'object' ? value : value instanceof Date ? value.toISOString() : value instanceof mongoose.Types.ObjectId ? String(value) : Array.isArray(value) ? value.map(canonical) : Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
const fingerprint = value => crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const insert = async (Model, data, session) => (await Model.create([data], { session }))[0];
const safeInteger = (value, min = 0) => Number.isSafeInteger(value) && value >= min;
const objectId = value => mongoose.isObjectIdOrHexString(value);
const keyCheck = key => { if (typeof key !== 'string' || !key.trim() || key.length > 200) throw fail('INVALID_OPERATION_KEY', 'Cần mã thao tác tối đa 200 ký tự.', 400); };
const controlFor = (models, session) => inventoryModels(models.connection).InventoryControl.findById('control').session(session || null).lean();

async function lockControl(models, session, { allowPaused = false } = {}) {
  if (!models.connection) return null;
  const { InventoryControl, InventoryFence } = inventoryModels(models.connection);
  // Exists even before opening: transactions that started before the opening
  // cannot commit legacy writes after it without seeing the new control.
  if (session) await InventoryFence.findOneAndUpdate({ _id: 'writer' }, { $inc: { revision: 1 } }, { upsert: true, session });
  const control = await InventoryControl.findById('control').session(session);
  if (!control) return null;
  if (!session) throw fail('MONGO_TRANSACTIONS_REQUIRED', 'Kho đã khai mở, cần transaction.', 503);
  if (control.writesPaused && !allowPaused) throw fail('INVENTORY_PAUSED', 'Kho đang tạm dừng ghi, vui lòng thử lại.');
  // Serialize sources, shadow replay, comparisons and mode changes. This also
  // fences any writer that started with an older mode/epoch.
  await InventoryControl.updateOne({ _id: 'control', epoch: control.epoch }, { $inc: { revision: 1 } }, { session });
  return control.toObject();
}

async function exception(models, { key, type, sourceId, details }, session) {
  await inventoryModels(models.connection).InventoryException.updateOne({ key }, { $setOnInsert: { key, type, sourceId: String(sourceId || ''), details, status: 'open' } }, { upsert: true, session });
}

function validateTime(event, control) {
  const now = Date.now(), time = new Date(event.occurredAt || now), age = (now - +time) / 60000;
  if (!Number.isFinite(+time) || +time > now || +time < +control.openingAt || age > control.maxBackdateMinutes) throw fail('INVALID_INVENTORY_TIME', 'Thời điểm không hợp lệ, trước khai mở hoặc vượt giới hạn ghi lùi.', 400);
  if (age > control.reasonThresholdMinutes && !event.reason?.trim()) throw fail('BACKDATE_REASON_REQUIRED', 'Cần lý do ghi lùi.', 400);
  return time;
}

async function applyEvent(models, event, control, session, { replay = false } = {}) {
  const M = inventoryModels(models.connection);
  keyCheck(event.operationKey);
  const hash = fingerprint(event);
  const previous = await M.InventoryOperation.findOne({ operationKey: event.operationKey }).session(session).lean();
  if (previous) {
    if (previous.fingerprint !== hash) throw fail('OPERATION_KEY_REUSED', 'Mã thao tác đã dùng với nội dung khác.');
    return previous.result;
  }
  const occurredAt = replay ? new Date(event.occurredAt) : validateTime(event, control);
  if (!['import', 'cash_sale', 'reserve', 'consume', 'release', 'expire', 'adjust', 'transfer', 'reverse', 'late_sale'].includes(event.kind) || !Array.isArray(event.lines) || !event.lines.length || event.lines.length > 100) throw fail('INVALID_INVENTORY_EVENT', 'Nghiệp vụ kho không hợp lệ.', 400);
  const operationId = new mongoose.Types.ObjectId(), recordedAt = new Date(), entries = [];
  for (const [index, line] of event.lines.entries()) {
    const locationId = line.locationId || event.locationId || control.locationId;
    if (!objectId(line.productId) || !objectId(locationId) || !Number.isSafeInteger(line.physicalDelta) || !Number.isSafeInteger(line.reservedDelta)) throw fail('INVALID_INVENTORY_LINE', 'Dòng kho không hợp lệ.', 400);
    const product = await models.Product.findById(line.productId).session(session);
    if (!product) throw fail('PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.', 404);
    if (!await M.InventoryLocation.exists({ _id: locationId, isActive: true }).session(session)) throw fail('LOCATION_NOT_FOUND', 'Vị trí kho không hoạt động.', 404);
    let balance = await M.InventoryBalance.findOne({ productId: line.productId, locationId }).session(session);
    if (!balance) balance = await insert(M.InventoryBalance, { productId: line.productId, locationId, physicalQuantity: 0, reservedQuantity: 0 }, session);
    const physical = balance.physicalQuantity + line.physicalDelta, reserved = balance.reservedQuantity + line.reservedDelta;
    if (!Number.isSafeInteger(physical) || !Number.isSafeInteger(reserved)) throw fail('INVENTORY_OVERFLOW', 'Số lượng vượt phạm vi an toàn.', 400);
    const valid = physical >= reserved && reserved >= 0;
    if (!valid && control.mode === 'authoritative') throw fail('INSUFFICIENT_STOCK', 'Không đủ tồn khả dụng hoặc đang giữ hàng.');
    if (!valid) await exception(models, { key: `invariant:${event.operationKey}:${index}`, type: 'shadow_invariant', sourceId: event.sourceId, details: { productId: String(line.productId), physical, reserved } }, session);
    const updated = await M.InventoryBalance.findOneAndUpdate({ _id: balance._id, revision: balance.revision, ...(control.mode === 'authoritative' ? { $expr: { $and: [{ $gte: [{ $add: ['$physicalQuantity', line.physicalDelta] }, { $add: ['$reservedQuantity', line.reservedDelta] }] }, { $gte: [{ $add: ['$reservedQuantity', line.reservedDelta] }, 0] }] } } : {}) }, { $inc: { physicalQuantity: line.physicalDelta, reservedQuantity: line.reservedDelta, revision: 1 } }, { session, returnDocument: 'after' });
    if (!updated) throw fail('STOCK_CHANGED', 'Tồn kho đã thay đổi.');
    if (line.reversalOfEntryId) {
      const original = await M.InventoryEntry.findById(line.reversalOfEntryId).session(session).lean();
      if (!original || original.reversalOfEntryId || String(original.productId) !== String(line.productId) || String(original.locationId) !== String(locationId) || original.physicalDelta !== -line.physicalDelta || original.reservedDelta !== -line.reservedDelta) throw fail('INVALID_REVERSAL', 'Không thể đảo dòng này.');
      if (await M.InventoryEntry.exists({ reversalOfEntryId: original._id }).session(session)) throw fail('ALREADY_REVERSED', 'Dòng đã được đảo.');
    }
    entries.push({ operationId, lineNumber: index, productId: line.productId, locationId, type: event.kind, physicalDelta: line.physicalDelta, reservedDelta: line.reservedDelta, balanceRevision: updated.revision, occurredAt, recordedAt, actorId: event.actorId, actorType: event.actorId ? 'user' : 'system', reason: event.reason, affectedPeriod: event.affectedPeriod, ...(line.reversalOfEntryId ? { reversalOfEntryId: line.reversalOfEntryId } : {}) });
    if (control.mode === 'authoritative') {
      const balances = await M.InventoryBalance.find({ productId: line.productId }).session(session).lean();
      const available = balances.reduce((sum, item) => sum + item.physicalQuantity - item.reservedQuantity, 0);
      await models.Product.updateOne({ _id: line.productId }, { $set: { stockQuantity: available } }, { session });
    }
  }
  await M.InventoryEntry.insertMany(entries, { session });
  const result = { operationId: String(operationId), lines: entries.length };
  await insert(M.InventoryOperation, { _id: operationId, operationKey: event.operationKey, fingerprint: hash, kind: event.kind, sourceId: event.sourceId, actorId: event.actorId, actorType: event.actorId ? 'user' : 'system', occurredAt, recordedAt, epoch: control.epoch, reason: event.reason, affectedPeriod: event.affectedPeriod, result }, session);
  return result;
}

// Called IN the transaction of an existing inventory source. The outbox is
// durable even if a worker crashes; replay never debits legacy stock.
async function recordSource(models, event, control, session) {
  if (!control) return;
  if (!session) throw fail('MONGO_TRANSACTIONS_REQUIRED', 'Nguồn sổ kho cần transaction.', 503);
  const M = inventoryModels(models.connection);
  // Source timestamps are server-generated; backdate policy applies to manual
  // operations, not the few milliseconds between creating and posting a sale.
  if (control.mode === 'authoritative') return applyEvent(models, event, control, session, { replay: true });
  const previous = await M.InventoryOutbox.findOne({ operationKey: event.operationKey }).session(session).lean();
  if (previous) {
    if (fingerprint(previous.event) !== fingerprint(event)) throw fail('OPERATION_KEY_REUSED', 'Nội dung thao tác kho không khớp.');
    return;
  }
  await insert(M.InventoryOutbox, { operationKey: event.operationKey, event }, session);
}

async function replayShadow(models, limit = 100) {
  const M = inventoryModels(models.connection);
  let processed = 0;
  for (let i = 0; i < Math.min(limit, 500); i++) {
    const next = await M.InventoryOutbox.findOne({ processedAt: null }).sort({ _id: 1 }).lean();
    if (!next) break;
    try {
      await inventoryTransaction(models.connection, async session => {
        const control = await lockControl(models, session);
        if (!control || control.mode !== 'shadow') throw fail('NOT_SHADOW', 'Không ở chế độ đối chiếu.');
        const row = await M.InventoryOutbox.findById(next._id).session(session);
        if (row.processedAt) return;
        await applyEvent(models, row.event, control, session, { replay: true });
        row.processedAt = new Date(); row.lastErrorCode = undefined; await row.save({ session });
      });
      processed++;
    } catch (error) {
      await M.InventoryOutbox.updateOne({ _id: next._id }, { $inc: { attempts: 1 }, $set: { lastErrorCode: String(error.code || 'REPLAY_FAILED') } });
      await exception(models, { key: `outbox:${next._id}`, type: 'shadow_replay_failed', sourceId: next._id, details: { code: String(error.code || 'REPLAY_FAILED') } });
      break; // Preserve source order; later rows cannot hide a missing event.
    }
  }
  return { processed, backlog: await M.InventoryOutbox.countDocuments({ processedAt: null }) };
}

async function compare(models, actorId) {
  const M = inventoryModels(models.connection);
  return inventoryTransaction(models.connection, async session => {
    const control = await lockControl(models, session);
    if (!control) throw fail('NOT_OPENED', 'Chưa khai mở sổ.');
    const backlog = await M.InventoryOutbox.countDocuments({ processedAt: null }).session(session);
    const balances = await M.InventoryBalance.find().session(session).lean(), products = await models.Product.find().session(session).lean();
    const results = products.map(product => {
      const rows = balances.filter(b => String(b.productId) === String(product._id));
      const physical = rows.reduce((n, b) => n + b.physicalQuantity, 0), reserved = rows.reduce((n, b) => n + b.reservedQuantity, 0);
      return { productId: product._id, legacy: product.stockQuantity, physical, reserved, available: physical - reserved, difference: physical - reserved - product.stockQuantity, valid: rows.every(b => b.physicalQuantity >= b.reservedQuantity && b.reservedQuantity >= 0) };
    });
    const invalid = results.filter(row => row.difference || !row.valid);
    for (const row of backlog ? [] : invalid) await exception(models, { key: `comparison:${control.epoch}:${row.productId}:${row.difference}:${row.physical}:${row.reserved}`, type: 'stock_mismatch', sourceId: row.productId, details: row }, session);
    return insert(M.InventoryComparison, { controlEpoch: control.epoch, checkedAt: new Date(), backlog, results, checkedBy: actorId }, session);
  });
}

async function openShadow(models, data, actorId) {
  const M = inventoryModels(models.connection);
  // Build UNIQUE indexes before accepting any opening/write. Do not silently
  // tolerate index failures as the generic branch index sync does.
  await Promise.all(Object.values(M).map(model => model.init()));
  if (!actorId || !data.reason?.trim() || !Array.isArray(data.counts) || !data.counts.length || data.counts.length > 5000 || !safeInteger(data.holdMinutes, 1) || !safeInteger(data.maxBackdateMinutes) || !safeInteger(data.reasonThresholdMinutes) || data.reasonThresholdMinutes > data.maxBackdateMinutes) throw fail('INVALID_OPENING', 'Cần kiểm kê, lý do và cấu hình thời gian hợp lệ.', 400);
  return inventoryTransaction(models.connection, async session => {
    await lockControl(models, session);
    if (await M.InventoryControl.exists({ _id: 'control' }).session(session)) throw fail('ALREADY_OPENED', 'Cơ sở đã khai mở sổ.');
    const products = await models.Product.find().session(session).lean();
    const counts = new Map(data.counts.map(row => [String(row.productId), row.quantity]));
    if (counts.size !== data.counts.length || counts.size !== products.length || products.some(p => !safeInteger(counts.get(String(p._id))))) throw fail('INCOMPLETE_COUNT', 'Phải kiểm kê đúng một dòng cho mỗi sản phẩm.', 400);
    if (data.counts.some(row => row.expectedLegacyQuantity !== undefined && row.expectedLegacyQuantity !== products.find(p => String(p._id) === String(row.productId))?.stockQuantity)) throw fail('OPENING_SNAPSHOT_CHANGED', 'Tồn đã thay đổi trong lúc kiểm kê, cần tải lại và kiểm tra.');
    const pending = await models.SaleOrder.find({ status: 'Chờ thanh toán' }).session(session).lean();
    if (pending.some(order => order.details.some(line => !counts.has(String(line.product)) || !safeInteger(line.quantity, 1)))) throw fail('PENDING_PRODUCT_MISSING', 'Có đơn chờ tham chiếu sản phẩm đã xóa hoặc số lượng không hợp lệ; cần giải quyết trước khai mở.');
    const declared = new Set((data.verifiedPendingOrderIds || []).map(String));
    if (declared.size !== pending.length || pending.some(order => !declared.has(String(order._id)))) throw fail('PENDING_ORDERS_UNVERIFIED', 'Phải kiểm tra và xác nhận từng đơn QR chờ trước khai mở.');
    const location = await insert(M.InventoryLocation, { code: 'MAIN', name: 'Kho/quầy chính', createdBy: actorId }, session);
    const openingAt = new Date();
    const control = await insert(M.InventoryControl, { mode: 'shadow', epoch: 1, openingAt, locationId: location._id, holdMinutes: data.holdMinutes, maxBackdateMinutes: data.maxBackdateMinutes, reasonThresholdMinutes: data.reasonThresholdMinutes, openedBy: actorId }, session);
    const operationId = new mongoose.Types.ObjectId(), entries = [];
    for (const [index, product] of products.entries()) {
      const reserved = pending.reduce((sum, order) => sum + order.details.filter(line => String(line.product) === String(product._id)).reduce((n, line) => n + line.quantity, 0), 0);
      const physical = counts.get(String(product._id));
      if (reserved > physical) throw fail('OPENING_HOLD_MISMATCH', 'Hàng giữ đã xác minh vượt hàng kiểm đếm.');
      await insert(M.InventoryBalance, { productId: product._id, locationId: location._id, physicalQuantity: physical, reservedQuantity: reserved }, session);
      entries.push({ operationId, lineNumber: index, productId: product._id, locationId: location._id, type: 'opening', physicalDelta: physical, reservedDelta: reserved, balanceRevision: 0, occurredAt: openingAt, recordedAt: openingAt, actorId, reason: data.reason });
    }
    for (const order of pending) await insert(M.InventoryReservation, { orderId: order._id, locationId: location._id, lines: order.details.map(item => ({ productId: item.product, quantity: item.quantity })), expiresAt: new Date(+openingAt + data.holdMinutes * 60000), status: 'held' }, session);
    await M.InventoryEntry.insertMany(entries, { session });
    await insert(M.InventoryOperation, { _id: operationId, operationKey: 'opening', fingerprint: fingerprint(data), kind: 'opening', actorId, occurredAt: openingAt, recordedAt: openingAt, reason: data.reason, epoch: 1, result: { operationId: String(operationId) } }, session);
    await insert(M.InventoryModeEvent, { from: 'unopened', to: 'shadow', epoch: 1, actorId, reason: data.reason, evidence: { verifiedPendingOrderIds: [...declared] } }, session);
    return control;
  });
}

async function adjust(models, data, actorId) {
  keyCheck(data.operationKey);
  if (!data.reason?.trim() || !objectId(data.productId) || !Number.isSafeInteger(data.quantityDelta) || !data.quantityDelta || Math.abs(data.quantityDelta) > 1e9) throw fail('INVALID_ADJUSTMENT', 'Cần sản phẩm, lượng điều chỉnh nguyên và lý do.', 400);
  return inventoryTransaction(models.connection, async session => {
    const control = await lockControl(models, session);
    if (!control) throw fail('NOT_OPENED', 'Chưa khai mở.');
    const event = { operationKey: data.operationKey, kind: 'adjust', actorId: String(actorId), occurredAt: data.occurredAt, reason: data.reason, affectedPeriod: data.affectedPeriod, lines: [{ productId: data.productId, locationId: data.locationId || String(control.locationId), physicalDelta: data.quantityDelta, reservedDelta: 0 }] };
    // A stable request fingerprint must not depend on the server clock.
    const existing = await inventoryModels(models.connection).InventoryOperation.findOne({ operationKey: data.operationKey }).session(session).lean();
    if (control.mode === 'shadow' && !existing) {
      const M = inventoryModels(models.connection);
      if (await M.InventoryOutbox.exists({ processedAt: null }).session(session)) throw fail('REPLAY_REQUIRED', 'Cần xử lý hết hàng đợi đối chiếu trước khi điều chỉnh.');
      const balance = await M.InventoryBalance.findOne({ productId: data.productId, locationId: event.lines[0].locationId }).session(session).lean();
      if (!balance || balance.physicalQuantity + data.quantityDelta < balance.reservedQuantity) throw fail('INSUFFICIENT_STOCK', 'Điều chỉnh ảnh hưởng hàng đang giữ.');
      const updated = await models.Product.updateOne({ _id: data.productId, stockQuantity: { $gte: Math.max(0, -data.quantityDelta) } }, { $inc: { stockQuantity: data.quantityDelta } }, { session });
      if (updated.modifiedCount !== 1) throw fail('INSUFFICIENT_STOCK', 'Tồn cũ không đủ để điều chỉnh.');
    }
    return applyEvent(models, event, control, session);
  });
}

async function transfer(models, data, actorId) {
  if (!data.reason?.trim() || !safeInteger(data.quantity, 1) || !objectId(data.productId) || !objectId(data.fromLocationId) || !objectId(data.toLocationId) || data.fromLocationId === data.toLocationId) throw fail('INVALID_TRANSFER', 'Chuyển vị trí không hợp lệ.', 400);
  return inventoryTransaction(models.connection, async session => {
    const control = await lockControl(models, session);
    if (!control) throw fail('NOT_OPENED', 'Chưa khai mở.');
    const previous = await inventoryModels(models.connection).InventoryOperation.findOne({ operationKey: data.operationKey }).session(session).lean();
    const event = { operationKey: data.operationKey, kind: 'transfer', actorId: String(actorId), reason: data.reason, occurredAt: data.occurredAt, lines: [{ productId: data.productId, locationId: data.fromLocationId, physicalDelta: -data.quantity, reservedDelta: 0 }, { productId: data.productId, locationId: data.toLocationId, physicalDelta: data.quantity, reservedDelta: 0 }] };
    if (!previous) {
      const M = inventoryModels(models.connection);
      if (await M.InventoryOutbox.exists({ processedAt: null }).session(session)) throw fail('REPLAY_REQUIRED', 'Cần xử lý hết hàng đợi.');
      const source = await M.InventoryBalance.findOne({ productId: data.productId, locationId: data.fromLocationId }).session(session).lean();
      if (!source || source.physicalQuantity - source.reservedQuantity < data.quantity) throw fail('INSUFFICIENT_STOCK', 'Vị trí nguồn không đủ hàng.');
    }
    return applyEvent(models, event, control, session);
  });
}

module.exports = { inventoryModels, inventoryTransaction, fail, fingerprint, insert, safeInteger, controlFor, lockControl, exception, applyEvent, recordSource, replayShadow, compare, openShadow, adjust, transfer };
