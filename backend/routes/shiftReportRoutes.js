const router = require('express').Router();
const { protect } = require('../middleware/authMiddleware');
const reports = require('../services/shiftReportService');
const { fail } = require('../services/inventoryTransaction');
router.use(protect);
const wrap = handler => async (req, res) => {
  try { await handler(req, res); }
  catch (error) { res.status(error.statusCode || (error.code === 11000 ? 409 : 500)).json({ success: false, code: error.code === 11000 ? 'REPORT_UNIQUE_CONFLICT' : error.code, message: error.statusCode ? error.message : error.code === 11000 ? 'Mã hồ sơ hoặc liên kết đã tồn tại; tải lại để kiểm tra.' : 'Không thể xử lý báo cáo cuối ca.' }); }
};
router.get('/shifts', wrap(async (req, res) => {
  const result = await reports.listShifts(req.models, req.query, req.user);
  res.json({ success: true, ...result });
}));
router.get('/options', wrap(async (req, res) => {
  if (!['admin', 'om', 'manager', 'accountant', 'reception', 'recep'].includes(req.user.role)) return res.json({ success: true, products: [], locations: [], receivers: [] });
  const I = require('../services/inventoryModels')(req.models.connection);
  const [products, locations, receivers] = await Promise.all([
    req.models.Product.find({}).select('name unit isActive').sort({ isActive: -1, name: 1 }).limit(1000).lean(),
    I.InventoryLocation.find({ isActive: true }).select('name code').sort({ code: 1 }).limit(100).lean(),
    req.models.User.find({ role: { $in: ['admin', 'om', 'manager', 'accountant'] }, isActive: { $ne: false } }).select('fullName role').sort({ fullName: 1 }).limit(200).lean(),
  ]);
  res.json({ success: true, products, locations, receivers });
}));
router.post('/documents/:id/link', wrap(async (req, res) => res.json({ success: true, result: await reports.linkDocument(req.models, req.params.id, req.body, req.user) })));
router.post('/documents/:id/amend', wrap(async (req, res) => res.json({ success: true, document: await reports.amendDocument(req.models, req.params.id, req.body, req.user) })));
router.get('/:id', wrap(async (req, res) => res.json({ success: true, ...await reports.read(req.models, req.params.id, req.user) })));
router.get('/:id/contracts', wrap(async (req, res) => {
  if (req.user.role !== 'admin') throw fail('REPORT_FORBIDDEN', 'Chỉ Admin đối chiếu hợp đồng chính thức.', 403);
  const shift = await reports.context(req.models, req.params.id, req.user);
  const M = reports.modelsFor(req.models.connection);
  const docs = await M.PendingShiftContract.find({ shiftId: shift._id }).lean();
  const rawPhones = [...new Set(docs.map(doc => doc.phone).filter(Boolean))];
  const digitPhones = [...new Set(rawPhones.map(phone => phone.replace(/\D/g, '')).filter(Boolean))];
  const phoneRegexes = digitPhones.map(digits => new RegExp(`^\\+?${digits.split('').join('[\\s()\\-]*')}$`));
  // Exact and punctuation-normalized phone matches only; no unbounded customer directory search.
  const people = (rawPhones.length || phoneRegexes.length)
    ? await req.models.Customer.find({
        $or: [
          ...(rawPhones.length ? [{ phone: { $in: rawPhones } }] : []),
          ...(phoneRegexes.length ? [{ phone: { $in: phoneRegexes } }] : []),
        ],
        isDeleted: { $ne: true },
      }).select('_id name phone').limit(1000).lean()
    : [];
  const contracts = people.length
    ? await req.models.CustomerPackage.find({ customer: { $in: people.map(row => row._id) } }).select('customer contractCode price packageName').limit(1000).lean()
    : [];
  const linkedDocs = contracts.length
    ? await M.PendingShiftContract.find({ contractId: { $in: contracts.map(contract => contract._id) } }).select('contractId tempCode').lean()
    : [];
  const linkedMap = new Map(linkedDocs.map(item => [String(item.contractId), item.tempCode]));
  res.json({
    success: true,
    contracts: contracts.map(contract => ({
      ...contract,
      customer: people.find(person => String(person._id) === String(contract.customer)),
      alreadyLinkedTempCode: linkedMap.get(String(contract._id)) || null,
    })),
  });
}));
router.post('/:id/actions', wrap(async (req, res) => res.json({ success: true, report: await reports.act(req.models, req.params.id, req.body, req.user) })));
router.post('/:id/documents', wrap(async (req, res) => res.status(201).json({ success: true, document: await reports.addDocument(req.models, req.params.id, req.body, req.user) })));
module.exports = router;
