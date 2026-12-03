const express = require("express");
const router = express.Router();
const checkInController = require("../controllers/checkInController");
const { protect } = require("../middleware/authMiddleware");
const { PERMISSIONS, requirePermission } = require("../middleware/permissions");
const { createCheckInValidator } = require("../validators/checkInValidator");
const validate = require("../middleware/validate");
const {
  IMAGE_UPLOAD_TYPES,
  createMemoryUpload,
  validateUploadedFile,
} = require("../middleware/secureUpload");

// Multer config: lưu trong memory (không ghi ra disk)
const upload = createMemoryUpload({
  maxBytes: 5 * 1024 * 1024,
  allowedTypes: IMAGE_UPLOAD_TYPES,
});


// Danh sách khách hàng cho trang Check-in — KHÔNG có faceDescriptor, có phân trang
router.get(
  "/checkin-list",
  protect,
  requirePermission(PERMISSIONS.CHECKIN_USE),
  checkInController.getCheckInList
);

// Minimal PT roster for entry confirmation, independent of staff-account management access.
router.get('/trainers', protect, requirePermission(PERMISSIONS.CHECKIN_USE),
  requirePermission(PERMISSIONS.WORKOUT_DEDUCT), async (req, res) => {
    try {
      const trainers = await req.models.User.find({ role: { $in: ['pt', 'pm'] }, isActive: true })
        .select('fullName username role').sort({ fullName: 1 }).maxTimeMS(10000).lean();
      res.json({ trainers });
    } catch { res.status(500).json({ message: 'Không thể tải danh sách PT.' }); }
  });

// Lịch sử check-in (có phân trang)
router.get(
  "/",
  protect,
  requirePermission(PERMISSIONS.CHECKIN_USE),
  checkInController.getAll
);

router.post(
  "/",
  protect,
  requirePermission(PERMISSIONS.CHECKIN_USE),
  createCheckInValidator,
  validate,
  checkInController.create
);

// POST /api/v1/checkins/recognize — Nhận diện khuôn mặt qua InsightFace
router.post(
  "/recognize",
  protect,
  requirePermission(PERMISSIONS.CHECKIN_USE),
  upload.single("image"),
  validateUploadedFile(IMAGE_UPLOAD_TYPES),
  checkInController.recognizeFace
);

module.exports = router;
