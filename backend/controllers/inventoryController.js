const ImportOrder = require('../models/ImportOrder');
const Product = require('../models/Product');

const mongoose = require('mongoose');
const inventory = require('../services/inventoryLedgerService');
exports.createImport = async (req, res) => {
  try {
    const models = req.models || { Product, ImportOrder, connection: mongoose.connection };
    const { supplier, details, note } = req.body;
    if (!Array.isArray(details) || !details.length || details.length > 100 || details.some(item => !mongoose.isObjectIdOrHexString(item.product) || !Number.isSafeInteger(item.quantity) || item.quantity <= 0 || !Number.isSafeInteger(item.importPrice) || item.importPrice < 0)) return res.status(400).json({ message: 'Phiếu nhập, số lượng hoặc giá nhập không hợp lệ.' });
    const operationKey = req.headers['idempotency-key'];
    if (operationKey && (typeof operationKey !== 'string' || operationKey.length > 200)) return res.status(400).json({ message: 'Mã thao tác không hợp lệ.' });
    const requestFingerprint = inventory.fingerprint({ supplier, details, note, actorId: String(req.user._id) });
    const result = await inventory.inventoryTransaction(models.connection, async session => {
      const control = await inventory.lockControl(models, session);
      if (operationKey) {
        const previous = await models.ImportOrder.findOne({ operationKey }).session(session);
        if (previous) {
          if (previous.requestFingerprint !== requestFingerprint) throw inventory.fail('OPERATION_KEY_REUSED', 'Mã phiếu nhập đã dùng với nội dung khác.');
          return previous;
        }
      }
      const importOrder = new models.ImportOrder({ supplier, details: [], note, staff: req.user._id, operationKey, requestFingerprint });
      let totalAmount = 0;
      for (const item of details) {
        const product = await models.Product.findOne({ _id: item.product, isActive: { $ne: false } }).session(session);
        if (!product) throw inventory.fail('PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại hoặc đã ngừng kinh doanh.', 404);
        if (control?.mode !== 'authoritative') product.stockQuantity += item.quantity;
        if (!Number.isSafeInteger(product.stockQuantity)) throw inventory.fail('INVALID_QUANTITY', 'Số lượng vượt phạm vi.', 400);
        if (item.importPrice > 0) product.importPrice = item.importPrice;
        await product.save({ session });
        totalAmount += item.quantity * item.importPrice;
        importOrder.details.push({ product: product._id, quantity: item.quantity, importPrice: item.importPrice });
      }
      if (!Number.isSafeInteger(totalAmount)) throw inventory.fail('INVALID_AMOUNT', 'Số tiền vượt phạm vi.', 400);
      importOrder.totalAmount = totalAmount; await importOrder.save({ session });
      if (control) await inventory.recordSource(models, { operationKey: `import:${importOrder._id}`, sourceId: String(importOrder._id), actorId: String(req.user._id), kind: 'import', occurredAt: importOrder.createdAt.toISOString(), lines: importOrder.details.map(item => ({ productId: String(item.product), physicalDelta: item.quantity, reservedDelta: 0 })) }, control, session);
      return importOrder;
    });
    res.status(201).json({ message: 'Nhập kho thành công', importOrder: result });
  } catch (error) { res.status(error.statusCode || 500).json({ code: error.code, message: error.statusCode ? error.message : 'Không thể nhập kho.' }); }
};

exports.getImports = async (req, res) => {
  try {
    const imports = await ImportOrder.find()
      .populate('details.product', 'name')
      .sort({ createdAt: -1 });
    res.status(200).json(imports);
  } catch (error) {
    res.status(500).json({ message: 'Lỗi lấy danh sách nhập kho', error: error.message });
  }
};
