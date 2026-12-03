import test from 'node:test';
import assert from 'node:assert/strict';
import { posDate, posTime, posQuantity, parseCountedCash, posReceiptHtml, posOrderCode } from '../src/utils/posOrderPresentation.js';
test('sales dates and time use Vietnam calendar boundaries', () => {
  assert.equal(posDate('2026-11-30T17:00:00Z'), '2026-12-01');
  assert.equal(posTime('2026-11-30T10:30:00Z'), '17:30');
  assert.equal(posQuantity({ details: [{ quantity: 2 }, { quantity: 5 }, { quantity: 1 }] }), 8);
  assert.equal(posOrderCode({ invoiceCode: 'INV00001' }), 'INV00001');
});
test('cash input accepts thousand separators without silently treating decimals or negatives as cash', () => {
  for (const value of ['290.000', '290000', '290,000', '290 000']) assert.equal(parseCountedCash(value), 290000);
  for (const value of ['-200', '12.5', 'abc', '', '1,2,3']) assert.equal(parseCountedCash(value), null);
});
test('receipt print HTML preserves invoice snapshots and escapes user-provided HTML', () => {
  const html = posReceiptHtml({ order: { _id: '123456789', createdAt: '2026-11-30T10:30:00Z', totalAmount: 10, staff: { fullName: '<script>bad()</script>' }, paymentMethod: 'Tiền mặt', details: [] }, invoice: { code: 'INV1', items: [{ name: '<img src=x onerror=bad()>', quantity: 1, price: 10, total: 10 }], total: 10 }, store: { name: 'Gym & Store' } });
  assert.ok(html.includes('Gym &amp; Store'));
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<script>bad()'));
  assert.ok(html.includes('INV1'));
});
