process.env.TEST_MONGO_REPLICA_SET = 'true';
const mongoose = require('mongoose');
require('../models/Counter');
const request = require('supertest');
const app = require('../server');
const Product = require('../models/Product'), SaleOrder = require('../models/SaleOrder'), Customer = require('../models/Customer');
const CustomerPackage = require('../models/CustomerPackage'), Invoice = require('../models/Invoice'), Transaction = require('../models/Transaction'), Setting = require('../models/Setting'), User = require('../models/User');
const Commission = require('../models/Commission'), WorkoutSession = require('../models/WorkoutSession');
const shifts = require('../services/operationalShiftService'), ledger = require('../services/inventoryLedgerService'), reports = require('../services/shiftReportService');
const { createCheckout } = require('../services/posOrderService');
const { createTestUserAndGetToken } = require('./testSetup');
const models = { Product, SaleOrder, Customer, CustomerPackage, Invoice, Transaction, Setting, User, Commission, WorkoutSession, connection: mongoose.connection };
const actor = { _id: new mongoose.Types.ObjectId(), role: 'reception', fullName: 'Lễ tân A' };
const om = { _id: new mongoose.Types.ObjectId(), role: 'om', fullName: 'OM' };
const admin = { _id: new mongoose.Types.ObjectId(), role: 'admin', fullName: 'Admin' };
const R = reports.modelsFor(mongoose.connection);
let key = 0;
const action = (shift, version, section, type, content, who = actor, extra = {}) => reports.act(models, shift._id, { expectedVersion: version, section, action: type, operationKey: `report-${++key}`, content, ...extra }, who);
const money = (cash = 1000, bank = 0) => ({ countedCash: cash, bankNet: bank, bankPending: false, note: '' });
const open = (who = actor) => shifts.open(models, { openingCash: 1000, operationKey: `open-${++key}` }, who);
const close = shift => shifts.close(models, shift._id, { operationKey: `close-${++key}`, note: 'Kết ca' }, actor);
const closed = async () => { const shift = await open(); return (await close(shift)).shift; };
const closedFor = async who => { const shift = await open(who); return (await shifts.close(models, shift._id, { operationKey: `close-${++key}`, note: 'Kết ca' }, who)).shift; };
const product = () => Product.create({ name: 'Nước', stockQuantity: 10, sellPrice: 100 });
const count = (p, loc, quantity, at = new Date()) => ({ productId: String(p._id), locationId: String(loc), quantity, countedAt: at.toISOString() });
const document = (code = 'GIAY-001') => ({ operationKey: `document-${++key}`, paperCode: code, customerName: 'Khách A', phone: '0901234567', value: 500, collected: 100, evidence: 'Ảnh hồ sơ 001' });
beforeAll(async () => { await reports.ensure(models); });

test('reports require a closed reception shift and never create a head on read', async () => {
  const shift = await open();
  await expect(action(shift, 0, 'money', 'save', money())).rejects.toMatchObject({ code: 'SHIFT_STILL_OPEN' });
  await close(shift);
  expect((await reports.read(models, shift._id, actor)).report.version).toBe(0);
  expect(await R.ShiftReport.countDocuments()).toBe(0);
  const pt = await open({ ...actor, role: 'pt' });
  await shifts.close(models, pt._id, { operationKey: 'close-pt' }, actor);
  expect(Object.keys((await reports.read(models, pt._id, actor)).report.sections)).toEqual(['pt_sessions', 'pt_revenue']);
});

test('sale report aggregates attributable performance without adding facility revenue, and SM can review it', async () => {
  const sale = { _id: new mongoose.Types.ObjectId(), role: 'sale', fullName: 'Sale A' };
  const sm = { _id: new mongoose.Types.ObjectId(), role: 'sm', fullName: 'SM A' };
  const shift = await open(sale);
  const customer = await Customer.create({ name: 'Khách Sale', phone: '0901000001', packageType: 'Gym', endDate: new Date() });
  const contract = await CustomerPackage.create({ customer: customer._id, assignedStaff: sale._id, packageName: 'Gym', startDate: new Date(), endDate: new Date(), price: 500, paidAmount: 200, contractCode: 'HD-SALE-001', paymentStatus: 'deposit' });
  await Commission.create({ type: 'sale', staff: sale._id, customer: customer._id, customerPackage: contract._id, amount: 50, rate: 10, baseAmount: 500, contractType: 'new', month: 12, year: 2026 });
  const closedShift = (await shifts.close(models, shift._id, { operationKey: `close-${++key}`, note: 'Kết ca' }, sale)).shift;
  const preview = await reports.read(models, closedShift._id, sale);
  expect(preview.previews.sales_performance.basis).toMatchObject({ kind: 'sale', revenue: 500, commission: 50 });
  expect(preview.previews.sale_contracts.basis.contracts).toEqual([expect.objectContaining({ code: 'HD-SALE-001', hasSaleCommission: true })]);
  await action(closedShift, 0, 'sales_performance', 'submit', { acknowledged: true, note: '' }, sale);
  const bySm = await reports.read(models, closedShift._id, sm);
  expect(Object.keys(bySm.report.sections)).toEqual(['sales_performance', 'sale_contracts']);
  await expect(action(closedShift, 1, 'sales_performance', 'confirm', undefined, sm, { reason: 'Đã đối chiếu nguồn thành tích' })).resolves.toMatchObject({ sections: { sales_performance: { status: 'confirmed' } } });
});

test('PT report separates completed sessions, PT performance and unavailable show data', async () => {
  const pt = { _id: new mongoose.Types.ObjectId(), role: 'pt', fullName: 'PT A' };
  const pm = { _id: new mongoose.Types.ObjectId(), role: 'pm', fullName: 'PM A' };
  const shift = await open(pt);
  const customer = await Customer.create({ name: 'Khách PT', phone: '0901000002', packageType: 'Gym', endDate: new Date() });
  const workout = await WorkoutSession.create({ customer: customer._id, pt: pt._id, ptName: pt.fullName, confirmedBy: pt._id, date: new Date(), status: 'completed', deductedSessions: 1, deductionSource: 'customer', operationKey: `workout-${++key}` });
  await WorkoutSession.create({ customer: customer._id, pt: pt._id, ptName: pt.fullName, confirmedBy: pt._id, date: new Date(), status: 'cancelled', deductedSessions: 0, deductionSource: 'none', operationKey: `workout-${++key}` });
  await Commission.create({ type: 'pt', staff: pt._id, customer: customer._id, workoutSession: workout._id, amount: 30, rate: 10, baseAmount: 300, month: 12, year: 2026 });
  const closedShift = (await shifts.close(models, shift._id, { operationKey: `close-${++key}`, note: 'Kết ca' }, pt)).shift;
  const preview = await reports.read(models, closedShift._id, pt);
  expect(preview.previews.pt_sessions.basis).toMatchObject({ kind: 'pt', completedSessions: 1, cancelledSessions: 1, showTracking: { available: false } });
  await action(closedShift, 0, 'pt_sessions', 'submit', { acknowledged: true, note: '' }, pt);
  await Commission.updateOne({ type: 'pt', staff: pt._id }, { $set: { baseAmount: 350 } });
  expect((await reports.read(models, closedShift._id, pm)).previews.pt_sessions.stale).toBe(true);
  await expect(action(closedShift, 1, 'pt_sessions', 'confirm', undefined, pm, { reason: 'Duyệt' })).rejects.toMatchObject({ code: 'REPORT_BASIS_CHANGED' });
});

test('money auto aggregates POS cash separately from opening float, order value and manual confirmation', async () => {
  const p = await product(), shift = await open();
  await createCheckout({ models, actorId: actor._id, data: { shiftId: String(shift._id), paymentMethod: 'Tiền mặt', details: [{ product: p._id, quantity: 1 }] } });
  await close(shift);
  const report = await action(shift, 0, 'money', 'submit', money(1100));
  expect(report.sections.money).toMatchObject({ status: 'submitted', comparison: 'matched', resolution: null, basis: { expectedCash: 1100, openingCash: 1000, totals: { orders: 1, orderValue: 100, cashReceived: 100 } } });
  expect(report.sections.money.basis.sources).toHaveLength(2);
  const goods = (await reports.read(models, shift._id, actor)).previews.goods.basis;
  expect(goods.available).toBe(false);
  expect(goods.sales).toEqual([expect.objectContaining({ productName: 'Nước', paidQuantity: 1, pendingQuantity: 0, cancelledQuantity: 0, orderIds: [String(report.sections.money.basis.sources[0].orderId)] })]);
  const confirmed = await action(shift, 1, 'money', 'confirm', undefined, om, { reason: 'Đã đối chiếu tiền/sao kê' });
  expect(confirmed.sections.money.status).toBe('confirmed');
  expect(confirmed.sections.goods.status).toBe('draft');
});

test('submission and comparison are independent; resolving a difference requires outcome and evidence', async () => {
  const shift = await closed();
  await action(shift, 0, 'money', 'submit', money(900));
  const confirmed = await action(shift, 1, 'money', 'confirm', undefined, om, { reason: 'Xác nhận số đếm có thiếu' });
  expect(confirmed.sections.money).toMatchObject({ status: 'confirmed', comparison: 'difference', resolution: { status: 'open' } });
  await expect(action(shift, 2, 'money', 'resolve', undefined, om, { reason: 'Xong' })).rejects.toMatchObject({ code: 'RESOLUTION_REQUIRED' });
  const done = await action(shift, 2, 'money', 'resolve', undefined, om, { reason: 'Đã đối chiếu chứng từ chi ngoài POS', outcome: 'explained', evidence: 'Phiếu chi 001' });
  expect(done.sections.money.resolution.status).toBe('resolved');
  expect(done.sections.money.comparison).toBe('difference');
  expect(await Transaction.countDocuments()).toBe(0);
  await expect(action(shift, 3, 'money', 'resolve', undefined, om, { reason: 'Ghi lại', outcome: 'other', evidence: '001' })).rejects.toMatchObject({ code: 'DIFFERENCE_ALREADY_RESOLVED' });
});

test('sent data cannot be silently edited; amendments retain old content and require a reason', async () => {
  const shift = await closed();
  await action(shift, 0, 'money', 'submit', money(900));
  await expect(action(shift, 1, 'money', 'save', money())).rejects.toMatchObject({ code: 'REPORT_LOCKED' });
  await action(shift, 1, 'money', 'request_changes', undefined, om, { reason: 'Kiểm tra lại quỹ' });
  await expect(action(shift, 2, 'money', 'submit', money())).rejects.toMatchObject({ code: 'REPORT_REASON_REQUIRED' });
  await action(shift, 2, 'money', 'submit', money(), actor, { reason: 'Đếm lại cùng OM' });
  const history = await R.ShiftReportEvent.find({ reportId: shift._id }).sort({ version: 1 }).lean();
  expect(history.map(row => row.version)).toEqual([1, 2, 3]);
  expect(history[0].snapshot.sections.money.content.countedCash).toBe(900);
  expect(history[2].snapshot.sections.money.content.countedCash).toBe(1000);
  await expect(R.ShiftReportEvent.updateOne({ _id: history[0]._id }, { $set: { reason: 'Sửa' } })).rejects.toThrow('append-only');
});

test('CAS and unique operation keys protect concurrent submissions and exact retries', async () => {
  const shift = await closed(), data = { expectedVersion: 0, section: 'money', action: 'submit', content: money(), operationKey: 'retry-key' };
  const [a, b] = await Promise.allSettled([reports.act(models, shift._id, data, actor), action(shift, 0, 'goods', 'save', { counts: [], note: '' })]);
  expect([a, b].filter(row => row.status === 'fulfilled')).toHaveLength(1);
  expect(await R.ShiftReportEvent.countDocuments()).toBe(1);
  if (a.status === 'fulfilled') {
    expect((await reports.act(models, shift._id, data, actor)).version).toBe(1);
    await expect(reports.act(models, shift._id, { ...data, content: money(999) }, actor)).rejects.toMatchObject({ code: 'OPERATION_KEY_REUSED' });
  } else expect(a.reason.code).toBe('REPORT_CHANGED');
});

test('late sources mark old submissions stale and block review without rewriting the snapshot', async () => {
  const shift = await closed();
  await action(shift, 0, 'money', 'submit', money());
  await ledger.inventoryTransaction(models.connection, session => shifts.event(models, { sourceKey: 'late-bank', type: 'bank_received', amount: 100, occurredAt: new Date(+shift.closedAt - 1), timeBasis: 'bank_reported', counterId: shift.counterId, shiftId: shift._id }, session));
  const data = await reports.read(models, shift._id, om);
  expect(data.previews.money.stale).toBe(true);
  expect(data.report.sections.money.basis.expectedBankNet).toBe(0);
  expect(data.previews.money.basis.expectedBankNet).toBe(100);
  await expect(action(shift, 1, 'money', 'confirm', undefined, om, { reason: 'Duyệt' })).rejects.toMatchObject({ code: 'REPORT_BASIS_CHANGED' });
});

test('stock uses physical ledger at count time, includes post-close movements and excludes later movements', async () => {
  const p = await product();
  await ledger.openShadow(models, { counts: [{ productId: String(p._id), quantity: 10 }], verifiedPendingOrderIds: [], holdMinutes: 15, maxBackdateMinutes: 1440, reasonThresholdMinutes: 60, reason: 'Khai mở' }, om._id);
  const shift = await closed(), control = await ledger.controlFor(models);
  const change = async (operationKey, delta, occurredAt = new Date()) => ledger.inventoryTransaction(models.connection, async session => {
    const c = await ledger.lockControl(models, session);
    return ledger.applyEvent(models, { operationKey, kind: 'adjust', actorId: om._id, occurredAt, reason: 'Điều chỉnh có chứng từ', lines: [{ productId: p._id, physicalDelta: delta, reservedDelta: 0 }] }, c, session);
  });
  await change('after-close-before-count', -2);
  const countedAt = new Date();
  await new Promise(resolve => setTimeout(resolve, 3));
  await change('after-count', 5);
  const report = await action(shift, 0, 'goods', 'submit', { counts: [count(p, control.locationId, 8, countedAt)] });
  expect(report.sections.goods).toMatchObject({ comparison: 'matched', basis: { rows: [{ expected: 8, difference: 0 }] } });
  // A later recorded, backdated entry changes the evidence set for that time.
  await change('recorded-later-for-count', -1, countedAt);
  expect((await reports.read(models, shift._id, om)).previews.goods.stale).toBe(true);
  await expect(action(shift, 1, 'goods', 'confirm', undefined, om, { reason: 'Duyệt' })).rejects.toMatchObject({ code: 'REPORT_BASIS_CHANGED' });
});

test('unopened or lagging warehouse never reports a false match; duplicate/count-time inputs are rejected', async () => {
  const shift = await closed();
  const result = await action(shift, 0, 'goods', 'submit', { counts: [], note: 'Chưa khai mở sổ' });
  expect(result.sections.goods.comparison).toBe('pending');
  await expect(action(shift, 1, 'goods', 'confirm', undefined, om, { reason: 'Duyệt' })).rejects.toMatchObject({ code: 'REPORT_NOT_VERIFIABLE' });
  const p = await product(), id = new mongoose.Types.ObjectId(), row = count(p, id, 1);
  expect(() => reports.normalize('goods', { counts: [row, row] })).toThrow('Mỗi sản phẩm');
  expect(() => reports.normalize('goods', { counts: [{ ...row, countedAt: new Date(Date.now() + 60000).toISOString() }] })).toThrow('Giờ đếm');
  expect(() => reports.normalize('money', { ...money(), countedCash: 1.5 })).toThrow('số nguyên');
});

test('unknown bank verification cannot be approved even if a known cash shortage is visible', async () => {
  const shift = await closed();
  const report = await action(shift, 0, 'money', 'submit', { ...money(900), bankPending: true });
  expect(report.sections.money.comparison).toBe('difference');
  await expect(action(shift, 1, 'money', 'confirm', undefined, om, { reason: 'Duyệt' })).rejects.toMatchObject({ code: 'REPORT_NOT_VERIFIABLE' });
});

test('OM reviews only money/goods; Admin reviews files; other staff cannot read; no self review', async () => {
  const shift = await closed();
  await reports.addDocument(models, shift._id, document(), actor);
  await action(shift, 0, 'documents', 'submit', { noDocuments: false });
  const data = await reports.read(models, shift._id, om);
  expect(Object.keys(data.report.sections)).toEqual(['money', 'goods']);
  expect(JSON.stringify(data)).not.toContain('0901234567');
  await expect(action(shift, 1, 'documents', 'confirm', undefined, om, { reason: 'Duyệt' })).rejects.toMatchObject({ code: 'REPORT_FORBIDDEN' });
  await expect(reports.read(models, shift._id, { ...actor, _id: new mongoose.Types.ObjectId() })).rejects.toMatchObject({ code: 'SHIFT_FORBIDDEN' });
  const accountant = await reports.read(models, shift._id, { ...om, role: 'accountant' });
  expect(Object.keys(accountant.report.sections)).toEqual(['money']);
  await action(shift, 1, 'money', 'submit', money());
  await expect(action(shift, 2, 'money', 'confirm', undefined, { ...actor, role: 'admin' }, { reason: 'Tự duyệt' })).rejects.toMatchObject({ code: 'SELF_REVIEW_FORBIDDEN' });
});

test('temporary files use unique paper references and link once to a matching real contract without posting revenue', async () => {
  const shift = await closed(), payload = document(), doc = await reports.addDocument(models, shift._id, payload, actor);
  expect((await reports.addDocument(models, shift._id, payload, actor)).tempCode).toBe(doc.tempCode);
  await expect(reports.addDocument(models, shift._id, document(), actor)).rejects.toMatchObject({ code: 'DUPLICATE_PAPER_CODE' });
  const customer = await Customer.create({ name: 'Khách A', phone: payload.phone, packageType: 'Gym', endDate: new Date() });
  const contract = await CustomerPackage.create({ customer: customer._id, packageName: 'Gym', startDate: new Date(), endDate: new Date(), price: 500, contractCode: 'HD-001' });
  const data = { contractId: String(contract._id), expectedVersion: 0, operationKey: 'link-1', reason: 'Đối chiếu hồ sơ gốc', evidence: 'Hồ sơ 001' };
  await expect(reports.linkDocument(models, doc._id, data, om)).rejects.toMatchObject({ code: 'REPORT_FORBIDDEN' });
  await reports.linkDocument(models, doc._id, data, admin); await reports.linkDocument(models, doc._id, data, admin);
  expect(await R.ShiftContractLinkEvent.countDocuments()).toBe(1);
  await expect(reports.linkDocument(models, doc._id, { ...data, operationKey: 'overwrite-link' }, admin)).rejects.toMatchObject({ code: 'DOCUMENT_CHANGED' });
  const report = await action(shift, 0, 'documents', 'submit', { noDocuments: false });
  expect(report.sections.documents.comparison).toBe('matched');
  const confirmed = await action(shift, 1, 'documents', 'confirm', undefined, admin, { reason: 'Đủ hồ sơ đã nhập' });
  expect(confirmed.sections.documents.status).toBe('confirmed');
  expect(await Transaction.countDocuments()).toBe(0);
  await CustomerPackage.updateOne({ _id: contract._id }, { $set: { price: 600 } });
  const changed = await reports.read(models, shift._id, admin);
  expect(changed.previews.documents.stale).toBe(true);
  expect(changed.previews.documents.comparison).toBe('pending');
});

test('a report made before warehouse opening remains readable after opening without fabricating historical stock', async () => {
  const p = await product(), shift = await closed(), location = new mongoose.Types.ObjectId();
  await action(shift, 0, 'goods', 'submit', { counts: [count(p, location, 10)] });
  await ledger.openShadow(models, { counts: [{ productId: String(p._id), quantity: 10 }], verifiedPendingOrderIds: [], holdMinutes: 15, maxBackdateMinutes: 1440, reasonThresholdMinutes: 60, reason: 'Khai mở sau báo cáo' }, om._id);
  const result = await reports.read(models, shift._id, om);
  expect(result.previews.goods.basis.available).toBe(false);
  expect(result.previews.goods.comparison).toBe('pending');
  expect(result.report.sections.goods.content.counts[0].quantity).toBe(10);
});

test('a link added after submission requires an explicit revised report before file approval', async () => {
  const shift = await closed(), doc = await reports.addDocument(models, shift._id, document(), actor);
  await action(shift, 0, 'documents', 'submit', { noDocuments: false });
  await expect(reports.addDocument(models, shift._id, document('GIAY-002'), actor)).rejects.toMatchObject({ code: 'REPORT_LOCKED' });
  const customer = await Customer.create({ name: 'Khách A', phone: doc.phone, packageType: 'Gym', endDate: new Date() });
  const contract = await CustomerPackage.create({ customer: customer._id, packageName: 'Gym', startDate: new Date(), endDate: new Date(), price: 500, contractCode: 'HD-002' });
  await reports.linkDocument(models, doc._id, { contractId: String(contract._id), expectedVersion: 0, operationKey: 'link-late', reason: 'Đã nhập', evidence: 'Hồ sơ gốc' }, admin);
  expect((await reports.read(models, shift._id, admin)).previews.documents.stale).toBe(true);
  await expect(action(shift, 1, 'documents', 'confirm', undefined, admin, { reason: 'Xong' })).rejects.toMatchObject({ code: 'REPORT_BASIS_CHANGED' });
});

test('handover is accepted by the named receiver separately and cannot be rewritten in an amendment', async () => {
  const recipient = await createTestUserAndGetToken('om'), shift = await closed();
  const content = { ...money(), handover: { amount: 800, receiverId: String(recipient.user._id), evidence: 'Biên bản giao' } };
  await action(shift, 0, 'money', 'submit', content);
  await expect(action(shift, 1, 'money', 'accept_handover', undefined, om, { reason: 'Nhận', evidence: 'Giấy nhận' })).rejects.toMatchObject({ code: 'REPORT_FORBIDDEN' });
  const accepted = await action(shift, 1, 'money', 'accept_handover', undefined, recipient.user, { reason: 'Đã đếm và nhận 800', evidence: 'Giấy nhận 001' });
  expect(accepted.sections.money.handoverAccepted.amount).toBe(800);
  expect(accepted.sections.money.status).toBe('submitted');
  await action(shift, 2, 'money', 'request_changes', undefined, om, { reason: 'Bổ sung ghi chú' });
  await expect(action(shift, 3, 'money', 'submit', { ...content, handover: { ...content.handover, amount: 700 } }, actor, { reason: 'Sửa' })).rejects.toMatchObject({ code: 'HANDOVER_LOCKED' });
  const revised = await action(shift, 3, 'money', 'submit', content, actor, { reason: 'Ghi chú đủ' });
  expect(revised.sections.money.handoverAccepted.amount).toBe(800);
});

test('HTTP uses branch scoped identity and hides document data from OM even in history/list', async () => {
  const recep = await createTestUserAndGetToken('reception'), manager = await createTestUserAndGetToken('om');
  const shift = await open(recep.user); await shifts.close(models, shift._id, { operationKey: 'api-close' }, recep.user);
  await reports.addDocument(models, shift._id, document(), recep.user);
  await action(shift, 0, 'documents', 'submit', { noDocuments: false }, recep.user);
  const result = await request(app).get(`/api/v1/shift-reports/${shift._id}`).set('Authorization', `Bearer ${manager.token}`);
  expect(result.status).toBe(200); expect(JSON.stringify(result.body)).not.toContain('0901234567');
  const list = await request(app).get('/api/v1/shift-reports/shifts?view=all').set('Authorization', `Bearer ${manager.token}`);
  expect(list.body.shifts).toHaveLength(1); expect(list.body.shifts[0].sections.documents).toBeUndefined();
  const stranger = await createTestUserAndGetToken('sale');
  expect((await request(app).get(`/api/v1/shift-reports/${shift._id}`).set('Authorization', `Bearer ${stranger.token}`)).status).toBe(403);
});

test('paper amendments keep the temporary identity and original facts, and cannot modify sent or linked files', async () => {
  const shift = await closed(), doc = await reports.addDocument(models, shift._id, document(), actor);
  const payload = { ...document(), phone: '0901234568', expectedVersion: 0, reason: 'Sửa số điện thoại theo hồ sơ gốc' };
  const amended = await reports.amendDocument(models, doc._id, payload, actor);
  expect(amended.tempCode).toBe(doc.tempCode);
  expect(amended.version).toBe(1);
  const event = await R.ShiftContractAmendmentEvent.findOne().lean();
  expect(event.before.phone).toBe('0901234567'); expect(event.after.phone).toBe('0901234568');
  await action(shift, 0, 'documents', 'submit', { noDocuments: false });
  await expect(reports.amendDocument(models, doc._id, { ...payload, expectedVersion: 1, operationKey: 'amend-sent' }, actor)).rejects.toMatchObject({ code: 'REPORT_LOCKED' });
  expect((await reports.read(models, shift._id, admin)).documentHistory[0].action).toBe('amend');
  expect((await reports.read(models, shift._id, om)).documentHistory).toEqual([]);
});

test('overlapping cash funds require evidence of separate management, not a false per-person match', async () => {
  const first = await open();
  await shifts.open(models, { openingCash: 1000, operationKey: 'overlapping-other' }, om);
  await close(first);
  const report = await action(first, 0, 'money', 'submit', money());
  expect(report.sections.money.comparison).toBe('pending');
  await expect(action(first, 1, 'money', 'confirm', undefined, om, { reason: 'Duyệt' })).rejects.toMatchObject({ code: 'REPORT_NOT_VERIFIABLE' });
  await action(first, 1, 'money', 'request_changes', undefined, om, { reason: 'Xác minh phạm vi quỹ' });
  await expect(action(first, 2, 'money', 'submit', { ...money(), separateCash: true }, actor, { reason: 'Quỹ riêng' })).rejects.toMatchObject({ code: 'INVALID_REPORT_INPUT' });
  const revised = await action(first, 2, 'money', 'submit', { ...money(), separateCash: true, cashEvidence: 'Két riêng số 02, phiếu giao quỹ 001' }, actor, { reason: 'Xác nhận quỹ riêng' });
  expect(revised.sections.money.comparison).toBe('matched');
});

test('a shadow outbox backlog prevents stock approval even when the number entered equals the stale ledger', async () => {
  const p = await product();
  await ledger.openShadow(models, { counts: [{ productId: String(p._id), quantity: 10 }], verifiedPendingOrderIds: [], holdMinutes: 15, maxBackdateMinutes: 1440, reasonThresholdMinutes: 60, reason: 'Khai mở' }, om._id);
  const shift = await open();
  await createCheckout({ models, actorId: actor._id, data: { shiftId: String(shift._id), paymentMethod: 'Tiền mặt', details: [{ product: p._id, quantity: 1 }] } });
  await close(shift);
  const control = await ledger.controlFor(models);
  const report = await action(shift, 0, 'goods', 'submit', { counts: [count(p, control.locationId, 10)] });
  expect(report.sections.goods).toMatchObject({ comparison: 'pending', basis: { backlog: 1 } });
  await ledger.replayShadow(models);
  expect((await reports.read(models, shift._id, om)).previews.goods.stale).toBe(true);
});

test('report IDs cannot cross database-per-branch boundaries', async () => {
  const shift = await closed(); await action(shift, 0, 'money', 'submit', money());
  const other = mongoose.connection.useDb('other_shift_report_branch', { useCache: true });
  await reports.ensure({ ...models, connection: other });
  await expect(reports.read({ ...models, connection: other }, shift._id, admin)).rejects.toMatchObject({ code: 'SHIFT_NOT_FOUND' });
  expect(await reports.modelsFor(other).ShiftReport.countDocuments()).toBe(0);
});

test('OM and Accountant never list or open Sale/PT shifts with empty sections', async () => {
  const recep = await createTestUserAndGetToken('reception');
  const sale = await createTestUserAndGetToken('sale');
  const pt = await createTestUserAndGetToken('pt');
  const omUser = await createTestUserAndGetToken('om');
  const accUser = await createTestUserAndGetToken('accountant');
  const [recepShift, saleShift, ptShift] = await Promise.all([
    closedFor(recep.user),
    closedFor(sale.user),
    closedFor(pt.user),
  ]);
  for (const reviewerUser of [omUser, accUser]) {
    const list = await request(app).get('/api/v1/shift-reports/shifts?view=all').set('Authorization', `Bearer ${reviewerUser.token}`);
    expect(list.status).toBe(200);
    expect(list.body.shifts.map(s => s._id)).toEqual([String(recepShift._id)]);
    const deniedSale = await request(app).get(`/api/v1/shift-reports/${saleShift._id}`).set('Authorization', `Bearer ${reviewerUser.token}`);
    expect(deniedSale.status).toBe(403);
    const deniedPt = await request(app).get(`/api/v1/shift-reports/${ptShift._id}`).set('Authorization', `Bearer ${reviewerUser.token}`);
    expect(deniedPt.status).toBe(403);
  }
});

test('shift list filters by staffRole and report state with summary and handover flags', async () => {
  const recep = await createTestUserAndGetToken('reception');
  const sale = await createTestUserAndGetToken('sale');
  const adminUser = await createTestUserAndGetToken('admin');
  const omUser = await createTestUserAndGetToken('om');

  const s1 = await closedFor(recep.user);
  const s2 = await closedFor(sale.user);
  await action(s1, 0, 'money', 'submit', {
    ...money(900),
    handover: { amount: 500, receiverId: String(omUser.user._id), evidence: 'BB-01' },
  }, recep.user);

  const byRole = await request(app).get('/api/v1/shift-reports/shifts?view=all&staffRole=sale').set('Authorization', `Bearer ${adminUser.token}`);
  expect(byRole.status).toBe(200);
  expect(byRole.body.shifts.map(s => s._id)).toEqual([String(s2._id)]);

  const byHandover = await request(app).get('/api/v1/shift-reports/shifts?view=all&state=handover_pending').set('Authorization', `Bearer ${omUser.token}`);
  expect(byHandover.status).toBe(200);
  expect(byHandover.body.shifts).toHaveLength(1);
  expect(byHandover.body.shifts[0]).toMatchObject({ _id: String(s1._id), pendingHandoverForMe: true, handoverPending: true });
  expect(byHandover.body.summary).toMatchObject({ totalShifts: 1, submitted: 1, unresolvedDifference: 1, pendingHandoverForMe: 1 });

  const byDiff = await request(app).get('/api/v1/shift-reports/shifts?view=all&state=difference').set('Authorization', `Bearer ${omUser.token}`);
  expect(byDiff.status).toBe(200);
  expect(byDiff.body.shifts.map(s => s._id)).toEqual([String(s1._id)]);
});

test('contracts endpoint matches formatted phones and marks already linked contracts', async () => {
  const recep = await createTestUserAndGetToken('reception');
  const adminUser = await createTestUserAndGetToken('admin');
  const shift = await closedFor(recep.user);
  const doc = await reports.addDocument(models, shift._id, {
    ...document('GIAY-FMT-01'),
    phone: '090 123-4567',
  }, recep.user);
  const customer = await Customer.create({ name: 'Khách Format', phone: '0901234567', packageType: 'Gym', endDate: new Date() });
  const c1 = await CustomerPackage.create({ customer: customer._id, packageName: 'Gym 3M', startDate: new Date(), endDate: new Date(), price: 500, contractCode: 'HD-FMT-1' });
  const c2 = await CustomerPackage.create({ customer: customer._id, packageName: 'Gym 6M', startDate: new Date(), endDate: new Date(), price: 500, contractCode: 'HD-FMT-2' });

  const beforeLink = await request(app).get(`/api/v1/shift-reports/${shift._id}/contracts`).set('Authorization', `Bearer ${adminUser.token}`);
  expect(beforeLink.status).toBe(200);
  expect(beforeLink.body.contracts).toHaveLength(2);
  expect(beforeLink.body.contracts.every(c => c.alreadyLinkedTempCode === null)).toBe(true);

  await reports.linkDocument(models, doc._id, {
    contractId: String(c1._id),
    expectedVersion: 0,
    operationKey: 'link-fmt-1',
    reason: 'Khớp số điện thoại đã chuẩn hóa',
    evidence: 'HS-FMT-1',
  }, adminUser.user);

  const afterLink = await request(app).get(`/api/v1/shift-reports/${shift._id}/contracts`).set('Authorization', `Bearer ${adminUser.token}`);
  expect(afterLink.status).toBe(200);
  const linked = afterLink.body.contracts.find(c => c._id === String(c1._id));
  const unlinked = afterLink.body.contracts.find(c => c._id === String(c2._id));
  expect(linked.alreadyLinkedTempCode).toBe(doc.tempCode);
  expect(unlinked.alreadyLinkedTempCode).toBeNull();
});
