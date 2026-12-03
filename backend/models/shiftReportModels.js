const { Schema } = require('mongoose');
const id = Schema.Types.ObjectId;
const make = fields => new Schema(fields, { timestamps: true });
const schemas = {
  ShiftReport: make({ _id: id, staffId: { type: id, required: true }, staffName: String, businessDate: String, version: { type: Number, required: true }, sections: { type: Schema.Types.Mixed, required: true } }),
  ShiftReportEvent: make({ reportId: { type: id, required: true }, version: { type: Number, required: true }, section: String, action: String, actorId: { type: id, required: true }, actorName: String, reason: String, evidence: String, operationKey: { type: String, required: true, unique: true }, fingerprint: String, snapshot: { type: Schema.Types.Mixed, required: true } }),
  PendingShiftContract: make({ shiftId: { type: id, required: true }, createdBy: { type: id, required: true }, tempCode: { type: String, required: true, unique: true }, paperCode: { type: String, required: true, unique: true }, customerName: { type: String, required: true }, phone: { type: String, required: true }, value: { type: Number, required: true, min: 0, validate: Number.isSafeInteger }, collected: { type: Number, required: true, min: 0, validate: Number.isSafeInteger }, evidence: String, note: String, contractId: { type: id, ref: 'CustomerPackage' }, contractCode: String, linkedBy: id, linkedAt: Date, version: { type: Number, default: 0 }, operationKey: { type: String, required: true, unique: true }, fingerprint: String }),
  ShiftContractLinkEvent: make({ documentId: { type: id, required: true }, version: Number, contractId: { type: id, required: true }, contractCode: String, actorId: { type: id, required: true }, actorName: String, reason: { type: String, required: true }, evidence: { type: String, required: true }, operationKey: { type: String, unique: true, required: true }, fingerprint: String }),
  ShiftContractAmendmentEvent: make({ documentId: { type: id, required: true }, version: Number, actorId: { type: id, required: true }, actorName: String, reason: { type: String, required: true }, operationKey: { type: String, unique: true, required: true }, fingerprint: String, before: Schema.Types.Mixed, after: Schema.Types.Mixed }),
};
schemas.ShiftReport.index({ staffId: 1, businessDate: -1 });
schemas.ShiftReportEvent.index({ reportId: 1, version: 1 }, { unique: true });
schemas.PendingShiftContract.index({ shiftId: 1 });
schemas.PendingShiftContract.index({ contractId: 1 }, { unique: true, partialFilterExpression: { contractId: { $type: 'objectId' } } });
for (const name of ['ShiftReportEvent', 'ShiftContractLinkEvent', 'ShiftContractAmendmentEvent']) {
  for (const method of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) schemas[name].pre(method, function () { throw new Error(`${name} is append-only`); });
  schemas[name].pre('save', function () { if (!this.isNew) throw new Error(`${name} is append-only`); });
}
const modelsFor = connection => Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, connection.models[name] || connection.model(name, schema)]));
modelsFor.ensure = connection => Promise.all(Object.values(modelsFor(connection)).map(model => model.init()));
module.exports = modelsFor;
