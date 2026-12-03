process.env.TEST_MONGO_REPLICA_SET = 'true';
const mongoose = require('mongoose');
require('../models/Counter');
const Product = require('../models/Product');
const SaleOrder = require('../models/SaleOrder');
const Customer = require('../models/Customer');
const Invoice = require('../models/Invoice');
const Transaction = require('../models/Transaction');
const Setting = require('../models/Setting');
const ImportOrder = require('../models/ImportOrder');
const ledger = require('../services/inventoryLedgerService');
const { createCheckout, cancelOrder } = require('../services/posOrderService');
const { completePosPayment } = require('../services/posPaymentService');
const request = require('supertest');
const app = require('../server');
const { createTestUserAndGetToken } = require('./testSetup');
const actorId = new mongoose.Types.ObjectId();
const models = { Product, SaleOrder, Customer, Invoice, Transaction, Setting, ImportOrder, connection: mongoose.connection };
const M = ledger.inventoryModels(mongoose.connection);
const makeProduct = (stock = 10) => Product.create({ name: 'Nước', stockQuantity: stock, sellPrice: 100, importPrice: 50 });
const open = (products, extra = {}) => ledger.openShadow(models, { counts: products.map(p => ({ productId: String(p._id), quantity: p.stockQuantity })), verifiedPendingOrderIds: [], holdMinutes: 15, maxBackdateMinutes: 1440, reasonThresholdMinutes: 60, reason: 'Kiểm kê khai mở đã xác nhận', ...extra }, actorId);
const checkout = (product, paymentMethod = 'Tiền mặt', extra = {}) => createCheckout({ models, actorId, data: { details: [{ product: product._id, quantity: 1 }], paymentMethod, ...extra } });
const event = (product, key, delta) => ({ operationKey: key, kind: 'cash_sale', actorId: String(actorId), occurredAt: new Date().toISOString(), lines: [{ productId: String(product._id), physicalDelta: delta, reservedDelta: 0 }] });
beforeAll(async () => { await Promise.all(Object.values(M).map(model => model.init())); });

test('opening is explicit, complete and cannot overwrite an existing book', async () => {
  const p = await makeProduct();
  await expect(open([p], { counts: [] })).rejects.toMatchObject({ code: 'INVALID_OPENING' });
  await open([p]);
  expect((await M.InventoryBalance.findOne()).physicalQuantity).toBe(10);
  expect(await M.InventoryEntry.countDocuments({ type: 'opening' })).toBe(1);
  await expect(open([p])).rejects.toMatchObject({ code: 'ALREADY_OPENED' });
  expect((await Product.findById(p._id)).stockQuantity).toBe(10);
});

test('shadow sources debit legacy once and replay cannot debit it again', async () => {
  const p = await makeProduct(); await open([p]);
  await checkout(p);
  expect((await Product.findById(p._id)).stockQuantity).toBe(9);
  expect((await M.InventoryBalance.findOne()).physicalQuantity).toBe(10);
  expect(await M.InventoryOutbox.countDocuments({ processedAt: null })).toBe(1);
  await ledger.replayShadow(models); await ledger.replayShadow(models);
  expect((await M.InventoryBalance.findOne()).physicalQuantity).toBe(9);
  expect((await Product.findById(p._id)).stockQuantity).toBe(9);
  const comparison = await ledger.compare(models, actorId);
  expect(comparison.backlog).toBe(0); expect(comparison.results[0].difference).toBe(0);
});

test('QR reserve, payment and duplicate payment preserve physical versus available', async () => {
  const p = await makeProduct(); await open([p]);
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await checkout(p, 'Chuyển khoản QR'); await ledger.replayShadow(models);
  expect(await M.InventoryBalance.findOne().lean()).toMatchObject({ physicalQuantity: 10, reservedQuantity: 1 });
  await completePosPayment({ models, orderId: order._id, amount: 100, paymentProvider: 'sepay', providerTransactionId: 'payment-1' });
  await completePosPayment({ models, orderId: order._id, amount: 100, paymentProvider: 'sepay', providerTransactionId: 'payment-1' });
  await ledger.replayShadow(models);
  expect(await M.InventoryBalance.findOne().lean()).toMatchObject({ physicalQuantity: 9, reservedQuantity: 0 });
  expect(await M.InventoryEntry.countDocuments({ type: 'consume' })).toBe(1);
});

test('cancelling twice releases held stock once', async () => {
  const p = await makeProduct(); await open([p]);
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await checkout(p, 'Chuyển khoản QR');
  await Promise.all([cancelOrder({ models, orderId: order._id }), cancelOrder({ models, orderId: order._id })]);
  await ledger.replayShadow(models);
  expect(await M.InventoryBalance.findOne().lean()).toMatchObject({ physicalQuantity: 10, reservedQuantity: 0 });
  expect((await Product.findById(p._id)).stockQuantity).toBe(10);
  expect(await M.InventoryEntry.countDocuments({ type: 'release' })).toBe(1);
});

test('two authoritative checkouts race for last item: one sale and one ledger entry', async () => {
  const p = await makeProduct(1); await open([p]);
  // Test-only fixture, NOT a production cutover API.
  await M.InventoryControl.updateOne({ _id: 'control' }, { mode: 'authoritative' });
  const results = await Promise.allSettled([checkout(p), checkout(p)]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(await SaleOrder.countDocuments()).toBe(1);
  expect((await Product.findById(p._id)).stockQuantity).toBe(0);
  expect(await M.InventoryBalance.findOne().lean()).toMatchObject({ physicalQuantity: 0, reservedQuantity: 0 });
  expect(await M.InventoryEntry.countDocuments({ type: 'cash_sale' })).toBe(1);
});

test('a failure on the second product rolls the entire operation back', async () => {
  const a = await makeProduct(3), b = await makeProduct(0); await open([a, b]);
  await M.InventoryControl.updateOne({ _id: 'control' }, { mode: 'authoritative' });
  await expect(checkout(a, 'Tiền mặt', { details: [{ product: a._id, quantity: 1 }, { product: b._id, quantity: 1 }] })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  expect(await SaleOrder.countDocuments()).toBe(0);
  expect((await Product.findById(a._id)).stockQuantity).toBe(3);
  expect(await M.InventoryEntry.countDocuments({ type: 'cash_sale' })).toBe(0);
});

test('same key returns same result and different content cannot reuse it', async () => {
  const p = await makeProduct(); await open([p]);
  const data = { operationKey: 'adjust-1', productId: String(p._id), quantityDelta: -1, reason: 'Hỏng chai' };
  const first = await ledger.adjust(models, data, actorId), second = await ledger.adjust(models, data, actorId);
  expect(second).toEqual(first);
  expect((await Product.findById(p._id)).stockQuantity).toBe(9);
  await expect(ledger.adjust(models, { ...data, quantityDelta: -2 }, actorId)).rejects.toMatchObject({ code: 'OPERATION_KEY_REUSED' });
  expect((await Product.findById(p._id)).stockQuantity).toBe(9);
});

test('future/backdated inventory cannot change the book', async () => {
  const p = await makeProduct(); await open([p]);
  const data = { operationKey: 'bad-time', productId: String(p._id), quantityDelta: 1, reason: 'Sai ngày' };
  await expect(ledger.adjust(models, { ...data, occurredAt: new Date(Date.now() + 60000).toISOString() }, actorId)).rejects.toMatchObject({ code: 'INVALID_INVENTORY_TIME' });
  await expect(ledger.adjust(models, { ...data, occurredAt: '2020-01-01T00:00:00Z' }, actorId)).rejects.toMatchObject({ code: 'INVALID_INVENTORY_TIME' });
  expect((await Product.findById(p._id)).stockQuantity).toBe(10);
});

test('append-only operations reject update and deletion', async () => {
  const p = await makeProduct(); await open([p]);
  await expect(M.InventoryEntry.updateMany({}, { physicalDelta: 999 })).rejects.toThrow('append-only');
  await expect(M.InventoryEntry.deleteMany({})).rejects.toThrow('append-only');
  await expect(M.InventoryOperation.findOneAndUpdate({}, { result: {} })).rejects.toThrow('append-only');
});

test('replay failure remains durable and blocks processing later source events', async () => {
  const p = await makeProduct(); await open([p]);
  await M.InventoryOutbox.create({ operationKey: 'broken', event: { operationKey: 'broken', kind: 'invalid' } });
  await checkout(p);
  expect((await ledger.replayShadow(models)).backlog).toBe(2);
  expect(await M.InventoryException.countDocuments({ type: 'shadow_replay_failed' })).toBe(1);
  expect((await Product.findById(p._id)).stockQuantity).toBe(9);
});

test('paused book rejects checkout without changing legacy quantities', async () => {
  const p = await makeProduct(); await open([p]);
  await M.InventoryControl.updateOne({}, { writesPaused: true });
  await expect(checkout(p)).rejects.toMatchObject({ code: 'INVENTORY_PAUSED' });
  expect((await Product.findById(p._id)).stockQuantity).toBe(10);
});

test('server permissions protect opening and inventory adjustments', async () => {
  const actor = await createTestUserAndGetToken('reception');
  await request(app).post('/api/v1/inventory-ledger/opening').set('Authorization', `Bearer ${actor.token}`).send({}).expect(403);
  await request(app).post('/api/v1/inventory-ledger/adjustments').set('Authorization', `Bearer ${actor.token}`).send({}).expect(403);
});

test('product retirement preserves history and direct stock edits are blocked after opening', async () => {
  const actor = await createTestUserAndGetToken('admin');
  const p = await makeProduct(); await open([p]);
  const auth = { Authorization: `Bearer ${actor.token}` };
  await request(app).put(`/api/v1/products/${p._id}`).set(auth).send({ stockQuantity: 99 }).expect(409);
  await request(app).delete(`/api/v1/products/${p._id}`).set(auth).expect(200);
  expect(await Product.findById(p._id)).toMatchObject({ isActive: false, stockQuantity: 10 });
  await expect(checkout(p)).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
});

test('import retry is idempotent and an invalid second line rolls back the first', async () => {
  const actor = await createTestUserAndGetToken('admin');
  const p = await makeProduct(); await open([p]);
  const auth = { Authorization: `Bearer ${actor.token}`, 'Idempotency-Key': 'import-test-1' };
  const body = { supplier: 'NCC', details: [{ product: p._id, quantity: 2, importPrice: 50 }] };
  await request(app).post('/api/v1/inventory/import').set(auth).send(body).expect(201);
  await request(app).post('/api/v1/inventory/import').set(auth).send(body).expect(201);
  expect((await Product.findById(p._id)).stockQuantity).toBe(12);
  expect(await ImportOrder.countDocuments()).toBe(1);
  await ledger.replayShadow(models);
  expect((await M.InventoryBalance.findOne()).physicalQuantity).toBe(12);
  await request(app).post('/api/v1/inventory/import').set({ Authorization: auth.Authorization }).send({ details: [...body.details, { product: new mongoose.Types.ObjectId(), quantity: 1, importPrice: 10 }] }).expect(404);
  expect((await Product.findById(p._id)).stockQuantity).toBe(12);
});

test('insufficient payment remains observable and same provider ID with changed payload is flagged', async () => {
  const p = await makeProduct(); await open([p]);
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await checkout(p, 'Chuyển khoản QR');
  const args = { models, orderId: order._id, amount: 50, paymentProvider: 'sepay', providerTransactionId: 'underpaid' };
  await expect(completePosPayment(args)).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_MISMATCH' });
  expect(await M.InventoryPaymentObservation.findOne().lean()).toMatchObject({ amount: 50, status: 'review' });
  expect(await M.InventoryException.countDocuments({ type: 'payment_needs_review' })).toBe(1);
  await expect(completePosPayment({ ...args, amount: 100 })).rejects.toMatchObject({ code: 'PAYMENT_EVENT_CONFLICT' });
  expect(await M.InventoryException.countDocuments({ type: 'payment_event_conflict' })).toBe(1);
  expect((await SaleOrder.findById(order._id)).status).toBe('Chờ thanh toán');
  expect(await Transaction.countDocuments()).toBe(0);
});

test('reverse entries can only reverse a non-reversed original once', async () => {
  const p = await makeProduct(); await open([p]);
  await ledger.adjust(models, { operationKey: 'loss', productId: String(p._id), quantityDelta: -1, reason: 'Hỏng' }, actorId);
  const entry = await M.InventoryEntry.findOne({ type: 'adjust' }).lean();
  const reverse = key => ledger.inventoryTransaction(models.connection, async session => {
    const control = await ledger.lockControl(models, session);
    return ledger.applyEvent(models, { operationKey: key, kind: 'reverse', occurredAt: new Date().toISOString(), actorId: String(actorId), reason: 'Kiểm đếm lại', lines: [{ productId: String(p._id), physicalDelta: 1, reservedDelta: 0, reversalOfEntryId: entry._id }] }, control, session);
  });
  await reverse('reverse-1');
  await expect(reverse('reverse-2')).rejects.toMatchObject({ code: 'ALREADY_REVERSED' });
  const reversed = await M.InventoryEntry.findOne({ type: 'reverse' }).lean();
  await expect(ledger.inventoryTransaction(models.connection, async session => ledger.applyEvent(models, { ...event(p, 'reverse-again', -1), kind: 'reverse', lines: [{ productId: String(p._id), physicalDelta: -1, reservedDelta: 0, reversalOfEntryId: reversed._id }] }, await ledger.lockControl(models, session), session))).rejects.toMatchObject({ code: 'INVALID_REVERSAL' });
});

test('location transfer is all or nothing and cannot move held goods', async () => {
  const p = await makeProduct(); const control = await open([p]);
  const other = await M.InventoryLocation.create({ code: 'DESK2', name: 'Quầy 2', createdBy: actorId });
  const data = { operationKey: 'transfer-1', productId: String(p._id), fromLocationId: String(control.locationId), toLocationId: String(other._id), quantity: 2, reason: 'Bàn giao quầy' };
  await ledger.transfer(models, data, actorId); await ledger.transfer(models, data, actorId);
  expect((await M.InventoryBalance.findOne({ locationId: other._id })).physicalQuantity).toBe(2);
  expect((await Product.findById(p._id)).stockQuantity).toBe(10);
  await expect(ledger.transfer(models, { ...data, operationKey: 'too-many', quantity: 100 }, actorId)).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
});

test('expiry is disabled in shadow and duplicate expiry releases authoritative holds once', async () => {
  const { expireReservations } = require('../services/inventoryExpiryService');
  const p = await makeProduct(1); await open([p]);
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await checkout(p, 'Chuyển khoản QR');
  await ledger.replayShadow(models);
  await M.InventoryReservation.updateOne({ orderId: order._id }, { expiresAt: new Date(Date.now() - 1000) });
  expect((await expireReservations(models)).expired).toBe(0);
  expect((await SaleOrder.findById(order._id)).status).toBe('Chờ thanh toán');
  await M.InventoryControl.updateOne({}, { mode: 'authoritative' });
  await Promise.all([expireReservations(models), expireReservations(models)]);
  expect(await M.InventoryBalance.findOne().lean()).toMatchObject({ physicalQuantity: 1, reservedQuantity: 0 });
  expect((await Product.findById(p._id)).stockQuantity).toBe(1);
  expect(await M.InventoryEntry.countDocuments({ type: 'expire' })).toBe(1);
});

test('late payment with insufficient stock is retained for review without negative inventory', async () => {
  const { expireReservations } = require('../services/inventoryExpiryService');
  const p = await makeProduct(1); await open([p]);
  await M.InventoryControl.updateOne({}, { mode: 'authoritative' });
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await checkout(p, 'Chuyển khoản QR');
  await M.InventoryReservation.updateOne({ orderId: order._id }, { expiresAt: new Date(Date.now() - 1000) });
  await expireReservations(models);
  await checkout(p); // Last unit was sold after release.
  await expect(completePosPayment({ models, orderId: order._id, amount: 100, paymentProvider: 'sepay', providerTransactionId: 'late-insufficient' })).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  expect(await M.InventoryBalance.findOne().lean()).toMatchObject({ physicalQuantity: 0, reservedQuantity: 0 });
  expect(await M.InventoryPaymentObservation.findOne().lean()).toMatchObject({ amount: 100, status: 'review' });
  expect(await M.InventoryException.countDocuments({ type: 'payment_needs_review' })).toBe(1);
});

test('payment racing expiry has one consistent stock outcome, including late reallocation', async () => {
  const { expireReservations } = require('../services/inventoryExpiryService');
  const p = await makeProduct(1); await open([p]);
  await M.InventoryControl.updateOne({}, { mode: 'authoritative' });
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await checkout(p, 'Chuyển khoản QR');
  await M.InventoryReservation.updateOne({ orderId: order._id }, { expiresAt: new Date(Date.now() - 1000) });
  await Promise.all([expireReservations(models), completePosPayment({ models, orderId: order._id, amount: 100, paymentProvider: 'sepay', providerTransactionId: 'race-payment' })]);
  expect((await SaleOrder.findById(order._id)).status).toBe('Đã thanh toán');
  expect(await M.InventoryBalance.findOne().lean()).toMatchObject({ physicalQuantity: 0, reservedQuantity: 0 });
  expect(await Transaction.countDocuments({ saleOrder: order._id })).toBe(1);
});

test('zero backdate allowance still permits current server-time operations', async () => {
  const p = await makeProduct(); await open([p], { maxBackdateMinutes: 0, reasonThresholdMinutes: 0 });
  await ledger.adjust(models, { operationKey: 'current-time', productId: String(p._id), quantityDelta: -1, reason: 'Kiểm đếm' }, actorId);
  await M.InventoryControl.updateOne({}, { mode: 'authoritative' });
  await checkout(p);
  expect((await Product.findById(p._id)).stockQuantity).toBe(8);
});

test('admin pause/resume is audited and receipt staff cannot change it', async () => {
  const actor = await createTestUserAndGetToken('admin');
  const reception = await createTestUserAndGetToken('reception');
  const p = await makeProduct(); await open([p]);
  const path = '/api/v1/inventory-ledger/pause';
  await request(app).post(path).set('Authorization', `Bearer ${reception.token}`).send({ paused: true, reason: 'test' }).expect(403);
  await request(app).post(path).set('Authorization', `Bearer ${actor.token}`).send({ paused: true, reason: 'Kiểm tra sự cố' }).expect(200);
  await expect(checkout(p)).rejects.toMatchObject({ code: 'INVENTORY_PAUSED' });
  await request(app).post(path).set('Authorization', `Bearer ${actor.token}`).send({ paused: false, reason: 'Đã đối chiếu và xử lý' }).expect(200);
  await checkout(p);
  expect(await M.InventoryModeEvent.countDocuments()).toBe(3);
});
