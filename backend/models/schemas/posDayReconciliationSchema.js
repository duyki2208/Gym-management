const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  date: { type: String, required: true },
  scopeKey: { type: String, required: true },
  version: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  latestVersionId: { type: mongoose.Schema.Types.ObjectId },
  reason: { type: String, maxlength: 2000 },
  staff: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  systemCash: { type: Number, required: true },
  countedCash: { type: Number, required: true, min: 0 },
  difference: { type: Number, required: true },
  closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  closedByName: String,
  closedAt: { type: Date, required: true },
  status: { type: String, enum: ['pending'], default: 'pending' },
  orderIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'SaleOrder' }],
}, { timestamps: true });
schema.index({ date: 1, scopeKey: 1 }, { unique: true });

module.exports = schema;
