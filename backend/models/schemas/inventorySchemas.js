const mongoose = require('mongoose');
const { Schema } = mongoose;
const id = Schema.Types.ObjectId;
const integer = { type: Number, required: true, validate: Number.isSafeInteger };
const positive = { ...integer, min: 0 };
const make = fields => new Schema(fields, { timestamps: true });
const schemas = {
  InventoryFence: make({ _id: { type: String, default: 'writer' }, revision: { ...positive, default: 0 } }),
  InventoryControl: make({ _id: { type: String, default: 'control' }, mode: { type: String, enum: ['shadow', 'authoritative'], required: true }, epoch: { ...positive, default: 1 }, writesPaused: { type: Boolean, default: false }, revision: { ...positive, default: 0 }, openingAt: { type: Date, required: true }, locationId: { type: id, required: true }, holdMinutes: { ...positive, min: 1 }, maxBackdateMinutes: positive, reasonThresholdMinutes: positive, openedBy: { type: id, required: true } }),
  InventoryLocation: make({ code: { type: String, required: true, unique: true }, name: { type: String, required: true }, isActive: { type: Boolean, default: true }, createdBy: { type: id, required: true } }),
  InventoryBalance: make({ productId: { type: id, ref: 'Product', required: true }, locationId: { type: id, required: true }, physicalQuantity: integer, reservedQuantity: integer, revision: { ...positive, default: 0 } }),
  InventoryOperation: make({ operationKey: { type: String, required: true, unique: true }, fingerprint: { type: String, required: true }, kind: { type: String, required: true }, sourceId: String, actorId: id, actorType: { type: String, enum: ['user', 'system'] }, occurredAt: { type: Date, required: true }, recordedAt: { type: Date, required: true }, reason: String, affectedPeriod: String, epoch: positive, result: Schema.Types.Mixed }),
  InventoryEntry: make({ operationId: { type: id, required: true }, lineNumber: positive, productId: { type: id, required: true }, locationId: { type: id, required: true }, type: { type: String, required: true }, physicalDelta: integer, reservedDelta: integer, balanceRevision: integer, occurredAt: { type: Date, required: true }, recordedAt: { type: Date, required: true }, actorId: id, actorType: { type: String, enum: ['user', 'system'] }, reason: String, affectedPeriod: String, reversalOfEntryId: id }),
  InventoryReservation: make({ orderId: { type: id, required: true, unique: true }, locationId: { type: id, required: true }, lines: [{ productId: { type: id, required: true }, quantity: { ...positive, min: 1 } }], expiresAt: { type: Date, required: true }, status: { type: String, enum: ['held', 'consumed', 'released', 'expired'], required: true }, generation: { ...positive, default: 1 } }),
  InventoryOutbox: make({ operationKey: { type: String, required: true, unique: true }, event: { type: Schema.Types.Mixed, required: true }, processedAt: Date, attempts: { ...positive, default: 0 }, lastErrorCode: String }),
  InventoryException: make({ key: { type: String, unique: true, required: true }, type: { type: String, required: true }, sourceId: String, details: Schema.Types.Mixed, status: { type: String, enum: ['open', 'resolved'], default: 'open' }, assignedTo: id, history: [{ actorId: id, at: Date, reason: String, outcome: String }], resolution: String }),
  InventoryComparison: make({ controlEpoch: positive, checkedAt: { type: Date, required: true }, backlog: positive, results: Schema.Types.Mixed, checkedBy: id }),
  InventoryModeEvent: make({ from: String, to: { type: String, required: true }, epoch: positive, actorId: { type: id, required: true }, reason: { type: String, required: true }, evidence: Schema.Types.Mixed }),
  InventoryPaymentObservation: make({ key: { type: String, required: true, unique: true }, fingerprint: { type: String, required: true }, provider: String, account: String, providerTransactionId: String, orderId: { type: id, ref: 'SaleOrder', required: true }, amount: positive, receivedAt: { type: Date, required: true }, originalPayload: Schema.Types.Mixed, receiptShiftId: { type: id, ref: 'OperationalShift' }, shiftEventId: id, bankOccurredAt: Date, result: Schema.Types.Mixed, status: { type: String, enum: ['received', 'completed', 'review', 'settled'], default: 'received' }, matchedTransactionId: { type: id }, resolution: Schema.Types.Mixed, history: [{ at: Date, code: String }] }),
  InventoryPaymentAction: make({ operationKey: { type: String, required: true, unique: true }, fingerprint: { type: String, required: true }, observationId: { type: id, required: true }, actorId: { type: id, required: true }, actorName: String, kind: { type: String, enum: ['hold', 'refund_recorded', 'match_manual', 'confirm_original'], required: true }, reason: { type: String, required: true }, evidence: String, amount: positive, performedAt: { type: Date, required: true }, refundObservationId: id, refundReferenceKey: String, result: Schema.Types.Mixed }),
};
schemas.InventoryBalance.index({ productId: 1, locationId: 1 }, { unique: true });
schemas.InventoryEntry.index({ operationId: 1, lineNumber: 1 }, { unique: true });
schemas.InventoryEntry.index({ reversalOfEntryId: 1 }, { unique: true, partialFilterExpression: { reversalOfEntryId: { $type: 'objectId' } } });
schemas.InventoryEntry.index({ productId: 1, locationId: 1, occurredAt: 1, recordedAt: 1 });
schemas.InventoryOutbox.index({ processedAt: 1, _id: 1 });
schemas.InventoryReservation.index({ status: 1, expiresAt: 1 });
schemas.InventoryPaymentObservation.index({ status: 1, receivedAt: -1 });
schemas.InventoryPaymentObservation.index({ orderId: 1 });
schemas.InventoryPaymentObservation.index({ matchedTransactionId: 1 }, { unique: true, partialFilterExpression: { matchedTransactionId: { $type: 'objectId' } } });
schemas.InventoryPaymentAction.index({ refundObservationId: 1 }, { unique: true, partialFilterExpression: { refundObservationId: { $type: 'objectId' } } });
schemas.InventoryPaymentAction.index({ refundReferenceKey: 1 }, { unique: true, partialFilterExpression: { refundReferenceKey: { $type: 'string' } } });
// API/services expose append only records. Direct database administration must
// additionally be restricted through database roles and operational policy.
for (const name of ['InventoryEntry', 'InventoryOperation', 'InventoryModeEvent', 'InventoryComparison', 'InventoryPaymentAction']) {
  for (const method of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
    schemas[name].pre(method, function () { throw new Error(`${name} is append-only`); });
  }
  schemas[name].pre('save', function () { if (!this.isNew) throw new Error(`${name} is append-only`); });
}
module.exports = schemas;
