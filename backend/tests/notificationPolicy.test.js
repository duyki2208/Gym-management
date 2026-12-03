const request = require('supertest');
const app = require('../server');
const Customer = require('../models/Customer');
const CustomerPackage = require('../models/CustomerPackage');
const Product = require('../models/Product');
const { createTestUserAndGetToken } = require('./testSetup');
const { inExpiryScope, canReceiveStock } = require('../services/notificationPolicyService');
const { notificationKey, presentNotificationState } = require('../services/notificationStateService');
const DAY = 86400000;

describe('notification role and ownership policy', () => {
  test('monthly and session notifications respect team and individual ownership', () => {
    const monthly = { packageKind: 'monthly', assignedStaff: 'sale1' };
    const session = { packageKind: 'session', trainer: 'pt1' };
    expect(inExpiryScope(monthly, { role: 'sm' })).toBe(true);
    expect(inExpiryScope(session, { role: 'sm' })).toBe(false);
    expect(inExpiryScope(session, { role: 'pm' })).toBe(true);
    expect(inExpiryScope(monthly, { role: 'pm' })).toBe(false);
    expect(inExpiryScope(session, { role: 'pt', _id: 'pt2' })).toBe(false);
    expect(inExpiryScope(monthly, { role: 'sale', _id: 'sale2' })).toBe(false);
    expect(inExpiryScope(monthly, { role: 'sale', _id: 'sale1' })).toBe(true);
    expect(inExpiryScope(session, { role: 'pt', _id: 'pt1' })).toBe(true);
  });
  test('stock warnings only reach operational and financial recipients', () => {
    expect(['admin','om','accountant','reception'].every(canReceiveStock)).toBe(true);
    expect(['manager','sm','pm','sale','pt','staff'].some(canReceiveStock)).toBe(false);
  });
  test('a material change becomes unread again without losing the old read record', () => {
    const item = { id: '1', type: 'stock_alert', subtitle: '5 left', severity: 'medium' };
    const key = notificationKey(item);
    expect(presentNotificationState({ notifications: [item] }, { [key]: 'read' }).notifications[0].readAt).toBe('read');
    expect(presentNotificationState({ notifications: [{ ...item, subtitle: '1 left' }] }, { [key]: 'read' }).notifications[0].readAt).toBeNull();
  });
  test('PM dashboard uses session contracts including low sessions with a distant end date', async () => {
    const pm = await createTestUserAndGetToken('pm');
    const member = await Customer.create({ name: 'Policy Member', code: 'KHPOLICY', phone: '0900123456', packageType: 'Member', startDate: new Date(Date.now()-DAY), endDate: new Date(Date.now()+DAY) });
    await CustomerPackage.create([
      { customer: member._id, packageName: 'Monthly', packageKind: 'monthly', status: 'active', price: 1000, startDate: new Date(Date.now()-DAY), endDate: new Date(Date.now()+DAY) },
      { customer: member._id, packageName: 'PT', packageKind: 'session', status: 'active', price: 1000, remainingSessions: 2, startDate: new Date(Date.now()-DAY), endDate: new Date(Date.now()+60*DAY) },
    ]);
    const response = await request(app).get('/api/v1/dashboard').set('Authorization', `Bearer ${pm.token}`);
    expect(response.status).toBe(200);
    expect(response.body.data.contractAttention).toHaveLength(1);
    expect(response.body.data.contractAttention[0]).toMatchObject({ kind: 'session', remainingSessions: 2 });
    expect(response.body.data.teamKpi.metric).toBe('pt');
  });
  test('Admin and OM see stock but task notifications only target recipients', async () => {
    const admin = await createTestUserAndGetToken('admin');
    const om = await createTestUserAndGetToken('om');
    await Product.create({ name: 'Inventory issue', sellPrice: 1000, stockQuantity: 1 });
    const date = new Date(Date.now() + 7*3600000 - DAY).toISOString().slice(0,10);
    const TeamTask = require('../models/TeamTask');
    await TeamTask.create([
      { date, assigneeType: 'user', createdBy: admin.user._id, assignedTo: om.user._id, team: 'reception', task: 'Assigned reception task', timeSlot: '08:00', isCompleted: false },
      { date, assigneeType: 'self', createdBy: admin.user._id, team: null, task: 'Admin private work', timeSlot: '09:00', isCompleted: false },
    ]);
    for (const [actor, notificationCount, dashboardCount] of [[admin,1,2],[om,1,1]]) {
      const headers = { Authorization: `Bearer ${actor.token}` };
      const feed = await request(app).get('/api/v1/notifications').set(headers).expect(200);
      expect(feed.body.notifications.some(item => item.type === 'expiring_customer')).toBe(false);
      expect(feed.body.notifications.some(item => item.type === 'stock_alert')).toBe(true);
      expect(feed.body.notifications.filter(item => item.type === 'team_task')).toHaveLength(notificationCount);
      const dashboard = await request(app).get('/api/v1/dashboard').set(headers).expect(200);
      expect(dashboard.body.data.pendingTasksCount).toBe(dashboardCount);
      const details = await request(app).get('/api/v1/team-tasks?includeOverdue=true').set(headers).expect(200);
      expect(details.body.data.filter(item => !item.isCompleted)).toHaveLength(notificationCount);
    }
  });
  test('team KPI sums individual targets and counts revenue once for the whole team', async () => {
    const { loadTeamKpi } = require('../services/teamKpiService');
    const query = value => ({ select() { return this; }, maxTimeMS() { return this; }, lean: async () => value });
    const models = {
      User: { find: jest.fn(() => query([{ _id: 's1' }, { _id: 's2' }])) },
      Setting: { findOne: () => query({ saleMonthlyRevenueTarget: 100 }) },
      KPITarget: { find: () => query([{ staff: 's1', saleRevenueTarget: 200 }]) },
      CustomerPackage: { find: () => query([{ _id: 'p1' }]) },
      Transaction: { aggregate: jest.fn().mockResolvedValue([{ total: 150 }]) },
    };
    const result = await loadTeamKpi({ models, role: 'sm', now: new Date('2026-11-20T00:00:00Z') });
    expect(result).toMatchObject({ memberCount: 2, target: 300, achieved: 150, percentage: 50 });
    expect(models.Transaction.aggregate).toHaveBeenCalledTimes(1);
    expect(models.User.find).toHaveBeenCalledWith(expect.objectContaining({ role: 'sale' }));
  });

  test('read state is persisted per recipient and unknown keys cannot be written', async () => {
    const first = await createTestUserAndGetToken('admin');
    const second = await createTestUserAndGetToken('reception');
    await Product.create({ name: 'Low stock', sellPrice: 1000, costPrice: 500, stockQuantity: 1, category: 'Khác' });
    const list = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${first.token}`);
    expect(list.status).toBe(200);
    const item = list.body.notifications.find(n => n.type === 'stock_alert');
    expect(item).toBeDefined();
    const mark = await request(app).post('/api/v1/notifications/read').set('Authorization', `Bearer ${first.token}`).send({ keys: [item.key] });
    expect(mark.status).toBe(200);
    const updated = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${first.token}`);
    expect(updated.body.notifications.find(n => n.key === item.key).readAt).toBeTruthy();
    const other = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${second.token}`);
    expect(other.body.notifications.find(n => n.key === item.key).readAt).toBeNull();
    const invalid = await request(app).post('/api/v1/notifications/read').set('Authorization', `Bearer ${first.token}`).send({ keys: ['$bad'] });
    expect(invalid.status).toBe(400);
  });
});
