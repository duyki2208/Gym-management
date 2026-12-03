import test from 'node:test';
import assert from 'node:assert/strict';
import { vietnamDateKey, vietnamTodayRange, dashboardIssueKeys, customerDetailPath, activityTypeLabel, presentDashboardActivity } from '../src/utils/dashboardInteractions.js';

test('today uses Vietnam calendar boundaries even when the browser runs in UTC', () => {
  const now = new Date('2026-11-19T18:00:00Z');
  assert.equal(vietnamDateKey(now), '2026-11-20');
  const range = vietnamTodayRange(now);
  assert.equal(range.start.toISOString(), '2026-11-19T17:00:00.000Z');
  assert.equal(range.end.toISOString(), '2026-11-20T16:59:59.999Z');
  assert.equal(vietnamDateKey('invalid'), '');
});
test('admin sees operational issues while customer care remains exclusive to sale', () => {
  assert.equal(dashboardIssueKeys('admin').includes('inactive'), false);
  assert.equal(dashboardIssueKeys('admin').includes('expiring'), false);
  assert.equal(dashboardIssueKeys('admin').includes('payment'), true);
  assert.equal(dashboardIssueKeys('om').includes('stock'), true);
  assert.equal(dashboardIssueKeys('om').includes('expiring'), false);
  assert.equal(dashboardIssueKeys('manager').includes('expiring'), false);
  assert.equal(dashboardIssueKeys('sale').includes('inactive'), true);
  assert.deepEqual(dashboardIssueKeys('pm'), ['expiring', 'tasks']);
  assert.deepEqual(dashboardIssueKeys('unknown'), []);
});
test('activity and absence links target the customer rather than the contract or check-in', () => {
  const path = customerDetailPath({ _id: 'transaction-1', customerId: 'customer-1', customerCode: 'KH 01' });
  const query = new URLSearchParams(path.split('?')[1]);
  assert.equal(query.get('id'), 'customer-1');
  assert.equal(query.get('search'), 'KH 01');
  assert.equal(activityTypeLabel('payment'), 'Thanh toán');
  assert.equal(activityTypeLabel('registration'), 'Đăng ký hội viên');
});

test('payment activity shows the amount once and uses Vietnam time', () => {
  const result = presentDashboardActivity({ type: 'payment', amount: 1500000, note: 'Thanh toán 1.500.000đ', occurredAt: '2026-11-20T01:05:00Z' }, new Date('2026-11-20T03:00:00Z'));
  assert.equal(result.label, 'Thanh toán');
  assert.equal(result.amount, '1.500.000 đ');
  assert.equal(result.description, '');
  assert.equal(result.time, '08:05');
});

test('older activity includes its day and preserves useful package information', () => {
  const result = presentDashboardActivity({ type: 'registration', note: 'Đăng ký Member 3 tháng', occurredAt: '2026-11-19T14:05:00Z' }, new Date('2026-11-20T03:00:00Z'));
  assert.equal(result.description, 'Member 3 tháng');
  assert.equal(result.time, '19/11 · 21:05');
  assert.equal(result.amount, null);
});
