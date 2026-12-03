const express = require('express');
const router = express.Router();
const posController = require('../controllers/posController');
const { protect } = require('../middleware/authMiddleware');
const { PERMISSIONS, requirePermission } = require('../middleware/permissions');

const { verifySepayWebhook } = require('../middleware/webhookVerifier');

const reconciliation = require('../controllers/posReconciliationController');
router.get('/reconciliations/preview', protect, reconciliation.preview);
router.get('/reconciliations', protect, reconciliation.list);
router.post('/reconciliations', protect, reconciliation.create);

const dayOperations = require('../controllers/posDayOperationsController');
router.get('/day-reconciliation/history', protect, dayOperations.getDayReconciliationHistory);
router.get('/day-reconciliation', protect, dayOperations.getDayReconciliation);
router.post('/day-reconciliation', protect, dayOperations.saveDayReconciliation);
router.get('/orders/:id/receipt', protect, dayOperations.receipt);
router.post('/orders/:id/cancel-request', protect, dayOperations.requestCancellation);

router.post('/checkout', protect, posController.createCheckout);
router.get('/sales', protect, posController.getSales);
router.get('/sellers', protect, requirePermission(PERMISSIONS.POS_READ_ALL), async (req, res) => {
  try {
    const User = req.models?.User || require('../models/User');
    const sellers = await User.find({ role: { $in: ['om', 'reception', 'recep'] } }).select('_id fullName username role').sort({ fullName: 1 }).limit(500).lean();
    res.json({ success: true, sellers });
  } catch { res.status(500).json({ message: 'Không thể tải người bán.' }); }
});
router.get('/order-status/:id', protect, posController.getOrderStatus);
router.patch(
  '/orders/:id/confirm',
  protect,
  requirePermission(PERMISSIONS.PAYMENT_CONFIRM),
  posController.confirmPayment
);
router.patch(
  '/orders/:id/cancel',
  protect,
  requirePermission(PERMISSIONS.PAYMENT_CANCEL),
  posController.cancelOrder
);

// Webhook nhận biến động số dư SePay (không qua protect/JWT mà xác thực qua verifySepayWebhook)
router.post('/webhook', verifySepayWebhook, posController.handleWebhook);

module.exports = router;
