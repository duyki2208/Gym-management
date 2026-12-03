const { Schema } = require('mongoose');
const id = Schema.Types.ObjectId;
const money = { type: Number, min: 0, validate: Number.isSafeInteger };
const make = fields => new Schema(fields, { timestamps: true });
const schemas = {
  ShiftTrackingControl: make({ _id: { type: String, default: 'control' }, activatedAt: { type: Date, required: true }, activatedBy: id }),
  PosCounter: make({ code: { type: String, required: true, unique: true }, name: { type: String, required: true }, isActive: { type: Boolean, default: true }, createdBy: id }),
  OperationalShift: make({ staffId: { type: id, ref: 'User', required: true }, staffName: String, staffRole: String, counterId: { type: id, ref: 'PosCounter', required: true }, counterName: String, businessDate: { type: String, required: true }, openedAt: { type: Date, required: true }, openedBy: { type: id, required: true }, closedAt: Date, closedBy: id, status: { type: String, enum: ['open', 'closed'], default: 'open' }, openingCash: { ...money, default: 0 }, openingNote: String, closingNote: String, openingKey: { type: String, unique: true, required: true }, requestFingerprint: String, closingSnapshotId: id }),
  ShiftFence: make({ _id: String, revision: { type: Number, default: 0 } }),
  ShiftEvent: make({ sourceKey: { type: String, required: true, unique: true }, type: { type: String, enum: ['order_created', 'cash_received', 'bank_received', 'manual_confirmation', 'bank_refund'], required: true }, orderId: { type: id, ref: 'SaleOrder' }, observationId: id, actorId: id, counterId: { type: id, ref: 'PosCounter' }, initialShiftId: { type: id, ref: 'OperationalShift' }, occurredAt: { type: Date, required: true }, recordedAt: { type: Date, required: true }, timeBasis: { type: String, enum: ['server', 'bank_reported', 'unverified', 'verified_by_manager'], required: true }, amount: { ...money, required: true }, sourceReason: String }),
  ShiftEventLink: make({ _id: { type: id }, shiftId: { type: id, ref: 'OperationalShift', default: null }, counterId: { type: id, ref: 'PosCounter' }, version: { type: Number, default: 0 }, status: { type: String, enum: ['outside', 'assigned', 'outside_confirmed'], required: true }, reasonCode: String, effectiveOccurredAt: { type: Date, required: true }, timeBasis: String }),
  ShiftAllocation: make({ eventId: { type: id, required: true }, version: { type: Number, required: true }, fromShiftId: id, toShiftId: { type: id }, kind: { type: String, enum: ['assign', 'confirm_outside'], default: 'assign' }, originalOccurredAt: Date, effectiveOccurredAt: { type: Date, required: true }, actorId: { type: id, required: true }, actorName: String, reason: { type: String, required: true }, evidence: { type: String, required: true }, operationKey: { type: String, required: true, unique: true }, fingerprint: String, result: Schema.Types.Mixed }),
  ShiftClosingSnapshot: make({ shiftId: { type: id, required: true, unique: true }, businessDate: String, closedAt: { type: Date, required: true }, actorId: { type: id, required: true }, actorName: String, note: String, totals: Schema.Types.Mixed, eventLinks: [{ eventId: id, version: Number }], pendingOrderIds: [id], closingKey: { type: String, required: true, unique: true }, requestFingerprint: String }),
};
schemas.OperationalShift.index({ staffId: 1, status: 1, openedAt: -1 });
schemas.OperationalShift.index({ counterId: 1, openedAt: 1, closedAt: 1 });
schemas.ShiftEvent.index({ orderId: 1, occurredAt: 1 });
schemas.ShiftEventLink.index({ status: 1, effectiveOccurredAt: -1 });
schemas.ShiftEventLink.index({ shiftId: 1 });
schemas.ShiftAllocation.index({ eventId: 1, version: 1 }, { unique: true });
const openingFields = ['staffId', 'staffName', 'staffRole', 'counterId', 'counterName', 'businessDate', 'openedAt', 'openedBy', 'openingCash', 'openingNote', 'openingKey', 'requestFingerprint'];
for (const method of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace']) schemas.OperationalShift.pre(method, function () {
  const update = this.getUpdate() || {};
  if (method.includes('replace') || method.includes('Replace')) throw new Error('Operational shift history cannot be replaced');
  if (Object.keys(update).some(key => !key.startsWith('$')) || ['$set', '$unset', '$inc', '$rename'].some(operator => Object.keys(update[operator] || {}).some(key => openingFields.includes(key.split('.')[0])))) throw new Error('Operational shift opening is immutable');
  const closingFields = ['status', 'closedAt', 'closedBy', 'closingNote', 'closingSnapshotId'];
  if (['$set', '$unset', '$inc', '$rename'].some(operator => Object.keys(update[operator] || {}).some(key => closingFields.includes(key.split('.')[0]))) && (this.getFilter().status !== 'open' || update.$set?.status !== 'closed')) throw new Error('Operational shift can only close once');
});
for (const method of ['deleteOne', 'deleteMany', 'findOneAndDelete']) schemas.OperationalShift.pre(method, function () { throw new Error('Operational shifts cannot be deleted'); });
schemas.OperationalShift.pre('save', function () { if (!this.isNew) throw new Error('Use the operational shift closing service'); });
for (const name of ['ShiftEvent', 'ShiftAllocation', 'ShiftClosingSnapshot']) {
  for (const method of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) schemas[name].pre(method, function () { throw new Error(`${name} is append-only`); });
  schemas[name].pre('save', function () { if (!this.isNew) throw new Error(`${name} is append-only`); });
}
module.exports = schemas;
