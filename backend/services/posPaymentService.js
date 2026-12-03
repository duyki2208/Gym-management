const { isReplicaSetConnected } = require("../utils/dbTransaction");

const MAX_TRANSACTION_ATTEMPTS = 3;
const inventory = require("./inventoryLedgerService");
const inventoryPos = require("./inventoryPosBridge");
const observationService = require("./inventoryPaymentObservation");
const shiftBridge = require("./operationalShiftBridge");

class PaymentCompletionError extends Error {
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = "PaymentCompletionError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

const isDuplicateKeyError = (error) => error?.code === 11000;

const withSession = (query, session) => {
  if (session && query && typeof query.session === "function") {
    return query.session(session);
  }
  return query;
};

const sameId = (left, right) => String(left || "") === String(right || "");

const findOrder = async (SaleOrder, orderId, session) => {
  let query = SaleOrder.findById(orderId).populate("customer");
  query = withSession(query, session);
  return query;
};

const findTransaction = async (Transaction, filter, session) =>
  withSession(Transaction.findOne(filter), session);

const findInvoice = async (Invoice, filter, session) =>
  withSession(Invoice.findOne(filter), session);

const createDocument = async (Model, data, session) => {
  const documents = await Model.create([data], session ? { session } : {});
  return documents[0];
};

const ensureTransaction = async ({
  Transaction,
  order,
  paymentMethod,
  paymentProvider,
  providerTransactionId,
  staffId,
  session,
}) => {
  let existing = await findTransaction(Transaction, { saleOrder: order._id }, session);

  if (existing) {
    if (
      providerTransactionId &&
      existing.providerTransactionId &&
      existing.providerTransactionId !== providerTransactionId
    ) {
      throw new PaymentCompletionError(
        "ORDER_ALREADY_PAID_BY_ANOTHER_EVENT",
        "Đơn hàng đã gắn với một giao dịch thanh toán khác",
        409
      );
    }

    if (providerTransactionId && !existing.providerTransactionId) {
      existing.paymentProvider = paymentProvider;
      existing.providerTransactionId = providerTransactionId;
      await existing.save(session ? { session } : {});
    }

    return { document: existing, created: false };
  }

  if (providerTransactionId) {
    const eventTransaction = await findTransaction(
      Transaction,
      { paymentProvider, providerTransactionId },
      session
    );

    if (eventTransaction && !sameId(eventTransaction.saleOrder, order._id)) {
      throw new PaymentCompletionError(
        "PAYMENT_EVENT_REUSED",
        "Giao dịch từ nhà cung cấp đã được dùng cho đơn hàng khác",
        409
      );
    }
  }

  try {
    const transaction = await createDocument(
      Transaction,
      {
        type: "pos_sale",
        amount: order.totalAmount,
        paymentMethod,
        paymentProvider,
        ...(providerTransactionId ? { providerTransactionId } : {}),
        customer: order.customer?._id || null,
        customerName: order.customer?.name || "Khách Lẻ",
        saleOrder: order._id,
        status: "success",
        staff: staffId || undefined,
      },
      session
    );
    return { document: transaction, created: true };
  } catch (error) {
    // A duplicate inside a transaction aborts that transaction. Let the outer
    // retry start a fresh snapshot; standalone mode can safely re-read here.
    if (!isDuplicateKeyError(error) || session) throw error;

    existing = await findTransaction(Transaction, { saleOrder: order._id }, null);
    if (!existing && providerTransactionId) {
      existing = await findTransaction(
        Transaction,
        { paymentProvider, providerTransactionId },
        null
      );
    }

    if (!existing || !sameId(existing.saleOrder, order._id)) {
      throw new PaymentCompletionError(
        "PAYMENT_EVENT_REUSED",
        "Giao dịch từ nhà cung cấp đã được dùng cho đơn hàng khác",
        409
      );
    }

    return { document: existing, created: false };
  }
};

const buildInvoiceItems = async (Product, order, session) => {
  const invoiceItems = [];

  for (const item of order.details) {
    const product = await withSession(Product.findById(item.product), session);
    invoiceItems.push({
      name: product?.name || "Sản phẩm",
      quantity: item.quantity,
      price: item.sellPrice,
      total: item.quantity * item.sellPrice,
    });
  }

  return invoiceItems;
};

const ensureInvoice = async ({
  Invoice,
  Product,
  order,
  paymentMethod,
  staffId,
  session,
}) => {
  const invoiceFilter = { type: "pos", referenceId: order._id };
  let existing = await findInvoice(Invoice, invoiceFilter, session);
  if (existing) return { document: existing, created: false };

  const items = await buildInvoiceItems(Product, order, session);

  try {
    const invoice = await createDocument(
      Invoice,
      {
        customer: order.customer?._id || null,
        customerName: order.customer?.name || "Khách Lẻ",
        customerPhone: order.customer?.phone || "",
        type: "pos",
        referenceId: order._id,
        items,
        subtotal: order.totalAmount,
        total: order.totalAmount,
        paymentMethod,
        paymentStatus: "paid",
        staff: staffId || undefined,
      },
      session
    );
    return { document: invoice, created: true };
  } catch (error) {
    if (!isDuplicateKeyError(error) || session) throw error;
    existing = await findInvoice(Invoice, invoiceFilter, null);
    if (!existing) throw error;
    return { document: existing, created: false };
  }
};

const persistPayment = async ({
  models,
  orderId,
  amount,
  paymentMethod,
  paymentProvider,
  providerTransactionId,
  staffId,
  session,
  observationId,
}) => {
  const { SaleOrder, Transaction, Invoice, Product } = models;
  const control = await inventory.lockControl(models, session);
  if (control && !session) throw inventory.fail("MONGO_TRANSACTIONS_REQUIRED", "Kho đã khai mở, thanh toán cần transaction.", 503);
  const order = await findOrder(SaleOrder, orderId, session);
  if (observationId) {
    const observation = await inventory.inventoryModels(models.connection).InventoryPaymentObservation.findById(observationId).session(session);
    if (observation?.status === 'settled') throw new PaymentCompletionError('PAYMENT_RECEIPT_CLOSED', 'Khoản thu đã được đối soát và đóng.', 409);
  }

  if (!order) {
    throw new PaymentCompletionError("ORDER_NOT_FOUND", "Không tìm thấy đơn hàng", 404);
  }

  if (order.operationalTrackingVersion && !session) throw inventory.fail("SHIFT_TRANSACTION_REQUIRED", "Giao dịch có ca cần được xử lý an toàn.", 503);

  if (order.status === "Đã huỷ" && !(control?.mode === "authoritative" && paymentProvider !== "manual")) {
    throw new PaymentCompletionError(
      "ORDER_CANCELLED",
      "Đơn hàng đã bị hủy trước khi nhận thanh toán",
      409
    );
  }

  if (Number.isFinite(amount) && amount < order.totalAmount) {
    throw new PaymentCompletionError(
      "PAYMENT_AMOUNT_MISMATCH",
      `Số tiền chuyển khoản (${amount}đ) không đủ cho đơn hàng (${order.totalAmount}đ)`,
      422
    );
  }

  const wasPaid = order.status === "Đã thanh toán";
  await inventoryPos.payment(models, order, control, session, staffId);
  const transactionResult = await ensureTransaction({
    Transaction,
    order,
    paymentMethod,
    paymentProvider,
    providerTransactionId,
    staffId,
    session,
  });
  const invoiceResult = await ensureInvoice({
    Invoice,
    Product,
    order,
    paymentMethod,
    staffId,
    session,
  });

  // Status is deliberately written last in standalone mode. A crash before
  // this point leaves a retryable pending order instead of a false paid state.
  order.status = "Đã thanh toán";
  order.paymentState = "received"; order.fulfillmentState = "sold";
  if ((control || order.operationalTrackingVersion) && paymentProvider === 'manual' && !transactionResult.document.providerTransactionId) {
    order.paymentState = 'review'; order.exceptionState = 'open';
    await inventory.exception(models, { key: `manual-bank:${order._id}`, type: 'payment_manual_unmatched', sourceId: order._id, details: { transactionId: String(transactionResult.document._id), amount: transactionResult.document.amount } }, session);
  }
  order.paidAt = order.paidAt || new Date();
  order.paymentProvider = transactionResult.document.paymentProvider || paymentProvider;
  if (transactionResult.document.providerTransactionId || providerTransactionId) order.providerTransactionId = transactionResult.document.providerTransactionId || providerTransactionId;
  await order.save(session ? { session } : {});
  if (paymentProvider === "manual") await shiftBridge.manualConfirmation(models, order, staffId, session);

  return {
    order,
    transaction: transactionResult.document,
    invoice: invoiceResult.document,
    duplicate: wasPaid && !transactionResult.created && !invoiceResult.created,
    repaired: wasPaid && (transactionResult.created || invoiceResult.created),
  };
};

const completePosPaymentInternal = async ({
  models,
  observationId,
  orderId,
  amount,
  paymentMethod = "Chuyển khoản QR",
  paymentProvider = "manual",
  providerTransactionId,
  staffId,
}) => {
  if (!models?.SaleOrder || !models?.Transaction || !models?.Invoice || !models?.Product) {
    throw new Error("Thiếu model cần thiết để hoàn tất thanh toán POS");
  }

  // Manual confirmation may omit amount; provider events must never bypass it.
  if ((paymentProvider !== "manual" || amount !== undefined) &&
      (!Number.isSafeInteger(amount) || amount <= 0)) {
    throw new PaymentCompletionError("INVALID_PAYMENT_AMOUNT", "Số tiền thanh toán không hợp lệ", 422);
  }
  if (paymentProvider !== "manual" &&
      (typeof providerTransactionId !== "string" || !providerTransactionId.trim())) {
    throw new PaymentCompletionError("INVALID_PAYMENT_EVENT", "Thiếu mã giao dịch nhà cung cấp", 422);
  }

  const normalizedProviderTransactionId = providerTransactionId
    ? String(providerTransactionId).trim()
    : undefined;
  const connection = models.connection;

  const operation = (session) =>
    persistPayment({
      models,
      orderId,
      amount,
      paymentMethod,
      paymentProvider,
      providerTransactionId: normalizedProviderTransactionId,
      staffId,
      session,
      observationId,
    });

  if (!connection || !isReplicaSetConnected(connection)) {
    return { ...(await operation(null)), usedTransaction: false };
  }

  let lastError;
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    const session = await connection.startSession();
    try {
      let result;
      await session.withTransaction(
        async () => {
          result = await operation(session);
        },
        {
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority" },
        }
      );
      return { ...result, usedTransaction: true };
    } catch (error) {
      lastError = error;
      if (!isDuplicateKeyError(error) || attempt === MAX_TRANSACTION_ATTEMPTS) {
        throw error;
      }
    } finally {
      await session.endSession();
    }
  }

  throw lastError;
};

const closedReceiptResult = async (models, observation) => ({
  order: await models.SaleOrder.findById(observation.orderId),
  invoice: await models.Invoice.findOne({ type: 'pos', referenceId: observation.orderId }),
  transaction: null, duplicate: true, repaired: false, receiptClosed: true,
});
const completePosPayment = async args => {
  const provider = args.paymentProvider || 'manual';
  const validEvent = provider !== 'manual' && Number.isSafeInteger(args.amount) && args.amount > 0 && typeof args.providerTransactionId === 'string' && args.providerTransactionId.trim();
  const observation = validEvent ? await observationService.observe(args.models, { ...args, paymentProvider: provider, providerTransactionId: args.providerTransactionId.trim() }) : null;
  if (observation?.conflict) throw new PaymentCompletionError('PAYMENT_EVENT_CONFLICT', 'Cùng mã giao dịch nhưng nội dung khác; đã ghi ngoại lệ để xác minh.', 409);
  if (observation?.status === 'settled') return closedReceiptResult(args.models, observation);
  try {
    const result = await completePosPaymentInternal({ ...args, observationId: observation?._id });
    if (observation) await observationService.markCompleted(args.models, observation, result);
    return result;
  } catch (error) {
    if (error.code === 'PAYMENT_RECEIPT_CLOSED' && observation) return closedReceiptResult(args.models, observation);
    await observationService.markReview(args.models, observation, error);
    throw error;
  }
};
module.exports = { completePosPayment, PaymentCompletionError };
