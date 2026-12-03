import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShiftReportPrintHtml,
  defaultShiftReportView,
  filterLinkableContracts,
  hasOwnShiftReportForm,
  normalizeCountedAtIso,
  normalizePhoneDigits,
  toVietnamDatetimeInput,
} from '../src/utils/shiftReportPresentation.js';

test('default shift report view routes reviewers directly to review tab', () => {
  assert.equal(defaultShiftReportView('reception'), 'mine');
  assert.equal(defaultShiftReportView('sale'), 'mine');
  assert.equal(defaultShiftReportView('pt'), 'mine');
  assert.equal(defaultShiftReportView('om'), 'all');
  assert.equal(defaultShiftReportView('admin'), 'all');
  assert.equal(defaultShiftReportView('accountant'), 'all');
  assert.equal(defaultShiftReportView('sm'), 'all');
  assert.equal(defaultShiftReportView('pm'), 'all');
  assert.equal(hasOwnShiftReportForm('reception'), true);
  assert.equal(hasOwnShiftReportForm('om'), false);
});

test('Vietnam datetime input and countedAt ISO normalization preserve seconds and timezone', () => {
  assert.equal(toVietnamDatetimeInput('2026-12-02T10:30:05.000Z'), '2026-12-02T17:30:05');
  assert.equal(normalizeCountedAtIso('2026-12-02T17:30'), '2026-12-02T17:30:00+07:00');
  assert.equal(normalizeCountedAtIso('2026-12-02T17:30:45'), '2026-12-02T17:30:45+07:00');
  assert.equal(normalizeCountedAtIso('2026-12-02T17:30:45+07:00'), '2026-12-02T17:30:45+07:00');
});

test('linkable contract filter normalizes phone punctuation and excludes linked or legacy contracts', () => {
  const doc = { phone: '090 123-4567', value: 500000 };
  assert.equal(normalizePhoneDigits(doc.phone), '0901234567');
  const contracts = [
    { _id: '1', contractCode: 'HD-01', price: 500000, customer: { phone: '0901234567' }, alreadyLinkedTempCode: null },
    { _id: '2', contractCode: 'HD-02', price: 500000, customer: { phone: '0901234567' }, alreadyLinkedTempCode: 'TAM-1' },
    { _id: '3', contractCode: 'HĐ-CŨ', price: 500000, customer: { phone: '0901234567' }, alreadyLinkedTempCode: null },
    { _id: '4', contractCode: 'HD-04', price: 600000, customer: { phone: '0901234567' }, alreadyLinkedTempCode: null },
  ];
  assert.deepEqual(filterLinkableContracts(contracts, doc).map(c => c._id), ['1']);
});

test('printable shift report HTML escapes untrusted input and renders summary', () => {
  const html = buildShiftReportPrintHtml({
    shift: {
      staffName: '<script>alert(1)</script>Lễ tân A',
      staffRole: 'reception',
      counterName: 'Quầy chính',
      businessDate: '2026-12-02',
      openedAt: '2026-12-02T01:00:00Z',
      closedAt: '2026-12-02T09:00:00Z',
    },
    report: {
      version: 2,
      sections: {
        money: {
          status: 'submitted',
          comparison: 'matched',
          content: { countedCash: 1500000, bankPending: false, bankNet: 200000, note: '<img src=x>' },
          basis: { expectedCash: 1500000, expectedBankNet: 200000 },
        },
      },
    },
    previews: {},
  });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;img src=x&gt;'));
  assert.ok(html.includes('1.500.000'));
});
