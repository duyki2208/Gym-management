const request = require('supertest');
require('../models/Counter');
const app = require('../server');
const Customer = require('../models/Customer');
const CustomerPackage = require('../models/CustomerPackage');
const Transaction = require('../models/Transaction');
const CheckIn = require('../models/CheckIn');
const { createTestUserAndGetToken } = require('./testSetup');
const DAY = 86400000;

describe('Dashboard detail data and today check-in history', () => {
  let token;
  beforeEach(async () => { token = (await createTestUserAndGetToken('admin')).token; });
  const customer = index => Customer.create({ name: `Vắng lâu ${index}`, code: `KHABS${index}`, phone: `090000${String(index).padStart(4, '0')}`,
    packageType: 'Member', startDate: new Date(Date.now() - 40 * DAY), endDate: new Date(Date.now() + 30 * DAY) });
  const contract = (member, data = {}) => CustomerPackage.create({ customer: member._id, packageName: 'Member', packageKind: 'monthly',
    startDate: new Date(Date.now() - 40 * DAY), endDate: new Date(Date.now() + 30 * DAY), price: 1000, status: 'active', ...data });

  test('absence details paginate the full absent list and include the right contract and last visit', async () => {
    for (let index = 0; index < 21; index++) {
      const member = await customer(index);
      await contract(member);
      await CheckIn.create({ customerId: member._id, customerName: member.name, customerCode: member.code, time: new Date(Date.now() - 20 * DAY) });
    }
    const result = await request(app).get('/api/v1/dashboard?detail=long-absent&page=2&limit=20').set('Authorization', `Bearer ${token}`);
    expect(result.status).toBe(200);
    expect(result.body.data.longAbsentCount).toBe(21);
    expect(result.body.data.longAbsentMembers).toHaveLength(1);
    expect(result.body.data.longAbsentMembers[0]).toMatchObject({ packageName: 'Member', lastCheckIn: expect.any(String) });
    expect(result.body.data.longAbsentPagination).toEqual({ page: 2, totalPages: 2 });
  });

  test('package revenue includes all package groups and payment activity identifies its customer', async () => {
    const member = await customer(1);
    for (let index = 0; index < 8; index++) {
      const pkg = await contract(member, { packageName: `Gói ${index}` });
      await Transaction.create({ customer: member._id, customerPackage: pkg._id, customerName: member.name,
        type: 'package_purchase', amount: 100, status: 'success', paymentMethod: 'Tiền mặt' });
    }
    const result = await request(app).get('/api/v1/dashboard').set('Authorization', `Bearer ${token}`);
    expect(result.status).toBe(200);
    expect(result.body.data.revenueByPackage).toHaveLength(8);
    expect(result.body.data.revenueByPackage.reduce((sum, item) => sum + item.revenue, 0)).toBe(800);
    expect(result.body.data.recentActivities.find(item => item.type === 'payment')).toMatchObject({ customerId: String(member._id), customerCode: member.code, amount: 100 });
  });

  test('today history filters on the server and paginates more than 100 check-ins', async () => {
    const member = await customer(1);
    const key = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const start = new Date(`${key}T00:00:00+07:00`);
    const end = new Date(start.getTime() + DAY - 1);
    await CheckIn.insertMany(Array.from({ length: 122 }, (_, index) => ({ customerId: member._id, customerName: member.name,
      customerCode: member.code, time: new Date(start.getTime() + (index < 120 ? 3600000 + index * 1000 : -DAY)) })));
    const params = new URLSearchParams({ start: start.toISOString(), end: end.toISOString(), limit: '100', page: '2' });
    const result = await request(app).get(`/api/v1/checkins?${params}`).set('Authorization', `Bearer ${token}`);
    expect(result.status).toBe(200);
    expect(result.body.data.total).toBe(120);
    expect(result.body.data.checkins).toHaveLength(20);
    expect(result.body.data.totalPages).toBe(2);
  });

  test('history rejects invalid or reversed date ranges', async () => {
    for (const query of ['start=bad', 'start=2026-11-21T00:00:00Z&end=2026-11-20T00:00:00Z']) {
      const result = await request(app).get(`/api/v1/checkins?${query}`).set('Authorization', `Bearer ${token}`);
      expect(result.status).toBe(400);
    }
  });

  test('payment attention opens unpaid and deposit contracts that still need handling', async () => {
    const member = await customer(1);
    await contract(member, { paymentStatus: 'unpaid' });
    await contract(member, { paymentStatus: 'deposit', paidAmount: 100 });
    await contract(member, { paymentStatus: 'paid', paidAmount: 1000 });
    await contract(member, { paymentStatus: 'unpaid', status: 'expired' });
    const result = await request(app).get('/api/v1/customers?paymentStatus=attention').set('Authorization', `Bearer ${token}`);
    expect(result.status).toBe(200);
    expect(result.body.customers).toHaveLength(2);
    expect(result.body.customers.map(item => item.paymentStatus).sort()).toEqual(['deposit', 'unpaid']);
  });
});
