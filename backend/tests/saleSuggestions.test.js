const Customer = require('../models/Customer');
const CustomerPackage = require('../models/CustomerPackage');
const Package = require('../models/Package');
const CheckIn = require('../models/CheckIn');
const WorkoutSession = require('../models/WorkoutSession');
const { loadSaleSuggestions } = require('../services/saleSuggestionService');
const { createTestUserAndGetToken } = require('./testSetup');
const models = { Customer, CustomerPackage, Package, CheckIn, WorkoutSession };
const now = new Date('2026-11-17T10:00:00+07:00');

describe('Sale care suggestions', () => {
  let sale, customer;
  beforeEach(async () => {
    sale = (await createTestUserAndGetToken('sale')).user;
    customer = await Customer.create({ name: 'Lan', code: 'KHSALE01', phone: '0900000000', packageType: 'Member',
      startDate: new Date('2026-10-01'), endDate: new Date('2026-12-01') });
  });
  const contract = (data = {}) => CustomerPackage.create({ customer: customer._id, packageName: 'Member',
    packageKind: 'monthly', status: 'active', startDate: new Date('2026-10-01T00:00:00+07:00'),
    endDate: new Date('2026-12-01T00:00:00+07:00'), price: 1000000, assignedStaff: sale._id, ...data });
  const suggestions = () => loadSaleSuggestions({ models, user: sale, now });

  test.each(['admin', 'manager', 'sm', 'pt', 'reception'])('does not expose care suggestions to %s', async role => {
    await contract();
    expect(await loadSaleSuggestions({ models, user: { ...sale.toObject(), role }, now })).toEqual([]);
  });

  test('starts renewal at 14 calendar days and inactivity at 14 days', async () => {
    await contract();
    await CheckIn.create({ customerId: customer._id, customerName: customer.name, customerCode: customer.code,
      time: new Date('2026-11-03T23:00:00+07:00') });
    const result = await suggestions();
    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'sale_renewal', daysLeft: 14 }),
      expect.objectContaining({ type: 'sale_inactive', inactiveDays: 14 }),
    ]));
  });

  test('uses completed workouts as activity and ignores cancelled workouts', async () => {
    await contract({ endDate: new Date('2027-01-01') });
    await WorkoutSession.create({ customer: customer._id, ptName: 'PT', confirmedBy: sale._id,
      date: new Date('2026-11-16'), status: 'cancelled' });
    expect(await suggestions()).toEqual([expect.objectContaining({ type: 'sale_inactive' })]);
    await WorkoutSession.create({ customer: customer._id, ptName: 'PT', confirmedBy: sale._id,
      date: new Date('2026-11-16'), status: 'completed' });
    expect(await suggestions()).toEqual([]);
  });

  test('does not show other sales customers or frozen contracts', async () => {
    await contract({ assignedStaff: undefined });
    expect(await suggestions()).toEqual([]);
    await CustomerPackage.deleteMany({});
    await contract({ status: 'frozen' });
    expect(await suggestions()).toEqual([]);
  });

  test('does not remind old expiring member when a longer renewal exists', async () => {
    await contract();
    await contract({ endDate: new Date('2027-01-01') });
    const result = await suggestions();
    expect(result.some(item => item.type === 'sale_renewal')).toBe(false);
  });

  test('keeps member expiry visible when a PT contract has a later end date', async () => {
    await contract();
    await contract({ packageKind: 'session', packageName: 'PT', remainingSessions: 10, endDate: new Date('2027-01-01') });
    expect(await suggestions()).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'sale_renewal', daysLeft: 14 })]));
  });
});
