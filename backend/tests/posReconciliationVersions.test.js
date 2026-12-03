process.env.TEST_MONGO_REPLICA_SET = 'true';
const mongoose = require('mongoose');
require('../models/Counter');
const request = require('supertest');
const app = require('../server');
const Record = require('../models/PosDayReconciliation');
const versionModels = require('../models/reconciliationVersionModels');
const { createTestUserAndGetToken } = require('./testSetup');
const M = versionModels(mongoose.connection);
const route = '/api/v1/pos/day-reconciliation';
const date = '2026-11-30';
const auth = actor => ({ Authorization: `Bearer ${actor.token}` });
const save = (actor, body = {}) => request(app).post(route).set(auth(actor)).send({ date, countedCash: 0, expectedSystemCash: 0, expectedVersion: 0, ...body });

beforeAll(async () => { await Promise.all(Object.values(M).map(model => model.init())); });

test('amendment appends a snapshot with reason and preserves the original', async () => {
  const actor = await createTestUserAndGetToken('admin');
  await save(actor, { countedCash: 100 }).expect(200);
  await save(actor, { countedCash: 200, expectedVersion: 1, reason: 'Đếm lại tiền bàn giao' }).expect(200);
  const history = await request(app).get(`${route}/history?date=${date}`).set(auth(actor)).expect(200);
  expect(history.body.versions).toHaveLength(2);
  expect(history.body.versions[0]).toMatchObject({ version: 2, countedCash: 200, difference: 200, reason: 'Đếm lại tiền bàn giao' });
  expect(history.body.versions[1]).toMatchObject({ version: 1, countedCash: 100 });
  expect(history.body.versions[0].previousVersionId).toBe(history.body.versions[1]._id);
  expect((await Record.findOne()).version).toBe(2);
});

test('missing reason and stale version cannot overwrite existing reconciliation', async () => {
  const actor = await createTestUserAndGetToken('admin');
  await save(actor).expect(200);
  await save(actor, { expectedVersion: 1, countedCash: 20 }).expect(400);
  await save(actor, { expectedVersion: 0, countedCash: 20, reason: 'Bản đã cũ' }).expect(409);
  expect(await M.PosDayReconciliationVersion.countDocuments()).toBe(1);
  expect((await Record.findOne()).countedCash).toBe(0);
});

test('concurrent first submissions and concurrent amendments each commit once', async () => {
  const actor = await createTestUserAndGetToken('admin');
  const first = await Promise.all([save(actor, { countedCash: 10 }), save(actor, { countedCash: 20 })]);
  expect(first.map(r => r.status).sort()).toEqual([200, 409]);
  const amendments = await Promise.all([save(actor, { expectedVersion: 1, countedCash: 30, reason: 'Đếm lại A' }), save(actor, { expectedVersion: 1, countedCash: 40, reason: 'Đếm lại B' })]);
  expect(amendments.map(r => r.status).sort()).toEqual([200, 409]);
  expect(await M.PosDayReconciliationVersion.countDocuments()).toBe(2);
});

test('legacy snapshot is archived exactly once and is explicitly identified', async () => {
  const actor = await createTestUserAndGetToken('admin');
  const closedAt = new Date('2026-11-30T14:00:00Z');
  await Record.collection.insertOne({ date, scopeKey: 'all', staff: null, systemCash: 0, countedCash: 80, difference: 80, closedBy: actor.user._id, closedAt, status: 'pending', orderIds: [] });
  const before = await request(app).get(`${route}/history?date=${date}`).set(auth(actor)).expect(200);
  expect(before.body.versions[0]).toMatchObject({ version: 0, legacySnapshot: true, countedCash: 80 });
  await save(actor, { countedCash: 90, reason: 'Bổ sung bản cũ' }).expect(200);
  await save(actor, { countedCash: 100, expectedVersion: 1, reason: 'Kiểm đếm thêm' }).expect(200);
  const legacy = await M.PosDayReconciliationVersion.find({ version: 0 }).lean();
  expect(legacy).toHaveLength(1);
  expect(legacy[0]).toMatchObject({ countedCash: 80, closedAt, legacySnapshot: true });
  expect(await M.PosDayReconciliationVersion.countDocuments()).toBe(3);
});

test('history enforces own-staff scope and snapshots reject mutations', async () => {
  const admin = await createTestUserAndGetToken('admin');
  const pt = await createTestUserAndGetToken('pt');
  await save(admin).expect(200);
  await request(app).get(`${route}/history?date=${date}&staffId=${admin.user._id}`).set(auth(pt)).expect(403);
  const own = await request(app).get(`${route}/history?date=${date}`).set(auth(pt)).expect(200);
  expect(own.body.versions).toHaveLength(0);
  await expect(M.PosDayReconciliationVersion.updateMany({}, { countedCash: 999 })).rejects.toThrow('append-only');
  await expect(M.PosDayReconciliationVersion.deleteMany({})).rejects.toThrow('append-only');
});

test('version is required and failing a snapshot insert leaves the latest record unchanged', async () => {
  const actor = await createTestUserAndGetToken('admin');
  await save(actor, { expectedVersion: null }).expect(428);
  await save(actor).expect(200);
  const branchModels = await require('../db/branchConnectionManager').getBranchModels('HN01');
  const spy = jest.spyOn(branchModels.PosDayReconciliationVersion, 'create').mockRejectedValueOnce(new Error('injected failure'));
  try { await save(actor, { expectedVersion: 1, countedCash: 50, reason: 'Bản lỗi phải rollback' }).expect(500); }
  finally { spy.mockRestore(); }
  expect((await Record.findOne()).version).toBe(1);
  expect(await M.PosDayReconciliationVersion.countDocuments()).toBe(1);
});
