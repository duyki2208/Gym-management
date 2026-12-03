import test from 'node:test';
import assert from 'node:assert/strict';
import { getCustomerStatus } from '../src/utils/dateUtils.js';

const now = new Date('2026-11-18T20:00:00+07:00');
test('customer and check-in status rules cover the five membership states', () => {
  for (const [start, end, raw, state, label] of [
    ['2026-11-01', '2026-12-31', 'active', 'active', 'Đang hoạt động'],
    ['2026-11-19T00:00:00+07:00', '2026-12-31', 'active', 'not_activated', 'Chưa kích hoạt'],
    ['2026-11-01', '2026-11-30', 'active', 'expiring', 'Sắp hết hạn'],
    ['2026-11-01', '2026-11-17', 'active', 'expired', 'Hết hạn'],
    ['2026-11-01', '2026-12-31', 'frozen', 'frozen', 'Bảo lưu'],
  ]) {
    const result = getCustomerStatus(start, end, raw, now);
    assert.equal(result.status, state);
    assert.equal(result.label, label);
  }
});
test('the last Vietnam calendar day is expiring, becoming expired at midnight', () => {
  assert.equal(getCustomerStatus('2026-11-01', '2026-11-18T00:00:00+07:00', 'active', now).status, 'expiring');
  assert.equal(getCustomerStatus('2026-11-01', '2026-11-18T00:00:00+07:00', 'active', new Date('2026-11-19T00:00:00+07:00')).status, 'expired');
});
