const mongoose = require('mongoose');
const modelsFor = require('../models/shiftReportModels');
const shifts = require('./operationalShiftService');
const ledger = require('./inventoryLedgerService');
const { inventoryTransaction, fail } = require('./inventoryTransaction');
const receptionParts = ['money', 'goods', 'documents'];
const saleParts = ['sales_performance', 'sale_contracts'];
const ptParts = ['pt_sessions', 'pt_revenue'];
const partsForRole = role => ['reception', 'recep'].includes(role) ? receptionParts : role === 'sale' ? saleParts : role === 'pt' ? ptParts : [];
const parts = [...new Set([...receptionParts, ...saleParts, ...ptParts])];
const owner = (shift, actor) => String(shift.staffId) === String(actor._id);
const reviewer = (section, actor) => {
  if (section === 'documents') return actor.role === 'admin';
  if (['sales_performance', 'sale_contracts'].includes(section)) return ['admin', 'manager', 'sm'].includes(actor.role);
  if (['pt_sessions', 'pt_revenue'].includes(section)) return ['admin', 'manager', 'pm'].includes(actor.role);
  return shifts.isManager(actor);
};
const allowedParts = (shift, actor) => {
  const own = partsForRole(shift.staffRole);
  if (owner(shift, actor) || actor.role === 'admin') return own;
  if (actor.role === 'accountant') return own.includes('money') ? ['money'] : [];
  return own.filter(part => reviewer(part, actor));
};
const string = (value, label, required = false, max = 2000) => {
  if (value !== undefined && (typeof value !== 'string' || value.length > max) || required && !value?.trim()) throw fail('INVALID_REPORT_INPUT', `${label} không hợp lệ.`, 400);
  return value?.trim() || '';
};
const integer = (value, label, signed = false) => { if (!Number.isSafeInteger(value) || !signed && value < 0) throw fail('INVALID_REPORT_INPUT', `${label} phải là số nguyên${signed ? '' : ' không âm'}.`, 400); return value; };
const key = value => string(value, 'Mã thao tác', true, 200);
const defaultSection = () => ({ status: 'draft', comparison: 'pending', resolution: null, content: null, basis: null });
const blank = shift => ({ _id: shift._id, staffId: shift.staffId, staffName: shift.staffName, businessDate: shift.businessDate, version: 0, sections: Object.fromEntries(partsForRole(shift.staffRole).map(part => [part, defaultSection()])) });
async function ensure(models) { await shifts.ensure(models.connection); await modelsFor.ensure(models.connection); await Promise.all(Object.values(ledger.inventoryModels(models.connection)).map(model => model.init())); }
async function context(models, shiftId, actor, session) {
  if (!mongoose.isObjectIdOrHexString(shiftId)) throw fail('SHIFT_NOT_FOUND', 'Không tìm thấy ca làm việc.', 404);
  const shift = await shifts.modelsFor(models.connection).OperationalShift.findById(shiftId).session(session).lean();
  if (!shift) throw fail('SHIFT_NOT_FOUND', 'Không tìm thấy ca làm việc.', 404);
  if (!partsForRole(shift.staffRole).length) throw fail('REPORT_ROLE_NOT_READY', 'Role này chưa có biểu mẫu báo cáo cuối ca.', 400);
  if (shift.status !== 'closed') throw fail('SHIFT_STILL_OPEN', 'Kết ca trước khi lập báo cáo cuối ca.', 400);
  const canRead = allowedParts(shift, actor).length > 0;
  if (!canRead) throw fail('SHIFT_FORBIDDEN', 'Không có quyền xem báo cáo của ca này.', 403);
  return shift;
}
function normalize(section, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw fail('INVALID_REPORT_INPUT', 'Cần nội dung báo cáo.', 400);
  const note = string(data.note, 'Ghi chú');
  if (section === 'money') {
    if (typeof data.bankPending !== 'boolean') throw fail('INVALID_REPORT_INPUT', 'Cần trạng thái đối chiếu ngân hàng.', 400);
    let handover = null;
    if (data.handover) {
      if (!mongoose.isObjectIdOrHexString(data.handover.receiverId)) throw fail('INVALID_REPORT_INPUT', 'Người nhận bàn giao không hợp lệ.', 400);
      handover = { amount: integer(data.handover.amount, 'Tiền bàn giao'), receiverId: String(data.handover.receiverId), evidence: string(data.handover.evidence, 'Chứng từ bàn giao', true) };
    }
    const separateCash = data.separateCash === true;
    return { countedCash: integer(data.countedCash, 'Tiền mặt kiểm đếm'), bankPending: data.bankPending, bankNet: data.bankPending ? null : integer(data.bankNet, 'Chuyển khoản ròng trên sao kê', true), separateCash, cashEvidence: string(data.cashEvidence, 'Chứng từ quản lý quỹ riêng', separateCash), note, handover };
  }
  if (section === 'goods') {
    if (!Array.isArray(data.counts) || data.counts.length > 100) throw fail('INVALID_REPORT_INPUT', 'Tối đa 100 dòng kiểm kê.', 400);
    const seen = new Set();
    const counts = data.counts.map(row => {
      if (!row || !mongoose.isObjectIdOrHexString(row.productId) || !mongoose.isObjectIdOrHexString(row.locationId)) throw fail('INVALID_REPORT_INPUT', 'Sản phẩm/vị trí không hợp lệ.', 400);
      const pair = `${row.productId}:${row.locationId}`;
      if (seen.has(pair)) throw fail('DUPLICATE_COUNT', 'Mỗi sản phẩm/vị trí chỉ đếm một dòng.', 400); seen.add(pair);
      const time = shifts.bankTime(row.countedAt);
      if (time.timeBasis !== 'bank_reported' || !/(Z|[+-]\d{2}:\d{2})$/.test(row.countedAt)) throw fail('INVALID_COUNT_TIME', 'Giờ đếm phải hợp lệ, có múi giờ và không trong tương lai.', 400);
      return { productId: String(row.productId), locationId: String(row.locationId), countedAt: time.occurredAt.toISOString(), quantity: integer(row.quantity, 'Số đếm') };
    });
    return { counts, note };
  }
  if (['sales_performance', 'sale_contracts', 'pt_sessions', 'pt_revenue'].includes(section)) {
    if (typeof data.acknowledged !== 'boolean') throw fail('INVALID_REPORT_INPUT', 'Cần xác nhận đã kiểm tra số liệu tự tổng hợp.', 400);
    return { acknowledged: data.acknowledged, note };
  }
  if (typeof data.noDocuments !== 'boolean') throw fail('INVALID_REPORT_INPUT', 'Cần xác nhận tình trạng hồ sơ.', 400);
  return { noDocuments: data.noDocuments, note };
}
async function basisFor(models, shift, section, content, session) {
  const start = shift.openedAt, end = shift.closedAt;
  if (['sales_performance', 'sale_contracts'].includes(section)) {
    const commissions = await models.Commission.find({ type: 'sale', staff: shift.staffId, status: 'active', createdAt: { $gte: start, $lt: end } }).select('customerPackage customer baseAmount amount rate contractType createdAt').sort({ createdAt: 1, _id: 1 }).session(session).lean();
    const packageIds = commissions.map(row => row.customerPackage).filter(Boolean);
    const contracts = await models.CustomerPackage.find({ assignedStaff: shift.staffId, createdAt: { $gte: start, $lt: end } }).select('customer packageName price paidAmount contractCode contractType paymentStatus createdAt').sort({ createdAt: 1, _id: 1 }).session(session).lean();
    const customers = await models.Customer.find({ _id: { $in: [...new Set([...contracts.map(row => row.customer), ...commissions.map(row => row.customer)].filter(Boolean))] } }).select('name code').session(session).lean();
    const contractRows = contracts.map(row => ({ id: String(row._id), code: row.contractCode, customerName: customers.find(item => String(item._id) === String(row.customer))?.name || 'Khách đã xóa', packageName: row.packageName, value: row.price, collected: row.paidAmount, contractType: row.contractType, paymentStatus: row.paymentStatus, createdAt: row.createdAt, hasSaleCommission: packageIds.some(id => String(id) === String(row._id)) }));
    const commissionRows = commissions.map(row => ({ id: String(row._id), contractId: row.customerPackage ? String(row.customerPackage) : null, customerName: customers.find(item => String(item._id) === String(row.customer))?.name || 'Khách đã xóa', baseAmount: row.baseAmount, amount: row.amount, rate: row.rate, contractType: row.contractType, createdAt: row.createdAt }));
    const revenue = commissionRows.reduce((sum, row) => sum + row.baseAmount, 0);
    integer(revenue, 'Doanh thu Sale');
    return { kind: 'sale', revenue, commission: commissionRows.reduce((sum, row) => sum + row.amount, 0), contracts: contractRows, commissions: commissionRows, contractsWithoutCommission: contractRows.filter(row => !row.hasSaleCommission).map(row => row.id) };
  }
  if (['pt_sessions', 'pt_revenue'].includes(section)) {
    const sessions = await models.WorkoutSession.find({ pt: shift.staffId, date: { $gte: start, $lt: end } }).select('customer customerPackage date status deductedSessions deductionSource note').sort({ date: 1, _id: 1 }).session(session).lean();
    const commissions = await models.Commission.find({ type: 'pt', staff: shift.staffId, status: 'active', createdAt: { $gte: start, $lt: end } }).select('workoutSession customer baseAmount amount rate createdAt').sort({ createdAt: 1, _id: 1 }).session(session).lean();
    const customers = await models.Customer.find({ _id: { $in: [...new Set([...sessions.map(row => row.customer), ...commissions.map(row => row.customer)].filter(Boolean))] } }).select('name code').session(session).lean();
    const sessionRows = sessions.map(row => ({ id: String(row._id), customerName: customers.find(item => String(item._id) === String(row.customer))?.name || 'Khách đã xóa', customerCode: customers.find(item => String(item._id) === String(row.customer))?.code || '', occurredAt: row.date, status: row.status, deductedSessions: row.deductedSessions, deductionSource: row.deductionSource, note: row.note || '' }));
    const completed = sessionRows.filter(row => row.status === 'completed');
    const commissionRows = commissions.map(row => ({ id: String(row._id), workoutSessionId: row.workoutSession ? String(row.workoutSession) : null, customerName: customers.find(item => String(item._id) === String(row.customer))?.name || 'Khách đã xóa', baseAmount: row.baseAmount, amount: row.amount, rate: row.rate, createdAt: row.createdAt }));
    const revenue = commissionRows.reduce((sum, row) => sum + row.baseAmount, 0);
    integer(revenue, 'Doanh thu PT');
    return { kind: 'pt', completedSessions: completed.length, cancelledSessions: sessionRows.length - completed.length, sessions: sessionRows, revenue, commission: commissionRows.reduce((sum, row) => sum + row.amount, 0), commissions: commissionRows, showTracking: { available: false, reason: 'Hệ thống hiện chưa có nguồn dữ liệu Show PT riêng để đối chiếu.' } };
  }
  if (section === 'money') {
    const summary = await shifts.summarize(models, shift, session);
    const totals = { ...summary.totals }; delete totals.lateChanges;
    const expectedCash = shift.openingCash + totals.cashReceived;
    const expectedBankNet = totals.bankReceived - totals.bankRefunded;
    integer(expectedCash, 'Tổng tiền mặt'); integer(expectedBankNet, 'Tổng chuyển khoản', true);
    const sources = await shifts.modelsFor(models.connection).ShiftEvent.find({ _id: { $in: summary.eventLinks.map(row => row.eventId) } }).select('type orderId amount occurredAt timeBasis sourceKey').sort({ _id: 1 }).session(session).lean();
    const overlapping = await shifts.modelsFor(models.connection).OperationalShift.find({ _id: { $ne: shift._id }, counterId: shift.counterId, openedAt: { $lt: shift.closedAt }, $or: [{ status: 'open' }, { closedAt: { $gt: shift.openedAt } }] }).select('_id').sort({ _id: 1 }).session(session).lean();
    return { openingCash: shift.openingCash, expectedCash, expectedBankNet, overlappingShiftIds: overlapping.map(row => String(row._id)), totals, sources, eventLinks: summary.eventLinks.sort((a, b) => String(a.eventId).localeCompare(String(b.eventId))), pendingOrderIds: summary.pendingOrderIds.map(String).sort() };
  }
  if (section === 'documents') {
    const rows = await modelsFor(models.connection).PendingShiftContract.find({ shiftId: shift._id }).sort({ _id: 1 }).session(session).lean();
    if (rows.length > 1000) throw fail('REPORT_TOO_LARGE', 'Cần xử lý hồ sơ theo lô.');
    const contracts = await models.CustomerPackage.find({ _id: { $in: rows.filter(row => row.contractId).map(row => row.contractId) } }).select('customer price contractCode').session(session).lean();
    const customers = await models.Customer.find({ _id: { $in: contracts.map(row => row.customer) } }).select('phone isDeleted').session(session).lean();
    return { documents: rows.map(row => {
      const contract = contracts.find(item => String(item._id) === String(row.contractId)), customer = contract && customers.find(item => String(item._id) === String(contract.customer));
      const official = contract ? { contractId: contract._id, customerId: contract.customer, contractCode: contract.contractCode, value: contract.price, phone: customer?.phone || null, customerDeleted: !customer || customer.isDeleted === true } : null;
      const linkValid = Boolean(official && !official.customerDeleted && official.value === row.value && official.phone?.replace(/\D/g, '') === row.phone.replace(/\D/g, '') && official.contractCode && official.contractCode !== 'HĐ-CŨ');
      return { _id: row._id, tempCode: row.tempCode, paperCode: row.paperCode, customerName: row.customerName, phone: row.phone, value: row.value, collected: row.collected, evidence: row.evidence, note: row.note, version: row.version, contractId: row.contractId || null, contractCode: row.contractCode || null, official, linkValid };
    }) };
  }
  const S = shifts.modelsFor(models.connection);
  const links = await S.ShiftEventLink.find({ shiftId: shift._id }).select('_id').limit(10001).session(session).lean();
  if (links.length > 10000) throw fail('REPORT_TOO_LARGE', 'Cần tổng hợp sản phẩm theo lô.');
  const orderEvents = await S.ShiftEvent.find({ _id: { $in: links.map(row => row._id) }, type: 'order_created' }).select('orderId').session(session).lean();
  const orders = await models.SaleOrder.find({ _id: { $in: orderEvents.map(row => row.orderId) } }).select('status details createdAt').sort({ _id: 1 }).session(session).lean();
  const products = await models.Product.find({ _id: { $in: orders.flatMap(order => order.details.map(row => row.product)) } }).select('name unit').session(session).lean();
  const sales = new Map();
  for (const order of orders) for (const row of order.details) {
    const productId = String(row.product), product = products.find(item => String(item._id) === productId);
    const line = sales.get(productId) || { productId, productName: product?.name || productId, unit: product?.unit, paidQuantity: 0, pendingQuantity: 0, cancelledQuantity: 0, orderIds: [] };
    const field = order.status === 'Đã thanh toán' ? 'paidQuantity' : order.status === 'Chờ thanh toán' ? 'pendingQuantity' : 'cancelledQuantity';
    line[field] += row.quantity; integer(line[field], 'Số lượng sản phẩm');
    if (!line.orderIds.includes(String(order._id))) line.orderIds.push(String(order._id));
    sales.set(productId, line);
  }
  const salesRows = [...sales.values()].sort((a, b) => a.productId.localeCompare(b.productId));
  const M = ledger.inventoryModels(models.connection), control = await ledger.controlFor(models, session);
  if (content?.counts?.some(row => +new Date(row.countedAt) < +shift.closedAt)) throw fail('INVALID_COUNT_TIME', 'Giờ kiểm kê phải từ lúc kết ca.', 400);
  if (!control) return { available: false, reason: 'Kho chưa khai mở; không lấy tồn hiện tại để giả lập tồn quá khứ.', rows: [], sales: salesRows };
  if (content?.counts?.some(row => +new Date(row.countedAt) < +control.openingAt)) return { available: false, reason: 'Mốc đếm nằm trước khai mở sổ; không dựng tồn quá khứ. Giữ bản khai báo để bổ sung kiểm kê mới.', rows: [], sales: salesRows };
  const backlog = await M.InventoryOutbox.countDocuments({ processedAt: null }).session(session);
  const exceptions = await M.InventoryException.countDocuments({ status: 'open', type: 'shadow_invariant' }).session(session);
  const rows = [];
  for (const row of content?.counts || []) {
    const product = await models.Product.findById(row.productId).select('name unit').session(session).lean();
    const location = await M.InventoryLocation.findById(row.locationId).session(session).lean();
    if (!product || !location) throw fail('COUNT_ITEM_NOT_FOUND', 'Không tìm thấy sản phẩm/vị trí kho.', 400);
    const entries = await M.InventoryEntry.find({ productId: row.productId, locationId: row.locationId, occurredAt: { $lte: new Date(row.countedAt) } }).select('_id physicalDelta reservedDelta').sort({ _id: 1 }).limit(20001).session(session).lean();
    if (entries.length > 20000) throw fail('REPORT_TOO_LARGE', 'Cần tổng hợp kiểm kê theo lô.');
    const expected = entries.reduce((sum, entry) => sum + entry.physicalDelta, 0), reserved = entries.reduce((sum, entry) => sum + entry.reservedDelta, 0);
    integer(expected, 'Tồn theo sổ', true); integer(reserved, 'Hàng giữ', true);
    rows.push({ ...row, productName: product.name, locationName: location.name, expected, reserved, difference: row.quantity - expected, entryHash: ledger.fingerprint(entries.map(entry => String(entry._id))), invalid: expected < 0 || reserved < 0 || reserved > expected });
  }
  return { available: true, epoch: control.epoch, mode: control.mode, backlog, exceptions, rows, sales: salesRows };
}
function compare(section, content, basis) {
  if (!content) return 'pending';
  if (['sales_performance', 'sale_contracts', 'pt_sessions', 'pt_revenue'].includes(section)) return content.acknowledged ? 'matched' : 'pending';
  if (section === 'money') {
    if (basis.overlappingShiftIds.length && !content.separateCash) return 'pending';
    if (content.countedCash !== basis.expectedCash) return 'difference';
    if (content.bankPending) return 'pending';
    return content.countedCash === basis.expectedCash && content.bankNet === basis.expectedBankNet ? 'matched' : 'difference';
  }
  if (section === 'goods') {
    if (!basis.available || basis.backlog || basis.exceptions || !basis.rows.length || basis.rows.some(row => row.invalid)) return 'pending';
    return basis.rows.some(row => row.difference !== 0) ? 'difference' : 'matched';
  }
  if (content.noDocuments && basis.documents.length) return 'difference';
  if (!basis.documents.length) return content.noDocuments ? 'matched' : 'pending';
  return basis.documents.every(row => row.contractId && row.linkValid) ? 'matched' : 'pending';
}
function redact(report, shift, actor) {
  const allowed = allowedParts(shift, actor);
  return { ...report, sections: Object.fromEntries(Object.entries(report.sections).filter(([part]) => allowed.includes(part))) };
}
async function read(models, shiftId, actor) {
  return inventoryTransaction(models.connection, async session => {
    const shift = await context(models, shiftId, actor, session), M = modelsFor(models.connection);
    const report = await M.ShiftReport.findById(shift._id).session(session).lean() || blank(shift);
    const visible = redact(report, shift, actor), previews = {};
    for (const [part, state] of Object.entries(visible.sections)) {
      const basis = await basisFor(models, shift, part, state.content, session);
      const preview = { basis, comparison: compare(part, state.content, basis), stale: Boolean(state.basis && ledger.fingerprint(state.basis) !== ledger.fingerprint(basis)) };
      if (part === 'money') {
        const overlappingShifts = basis.overlappingShiftIds.length
          ? await shifts.modelsFor(models.connection).OperationalShift.find({ _id: { $in: basis.overlappingShiftIds } }).select('staffName openedAt closedAt status').sort({ openedAt: 1, _id: 1 }).session(session).lean()
          : [];
        const receiverId = state.content?.handover?.receiverId;
        const handoverReceiver = receiverId
          ? await models.User.findById(receiverId).select('fullName username role').session(session).lean()
          : null;
        preview.meta = {
          overlappingShifts,
          handoverReceiver: handoverReceiver ? { _id: handoverReceiver._id, fullName: handoverReceiver.fullName || handoverReceiver.username, role: handoverReceiver.role } : null,
        };
      }
      previews[part] = preview;
    }
    const history = await M.ShiftReportEvent.find({ reportId: shift._id, section: { $in: Object.keys(visible.sections) } }).select('-fingerprint').sort({ version: -1 }).limit(50).session(session).lean();
    let documentHistory = [];
    if (visible.sections.documents) {
      const ids = previews.documents.basis.documents.map(row => row._id);
      const links = await M.ShiftContractLinkEvent.find({ documentId: { $in: ids } }).select('-fingerprint').sort({ createdAt: -1 }).limit(50).session(session).lean();
      const amendments = await M.ShiftContractAmendmentEvent.find({ documentId: { $in: ids } }).select('-fingerprint').sort({ createdAt: -1 }).limit(50).session(session).lean();
      documentHistory = [...links.map(row => ({ ...row, action: 'link' })), ...amendments.map(row => ({ ...row, action: 'amend' }))].sort((a, b) => +b.createdAt - +a.createdAt).slice(0, 50);
    }
    return { report: visible, shift, previews, documentHistory, history: history.map(row => ({ ...row, snapshot: redact(row.snapshot, shift, actor) })), canEdit: owner(shift, actor), reviewParts: Object.keys(visible.sections).filter(part => reviewer(part, actor)) };
  });
}
async function act(models, shiftId, data, actor) {
  await ensure(models);
  key(data.operationKey);
  if (!parts.includes(data.section) || !['save', 'submit', 'request_changes', 'confirm', 'start_resolution', 'resolve', 'accept_handover'].includes(data.action) || !Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0) throw fail('INVALID_REPORT_INPUT', 'Thao tác/phiên bản không hợp lệ.', 400);
  const reason = string(data.reason, 'Lý do'), evidence = string(data.evidence, 'Chứng từ');
  const hash = ledger.fingerprint({ ...data, shiftId: String(shiftId), actorId: String(actor._id) });
  return inventoryTransaction(models.connection, async session => {
    await ledger.lockControl(models, session); await shifts.lock(models, session);
    const shift = await context(models, shiftId, actor, session), M = modelsFor(models.connection);
    if (!allowedParts(shift, actor).includes(data.section)) throw fail('REPORT_FORBIDDEN', 'Không có quyền với phần báo cáo này.', 403);
    const prior = await M.ShiftReportEvent.findOne({ operationKey: data.operationKey }).session(session).lean();
    if (prior) { if (prior.fingerprint !== hash) throw fail('OPERATION_KEY_REUSED', 'Mã thao tác đã được dùng với nội dung khác.'); return redact(prior.snapshot, shift, actor); }
    const report = await M.ShiftReport.findById(shift._id).session(session).lean() || blank(shift);
    if (report.version !== data.expectedVersion) throw fail('REPORT_CHANGED', 'Báo cáo đã thay đổi; tải lại trước khi lưu.');
    const state = report.sections[data.section], now = new Date();
    if (['save', 'submit'].includes(data.action)) {
      if (!owner(shift, actor)) throw fail('REPORT_FORBIDDEN', 'Chỉ chủ ca được gửi/bổ sung báo cáo.', 403);
      if (!['draft', 'needs_changes'].includes(state.status)) throw fail('REPORT_LOCKED', 'Phần đã gửi được giữ nguyên; quản lý cần yêu cầu bổ sung trước.');
      if (state.status === 'needs_changes' && !reason) throw fail('REPORT_REASON_REQUIRED', 'Cần lý do bổ sung sau khi đã gửi.', 400);
      const content = normalize(data.section, data.content);
      if (content.handover) {
        if (content.handover.receiverId === String(actor._id) || content.handover.amount > content.countedCash || !await models.User.exists({ _id: content.handover.receiverId, role: { $in: ['admin', 'om', 'manager', 'accountant'] }, isActive: { $ne: false } }).session(session)) throw fail('INVALID_HANDOVER', 'Người nhận phải là quản lý/kế toán đang hoạt động, khác người giao; số bàn giao không vượt tiền đếm.', 400);
      }
      if (state.handoverAccepted && ledger.fingerprint(content.handover) !== ledger.fingerprint(state.content.handover)) throw fail('HANDOVER_LOCKED', 'Bàn giao đã được người nhận xác nhận; không sửa lại khoản đã nhận.');
      const basis = await basisFor(models, shift, data.section, content, session), comparison = compare(data.section, content, basis);
      report.sections[data.section] = { status: data.action === 'submit' ? 'submitted' : state.status, content, basis, comparison, resolution: comparison === 'difference' ? { status: 'open' } : null, capturedAt: now, ...(state.handoverAccepted ? { handoverAccepted: state.handoverAccepted } : {}), ...(data.action === 'submit' ? { submittedAt: now } : {}) };
    } else if (data.action === 'accept_handover') {
      if (data.section !== 'money' || !['submitted', 'confirmed'].includes(state.status) || String(state.content?.handover?.receiverId) !== String(actor._id)) throw fail('REPORT_FORBIDDEN', 'Chỉ người nhận được chỉ định xác nhận bàn giao đã gửi.', 403);
      if (state.handoverAccepted) throw fail('HANDOVER_ACCEPTED', 'Bàn giao đã xác nhận.');
      if (!reason || !evidence) throw fail('REPORT_REASON_REQUIRED', 'Cần xác nhận và chứng từ nhận tiền.', 400);
      state.handoverAccepted = { actorId: actor._id, actorName: actor.fullName || actor.username, at: now, amount: state.content.handover.amount, reason, evidence };
    } else {
      if (!reviewer(data.section, actor)) throw fail('REPORT_FORBIDDEN', 'Không có quyền duyệt phần báo cáo này.', 403);
      if (owner(shift, actor)) throw fail('SELF_REVIEW_FORBIDDEN', 'Không tự duyệt báo cáo của chính mình.', 403);
      if (!reason) throw fail('REPORT_REASON_REQUIRED', 'Cần lý do cho thao tác duyệt/xử lý.', 400);
      if (data.action === 'request_changes') {
        if (!['submitted', 'confirmed'].includes(state.status)) throw fail('REPORT_STATE_INVALID', 'Chỉ yêu cầu bổ sung phần đã gửi/xác nhận.');
        state.status = 'needs_changes'; state.returnedAt = now; state.returnReason = reason;
      } else {
        const current = await basisFor(models, shift, data.section, state.content, session);
        if (!state.basis || ledger.fingerprint(current) !== ledger.fingerprint(state.basis)) throw fail('REPORT_BASIS_CHANGED', 'Nguồn dữ liệu đã đổi sau bản gửi. Yêu cầu bổ sung để nhân viên xác nhận lại.');
        if (data.action === 'confirm') {
          if (state.status !== 'submitted' || state.comparison === 'pending' || data.section === 'money' && state.content.bankPending) throw fail('REPORT_NOT_VERIFIABLE', 'Cần phần đã gửi và đủ dữ liệu đối chiếu.');
          state.status = 'confirmed'; state.confirmedAt = now; state.confirmedBy = actor._id; state.confirmedByName = actor.fullName || actor.username;
        } else {
          if (!['submitted', 'confirmed'].includes(state.status) || state.comparison !== 'difference') throw fail('NO_REPORT_DIFFERENCE', 'Chỉ xử lý phần đã gửi có chênh lệch.');
          if (state.resolution?.status === 'resolved') throw fail('DIFFERENCE_ALREADY_RESOLVED', 'Chênh lệch đã có kết quả; không ghi đè.');
          if (data.action === 'start_resolution') state.resolution = { status: 'investigating', reason, actorId: actor._id, at: now };
          else {
            if (!['explained', 'inventory_loss', 'compensation_recorded', 'inventory_adjusted', 'other'].includes(data.outcome) || !evidence) throw fail('RESOLUTION_REQUIRED', 'Cần kết quả xử lý và chứng từ.', 400);
            state.resolution = { status: 'resolved', outcome: data.outcome, reason, evidence, actorId: actor._id, actorName: actor.fullName || actor.username, at: now };
          }
        }
      }
    }
    report.version++; report.updatedAt = now;
    if (data.expectedVersion === 0) await ledger.insert(M.ShiftReport, report, session);
    else {
      const updated = await M.ShiftReport.updateOne({ _id: shift._id, version: data.expectedVersion }, { $set: { sections: report.sections, version: report.version } }, { session });
      if (!updated.modifiedCount) throw fail('REPORT_CHANGED', 'Báo cáo đã thay đổi.');
    }
    await ledger.insert(M.ShiftReportEvent, { reportId: shift._id, version: report.version, section: data.section, action: data.action, actorId: actor._id, actorName: actor.fullName || actor.username, reason, evidence, operationKey: data.operationKey, fingerprint: hash, snapshot: report }, session);
    return redact(report, shift, actor);
  });
}
function documentBody(data) {
  const paperCode = string(data.paperCode, 'Mã hồ sơ giấy', true, 100).toUpperCase();
  const body = { paperCode, customerName: string(data.customerName, 'Tên khách', true, 150), phone: string(data.phone, 'Điện thoại', true, 30), value: integer(data.value, 'Giá trị hợp đồng'), collected: integer(data.collected, 'Khoản đã thu'), note: string(data.note, 'Ghi chú'), evidence: string(data.evidence, 'Chứng từ', true) };
  if (!/^\+?[\d ()-]+$/.test(body.phone) || body.phone.replace(/\D/g, '').length < 8 || body.phone.replace(/\D/g, '').length > 15) throw fail('INVALID_REPORT_INPUT', 'Điện thoại hồ sơ không hợp lệ.', 400);
  if (body.collected > body.value) throw fail('INVALID_REPORT_INPUT', 'Khoản đã thu không vượt giá trị hồ sơ.', 400);
  return body;
}
async function addDocument(models, shiftId, data, actor) {
  await ensure(models); key(data.operationKey);
  const body = documentBody(data), paperCode = body.paperCode;
  const hash = ledger.fingerprint({ ...body, shiftId: String(shiftId), actorId: String(actor._id) });
  return inventoryTransaction(models.connection, async session => {
    await shifts.lock(models, session); const shift = await context(models, shiftId, actor, session), M = modelsFor(models.connection);
    if (!owner(shift, actor)) throw fail('REPORT_FORBIDDEN', 'Chủ ca ghi nhận hồ sơ đã tiếp nhận.', 403);
    const prior = await M.PendingShiftContract.findOne({ operationKey: data.operationKey }).session(session).lean();
    if (prior) { if (prior.fingerprint !== hash) throw fail('OPERATION_KEY_REUSED', 'Mã hồ sơ đã dùng với nội dung khác.'); return prior; }
    const report = await M.ShiftReport.findById(shift._id).session(session).lean();
    if (report && !['draft', 'needs_changes'].includes(report.sections.documents.status)) throw fail('REPORT_LOCKED', 'Yêu cầu bổ sung phần Hồ sơ trước khi thêm hồ sơ.');
    if (await M.PendingShiftContract.exists({ paperCode }).session(session)) throw fail('DUPLICATE_PAPER_CODE', 'Mã hồ sơ giấy đã tồn tại; đối chiếu hồ sơ cũ.', 409);
    if (await M.PendingShiftContract.countDocuments({ shiftId: shift._id }).session(session) >= 1000) throw fail('REPORT_TOO_LARGE', 'Ca vượt giới hạn hồ sơ.');
    const _id = new mongoose.Types.ObjectId();
    return ledger.insert(M.PendingShiftContract, { _id, shiftId: shift._id, createdBy: actor._id, tempCode: `TAM-${String(_id).toUpperCase()}`, ...body, operationKey: data.operationKey, fingerprint: hash }, session);
  });
}
async function amendDocument(models, documentId, data, actor) {
  await ensure(models); key(data.operationKey);
  if (!mongoose.isObjectIdOrHexString(documentId) || !Number.isSafeInteger(data.expectedVersion) || data.expectedVersion < 0) throw fail('INVALID_REPORT_INPUT', 'Mã hồ sơ hoặc phiên bản không hợp lệ.', 400);
  const body = documentBody(data), reason = string(data.reason, 'Lý do bổ sung hồ sơ', true);
  const hash = ledger.fingerprint({ ...body, reason, expectedVersion: data.expectedVersion, documentId: String(documentId), actorId: String(actor._id) });
  return inventoryTransaction(models.connection, async session => {
    await shifts.lock(models, session); const M = modelsFor(models.connection);
    const doc = await M.PendingShiftContract.findById(documentId).session(session).lean();
    if (!doc) throw fail('DOCUMENT_NOT_FOUND', 'Không tìm thấy hồ sơ.', 404);
    const shift = await context(models, doc.shiftId, actor, session);
    if (!owner(shift, actor)) throw fail('REPORT_FORBIDDEN', 'Chủ ca bổ sung hồ sơ của mình.', 403);
    const prior = await M.ShiftContractAmendmentEvent.findOne({ operationKey: data.operationKey }).session(session).lean();
    if (prior) { if (prior.fingerprint !== hash) throw fail('OPERATION_KEY_REUSED', 'Mã bổ sung đã dùng với nội dung khác.'); return prior.after; }
    if (doc.version !== data.expectedVersion || doc.contractId) throw fail('DOCUMENT_CHANGED', 'Hồ sơ đã liên kết hoặc thay đổi; không ghi đè.');
    const report = await M.ShiftReport.findById(shift._id).session(session).lean();
    if (report && !['draft', 'needs_changes'].includes(report.sections.documents.status)) throw fail('REPORT_LOCKED', 'Yêu cầu bổ sung phần Hồ sơ trước khi sửa hồ sơ.');
    if (await M.PendingShiftContract.exists({ paperCode: body.paperCode, _id: { $ne: doc._id } }).session(session)) throw fail('DUPLICATE_PAPER_CODE', 'Mã hồ sơ giấy đã tồn tại.');
    const after = { ...doc, ...body, version: doc.version + 1 };
    await M.PendingShiftContract.updateOne({ _id: doc._id, version: doc.version }, { $set: { ...body, version: after.version } }, { session });
    await ledger.insert(M.ShiftContractAmendmentEvent, { documentId: doc._id, version: after.version, actorId: actor._id, actorName: actor.fullName || actor.username, reason, operationKey: data.operationKey, fingerprint: hash, before: doc, after }, session);
    return after;
  });
}
async function linkDocument(models, documentId, data, actor) {
  if (actor.role !== 'admin') throw fail('REPORT_FORBIDDEN', 'Chỉ Admin liên kết hợp đồng chính thức.', 403);
  await ensure(models); key(data.operationKey);
  if (!mongoose.isObjectIdOrHexString(documentId) || !mongoose.isObjectIdOrHexString(data.contractId) || !Number.isSafeInteger(data.expectedVersion)) throw fail('INVALID_REPORT_INPUT', 'Mã hồ sơ/hợp đồng hoặc phiên bản không hợp lệ.', 400);
  const reason = string(data.reason, 'Lý do', true), evidence = string(data.evidence, 'Chứng từ', true);
  const hash = ledger.fingerprint({ ...data, documentId: String(documentId), actorId: String(actor._id) });
  return inventoryTransaction(models.connection, async session => {
    await shifts.lock(models, session); const M = modelsFor(models.connection);
    const prior = await M.ShiftContractLinkEvent.findOne({ operationKey: data.operationKey }).session(session).lean();
    if (prior) { if (prior.fingerprint !== hash) throw fail('OPERATION_KEY_REUSED', 'Mã liên kết đã dùng với nội dung khác.'); return prior; }
    const doc = await M.PendingShiftContract.findById(documentId).session(session).lean();
    if (!doc) throw fail('DOCUMENT_NOT_FOUND', 'Không tìm thấy hồ sơ.', 404);
    if (doc.version !== data.expectedVersion || doc.contractId) throw fail('DOCUMENT_CHANGED', 'Hồ sơ đã liên kết hoặc thay đổi; không ghi đè.');
    const contract = await models.CustomerPackage.findById(data.contractId).session(session).lean();
    if (!contract || !contract.contractCode || contract.contractCode === 'HĐ-CŨ') throw fail('CONTRACT_NOT_FOUND', 'Cần hợp đồng chính thức có mã tại cùng cơ sở.', 400);
    const customer = await models.Customer.findById(contract.customer).session(session).lean();
    if (!customer || customer.isDeleted || String(customer.phone || '').replace(/\D/g, '') !== doc.phone.replace(/\D/g, '') || contract.price !== doc.value) throw fail('CONTRACT_MISMATCH', 'Khách hoặc giá trị không khớp hồ sơ; kiểm tra hợp đồng trước khi liên kết.', 400);
    if (await M.PendingShiftContract.exists({ contractId: contract._id }).session(session)) throw fail('CONTRACT_ALREADY_LINKED', 'Hợp đồng đã liên kết hồ sơ khác.');
    await M.PendingShiftContract.updateOne({ _id: doc._id, version: doc.version }, { $set: { contractId: contract._id, contractCode: contract.contractCode, linkedAt: new Date(), linkedBy: actor._id, version: doc.version + 1 } }, { session });
    return ledger.insert(M.ShiftContractLinkEvent, { documentId: doc._id, version: doc.version + 1, contractId: contract._id, contractCode: contract.contractCode, actorId: actor._id, actorName: actor.fullName || actor.username, reason, evidence, operationKey: data.operationKey, fingerprint: hash }, session);
  });
}
const validListRoles = ['reception', 'sale', 'pt'];
const validListStates = ['all', 'unsubmitted', 'submitted', 'needs_changes', 'difference', 'confirmed', 'handover_pending'];
const allowedRoleValues = value => Array.isArray(value?.$in) ? value.$in : value ? [value] : [];
const shiftSectionSummary = (shift, report, actor) => {
  const allowed = allowedParts(shift, actor);
  const sections = Object.fromEntries(allowed.map(part => {
    const state = report?.sections?.[part] || defaultSection();
    return [part, {
      status: state.status || 'draft',
      comparison: state.comparison || 'pending',
      resolution: state.resolution?.status || null,
    }];
  }));
  const money = report?.sections?.money;
  const handover = money?.content?.handover;
  const handoverPending = Boolean(allowed.includes('money') && ['submitted', 'confirmed'].includes(money?.status) && handover && !money?.handoverAccepted);
  const pendingHandoverForMe = Boolean(handoverPending && String(handover.receiverId) === String(actor._id));
  const entries = Object.values(sections);
  const flags = {
    unsubmitted: entries.some(item => item.status === 'draft'),
    submitted: entries.some(item => item.status === 'submitted'),
    needsChanges: entries.some(item => item.status === 'needs_changes'),
    unresolvedDifference: entries.some(item => item.comparison === 'difference' && item.resolution !== 'resolved'),
    confirmed: entries.length > 0 && entries.every(item => item.status === 'confirmed'),
    pendingHandoverForMe,
  };
  return { sections, handoverPending, pendingHandoverForMe, flags };
};

async function listShifts(models, query = {}, actor) {
  const filter = { status: 'closed', staffRole: { $in: ['reception', 'recep', 'sale', 'pt'] } };
  if (query.view !== 'all') filter.staffId = actor._id;
  else if (query.view === 'all' && actor.role === 'sm') filter.staffRole = 'sale';
  else if (query.view === 'all' && actor.role === 'pm') filter.staffRole = 'pt';
  else if (query.view === 'all' && ['om', 'accountant'].includes(actor.role)) filter.staffRole = { $in: ['reception', 'recep'] };
  else if (!['admin', 'manager'].includes(actor.role)) filter.staffId = actor._id;

  if (query.date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(query.date)) throw fail('INVALID_DATE', 'Ngày nghiệp vụ không hợp lệ.', 400);
    filter.businessDate = query.date;
  }
  if (query.staffRole && query.staffRole !== 'all') {
    if (!validListRoles.includes(query.staffRole)) throw fail('INVALID_ROLE_FILTER', 'Vai trò lọc không hợp lệ.', 400);
    const requested = query.staffRole === 'reception' ? ['reception', 'recep'] : [query.staffRole];
    const intersected = allowedRoleValues(filter.staffRole).filter(role => requested.includes(role));
    filter.staffRole = { $in: intersected };
  }
  const stateFilter = query.state || 'all';
  if (!validListStates.includes(stateFilter)) throw fail('INVALID_STATE_FILTER', 'Trạng thái lọc không hợp lệ.', 400);
  const page = Math.max(1, Math.min(parseInt(query.page, 10) || 1, 100000));

  const M = shifts.modelsFor(models.connection), R = modelsFor(models.connection);
  const emptySummary = { totalShifts: 0, unsubmitted: 0, submitted: 0, needsChanges: 0, unresolvedDifference: 0, confirmed: 0, pendingHandoverForMe: 0 };
  if (Array.isArray(filter.staffRole?.$in) && !filter.staffRole.$in.length) {
    return { shifts: [], total: 0, page, summary: emptySummary };
  }

  const recentRows = await M.OperationalShift.find(filter)
    .select('_id staffId staffName staffRole counterId counterName businessDate openedAt closedAt status')
    .sort({ openedAt: -1, _id: -1 })
    .limit(2000)
    .lean();
  const recentHeads = recentRows.length
    ? await R.ShiftReport.find({ _id: { $in: recentRows.map(row => row._id) } })
      .select('version sections.money.status sections.money.comparison sections.money.resolution.status sections.money.content.handover.receiverId sections.money.handoverAccepted sections.goods.status sections.goods.comparison sections.goods.resolution.status sections.documents.status sections.documents.comparison sections.documents.resolution.status sections.sales_performance.status sections.sales_performance.comparison sections.sales_performance.resolution.status sections.sale_contracts.status sections.sale_contracts.comparison sections.sale_contracts.resolution.status sections.pt_sessions.status sections.pt_sessions.comparison sections.pt_sessions.resolution.status sections.pt_revenue.status sections.pt_revenue.comparison sections.pt_revenue.resolution.status')
      .lean()
    : [];
  const headMap = new Map(recentHeads.map(head => [String(head._id), head]));
  const summary = { ...emptySummary, totalShifts: recentRows.length };
  const enrichedRecent = recentRows.map(shift => {
    const report = headMap.get(String(shift._id)) || null;
    const info = shiftSectionSummary(shift, report, actor);
    if (info.flags.unsubmitted) summary.unsubmitted++;
    if (info.flags.submitted) summary.submitted++;
    if (info.flags.needsChanges) summary.needsChanges++;
    if (info.flags.unresolvedDifference) summary.unresolvedDifference++;
    if (info.flags.confirmed) summary.confirmed++;
    if (info.flags.pendingHandoverForMe) summary.pendingHandoverForMe++;
    return { shift, report, info };
  });

  if (stateFilter !== 'all') {
    const stateMatches = enrichedRecent.filter(({ info }) => {
      if (stateFilter === 'unsubmitted') return info.flags.unsubmitted;
      if (stateFilter === 'submitted') return info.flags.submitted;
      if (stateFilter === 'needs_changes') return info.flags.needsChanges;
      if (stateFilter === 'difference') return info.flags.unresolvedDifference;
      if (stateFilter === 'confirmed') return info.flags.confirmed;
      if (stateFilter === 'handover_pending') return info.flags.pendingHandoverForMe;
      return true;
    });
    const paged = stateMatches.slice((page - 1) * 30, page * 30).map(({ shift, report, info }) => ({
      ...shift,
      reportVersion: report?.version || 0,
      sections: info.sections,
      handoverPending: info.handoverPending,
      pendingHandoverForMe: info.pendingHandoverForMe,
    }));
    return { shifts: paged, total: stateMatches.length, page, summary };
  }

  const total = recentRows.length < 2000 ? recentRows.length : await M.OperationalShift.countDocuments(filter);
  const start = (page - 1) * 30;
  let pageItems;
  if (start + 30 <= enrichedRecent.length) {
    pageItems = enrichedRecent.slice(start, start + 30).map(({ shift, report, info }) => ({
      ...shift,
      reportVersion: report?.version || 0,
      sections: info.sections,
      handoverPending: info.handoverPending,
      pendingHandoverForMe: info.pendingHandoverForMe,
    }));
  } else {
    const rows = await M.OperationalShift.find(filter).sort({ openedAt: -1, _id: -1 }).skip(start).limit(30).lean();
    const heads = rows.length ? await R.ShiftReport.find({ _id: { $in: rows.map(row => row._id) } }).lean() : [];
    const pageHeadMap = new Map(heads.map(head => [String(head._id), head]));
    pageItems = rows.map(shift => {
      const report = pageHeadMap.get(String(shift._id)) || null;
      const info = shiftSectionSummary(shift, report, actor);
      return {
        ...shift,
        reportVersion: report?.version || 0,
        sections: info.sections,
        handoverPending: info.handoverPending,
        pendingHandoverForMe: info.pendingHandoverForMe,
      };
    });
  }
  return { shifts: pageItems, total, page, summary };
}

module.exports = { modelsFor, ensure, context, parts, allowedParts, reviewer, blank, normalize, basisFor, compare, read, act, addDocument, amendDocument, linkDocument, listShifts };
