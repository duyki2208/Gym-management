const versionModels = require('../models/reconciliationVersionModels');
const { inventoryTransaction, fail } = require('./inventoryTransaction');
const fields = ['date', 'scopeKey', 'staff', 'systemCash', 'countedCash', 'difference', 'closedBy', 'closedByName', 'closedAt', 'status', 'orderIds'];
const snapshot = record => Object.fromEntries(fields.map(key => [key, record[key]]));
async function save({ connection, Record, actorId, actorName, scopeKey, date, data, readScope }) {
  const M = versionModels(connection);
  await Promise.all(Object.values(M).map(model => model.init()));
  if (!Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0) throw fail('RECONCILIATION_VERSION_REQUIRED', 'Cần tải lại đối soát để lấy phiên bản hiện tại.', 428);
  if (data.reason !== undefined && (typeof data.reason !== 'string' || data.reason.length > 2000)) throw fail('INVALID_RECONCILIATION_REASON', 'Lý do tối đa 2.000 ký tự.', 400);
  return inventoryTransaction(connection, async session => {
    await M.PosDayReconciliationFence.findOneAndUpdate({ _id: `${date}:${scopeKey}` }, { $inc: { revision: 1 } }, { session, upsert: true });
    const previous = await Record.findOne({ date, scopeKey }).session(session).lean();
    const currentVersion = previous?.version || 0;
    if (data.expectedVersion !== currentVersion) throw fail('RECONCILIATION_VERSION_CHANGED', 'Đối soát đã có phiên bản mới. Tải lại trước khi bổ sung.');
    if (previous && !data.reason?.trim()) throw fail('AMENDMENT_REASON_REQUIRED', 'Cần lý do bổ sung đối soát.', 400);
    const scope = await readScope(session);
    if (data.expectedSystemCash !== undefined && data.expectedSystemCash !== scope.systemCash) throw fail('RECONCILIATION_TOTAL_CHANGED', 'Doanh thu đã thay đổi. Vui lòng tải lại và kiểm tra tiền mặt.');
    if (!Number.isSafeInteger(scope.systemCash) || !Number.isSafeInteger(data.countedCash - scope.systemCash)) throw fail('INVALID_AMOUNT', 'Số tiền vượt phạm vi cho phép.', 400);
    let previousVersionId = previous?.latestVersionId;
    if (previous && !previousVersionId) {
      const archived = (await M.PosDayReconciliationVersion.create([{ ...snapshot(previous), version: 0, legacySnapshot: true, capturedAt: new Date(), reason: 'Bản đã có trước khi áp dụng lưu phiên bản; không có lịch sử sửa trước mốc này.' }], { session }))[0];
      previousVersionId = archived._id;
    }
    const closedAt = new Date();
    const next = { ...scope, countedCash: data.countedCash, difference: data.countedCash - scope.systemCash, closedBy: actorId, closedByName: actorName, closedAt, status: 'pending', version: currentVersion + 1, reason: data.reason?.trim() || 'Chốt đối soát ban đầu.' };
    const archived = (await M.PosDayReconciliationVersion.create([{ ...next, previousVersionId, capturedAt: closedAt }], { session }))[0];
    if (previous) {
      const filter = { _id: previous._id, ...(previous.version === undefined ? { version: { $exists: false } } : { version: previous.version }) };
      const result = await Record.updateOne(filter, { $set: { ...next, latestVersionId: archived._id } }, { session, runValidators: true });
      if (result.modifiedCount !== 1) throw fail('RECONCILIATION_VERSION_CHANGED', 'Đối soát đã thay đổi.');
    } else await Record.create([{ ...next, latestVersionId: archived._id }], { session });
    return Record.findOne({ date, scopeKey }).populate('closedBy', 'fullName username').session(session);
  });
}
async function history({ connection, Record, date, scopeKey, page = 1 }) {
  const M = versionModels(connection);
  return inventoryTransaction(connection, async session => {
    const versions = await M.PosDayReconciliationVersion.find({ date, scopeKey }).session(session).sort({ version: -1 }).skip((page - 1) * 50).limit(50).populate('closedBy', 'fullName username').lean();
    const total = await M.PosDayReconciliationVersion.countDocuments({ date, scopeKey }).session(session);
    if (total) return { versions, total, page, totalPages: Math.ceil(total / 50) };
    const legacy = await Record.findOne({ date, scopeKey }).session(session).populate('closedBy', 'fullName username').lean();
    return { versions: legacy && page === 1 ? [{ ...snapshot(legacy), _id: legacy._id, version: 0, legacySnapshot: true, reason: 'Bản cũ chưa có lịch sử phiên bản; chỉ phản ánh số liệu đang lưu.' }] : [], total: legacy ? 1 : 0, page, totalPages: 1 };
  });
}
module.exports = { save, history };
