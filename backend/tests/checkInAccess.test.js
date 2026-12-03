const { evaluateAccess } = require('../services/checkInAccessService');

describe('Check-in entitlement calendar boundaries', () => {
  const member = { packageKind: 'monthly', packageName: 'Member', status: 'active',
    startDate: '2026-11-01T00:00:00+07:00', endDate: '2026-11-17T00:00:00+07:00' };
  test('honors expiry through the last Vietnam calendar day', () => {
    expect(evaluateAccess([member], new Date('2026-11-17T23:59:59+07:00')))
      .toMatchObject({ allowed: true, daysLeft: 0, doorAction: 'open' });
    expect(evaluateAccess([member], new Date('2026-11-18T00:00:00+07:00')))
      .toMatchObject({ allowed: false, reason: 'expired', doorAction: 'deny' });
  });
  test('fails closed on missing dates or absent contracts', () => {
    expect(evaluateAccess([{ ...member, endDate: 'invalid' }]).allowed).toBe(false);
    expect(evaluateAccess([]).allowed).toBe(false);
  });
  test('does not admit a contract awaiting branch transfer', () => {
    expect(evaluateAccess([{ ...member, transferStatus: 'transfer_pending' }], new Date('2026-11-17')))
      .toMatchObject({ allowed: false, reason: 'transfer_pending' });
  });
});
