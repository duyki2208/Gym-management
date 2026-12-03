process.env.TEST_MONGO_REPLICA_SET = 'true';
const request = require('supertest');
require('../models/Counter');
const app = require('../server');
const { createTestUserAndGetToken } = require('./testSetup');
const SaleOrder = require('../models/SaleOrder');
const Product = require('../models/Product');
const Invoice = require('../models/Invoice');
const PosDayReconciliation = require('../models/PosDayReconciliation');
const headers = actor => ({ Authorization: `Bearer ${actor.token}` });
const product = () => Product.create({ name: 'Nước khoáng', category: 'Đồ uống', sellPrice: 10, stockQuantity: 1000 });
const orderData = (staff, item, extra = {}) => ({ staff, totalAmount: 10, paymentMethod: 'Tiền mặt', status: 'Đã thanh toán', details: [{ product: item._id, quantity: 1, sellPrice: 10 }], createdAt: new Date('2026-11-30T09:00:00+07:00'), ...extra });

describe('Counter sales by order and day', () => {
  test('day totals are complete above 100 orders and day pagination never splits a total', async () => {
    const actor = await createTestUserAndGetToken('admin');
    const item = await product();
    await SaleOrder.create(Array.from({ length: 110 }, () => orderData(actor.user._id, item)));
    await SaleOrder.create(orderData(actor.user._id, item, { createdAt: new Date('2026-11-29T17:00:00+07:00'), totalAmount: 20, details: [{ product: item._id, quantity: 2, sellPrice: 10 }] }));
    const result = await request(app).get('/api/v1/pos/sales?groupBy=day&preset=all&limit=1').set(headers(actor)).expect(200);
    expect(result.body.groups).toHaveLength(1);
    expect(result.body.groups[0]).toMatchObject({ date: '2026-11-30', totalOrders: 110, totalItems: 110, totalPaid: 1100, cashPaid: 1100, hasMore: true });
    expect(result.body.groups[0].orders).toHaveLength(100);
    expect(result.body.summary).toMatchObject({ totalOrders: 111, totalPaid: 1120, totalDays: 2 });
    const remaining = await request(app).get('/api/v1/pos/sales?preset=custom&startDate=2026-11-30&endDate=2026-11-30&page=2&limit=100').set(headers(actor)).expect(200);
    expect(remaining.body.sales).toHaveLength(10);
    expect(remaining.body.summary.totalPaid).toBe(1100);
  });

  test('days use Vietnam time and pending/cancelled orders stay visible without inflating paid revenue', async () => {
    const actor = await createTestUserAndGetToken('admin');
    const item = await product();
    await SaleOrder.create([
      orderData(actor.user._id, item, { createdAt: new Date('2026-11-30T17:00:00Z') }),
      orderData(actor.user._id, item, { status: 'Chờ thanh toán', totalAmount: 100 }),
      orderData(actor.user._id, item, { status: 'Đã huỷ', totalAmount: 100 }),
    ]);
    const result = await request(app).get('/api/v1/pos/sales?groupBy=day&preset=all').set(headers(actor)).expect(200);
    expect(result.body.groups.map(group => group.date)).toEqual(['2026-12-01', '2026-11-30']);
    expect(result.body.groups[1]).toMatchObject({ totalOrders: 2, totalPaid: 0, cashPaid: 0 });
    expect(result.body.summary.totalPaid).toBe(10);
  });

  test('invoice snapshots provide the original product name and invoice-code search', async () => {
    const actor = await createTestUserAndGetToken('admin');
    const item = await product();
    const order = await SaleOrder.create(orderData(actor.user._id, item));
    const invoice = await Invoice.create({ type: 'pos', referenceId: order._id, items: [{ name: 'Tên sản phẩm lúc bán', quantity: 1, price: 10, total: 10 }], subtotal: 10, total: 10, paymentMethod: 'Tiền mặt', staff: actor.user._id });
    await Product.updateOne({ _id: item._id }, { $set: { name: 'Tên đã thay đổi' } });
    const result = await request(app).get(`/api/v1/pos/sales?groupBy=day&preset=all&search=${invoice.code}`).set(headers(actor)).expect(200);
    expect(result.body.groups[0].orders[0].details[0].productName).toBe('Tên sản phẩm lúc bán');
    expect(result.body.groups[0].orders[0].invoiceCode).toBe(invoice.code);
    const byOriginalName = await request(app).get('/api/v1/pos/sales?groupBy=day&preset=all&search=' + encodeURIComponent('Tên sản phẩm lúc bán')).set(headers(actor)).expect(200);
    expect(byOriginalName.body.groups[0].totalOrders).toBe(1);
  });

  test('cash reconciliation computes the ledger on the server and detects changed totals', async () => {
    const actor = await createTestUserAndGetToken('admin');
    const item = await product();
    await SaleOrder.create([orderData(actor.user._id, item), orderData(actor.user._id, item, { paymentMethod: 'Chuyển khoản QR', totalAmount: 25 }), orderData(actor.user._id, item, { status: 'Chờ thanh toán', totalAmount: 50 })]);
    const read = await request(app).get('/api/v1/pos/day-reconciliation?date=2026-11-30').set(headers(actor)).expect(200);
    expect(read.body.systemCash).toBe(10);
    await request(app).post('/api/v1/pos/day-reconciliation').set(headers(actor)).send({ date: '2026-11-30', countedCash: 8, expectedSystemCash: 0 }).expect(409);
    const saved = await request(app).post('/api/v1/pos/day-reconciliation').set(headers(actor)).send({ date: '2026-11-30', countedCash: 8, expectedVersion: 0, expectedSystemCash: 10, difference: 0, status: 'approved' }).expect(200);
    expect(saved.body.record).toMatchObject({ systemCash: 10, countedCash: 8, difference: -2, status: 'pending' });
    expect(saved.body.record.closedBy._id).toBe(String(actor.user._id));
    expect(saved.body.record.orderIds).toHaveLength(1);
    await request(app).post('/api/v1/pos/day-reconciliation').set(headers(actor)).send({ date: '2026-11-30', countedCash: -1 }).expect(400);
    await request(app).post('/api/v1/pos/day-reconciliation').set(headers(actor)).send({ date: '2026-11-30', countedCash: 10, expectedVersion: 1, reason: 'Kiểm đếm bổ sung' }).expect(200);
    expect(await PosDayReconciliation.countDocuments()).toBe(1);
  });

  test('staff filters, reconciliation and receipt access cannot escape the own-order scope', async () => {
    const actor = await createTestUserAndGetToken('pt');
    const other = await createTestUserAndGetToken('admin');
    const item = await product();
    const ownOrder = await SaleOrder.create(orderData(actor.user._id, item));
    const otherOrder = await SaleOrder.create(orderData(other.user._id, item));
    const result = await request(app).get(`/api/v1/pos/sales?groupBy=day&preset=all&staffId=${other.user._id}`).set(headers(actor)).expect(200);
    expect(result.body.summary.totalOrders).toBe(1);
    expect(result.body.groups[0].orders[0]._id).toBe(String(ownOrder._id));
    await request(app).get(`/api/v1/pos/day-reconciliation?date=2026-11-30&staffId=${other.user._id}`).set(headers(actor)).expect(403);
    await request(app).get(`/api/v1/pos/orders/${otherOrder._id}/receipt`).set(headers(actor)).expect(403);
    await request(app).post(`/api/v1/pos/orders/${otherOrder._id}/cancel-request`).set(headers(actor)).send({ reason: 'Không phải đơn của tôi' }).expect(403);
    await request(app).get(`/api/v1/pos/orders/${ownOrder._id}/receipt`).set(headers(actor)).expect(200);
  });

  test('cancellation proposals are idempotent and leave payments and stock unchanged', async () => {
    const actor = await createTestUserAndGetToken('admin');
    const item = await product();
    const order = await SaleOrder.create(orderData(actor.user._id, item));
    const route = `/api/v1/pos/orders/${order._id}/cancel-request`;
    const first = await request(app).post(route).set(headers(actor)).send({ reason: 'Khách yêu cầu kiểm tra lại đơn' }).expect(200);
    await request(app).post(route).set(headers(actor)).send({ reason: 'Gửi lại' }).expect(200);
    const saved = await SaleOrder.findById(order._id);
    expect(saved.status).toBe('Đã thanh toán');
    expect(saved.totalAmount).toBe(10);
    expect(saved.cancelRequest.reason).toBe('Khách yêu cầu kiểm tra lại đơn');
    expect(first.body.order.cancelRequest.status).toBe('pending');
    expect((await Product.findById(item._id)).stockQuantity).toBe(1000);
  });
});
