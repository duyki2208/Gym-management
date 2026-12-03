import test from 'node:test';
import assert from 'node:assert/strict';
import { getNotificationMeta, filterNotifications, formatNotificationDate } from '../src/utils/notificationPresentation.js';

test('customer notifications preserve their specific customer link and have an actionable label', () => {
  const meta = getNotificationMeta({ type: 'sale_renewal', path: '/customers?search=KH0001' });
  assert.equal(meta.path, '/customers?search=KH0001');
  assert.equal(meta.category, 'customers');
  assert.equal(meta.linkLabel, 'Xem khách hàng');
  assert.equal(getNotificationMeta({ type: 'stock_alert' }).path, '/products/inventory');
  assert.equal(getNotificationMeta({ type: 'unknown', path: '//example.com' }).path, '/');
});
test('Vietnamese search works without accents and can be combined with category and priority', () => {
  const items = [
    { id: 'a', type: 'sale_renewal', title: 'Nguyễn Minh Anh', code: 'KH0001', severity: 'high' },
    { id: 'b', type: 'sale_inactive', title: 'Nguyễn Minh Anh', code: 'KH0001', severity: 'medium' },
    { id: 'c', type: 'stock_alert', title: 'Nước uống', severity: 'high' },
  ];
  assert.deepEqual(filterNotifications(items, { search: 'nguyen minh', category: 'customers', priorityOnly: true }).map(item => item.id), ['a']);
  assert.deepEqual(filterNotifications(items, { search: 'KH0001' }).map(item => item.id), ['a', 'b']);
  assert.equal(filterNotifications(items, { category: 'tasks' }).length, 0);
  assert.equal(items.length, 3);
});
test('notification dates use Vietnam time and omit missing or invalid values', () => {
  assert.equal(formatNotificationDate('2026-11-18T18:00:00Z'), '19/11/2026');
  assert.equal(formatNotificationDate('invalid'), null);
  assert.equal(formatNotificationDate(null), null);
});
