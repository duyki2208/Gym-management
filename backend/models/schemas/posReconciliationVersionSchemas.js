const { Schema } = require('mongoose');
const integer = { type: Number, required: true, validate: Number.isSafeInteger };
const version = new Schema({
  date: { type: String, required: true }, scopeKey: { type: String, required: true },
  version: { ...integer, min: 0 }, previousVersionId: { type: Schema.Types.ObjectId },
  staff: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  systemCash: integer, countedCash: { ...integer, min: 0 }, difference: integer,
  closedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }, closedAt: { type: Date, required: true },
  closedByName: String,
  status: { type: String, enum: ['pending'], default: 'pending' },
  orderIds: [{ type: Schema.Types.ObjectId, ref: 'SaleOrder' }],
  reason: { type: String, required: true, maxlength: 2000 },
  legacySnapshot: { type: Boolean, default: false }, capturedAt: { type: Date, required: true },
}, { timestamps: true });
version.index({ date: 1, scopeKey: 1, version: 1 }, { unique: true });
for (const method of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) version.pre(method, function () { throw new Error('Reconciliation versions are append-only'); });
version.pre('save', function () { if (!this.isNew) throw new Error('Reconciliation versions are append-only'); });
const fence = new Schema({ _id: String, revision: { ...integer, default: 0 } });
module.exports = { PosDayReconciliationVersion: version, PosDayReconciliationFence: fence };
