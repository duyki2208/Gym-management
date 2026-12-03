const { presentNotificationState } = require('../services/notificationStateService');
const express = require("express");
const Customer = require("../models/Customer");
const TeamTask = require("../models/TeamTask");
const Product = require("../models/Product");
const Setting = require("../models/Setting");
const KPITarget = require("../models/KPITarget");
const CommissionPeriod = require("../models/CommissionPeriod");
const WorkoutSession = require("../models/WorkoutSession");
const Transaction = require("../models/Transaction");
const CustomerPackage = require("../models/CustomerPackage");
const { protect } = require("../middleware/authMiddleware");
const {
  PERMISSIONS,
  requirePermission,
  resolvePermissions,
} = require("../middleware/permissions");
const {
  DOCUMENT_UPLOAD_TYPES,
  createMemoryUpload,
  validateUploadedFile,
} = require("../middleware/secureUpload");
const { sendCustomEmailWithAttachment } = require("../utils/emailService");
const { sendZaloNotification } = require("../utils/zaloService");
const { loadSaleSuggestions } = require("../services/saleSuggestionService");
const CheckIn = require("../models/CheckIn");
const Package = require("../models/Package");
const { buildNotificationFeed } = require("../services/notificationFeedService");
const {
  NotificationBroadcastError,
  prepareManualBroadcast,
  dispatchManualBroadcast,
} = require("../services/notificationBroadcastService");

const router = express.Router();
const upload = createMemoryUpload({
  maxBytes: 10 * 1024 * 1024,
  allowedTypes: DOCUMENT_UPLOAD_TYPES,
});

const getNotificationModels = (req) => ({
  ...(req.models || {}),
  User: req.models?.User || require("../models/User"),
  Customer: req.models?.Customer || Customer,
  TeamTask: req.models?.TeamTask || TeamTask,
  DailyTaskTemplate: req.models?.DailyTaskTemplate || require("../models/DailyTaskTemplate"),
  Product: req.models?.Product || Product,
  Setting: req.models?.Setting || Setting,
  KPITarget: req.models?.KPITarget || KPITarget,
  CommissionPeriod: req.models?.CommissionPeriod || CommissionPeriod,
  WorkoutSession: req.models?.WorkoutSession || WorkoutSession,
  Transaction: req.models?.Transaction || Transaction,
  CustomerPackage: req.models?.CustomerPackage || CustomerPackage,
  CheckIn: req.models?.CheckIn || CheckIn,
  Package: req.models?.Package || Package,
});

const resolveNotificationCapabilities = async (req) => {
  const permissions = await resolvePermissions(req);
  const has = (permission) => permissions.includes("*") || permissions.includes(permission);
  return {
    canReadCustomers: has(PERMISSIONS.CUSTOMER_READ),
    canReadTeamTasks: has(PERMISSIONS.TEAM_TASK_READ),
    canReadInventory: has(PERMISSIONS.INVENTORY_READ),
    canReadReports: has(PERMISSIONS.REPORT_READ_ALL),
    canReadTeamKpi: has(PERMISSIONS.KPI_READ_ALL),
    canReadCommissions: has(PERMISSIONS.COMMISSION_READ),
    canReadAllCommissions: has(PERMISSIONS.COMMISSION_READ_ALL),
  };
};

router.get('/sale-suggestions', protect, requirePermission(PERMISSIONS.CUSTOMER_READ), async (req, res) => {
  try {
    res.json({ suggestions: await loadSaleSuggestions({ models: getNotificationModels(req), user: req.user }) });
  } catch (error) {
    console.error('Lỗi gợi ý chăm sóc:', error);
    res.status(500).json({ message: 'Không thể tải gợi ý chăm sóc khách hàng.' });
  }
});

router.get(
  "/",
  protect,
  requirePermission(PERMISSIONS.NOTIFICATION_READ),
  async (req, res) => {
    try {
      const capabilities = await resolveNotificationCapabilities(req);
      const models = getNotificationModels(req);
      const [feed, viewer] = await Promise.all([
        buildNotificationFeed({ models, user: req.user, capabilities }),
        models.User.findById(req.user._id).select('+notificationReadAt +notificationHiddenAt').lean(),
      ]);
      return res.json(presentNotificationState(feed, viewer?.notificationReadAt, viewer?.notificationHiddenAt));
    } catch (error) {
      console.error("Lỗi lấy notifications:", error);
      return res.status(500).json({ message: error.message });
    }
  }
);

router.post('/read', protect, requirePermission(PERMISSIONS.NOTIFICATION_READ), async (req, res) => {
  try {
    const keys = req.body.keys;
    if (!Array.isArray(keys) || keys.length > 100 || keys.some(key => typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key))) {
      return res.status(400).json({ message: 'Danh sách thông báo không hợp lệ.' });
    }
    const models = getNotificationModels(req);
    const capabilities = await resolveNotificationCapabilities(req);
    const feed = presentNotificationState(await buildNotificationFeed({ models, user: req.user, capabilities }));
    const visible = new Set(feed.notifications.map(item => item.key));
    const now = new Date();
    const updates = Object.fromEntries(keys.filter(key => visible.has(key)).map(key => [`notificationReadAt.${key}`, now]));
    if (Object.keys(updates).length) await models.User.updateOne({ _id: req.user._id }, { $set: updates });
    return res.json({ success: true });
  } catch (error) { return res.status(500).json({ message: 'Không thể cập nhật trạng thái đã đọc.' }); }
});

router.post('/hide', protect, requirePermission(PERMISSIONS.NOTIFICATION_READ), async (req, res) => {
  try {
    const keys = req.body.keys;
    if (!Array.isArray(keys) || keys.length > 100 || keys.some(key => typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key))) {
      return res.status(400).json({ message: 'Danh sách thông báo không hợp lệ.' });
    }
    const models = getNotificationModels(req);
    const capabilities = await resolveNotificationCapabilities(req);
    const feed = presentNotificationState(await buildNotificationFeed({ models, user: req.user, capabilities }));
    const visible = new Set(feed.notifications.map(item => item.key));
    const now = new Date();
    const updates = Object.fromEntries(keys.filter(key => visible.has(key)).map(key => [`notificationHiddenAt.${key}`, now]));
    if (Object.keys(updates).length) await models.User.updateOne({ _id: req.user._id }, { $set: updates });
    return res.json({ success: true });
  } catch (error) { return res.status(500).json({ message: 'Không thể ẩn thông báo.' }); }
});

router.post(
  "/send-manual",
  protect,
  requirePermission(PERMISSIONS.NOTIFICATION_BROADCAST),
  upload.single("attachment"),
  validateUploadedFile(DOCUMENT_UPLOAD_TYPES),
  async (req, res) => {
    try {
      const models = getNotificationModels(req);
      const broadcast = await prepareManualBroadcast({
        Customer: models.Customer,
        Setting: models.Setting,
        data: req.body,
        file: req.file,
      });
      res.status(200).json({
        success: true,
        message: `Đang phát lệnh gửi thông báo tới ${broadcast.recipients.length} người nhận...`,
        data: { total: broadcast.recipients.length },
      });

      setImmediate(() => {
        dispatchManualBroadcast({
          broadcast,
          sendEmail: sendCustomEmailWithAttachment,
          sendZalo: sendZaloNotification,
        })
          .then(({ sentEmail, sentZalo }) => {
            console.log(`[Manual Notification] Hoàn tất phát tin: Email (${sentEmail}), Zalo (${sentZalo})`);
          })
          .catch((error) => {
            console.error("Lỗi chạy broadcast nền:", error);
          });
      });
      return undefined;
    } catch (error) {
      console.error("Lỗi send-manual:", error);
      return res.status(
        error instanceof NotificationBroadcastError ? error.statusCode : 500
      ).json({
        success: false,
        code: error.code,
        message: error.message || "Lỗi máy chủ khi gửi thông báo thủ công",
      });
    }
  }
);

module.exports = router;
