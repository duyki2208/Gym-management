process.env.TEST_MONGO_REPLICA_SET = 'true';
const mongoose = require('mongoose');
require('../models/Counter');
const request = require('supertest');
const app = require('../server');
const Product = require('../models/Product'), SaleOrder = require('../models/SaleOrder'), Customer = require('../models/Customer');
const Invoice = require('../models/Invoice'), Transaction = require('../models/Transaction'), Setting = require('../models/Setting'), User = require('../models/User');
const shifts = require('../services/operationalShiftService');
const ledger = require('../services/inventoryLedgerService');
const { createCheckout } = require('../services/posOrderService');
const { completePosPayment } = require('../services/posPaymentService');
const { createTestUserAndGetToken } = require('./testSetup');
const models = { Product, SaleOrder, Customer, Invoice, Transaction, Setting, User, connection: mongoose.connection };
const M = shifts.modelsFor(mongoose.connection);
const actor = { _id: new mongoose.Types.ObjectId(), role: 'reception', fullName: 'Lễ tân A' };
const manager = { _id: new mongoose.Types.ObjectId(), role: 'om', fullName: 'OM' };
const open = (key, who = actor) => shifts.open(models, { operationKey: key, openingCash: 1000 }, who);
const product = () => Product.create({ name: 'Nước', stockQuantity: 10, sellPrice: 100 });
const checkout = (p, shift, paymentMethod = 'Tiền mặt', actorId = actor._id) => createCheckout({ models, actorId, data: { paymentMethod, details: [{ product: p._id, quantity: 1 }], ...(shift ? { shiftId: String(shift._id) } : { outsideReason: 'Bán ngoài giờ trực' }) } });
const close = (shift, key = 'close-1') => shifts.close(models, shift._id, { operationKey: key, note: 'Đã kết thúc công việc' }, actor);
beforeAll(async () => { await shifts.ensure(mongoose.connection); });

test('opening uses server time, Vietnam start-date and operation idempotency', async () => {
  const first = await open('start'); const second = await open('start');
  expect(String(second._id)).toBe(String(first._id));
  expect(first.businessDate).toBe(shifts.businessDate(first.openedAt));
  expect(shifts.businessDate('2026-11-30T16:59:59Z')).toBe('2026-11-30');
  expect(shifts.businessDate('2026-11-30T17:00:00Z')).toBe('2026-12-01');
  await expect(shifts.open(models, { operationKey: 'start', openingCash: 2000 }, actor)).rejects.toMatchObject({ code: 'OPERATION_KEY_REUSED' });
});

test('cash sale links creation and receipt to selected own shift, opening cash is separate', async () => {
  const p = await product(), shift = await open('cash-shift');
  const order = await checkout(p, shift);
  expect(String(order.creationShiftId)).toBe(String(shift._id));
  expect(String(order.cashReceiptShiftId)).toBe(String(shift._id));
  const report = await ledger.inventoryTransaction(models.connection, session => shifts.summarize(models, shift, session));
  expect(report.totals).toMatchObject({ orders: 1, orderValue: 100, cashReceived: 100, bankReceived: 0 });
  expect(shift.openingCash).toBe(1000);
});

test('closed/foreign shift rejects sale and rolls stock back', async () => {
  const p = await product(), shift = await open('closed-shift');
  await expect(checkout(p, shift, 'Tiền mặt', manager._id)).rejects.toMatchObject({ code: 'SHIFT_FORBIDDEN' });
  await close(shift);
  await expect(checkout(p, shift)).rejects.toMatchObject({ code: 'SHIFT_CLOSED' });
  expect((await Product.findById(p._id)).stockQuantity).toBe(10);
  expect(await SaleOrder.countDocuments()).toBe(0);
});

test('no selection remains outside even if there is only one open shift', async () => {
  const p = await product(); await open('must-select');
  const order = await checkout(p);
  expect(order.creationShiftId).toBeFalsy();
  const events = await M.ShiftEvent.find({ orderId: order._id }).lean();
  expect(events).toHaveLength(2);
  expect(await M.ShiftEventLink.countDocuments({ status: 'outside' })).toBe(2);
});

test('payment after closing goes to receiving-time shift, not creation shift', async () => {
  const p = await product();
  await ledger.openShadow(models, { counts: [{ productId: String(p._id), quantity: 10 }], verifiedPendingOrderIds: [], holdMinutes: 15, maxBackdateMinutes: 1440, reasonThresholdMinutes: 60, reason: 'Kiểm kê' }, manager._id);
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const first = await open('first'); const order = await checkout(p, first, 'Chuyển khoản QR'); await close(first);
  const second = await open('second'); const transactionDate = new Date().toISOString();
  await completePosPayment({ models, orderId: order._id, amount: 100, paymentProvider: 'sepay', providerTransactionId: 'shift-bank', eventPayload: { transactionDate } });
  const event = await M.ShiftEvent.findOne({ type: 'bank_received' }).lean();
  const link = await M.ShiftEventLink.findById(event._id).lean();
  expect(String(link.shiftId)).toBe(String(second._id));
  expect(String((await SaleOrder.findById(order._id)).creationShiftId)).toBe(String(first._id));
});

test('ambiguous bank receipt and missing bank time stay outside', async () => {
  const first = await open('overlap-1'); await open('overlap-2');
  await ledger.inventoryTransaction(models.connection, async session => {
    await shifts.event(models, { sourceKey: 'overlap-bank', type: 'bank_received', counterId: first.counterId, occurredAt: new Date(), timeBasis: 'bank_reported', amount: 100, autoAssign: true }, session);
    await shifts.event(models, { sourceKey: 'unknown-time', type: 'bank_received', counterId: first.counterId, occurredAt: new Date(), timeBasis: 'unverified', amount: 100, autoAssign: true }, session);
  });
  expect((await M.ShiftEventLink.find().sort({ createdAt: 1 }).lean()).map(row => row.reasonCode).sort()).toEqual(['overlapping_shifts', 'unverified_payment_time']);
});

test('closing snapshot is immutable and late receipt is shown separately', async () => {
  const shift = await open('late-close');
  const occurredAt = new Date();
  const closed = await close(shift);
  await ledger.inventoryTransaction(models.connection, session => shifts.event(models, { sourceKey: 'late-receipt', type: 'bank_received', counterId: shift.counterId, occurredAt, timeBasis: 'bank_reported', amount: 100, autoAssign: true }, session));
  const live = await ledger.inventoryTransaction(models.connection, session => shifts.summarize(models, closed.shift, session));
  expect(live.totals.bankReceived).toBe(100); expect(live.totals.lateChanges).toBe(1);
  expect((await M.ShiftClosingSnapshot.findById(closed.snapshot._id)).totals.bankReceived).toBe(0);
  expect((await close(shift)).snapshot._id.toString()).toBe(closed.snapshot._id.toString());
  await expect(M.ShiftClosingSnapshot.updateMany({}, { totals: {} })).rejects.toThrow('append-only');
});

test('manual allocation requires authority, evidence, exact counter/time and current version', async () => {
  const shift = await open('allocation');
  const created = await ledger.inventoryTransaction(models.connection, session => shifts.event(models, { sourceKey: 'outside-bank', type: 'bank_received', counterId: shift.counterId, occurredAt: new Date(), timeBasis: 'unverified', amount: 100 }, session));
  const data = { operationKey: 'allocate-1', shiftId: String(shift._id), expectedVersion: 0, reason: 'Đã kiểm tra sao kê', evidence: 'BANK-001', verifiedOccurredAt: new Date().toISOString() };
  await expect(shifts.allocate(models, created.event._id, data, actor)).rejects.toMatchObject({ code: 'SHIFT_FORBIDDEN' });
  await expect(shifts.allocate(models, created.event._id, { ...data, evidence: '' }, manager)).rejects.toMatchObject({ code: 'INVALID_SHIFT_INPUT' });
  const result = await shifts.allocate(models, created.event._id, data, manager);
  expect(await shifts.allocate(models, created.event._id, data, manager)).toEqual(result);
  await expect(shifts.allocate(models, created.event._id, { ...data, operationKey: 'stale-allocate' }, manager)).rejects.toMatchObject({ code: 'ALLOCATION_CHANGED' });
  expect(await M.ShiftAllocation.countDocuments()).toBe(1);
  expect((await M.ShiftEvent.findById(created.event._id)).timeBasis).toBe('unverified');
});

test('close racing cash checkout never leaves half-linked or half-debited order', async () => {
  const p = await product(), shift = await open('race-close');
  const results = await Promise.allSettled([checkout(p, shift), close(shift)]);
  const successfulSale = results[0].status === 'fulfilled';
  const closed = await M.OperationalShift.findById(shift._id).lean();
  const snapshot = await M.ShiftClosingSnapshot.findById(closed.closingSnapshotId).lean();
  expect(snapshot.totals.orders).toBe(successfulSale ? 1 : 0);
  expect((await Product.findById(p._id)).stockQuantity).toBe(successfulSale ? 9 : 10);
});

test('bank timestamps reject calendar overflow/future and accept explicit Vietnamese/ISO time', () => {
  expect(shifts.bankTime('2026-02-31 08:00:00').timeBasis).toBe('unverified');
  expect(shifts.bankTime('2099-01-01T00:00:00Z').timeBasis).toBe('unverified');
  expect(shifts.bankTime('2026-11-30 08:00:00').occurredAt.toISOString()).toBe('2026-11-30T01:00:00.000Z');
  expect(shifts.bankTime('2026-11-30T08:00:00+07:00').timeBasis).toBe('bank_reported');
});

test('API hides other staff shifts and preserves old orders without fabricating event history', async () => {
  const staff = await createTestUserAndGetToken('reception');
  const admin = await createTestUserAndGetToken('admin');
  const shift = await open('private-shift', admin.user);
  const auth = { Authorization: `Bearer ${staff.token}` };
  await request(app).get(`/api/v1/pos-shifts/${shift._id}`).set(auth).expect(403);
  await request(app).get('/api/v1/pos-shifts/outside').set(auth).expect(403);
  await request(app).post(`/api/v1/pos-shifts/${shift._id}/close`).set(auth).send({ operationKey: 'bad-close' }).expect(403);
  const p = await product(); const order = await SaleOrder.create({ staff: staff.user._id, totalAmount: 100, details: [{ product: p._id, quantity: 1, sellPrice: 100 }] });
  const read = await request(app).get(`/api/v1/pos-shifts/orders/${order._id}/events`).set(auth).expect(200);
  expect(read.body.trackingVersion).toBe(0); expect(read.body.events).toHaveLength(0);
});

test('overnight shift keeps its start business date when closed on a later day', async () => {
  const shift = await open('overnight');
  // Raw fixture only: application model/API intentionally forbids rewriting an opening.
  await M.OperationalShift.collection.updateOne({ _id: shift._id }, { $set: { openedAt: new Date('2026-11-30T16:30:00Z'), businessDate: '2026-11-30' } });
  await ledger.inventoryTransaction(models.connection, session => shifts.event(models, { sourceKey: 'after-midnight-bank', type: 'bank_received', counterId: shift.counterId, occurredAt: new Date('2026-11-30T17:30:00Z'), timeBasis: 'bank_reported', amount: 100, autoAssign: true }, session));
  const closed = await close(shift);
  expect(closed.shift.businessDate).toBe('2026-11-30');
  expect(closed.snapshot.businessDate).toBe('2026-11-30');
  expect(closed.snapshot.totals.bankReceived).toBe(100);
});

test('overlapping own shifts require and respect the explicitly selected shift', async () => {
  const first = await open('same-person-a'), second = await open('same-person-b');
  const p = await product(); const order = await checkout(p, second);
  expect(String(order.creationShiftId)).toBe(String(second._id));
  expect(await M.ShiftEventLink.countDocuments({ shiftId: first._id })).toBe(0);
  expect(await M.ShiftEventLink.countDocuments({ shiftId: second._id })).toBe(2);
});

test('confirmed outside remains outside without fabricating a shift and has immutable proof', async () => {
  const shift = await open('real-outside');
  const source = await ledger.inventoryTransaction(models.connection, session => shifts.event(models, { sourceKey: 'genuine-outside', type: 'cash_received', counterId: shift.counterId, occurredAt: new Date(), timeBasis: 'server', amount: 100, outsideReason: 'Thu ngoài ca đã đăng ký' }, session));
  const data = { operationKey: 'confirm-outside', kind: 'confirm_outside', expectedVersion: 0, reason: 'Xác minh thu ngoài giờ trực', evidence: 'Biên bản BG01' };
  await shifts.allocate(models, source.event._id, data, manager);
  const link = await M.ShiftEventLink.findById(source.event._id).lean();
  expect(link).toMatchObject({ status: 'outside_confirmed', shiftId: null, version: 1 });
  expect((await M.ShiftAllocation.findOne()).kind).toBe('confirm_outside');
  expect((await M.ShiftEvent.findById(source.event._id)).initialShiftId).toBeFalsy();
});

test('allocation cannot cross counters or use a time outside the shift', async () => {
  const shift = await open('counter-check');
  const counter = await M.PosCounter.create({ code: 'OTHER', name: 'Quầy khác', createdBy: manager._id });
  const other = await shifts.open(models, { operationKey: 'counter-other', counterId: String(counter._id), openingCash: 0 }, actor);
  const source = await ledger.inventoryTransaction(models.connection, session => shifts.event(models, { sourceKey: 'counter-source', type: 'bank_received', counterId: shift.counterId, occurredAt: new Date(), timeBasis: 'unverified', amount: 100 }, session));
  const data = { operationKey: 'bad-counter', shiftId: String(other._id), expectedVersion: 0, reason: 'Kiểm tra', evidence: 'BANK-01', verifiedOccurredAt: new Date().toISOString() };
  await expect(shifts.allocate(models, source.event._id, data, manager)).rejects.toMatchObject({ code: 'COUNTER_MISMATCH' });
  await expect(shifts.allocate(models, source.event._id, { ...data, shiftId: String(shift._id), verifiedOccurredAt: '2020-01-01T00:00:00Z' }, manager)).rejects.toMatchObject({ code: 'SHIFT_TIME_MISMATCH' });
  expect(await M.ShiftAllocation.countDocuments()).toBe(0);
});

test('moving a transaction out of a closed shift preserves closing snapshot and flags the change', async () => {
  const first = await open('move-from'), second = await open('move-to');
  const source = await ledger.inventoryTransaction(models.connection, session => shifts.event(models, { sourceKey: 'move-cash', type: 'cash_received', counterId: first.counterId, shiftId: first._id, occurredAt: new Date(), timeBasis: 'server', amount: 100 }, session));
  const closed = await close(first);
  await shifts.allocate(models, source.event._id, { operationKey: 'move-after-close', shiftId: String(second._id), expectedVersion: 0, reason: 'Đã kiểm tra ca chồng giờ', evidence: 'BG02' }, manager);
  const live = await ledger.inventoryTransaction(models.connection, session => shifts.summarize(models, closed.shift, session));
  expect(live.totals.cashReceived).toBe(0); expect(live.totals.lateChanges).toBe(1);
  expect((await M.ShiftClosingSnapshot.findById(closed.snapshot._id)).totals.cashReceived).toBe(100);
});

test('shift bank receipts work without opening physical inventory', async () => {
  const p = await product(), shift = await open('no-warehouse');
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await checkout(p, shift, 'Chuyển khoản QR');
  await completePosPayment({ models, orderId: order._id, amount: 100, paymentProvider: 'sepay', providerTransactionId: 'no-warehouse-bank', eventPayload: { transactionDate: new Date().toISOString() } });
  expect(await ledger.controlFor(models)).toBeNull();
  expect(await M.ShiftEvent.countDocuments({ type: 'bank_received' })).toBe(1);
  const summary = await ledger.inventoryTransaction(models.connection, session => shifts.summarize(models, shift, session));
  expect(summary.totals.bankReceived).toBe(100);
});

test('receipt review can hold partial money even before warehouse opening', async () => {
  const p = await product(), shift = await open('receipt-review-no-warehouse');
  await Setting.create({ vietqrBank: 'MBBank', vietqrAccountNo: '12345678' });
  const order = await checkout(p, shift, 'Chuyển khoản QR');
  await expect(completePosPayment({ models, orderId: order._id, amount: 50, paymentProvider: 'sepay', providerTransactionId: 'partial-no-warehouse' })).rejects.toMatchObject({ code: 'PAYMENT_AMOUNT_MISMATCH' });
  const receipt = await ledger.inventoryModels(models.connection).InventoryPaymentObservation.findOne();
  const result = await require('../services/inventoryPaymentReviewService').act(models, receipt._id, { operationKey: 'hold-no-warehouse', kind: 'hold', reason: 'Chờ bổ sung' }, manager._id, manager.fullName);
  expect(result.kind).toBe('hold');
  expect(await ledger.controlFor(models)).toBeNull();
});

test('opening a personal shift does not grant access to unrelated counter bank receipts', async () => {
  const pt = { _id: new mongoose.Types.ObjectId(), role: 'pt', fullName: 'PT A' };
  const shift = await open('pt-personal', pt);
  await ledger.inventoryTransaction(models.connection, async session => {
    await shifts.event(models, { sourceKey: 'foreign-bank-for-pt', type: 'bank_received', counterId: shift.counterId, orderStaffId: actor._id, occurredAt: new Date(), timeBasis: 'bank_reported', amount: 100, autoAssign: true }, session);
    await shifts.event(models, { sourceKey: 'own-bank-for-pt', type: 'bank_received', counterId: shift.counterId, orderStaffId: pt._id, occurredAt: new Date(), timeBasis: 'bank_reported', amount: 100, autoAssign: true }, session);
  });
  const foreign = await M.ShiftEvent.findOne({ sourceKey: 'foreign-bank-for-pt' });
  const own = await M.ShiftEvent.findOne({ sourceKey: 'own-bank-for-pt' });
  expect(await M.ShiftEventLink.findById(foreign._id).lean()).toMatchObject({ status: 'outside', reasonCode: 'no_receipt_authorized_shift' });
  expect(String((await M.ShiftEventLink.findById(own._id)).shiftId)).toBe(String(shift._id));
});

test('automatic receipt assignment respects current permissions instead of only opening-time role', async () => {
  const person = await createTestUserAndGetToken('reception');
  const shift = await open('permission-changed', person.user);
  await Setting.create({ rolePermissionsVersion: 6, rolePermissions: { reception: [] } });
  await ledger.inventoryTransaction(models.connection, session => shifts.event(models, { sourceKey: 'revoked-receipt', type: 'bank_received', counterId: shift.counterId, orderStaffId: actor._id, occurredAt: new Date(), timeBasis: 'bank_reported', amount: 100, autoAssign: true }, session));
  expect((await M.ShiftEventLink.findOne()).status).toBe('outside');
});

test('opening history cannot be rewritten, removed or silently reopened', async () => {
  const shift = await open('immutable-opening');
  await expect(M.OperationalShift.updateOne({ _id: shift._id }, { $set: { openingCash: 9999 } })).rejects.toThrow('immutable');
  await expect(M.OperationalShift.deleteOne({ _id: shift._id })).rejects.toThrow('cannot be deleted');
  await close(shift);
  await expect(M.OperationalShift.updateOne({ _id: shift._id }, { $set: { status: 'open' } })).rejects.toThrow('only close once');
});
