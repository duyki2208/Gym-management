process.env.TEST_MONGO_REPLICA_SET = 'true';
const mongoose = require('mongoose');
require('../models/Counter');
const request = require('supertest');
const app = require('../server');
const Product = require('../models/Product'), SaleOrder = require('../models/SaleOrder'), Customer = require('../models/Customer');
const Invoice = require('../models/Invoice'), Transaction = require('../models/Transaction'), Setting = require('../models/Setting');
const { createTestUserAndGetToken } = require('./testSetup');
const ledger = require('../services/inventoryLedgerService');
const { createCheckout } = require('../services/posOrderService');
const { completePosPayment } = require('../services/posPaymentService');
const observe = require('../services/inventoryPaymentObservation').observe;
const review = require('../services/inventoryPaymentReviewService');
const models = { Product, SaleOrder, Customer, Invoice, Transaction, Setting, connection: mongoose.connection };
const M = ledger.inventoryModels(mongoose.connection);
const actorId = new mongoose.Types.ObjectId();
async function fixture() {
  const product = await Product.create({ name: 'Nước', stockQuantity: 10, sellPrice: 100 });
  await ledger.openShadow(models, { counts: [{ productId: String(product._id), quantity: 10 }], verifiedPendingOrderIds: [], holdMinutes: 15, maxBackdateMinutes: 1440, reasonThresholdMinutes: 60, reason: 'Đã kiểm kê' }, actorId);
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await createCheckout({ models, actorId, data: { paymentMethod: 'Chuyển khoản QR', details: [{ product: product._id, quantity: 1 }] } });
  return { product, order };
}
const args = (order, amount, id) => ({ models, orderId: order._id, amount, paymentProvider: 'sepay', providerTransactionId: id });
const action = (key, kind, extra = {}) => ({ operationKey: key, kind, reason: 'Đã đối chiếu với sao kê', evidence: 'Chứng từ BB01', ...extra });
beforeAll(async () => { await Promise.all(Object.values(M).map(model => model.init())); });

test('overpayment keeps order revenue separate from gross bank money and excess', async () => {
  const { order } = await fixture();
  await completePosPayment(args(order, 150, 'overpaid'));
  const receipt = await M.InventoryPaymentObservation.findOne();
  expect(receipt.status).toBe('review');
  expect((await Transaction.findOne()).amount).toBe(100);
  expect(await SaleOrder.findById(order._id).lean()).toMatchObject({ status: 'Đã thanh toán', paymentState: 'review', fulfillmentState: 'sold', exceptionState: 'open' });
  const list = await review.list(models, { preset: 'all' });
  expect(list.summary.received).toBe(150);
  expect(list.payments[0]).toMatchObject({ allocatedAmount: 100, unallocatedAmount: 50 });
});

test('recording excess refund is idempotent, append only and does not reverse goods/revenue', async () => {
  const { order } = await fixture(); await completePosPayment(args(order, 150, 'refund-excess'));
  const receipt = await M.InventoryPaymentObservation.findOne();
  const data = action('refund-1', 'refund_recorded', { amount: 50, refundReference: 'BANK-OUT-01', performedAt: new Date().toISOString() });
  const first = await review.act(models, receipt._id, data, actorId);
  expect(await review.act(models, receipt._id, data, actorId)).toEqual(first);
  expect(await M.InventoryPaymentAction.countDocuments()).toBe(1);
  expect((await Transaction.findOne()).amount).toBe(100);
  expect((await Product.findOne()).stockQuantity).toBe(9);
  expect((await review.list(models, { preset: 'all' })).summary).toMatchObject({ received: 150, refunded: 50, net: 100 });
  const duplicate = await completePosPayment(args(order, 150, 'refund-excess'));
  expect(duplicate.receiptClosed).toBe(true);
  expect(await Transaction.countDocuments()).toBe(1);
  await expect(M.InventoryPaymentAction.updateMany({}, { amount: 999 })).rejects.toThrow('append-only');
});

test('insufficient receipt can be held or recorded as returned but not converted into fake revenue', async () => {
  const { order } = await fixture();
  await expect(completePosPayment(args(order, 50, 'partial'))).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_MISMATCH' });
  const receipt = await M.InventoryPaymentObservation.findOne();
  await review.act(models, receipt._id, action('hold-1', 'hold', { reason: 'Chờ khách chuyển bổ sung' }), actorId);
  expect(await Transaction.countDocuments()).toBe(0);
  await review.act(models, receipt._id, action('partial-refund', 'refund_recorded', { amount: 50, refundReference: 'BANK-OUT-02', performedAt: new Date().toISOString() }), actorId);
  expect((await review.list(models, { preset: 'all' })).summary.net).toBe(0);
  expect((await SaleOrder.findById(order._id)).paymentState).toBe('unpaid');
});

test('simultaneous different refund requests cannot record a second refund', async () => {
  const { order } = await fixture();
  await expect(completePosPayment(args(order, 50, 'race-refund'))).rejects.toBeDefined();
  const receipt = await M.InventoryPaymentObservation.findOne();
  const data = { amount: 50, refundReference: 'BANK-OUT-03', performedAt: new Date().toISOString() };
  const results = await Promise.allSettled([review.act(models, receipt._id, action('refund-a', 'refund_recorded', data), actorId), review.act(models, receipt._id, action('refund-b', 'refund_recorded', data), actorId)]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(await M.InventoryPaymentAction.countDocuments({ kind: 'refund_recorded' })).toBe(1);
});

test('matching a manual confirmation links one receipt without creating another transaction', async () => {
  const { order } = await fixture(); await completePosPayment({ models, orderId: order._id, staffId: actorId });
  const receipt = await observe(models, args(order, 100, 'manual-bank'));
  await review.act(models, receipt._id, action('match-1', 'match_manual'), actorId);
  expect(await Transaction.countDocuments()).toBe(1);
  expect((await Transaction.findOne()).providerTransactionId).toBe('manual-bank');
  const second = await observe(models, args(order, 100, 'other-bank'));
  await expect(review.act(models, second._id, action('match-2', 'match_manual'), actorId)).rejects.toMatchObject({ code: 'MANUAL_PAYMENT_MISMATCH' });
});

test('changed event content stays open until original data is explicitly verified against evidence', async () => {
  const { order } = await fixture(); await completePosPayment(args(order, 100, 'conflict'));
  await expect(completePosPayment(args(order, 101, 'conflict'))).rejects.toMatchObject({ code: 'PAYMENT_EVENT_CONFLICT' });
  const receipt = await M.InventoryPaymentObservation.findOne();
  await expect(review.act(models, receipt._id, action('bad-confirm', 'confirm_original', { confirmedAmount: 101 }), actorId)).rejects.toMatchObject({ code: 'ORIGINAL_AMOUNT_MISMATCH' });
  await review.act(models, receipt._id, action('confirm-original', 'confirm_original', { confirmedAmount: 100 }), actorId);
  expect(await M.InventoryException.countDocuments({ type: 'payment_event_conflict', status: 'open' })).toBe(0);
  expect((await SaleOrder.findById(order._id)).exceptionState).toBe('resolved');
});

test('reception cannot adjudicate financial receipts or use generic exception resolution to bypass it', async () => {
  const { order } = await fixture(); await expect(completePosPayment(args(order, 50, 'permissions'))).rejects.toBeDefined();
  const receipt = await M.InventoryPaymentObservation.findOne();
  const receptionist = await createTestUserAndGetToken('reception');
  const auth = { Authorization: `Bearer ${receptionist.token}` };
  await request(app).get('/api/v1/inventory-ledger/payments?preset=all').set(auth).expect(403);
  await request(app).post(`/api/v1/inventory-ledger/payments/${receipt._id}/actions`).set(auth).send(action('blocked', 'hold')).expect(403);
  const admin = await createTestUserAndGetToken('admin');
  const record = await M.InventoryException.findOne();
  await request(app).post(`/api/v1/inventory-ledger/exceptions/${record._id}/resolve`).set({ Authorization: `Bearer ${admin.token}` }).send({ reason: 'Không được bỏ qua chứng từ', outcome: 'explained' }).expect(409);
});

test('refund requires evidence, cannot exceed excess, and action key cannot change content', async () => {
  const { order } = await fixture(); await completePosPayment(args(order, 150, 'invalid-refund'));
  const receipt = await M.InventoryPaymentObservation.findOne();
  const data = action('invalid-refund', 'refund_recorded', { amount: 150, refundReference: 'BANK-OUT-04', performedAt: new Date().toISOString() });
  await expect(review.act(models, receipt._id, data, actorId)).rejects.toMatchObject({ code: 'INVALID_REFUND_AMOUNT' });
  await expect(review.act(models, receipt._id, { ...data, amount: 50, evidence: '' }, actorId)).rejects.toMatchObject({ code: 'EVIDENCE_REQUIRED' });
  await review.act(models, receipt._id, action('held-once', 'hold'), actorId);
  await expect(review.act(models, receipt._id, action('held-once', 'hold', { reason: 'Nội dung khác' }), actorId)).rejects.toMatchObject({ code: 'OPERATION_KEY_REUSED' });
});

test('manual confirmation awaits bank proof, then provider match clears it without adding revenue twice', async () => {
  const { order } = await fixture();
  await completePosPayment({ models, orderId: order._id, staffId: actorId });
  expect((await SaleOrder.findById(order._id)).paymentState).toBe('review');
  const before = await review.list(models, { preset: 'all' });
  expect(before.summary.received).toBe(0); expect(before.manualTotal).toBe(1);
  await completePosPayment(args(order, 100, 'bank-after-manual'));
  await completePosPayment(args(order, 100, 'bank-after-manual'));
  const after = await review.list(models, { preset: 'all' });
  expect(after.summary.received).toBe(100); expect(after.manualTotal).toBe(0);
  expect(await Transaction.countDocuments()).toBe(1);
  expect((await Product.findOne()).stockQuantity).toBe(9);
  expect(await SaleOrder.findById(order._id).lean()).toMatchObject({ paymentState: 'received', fulfillmentState: 'sold', exceptionState: 'resolved' });
});

test('recording excess refund while webhook repeats preserves one financial outcome', async () => {
  const { order } = await fixture(); await completePosPayment(args(order, 150, 'refund-webhook-race'));
  const receipt = await M.InventoryPaymentObservation.findOne();
  await Promise.all([review.act(models, receipt._id, action('race-complete-refund', 'refund_recorded', { amount: 50, refundReference: 'BANK-OUT-RACE', performedAt: new Date().toISOString() }), actorId), completePosPayment(args(order, 150, 'refund-webhook-race'))]);
  expect(await Transaction.countDocuments()).toBe(1);
  expect(await M.InventoryPaymentAction.countDocuments({ kind: 'refund_recorded' })).toBe(1);
  expect((await Product.findOne()).stockQuantity).toBe(9);
  expect((await review.list(models, { preset: 'all' })).summary).toMatchObject({ received: 150, refunded: 50, net: 100 });
});
