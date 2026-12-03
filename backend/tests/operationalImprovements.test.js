const request = require('supertest');
const mongoose = require('mongoose');
require('../models/Counter');
const app = require('../server');
const { createTestUserAndGetToken } = require('./testSetup');
const TeamTask = require('../models/TeamTask');
const SaleOrder = require('../models/SaleOrder');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const CustomerPackage = require('../models/CustomerPackage');
const Transaction = require('../models/Transaction');
const Setting = require('../models/Setting');
const KPITarget = require('../models/KPITarget');
const WorkoutSession = require('../models/WorkoutSession');
const { taskDeadline, isTaskOverdue } = require('../services/teamTaskLifecycle');
const { vietnamRange } = require('../services/posReportingService');
const { staffKpi } = require('../services/staffKpiService');
const { notificationKey, presentNotificationState } = require('../services/notificationStateService');

describe('Operational improvements', () => {
  test('deadlines use end of slot, handle midnight and reject invalid input', () => {
    const task = { date: '2026-07-18', timeSlot: '9-10h' };
    expect(isTaskOverdue(task, new Date('2026-07-18T09:06:00+07:00'))).toBe(false);
    expect(isTaskOverdue(task, new Date('2026-07-18T10:00:01+07:00'))).toBe(true);
    expect(taskDeadline({ ...task, timeSlot: '23:00-01:00' }).toISOString()).toBe('2026-07-18T18:00:00.000Z');
    expect(taskDeadline({ ...task, timeSlot: '25:00-26:00' })).toBeNull();
    expect(taskDeadline({ ...task, date: '2026-02-30' })).toBeNull();
    expect(isTaskOverdue({ ...task, closedAt: new Date() })).toBe(false);
  });
  test('sales calendar range is Vietnam midnight, independent of host timezone', () => {
    expect(vietnamRange({ preset: 'today' }, new Date('2026-11-30T01:00:00Z'))).toEqual({ $gte: new Date('2026-11-29T17:00:00Z'), $lt: new Date('2026-11-30T17:00:00Z') });
    expect(() => vietnamRange({ startAt: 'bad', endAt: 'bad' })).toThrow();
  });
  test('hiding notifications preserves the task and changes only the viewer feed', () => {
    const task = { id: 'old-task', type: 'team_task', subtitle: 'Việc cũ' };
    const feed = { total: 1, notifications: [task] };
    expect(presentNotificationState(feed, {}, { [notificationKey(task)]: new Date() }).notifications).toEqual([]);
    expect(presentNotificationState(feed).notifications).toHaveLength(1);
    expect(feed.notifications).toHaveLength(1);
  });
  test('overdue completion is allowed by its owner and retains the actual timestamp', async () => {
    const { token, user } = await createTestUserAndGetToken('admin');
    const task = await TeamTask.create({ createdBy: user._id, assigneeType: 'self', date: '2026-07-18', timeSlot: '09:00-10:00', task: 'Kiểm kê', team: null });
    await request(app).put(`/api/v1/team-tasks/${task._id}`).set('Authorization', `Bearer ${token}`).send({ isCompleted: true }).expect(200);
    const completed = await TeamTask.findById(task._id);
    expect(completed.completedLate).toBe(true);
    expect(completed.completedAt).toBeInstanceOf(Date);
  });
  test('owner deletion keeps history and removes the old task from active lists', async () => {
    const { token, user } = await createTestUserAndGetToken('admin');
    const task = await TeamTask.create({ createdBy: user._id, assigneeType: 'team', date: '2026-07-18', timeSlot: '09:00-10:00', task: 'Không thực hiện', team: 'sale' });
    await request(app).delete(`/api/v1/team-tasks/${task._id}`).set('Authorization', `Bearer ${token}`).expect(200);
    const active = await request(app).get('/api/v1/team-tasks?team=sale&includeOverdue=true').set('Authorization', `Bearer ${token}`).expect(200);
    expect(active.body.data.some(item => item._id === String(task._id))).toBe(false);
    expect((await TeamTask.findById(task._id)).deletedAt).toBeInstanceOf(Date);
  });
  test('product summaries cover all pages and preserve distinct selling prices', async () => {
    const { token, user } = await createTestUserAndGetToken('admin');
    const product = await Product.create({ name: 'Nước', category: 'Đồ uống', importPrice: 1, sellPrice: 10, stockQuantity: 100 });
    await SaleOrder.create([{ staff: user._id, totalAmount: 20, paymentMethod: 'Tiền mặt', details: [{ product: product._id, quantity: 2, sellPrice: 10 }] }, { staff: user._id, totalAmount: 15, paymentMethod: 'Chuyển khoản QR', details: [{ product: product._id, quantity: 1, sellPrice: 15 }] }]);
    const response = await request(app).get('/api/v1/pos/sales?preset=all&view=products&limit=1').set('Authorization', `Bearer ${token}`).expect(200);
    expect(response.body.sales).toHaveLength(1);
    expect(response.body.products).toHaveLength(2);
    expect(response.body.summary.totalPaid).toBe(35);
    expect(response.body.summary.cashPaid).toBe(20);
    expect(response.body.sales[0].staff.fullName).toBeTruthy();
    const pending = await request(app).get('/api/v1/pos/sales?preset=all&view=products&status=' + encodeURIComponent('Chờ thanh toán')).set('Authorization', `Bearer ${token}`).expect(200);
    expect(pending.body.summary.totalPaid).toBe(0);
    expect(pending.body.products).toEqual([]);
  });
  test('reconciliation uses payment time and saves a server calculated snapshot', async () => {
    const { token, user } = await createTestUserAndGetToken('admin');
    const now = Date.now();
    await SaleOrder.create({ staff: user._id, totalAmount: 20000, paymentMethod: 'Tiền mặt', paidAt: new Date(now - 600000), createdAt: new Date(now - 86400000), details: [] });
    const body = { startAt: new Date(now - 3600000).toISOString(), endAt: new Date(now - 1000).toISOString(), openingCash: 100000, cashIn: 0, cashOut: 0, handedOver: 0, cashRefund: 0, countedCash: 119000, note: 'Thiếu 1.000đ', expectedCash: 0 };
    const result = await request(app).post('/api/v1/pos/reconciliations').set('Authorization', `Bearer ${token}`).send(body).expect(201);
    expect(result.body.record.expectedCash).toBe(120000);
    expect(result.body.record.difference).toBe(-1000);
    expect(result.body.record.orderIds).toHaveLength(1);
    await request(app).post('/api/v1/pos/reconciliations').set('Authorization', `Bearer ${token}`).send({ ...body, startAt: new Date(now - 3500000).toISOString(), note: '' }).expect(400);
  });
  test('staff cannot reconcile another seller or complete work assigned to another person', async () => {
    const { token, user } = await createTestUserAndGetToken('sale');
    const { user: other } = await createTestUserAndGetToken('pt');
    await request(app).get(`/api/v1/pos/reconciliations?staffId=${other._id}`).set('Authorization', `Bearer ${token}`).expect(403);
    const task = await TeamTask.create({ date: '2026-07-18', timeSlot: '09:00-10:00', task: 'Giao riêng', team: 'sale', assignedTo: other._id });
    await request(app).put(`/api/v1/team-tasks/${task._id}`).set('Authorization', `Bearer ${token}`).send({ isCompleted: true, completionNote: 'Làm hộ' }).expect(403);
    expect(String(user._id)).not.toBe(String(other._id));
  });
  test('KPI credits the seller, includes old-contract installments, subtracts refunds and respects a zero target', async () => {
    const { user: seller } = await createTestUserAndGetToken('pt');
    const { user: cashier } = await createTestUserAndGetToken('reception');
    const customer = await Customer.create({ name: 'Hội viên', phone: '0901234567', packageType: 'PT', endDate: new Date('2027-01-01') });
    const pkg = await CustomerPackage.create({ customer: customer._id, assignedStaff: seller._id, packageName: 'PT', packageKind: 'session', startDate: new Date('2026-01-01'), endDate: new Date('2027-01-01'), price: 1000, createdAt: new Date('2026-01-01') });
    await Transaction.create([{ type: 'package_purchase', customerPackage: pkg._id, staff: cashier._id, amount: 1000, paymentMethod: 'Tiền mặt', createdAt: new Date('2026-11-03') }, { type: 'refund', customerPackage: pkg._id, staff: cashier._id, amount: 100, paymentMethod: 'Tiền mặt', createdAt: new Date('2026-11-04') }]);
    await KPITarget.create({ staff: seller._id, month: 11, year: 2026, ptRevenueTarget: 0 });
    const kpi = await staffKpi({ models: { Setting, KPITarget, CustomerPackage, Transaction, WorkoutSession }, staffId: seller._id, role: 'pt', month: 11, year: 2026 });
    expect(kpi.revenue.achieved).toBe(900);
    expect(kpi.revenue.configured).toBe(false);
  });
});
