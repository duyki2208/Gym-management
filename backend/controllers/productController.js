const Product = require('../models/Product');
const mongoose = require('mongoose');
const inventory = require('../services/inventoryLedgerService');
const { runWithOptionalTransaction } = require('../utils/dbTransaction');
const fields = body => Object.fromEntries(['name','category','importPrice','sellPrice','imageUrl','description'].filter(key => body[key] !== undefined).map(key => [key, body[key]]));
const { literalSearch, pagination, QUERY_TIMEOUT_MS, queryError } = require('../utils/queryLimits');

// Lấy danh sách sản phẩm (có hỗ trợ tìm kiếm theo tên)
exports.getProducts = async (req, res) => {
  try {
    const search = literalSearch(req.query.search);
    const { page, limit, skip } = pagination(req.query, 100);
    let query = req.query.includeInactive === 'true' ? {} : { isActive: { $ne: false } };
    if (search) {
      query.name = { $regex: search, $options: 'i' };
    }
    const total = await Product.countDocuments(query).maxTimeMS(QUERY_TIMEOUT_MS);
    const products = await Product.find(query).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).maxTimeMS(QUERY_TIMEOUT_MS);
    res.set('X-Total-Pages', String(Math.max(1, Math.ceil(total / limit))));
    res.set('X-Total-Count', String(total));
    res.set('X-Page', String(page));
    res.status(200).json(products);
  } catch (error) {
    queryError(res, error, 'Lỗi khi lấy danh sách sản phẩm');
  }
};

exports.getProductById = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Không tìm thấy sản phẩm' });
    res.status(200).json(product);
  } catch (error) {
    res.status(500).json({ message: 'Lỗi hệ thống', error: error.message });
  }
};

const productMutation = async (req, work) => {
  const models = req.models || { Product, connection: mongoose.connection };
  return runWithOptionalTransaction(models.connection, async session => {
    const control = await inventory.lockControl(models, session);
    return work(models, control, session);
  });
};
const mutationError = (res, error) => res.status(error.statusCode || 400).json({ code: error.code, message: error.statusCode ? error.message : 'Không thể cập nhật sản phẩm.' });
exports.createProduct = async (req, res) => {
  try {
    const product = await productMutation(req, async (models, control, session) => {
      const quantity = req.body.stockQuantity === undefined ? 0 : Number(req.body.stockQuantity);
      if (!Number.isSafeInteger(quantity) || quantity < 0) throw inventory.fail('INVALID_QUANTITY', 'Tồn ban đầu phải là số nguyên không âm.', 400);
      if (control && quantity) throw inventory.fail('USE_INVENTORY_IMPORT', 'Kho đã khai mở: tạo sản phẩm tồn 0 rồi dùng phiếu nhập.');
      return inventory.insert(models.Product, { ...fields(req.body), stockQuantity: quantity }, session);
    });
    res.status(201).json(product);
  } catch (error) { mutationError(res, error); }
};
exports.updateProduct = async (req, res) => {
  try {
    const product = await productMutation(req, async (models, control, session) => {
      const row = await models.Product.findById(req.params.id).session(session);
      if (!row) throw inventory.fail('PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.', 404);
      if (req.body.stockQuantity !== undefined) {
        const quantity = Number(req.body.stockQuantity);
        if (!Number.isSafeInteger(quantity) || quantity < 0) throw inventory.fail('INVALID_QUANTITY', 'Số tồn không hợp lệ.', 400);
        if (control && quantity !== row.stockQuantity) throw inventory.fail('USE_INVENTORY_ADJUSTMENT', 'Kho đã khai mở: dùng điều chỉnh kho kèm lý do.');
        if (!control) row.stockQuantity = quantity;
      }
      Object.assign(row, fields(req.body)); await row.save({ session }); return row;
    });
    res.json(product);
  } catch (error) { mutationError(res, error); }
};
exports.deleteProduct = async (req, res) => {
  try {
    await productMutation(req, async (models, control, session) => {
      const product = await models.Product.findById(req.params.id).session(session);
      if (!product) throw inventory.fail('PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.', 404);
      if (product.isActive === false) return;
      product.isActive = false; product.discontinuedAt = new Date(); product.discontinuedBy = req.user._id;
      await product.save({ session });
    });
    res.json({ message: 'Đã ngừng kinh doanh sản phẩm; lịch sử và hàng đang giữ được giữ nguyên.' });
  } catch (error) { mutationError(res, error); }
};
