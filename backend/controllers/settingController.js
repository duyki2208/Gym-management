const Setting = require("../models/Setting");
const {
  AUTHORIZATION_POLICY_VERSION,
  ROLE_PERMISSIONS,
  resolveRolePermissionsFromSetting,
  PERMISSIONS,
  userHasPermission,
} = require("../middleware/permissions");
const {
  assertValidFacilityKey,
  hashFacilityKey,
  encryptFacilityKey,
  decryptFacilityKey,
} = require("../utils/facilityKey");

const getTargetBranchCode = (req) =>
  req.branchCode || req.user?.activeBranch || req.user?.branchCode;

const getFacilityKey = async (req, res) => {
  try {
    const { getCentralModels } = require("../db/branchConnectionManager");
    const centralModels = await getCentralModels();
    const targetBranchCode = getTargetBranchCode(req);
    const branch = await centralModels.Branch.findOne({
      code: String(targetBranchCode || "").toUpperCase(),
    }).select("+loginKeyCiphertext +loginKeyIv +loginKeyAuthTag");

    if (!branch) {
      return res.status(404).json({ success: false, message: "Không tìm thấy cơ sở." });
    }

    return res.json({
      success: true,
      data: { facilityKey: decryptFacilityKey(branch) },
    });
  } catch (error) {
    console.error("Lỗi lấy mã cơ sở:", error);
    return res.status(500).json({
      success: false,
      message: "Không thể tải mã cơ sở.",
    });
  }
};

// @desc    Get system settings
// @route   GET /api/v1/settings
// @access  Private
const getSettings = async (req, res) => {
  try {
    let setting = await Setting.findOne();
    if (!setting) {
      setting = new Setting();
      await setting.save();
    }
    const data = setting.toObject();
    data.defaultRolePermissions = Object.fromEntries(Object.entries(ROLE_PERMISSIONS).filter(([role]) => role !== 'admin'));
    data.rolePermissions = Object.fromEntries(Object.keys(data.defaultRolePermissions).map(role => [role, resolveRolePermissionsFromSetting(role, data)]));
    data.rolePermissionsVersion = AUTHORIZATION_POLICY_VERSION;
    if (!(await userHasPermission(req, PERMISSIONS.SETTINGS_SENSITIVE_READ))) {
      delete data.sepayApiKey;
      delete data.cameraRtspUrl;
      delete data.vietqrAccountNo;
      delete data.vietqrAccountName;
    }
    res.json({
      success: true,
      data,
      message: "Lấy cấu hình hệ thống thành công"
    });
  } catch (error) {
    console.error("Lỗi lấy cấu hình:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi lấy cấu hình"
    });
  }
};

// @desc    Update system settings
// @route   PUT /api/v1/settings
// @access  Private/Admin
const updateSettings = async (req, res) => {
  try {
    const {
      // Thông tin cơ bản
      gymName, address, facilityKey, targetRevenue,
      // Hoa hồng PT
      ptSessionPrice, ptCommissionRate,
      // Hoa hồng Sale
      saleNewContractRate, saleRenewRate, saleUpsellRate,
      // KPI
      ptMonthlySessionTarget, ptMonthlyRevenueTarget,
      saleMonthlyRevenueTarget, saleMonthlyContractTarget, saleMonthlyRenewTarget,
      // Vận hành
      gymCapacity, minStockAlert, transferFee,
      // Nhắc nhở tự động
      sendExpiryReminder, expiryReminderDays, sendInactiveReminder, inactiveDays,
      // Thanh toán
      vietqrBank, vietqrAccountNo, vietqrAccountName, posTerminalId, sepayApiKey,
      // Thiết bị nhận diện khuôn mặt
      faceAiServerUrl, faceMatchThreshold, cameraRtspUrl,
      // Mẫu nhắc nhở & Ma trận quyền
      reminderTemplates, rolePermissions,
    } = req.body;

    const sensitiveFields = [
      facilityKey,
      vietqrAccountNo,
      vietqrAccountName,
      sepayApiKey,
      cameraRtspUrl,
    ];
    if (
      sensitiveFields.some((value) => value !== undefined) &&
      !(await userHasPermission(req, PERMISSIONS.SETTINGS_SENSITIVE_UPDATE))
    ) {
      return res.status(403).json({
        code: "PERMISSION_DENIED",
        message: "Bạn không có quyền cập nhật cấu hình nhạy cảm.",
      });
    }
    if (
      rolePermissions !== undefined &&
      !(await userHasPermission(req, PERMISSIONS.SETTINGS_PERMISSIONS_UPDATE))
    ) {
      return res.status(403).json({
        code: "PERMISSION_DENIED",
        message: "Bạn không có quyền thay đổi ma trận phân quyền.",
      });
    }

    let normalizedFacilityKey;
    if (facilityKey !== undefined) {
      try {
        normalizedFacilityKey = assertValidFacilityKey(facilityKey);
      } catch {
        return res.status(400).json({
          success: false,
          message: "Mã cơ sở phải dài 3-64 ký tự và chỉ gồm chữ, số hoặc dấu gạch ngang.",
        });
      }
    }

    let setting = await Setting.findOne();
    
    if (!setting) {
      setting = new Setting();
    }

    // Cập nhật các trường số
    const numericFields = {
      targetRevenue, ptSessionPrice, ptCommissionRate,
      saleNewContractRate, saleRenewRate, saleUpsellRate,
      ptMonthlySessionTarget, ptMonthlyRevenueTarget,
      saleMonthlyRevenueTarget, saleMonthlyContractTarget, saleMonthlyRenewTarget,
      gymCapacity, minStockAlert, transferFee,
      expiryReminderDays, inactiveDays, faceMatchThreshold,
    };

    // Cập nhật chuỗi và boolean
    if (gymName !== undefined) setting.gymName = gymName;
    if (address !== undefined) setting.address = address;
    if (sendExpiryReminder !== undefined) setting.sendExpiryReminder = Boolean(sendExpiryReminder);
    if (sendInactiveReminder !== undefined) setting.sendInactiveReminder = Boolean(sendInactiveReminder);

    if (vietqrBank !== undefined) setting.vietqrBank = vietqrBank;
    if (vietqrAccountNo !== undefined) setting.vietqrAccountNo = vietqrAccountNo;
    if (vietqrAccountName !== undefined) setting.vietqrAccountName = vietqrAccountName;
    if (posTerminalId !== undefined) setting.posTerminalId = posTerminalId;
    if (sepayApiKey !== undefined) setting.sepayApiKey = sepayApiKey;

    if (faceAiServerUrl !== undefined) setting.faceAiServerUrl = faceAiServerUrl;
    if (cameraRtspUrl !== undefined) setting.cameraRtspUrl = cameraRtspUrl;

    if (reminderTemplates !== undefined) setting.reminderTemplates = reminderTemplates;
    if (rolePermissions !== undefined) {
      const validPermissions = new Set(Object.values(PERMISSIONS));
      if (!rolePermissions || typeof rolePermissions !== 'object' || Array.isArray(rolePermissions)
        || Object.entries(rolePermissions).some(([role, values]) => role === 'admin' || !Object.hasOwn(ROLE_PERMISSIONS, role)
          || !Array.isArray(values) || values.some(value => !validPermissions.has(value)))) {
        return res.status(400).json({ success: false, message: 'Ma trận vai trò hoặc quyền không hợp lệ.' });
      }
      setting.rolePermissions = Object.fromEntries(Object.keys(ROLE_PERMISSIONS).filter(role => role !== 'admin')
        .map(role => [role, [...new Set(rolePermissions[role] ?? resolveRolePermissionsFromSetting(role, setting.toObject()))]]));
      setting.rolePermissionsVersion = AUTHORIZATION_POLICY_VERSION;
    }

    // Cập nhật các trường số
    for (const [key, value] of Object.entries(numericFields)) {
      if (value !== undefined && value !== null && value !== "") {
        if (key.includes('Target') && (!Number.isFinite(Number(value)) || Number(value) < 0)) return res.status(400).json({ success: false, message: "Chỉ tiêu KPI phải là số không âm." });
        setting[key] = Number(value);
      }
    }
    
    // Đồng bộ thông tin cơ sở và mã đăng nhập sang CSDL Trung tâm (Branch).
    if (gymName !== undefined || address !== undefined || normalizedFacilityKey !== undefined) {
      try {
        const { getCentralModels } = require("../db/branchConnectionManager");
        const centralModels = await getCentralModels();
        const targetBranchCode = getTargetBranchCode(req);
        if (targetBranchCode && centralModels?.Branch) {
          const updateBranch = {};
          if (gymName !== undefined) updateBranch.name = gymName;
          if (address !== undefined) updateBranch.address = address;
          if (normalizedFacilityKey !== undefined) {
            updateBranch.loginKeyHash = hashFacilityKey(normalizedFacilityKey);
            Object.assign(updateBranch, encryptFacilityKey(normalizedFacilityKey));
          }
          const updatedBranch = await centralModels.Branch.findOneAndUpdate(
            { code: targetBranchCode.toUpperCase() },
            { $set: updateBranch },
            { returnDocument: "after", runValidators: true }
          );
          if (!updatedBranch) throw new Error("BRANCH_NOT_FOUND");
        }
      } catch (syncErr) {
        if (syncErr?.code === 11000) {
          return res.status(409).json({
            success: false,
            message: "Mã cơ sở này đã được sử dụng.",
          });
        }
        console.error("[updateSettings] Không thể đồng bộ sang Central Branch:", syncErr.message);
        return res.status(500).json({
          success: false,
          message: "Không thể cập nhật thông tin xác thực của cơ sở.",
        });
      }
    }

    await setting.save();
    
    const cacheService = require("../utils/cacheService");
    await cacheService.delPattern("api:settings");
    await cacheService.delPattern("api:branches");
    await cacheService.delPattern("api:auth*");

    res.json({
      success: true,
      data: setting,
      message: "Cập nhật cấu hình hệ thống thành công"
    });
  } catch (error) {
    console.error("Lỗi cập nhật cấu hình:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi máy chủ khi cập nhật cấu hình"
    });
  }
};

module.exports = {
  getSettings,
  getFacilityKey,
  updateSettings
};
