const PERMISSIONS = Object.freeze({
  AUDIT_READ: "audit.read",
  BRANCH_TRANSFER_CREATE: "branch_transfer.create",
  BRANCH_TRANSFER_READ: "branch_transfer.read",
  CHECKIN_USE: "checkin.use",
  CLOSURE_MANAGE: "closure.manage",
  COMMISSION_READ: "commission.read",
  COMMISSION_READ_ALL: "commission.read_all",
  COMMISSION_MANAGE: "commission.manage",
  COMMISSION_REVOKE: "commission.revoke",
  CUSTOMER_READ: "customer.read",
  CUSTOMER_CHECK_EXISTING: "customer.check_existing",
  CUSTOMER_EXPORT: "customer.export",
  CUSTOMER_CREATE: "customer.create",
  CUSTOMER_UPDATE: "customer.update",
  CUSTOMER_DELETE: "customer.delete",
  CONTRACT_MANAGE: "contract.manage",
  CONTRACT_TRANSFER: "contract.transfer",
  CUSTOMER_FACE_ENROLL: "customer.face_enroll",
  CONTRACT_EXPIRY_ADJUST: "contract.expiry_adjust",
  CONTRACT_HISTORY_READ: "contract.history.read",
  INVENTORY_READ: "inventory.read",
  INVENTORY_IMPORT: "inventory.import",
  KPI_MANAGE: "kpi.manage",
  KPI_READ_ALL: "kpi.read_all",
  LEAD_CREATE: "lead.create",
  LEAD_READ: "lead.read",
  LEAD_READ_ALL: "lead.read_all",
  LEAD_UPDATE: "lead.update",
  LEAD_CONVERT: "lead.convert",
  LEAD_DELETE: "lead.delete",
  NOTIFICATION_BROADCAST: "notification.broadcast",
  PACKAGE_MANAGE: "package.manage",
  PAYMENT_CONFIRM: "payment.confirm",
  PAYMENT_CANCEL: "payment.cancel",
  POS_READ_ALL: "pos.read_all",
  PRODUCT_MANAGE: "product.manage",
  PT_DISPUTE: "pt.dispute",
  REPORT_READ_ALL: "report.read_all",
  SETTINGS_SENSITIVE_READ: "settings.sensitive.read",
  SETTINGS_SENSITIVE_UPDATE: "settings.sensitive.update",
  SETTINGS_PERMISSIONS_UPDATE: "settings.permissions.update",
  SETTINGS_READ: "settings.read",
  SETTINGS_UPDATE: "settings.update",
  STAFF_SCHEDULE: "staff.schedule",
  STAFF_READ: "staff.read",
  STAFF_CREATE: "staff.create",
  STAFF_UPDATE: "staff.update",
  STAFF_DELETE: "staff.delete",
  TEAM_TASK_READ: "team_task.read",
  TEAM_TASK_MANAGE: "team_task.manage",
  TEAM_TASK_COMPLETE: "team_task.complete",
  NOTIFICATION_READ: "notification.read",
  WORKOUT_DEDUCT: "workout.deduct",
  WORKOUT_DELETE: "workout.delete",
  WORKOUT_READ_ALL: "workout.read_all",
});

const AUTHORIZATION_POLICY_VERSION = 6;

const managerPermissions = [
  PERMISSIONS.AUDIT_READ,
  PERMISSIONS.BRANCH_TRANSFER_CREATE,
  PERMISSIONS.BRANCH_TRANSFER_READ,
  PERMISSIONS.CHECKIN_USE,
  PERMISSIONS.CLOSURE_MANAGE,
  PERMISSIONS.COMMISSION_READ,
  PERMISSIONS.COMMISSION_READ_ALL,
  PERMISSIONS.CUSTOMER_READ,
  PERMISSIONS.CUSTOMER_CHECK_EXISTING,
  PERMISSIONS.CUSTOMER_EXPORT,
  PERMISSIONS.CONTRACT_MANAGE,
  PERMISSIONS.CONTRACT_TRANSFER,
  PERMISSIONS.CUSTOMER_FACE_ENROLL,
  PERMISSIONS.CONTRACT_HISTORY_READ,
  PERMISSIONS.INVENTORY_READ,
  PERMISSIONS.INVENTORY_IMPORT,
  PERMISSIONS.KPI_MANAGE,
  PERMISSIONS.KPI_READ_ALL,
  PERMISSIONS.LEAD_CREATE,
  PERMISSIONS.LEAD_READ,
  PERMISSIONS.LEAD_READ_ALL,
  PERMISSIONS.LEAD_UPDATE,
  PERMISSIONS.LEAD_CONVERT,
  PERMISSIONS.LEAD_DELETE,
  PERMISSIONS.NOTIFICATION_BROADCAST,
  PERMISSIONS.PACKAGE_MANAGE,
  PERMISSIONS.PAYMENT_CONFIRM,
  PERMISSIONS.PAYMENT_CANCEL,
  PERMISSIONS.POS_READ_ALL,
  PERMISSIONS.PRODUCT_MANAGE,
  PERMISSIONS.REPORT_READ_ALL,
  PERMISSIONS.STAFF_SCHEDULE,
  PERMISSIONS.STAFF_READ,
  PERMISSIONS.STAFF_UPDATE,
  PERMISSIONS.TEAM_TASK_READ,
  PERMISSIONS.TEAM_TASK_MANAGE,
  PERMISSIONS.TEAM_TASK_COMPLETE,
  PERMISSIONS.NOTIFICATION_READ,
  PERMISSIONS.WORKOUT_DEDUCT,
  PERMISSIONS.WORKOUT_READ_ALL,
];

const ROLE_PERMISSIONS = Object.freeze({
  admin: ["*"],
  manager: managerPermissions,
  sm: [
    PERMISSIONS.CHECKIN_USE,
    PERMISSIONS.COMMISSION_READ,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_CHECK_EXISTING,
    PERMISSIONS.CUSTOMER_EXPORT,
    PERMISSIONS.CONTRACT_MANAGE,
    PERMISSIONS.CONTRACT_HISTORY_READ,
    PERMISSIONS.KPI_MANAGE,
    PERMISSIONS.KPI_READ_ALL,
    PERMISSIONS.LEAD_CREATE,
    PERMISSIONS.LEAD_READ,
    PERMISSIONS.LEAD_READ_ALL,
    PERMISSIONS.LEAD_UPDATE,
    PERMISSIONS.LEAD_CONVERT,
    PERMISSIONS.LEAD_DELETE,
    PERMISSIONS.STAFF_SCHEDULE,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.STAFF_UPDATE,
    PERMISSIONS.TEAM_TASK_READ,
    PERMISSIONS.TEAM_TASK_MANAGE,
    PERMISSIONS.TEAM_TASK_COMPLETE,
    PERMISSIONS.NOTIFICATION_READ,
  ],
  pm: [
    PERMISSIONS.CHECKIN_USE,
    PERMISSIONS.COMMISSION_READ,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_EXPORT,
    PERMISSIONS.CONTRACT_MANAGE,
    PERMISSIONS.CONTRACT_HISTORY_READ,
    PERMISSIONS.KPI_MANAGE,
    PERMISSIONS.KPI_READ_ALL,
    PERMISSIONS.STAFF_SCHEDULE,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.STAFF_UPDATE,
    PERMISSIONS.TEAM_TASK_READ,
    PERMISSIONS.TEAM_TASK_MANAGE,
    PERMISSIONS.TEAM_TASK_COMPLETE,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.WORKOUT_DEDUCT,
    PERMISSIONS.WORKOUT_READ_ALL,
    PERMISSIONS.PT_DISPUTE,
  ],
  om: [
    PERMISSIONS.BRANCH_TRANSFER_CREATE,
    PERMISSIONS.BRANCH_TRANSFER_READ,
    PERMISSIONS.CHECKIN_USE,
    PERMISSIONS.CLOSURE_MANAGE,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_CHECK_EXISTING,
    PERMISSIONS.CUSTOMER_EXPORT,
    PERMISSIONS.CONTRACT_MANAGE,
    PERMISSIONS.CONTRACT_HISTORY_READ,
    PERMISSIONS.CUSTOMER_FACE_ENROLL,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_IMPORT,
    PERMISSIONS.PAYMENT_CONFIRM,
    PERMISSIONS.PAYMENT_CANCEL,
    PERMISSIONS.POS_READ_ALL,
    PERMISSIONS.PRODUCT_MANAGE,
    PERMISSIONS.STAFF_SCHEDULE,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.STAFF_UPDATE,
    PERMISSIONS.TEAM_TASK_READ,
    PERMISSIONS.TEAM_TASK_MANAGE,
    PERMISSIONS.TEAM_TASK_COMPLETE,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.WORKOUT_DEDUCT,
  ],
  accountant: [
    PERMISSIONS.TEAM_TASK_READ,
    PERMISSIONS.TEAM_TASK_COMPLETE,
    PERMISSIONS.COMMISSION_READ,
    PERMISSIONS.COMMISSION_READ_ALL,
    PERMISSIONS.COMMISSION_MANAGE,
    PERMISSIONS.CUSTOMER_EXPORT,
    PERMISSIONS.CONTRACT_HISTORY_READ,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_IMPORT,
    PERMISSIONS.PAYMENT_CONFIRM,
    PERMISSIONS.PAYMENT_CANCEL,
    PERMISSIONS.POS_READ_ALL,
    PERMISSIONS.REPORT_READ_ALL,
    PERMISSIONS.KPI_READ_ALL,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.WORKOUT_READ_ALL,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.SETTINGS_READ,
  ],
  sale: [
    PERMISSIONS.CHECKIN_USE,
    PERMISSIONS.COMMISSION_READ,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_CHECK_EXISTING,
    PERMISSIONS.CUSTOMER_EXPORT,
    PERMISSIONS.LEAD_CREATE,
    PERMISSIONS.LEAD_READ,
    PERMISSIONS.LEAD_UPDATE,
    PERMISSIONS.LEAD_CONVERT,
    PERMISSIONS.CONTRACT_MANAGE,
    PERMISSIONS.STAFF_SCHEDULE,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.TEAM_TASK_READ,
    PERMISSIONS.TEAM_TASK_COMPLETE,
    PERMISSIONS.NOTIFICATION_READ,
  ],
  pt: [
    PERMISSIONS.CHECKIN_USE,
    PERMISSIONS.COMMISSION_READ,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_EXPORT,
    PERMISSIONS.PT_DISPUTE,
    PERMISSIONS.STAFF_SCHEDULE,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.TEAM_TASK_READ,
    PERMISSIONS.TEAM_TASK_COMPLETE,
    PERMISSIONS.NOTIFICATION_READ,
  ],
  reception: [
    PERMISSIONS.BRANCH_TRANSFER_CREATE,
    PERMISSIONS.CHECKIN_USE,
    PERMISSIONS.CUSTOMER_READ,
    PERMISSIONS.CUSTOMER_CHECK_EXISTING,
    PERMISSIONS.CUSTOMER_EXPORT,
    PERMISSIONS.CONTRACT_MANAGE,
    PERMISSIONS.CUSTOMER_FACE_ENROLL,
    PERMISSIONS.INVENTORY_READ,
    PERMISSIONS.INVENTORY_IMPORT,
    PERMISSIONS.PAYMENT_CONFIRM,
    PERMISSIONS.PAYMENT_CANCEL,
    PERMISSIONS.POS_READ_ALL,
    PERMISSIONS.STAFF_SCHEDULE,
    PERMISSIONS.STAFF_READ,
    PERMISSIONS.WORKOUT_DEDUCT,
    PERMISSIONS.TEAM_TASK_READ,
    PERMISSIONS.TEAM_TASK_COMPLETE,
    PERMISSIONS.NOTIFICATION_READ,
  ],
});

const hasPermission = (role, permission) => {
  const permissions = ROLE_PERMISSIONS[role] || [];
  return permissions.includes("*") || permissions.includes(permission);
};

const resolveRolePermissionsFromSetting = (role, setting) => {
  const defaults = ROLE_PERMISSIONS[role] || [];
  if (!Object.hasOwn(ROLE_PERMISSIONS, role) || defaults.includes('*')) return defaults;
  const configured = setting?.rolePermissions?.[role];
  const version = setting?.rolePermissionsVersion || 1;
  // Department leads must never inherit the old all-branch manager policy.
  if (version < 5 && ['sm', 'pm', 'om', 'accountant'].includes(role)) return defaults;
  if (!Array.isArray(configured)) return defaults;
  const declared = new Set(Object.values(PERMISSIONS));
  const valid = [...new Set(configured.filter(value => declared.has(value)))];
  if (version === 5 && role === 'accountant' && valid.length) return [...new Set([...valid, PERMISSIONS.TEAM_TASK_READ, PERMISSIONS.TEAM_TASK_COMPLETE])];
  if (version >= 4) return valid;
  return [...new Set([...defaults, ...valid])];
};
const resolvePermissionsForRole = async (role, Setting) => {
  if (role === 'admin' || !Setting) return ROLE_PERMISSIONS[role] || [];
  const setting = await Setting.findOne().select('rolePermissions rolePermissionsVersion').lean();
  return resolveRolePermissionsFromSetting(role, setting);
};

const resolvePermissions = async (req) => {
  const role = req.user?.role;
  return resolvePermissionsForRole(role, req.models?.Setting);
};

const requirePermission = (...requiredPermissions) => async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      code: "AUTHENTICATION_REQUIRED",
      message: "Chưa xác thực danh tính",
    });
  }

  let permissions;
  try {
    permissions = await resolvePermissions(req);
  } catch (error) {
    return next(error);
  }

  const missingPermissions = requiredPermissions.filter((permission) =>
    !permissions.includes("*") && !permissions.includes(permission)
  );

  if (missingPermissions.length > 0) {
    return res.status(403).json({
      code: "PERMISSION_DENIED",
      message: "Tài khoản không có quyền thực hiện thao tác này",
      requiredPermissions: missingPermissions,
    });
  }

  return next();
};

const requireAnyPermission = (...acceptedPermissions) => async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      code: "AUTHENTICATION_REQUIRED",
      message: "Chưa xác thực danh tính",
    });
  }
  try {
    const permissions = await resolvePermissions(req);
    if (
      permissions.includes("*") ||
      acceptedPermissions.some((permission) => permissions.includes(permission))
    ) {
      return next();
    }
    return res.status(403).json({
      code: "PERMISSION_DENIED",
      message: "Tài khoản không có quyền thực hiện thao tác này",
      acceptedPermissions,
    });
  } catch (error) {
    return next(error);
  }
};

const userHasPermission = async (req, permission) => {
  const permissions = await resolvePermissions(req);
  return permissions.includes("*") || permissions.includes(permission);
};

const requireSelfOrPermission = (paramName, permission) => async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      code: "AUTHENTICATION_REQUIRED",
      message: "Chưa xác thực danh tính",
    });
  }
  if (String(req.user._id) === String(req.params[paramName])) return next();
  try {
    if (await userHasPermission(req, permission)) return next();
    return res.status(403).json({
      code: "OBJECT_ACCESS_DENIED",
      message: "Bạn không có quyền truy cập đối tượng này",
    });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  PERMISSIONS,
  AUTHORIZATION_POLICY_VERSION,
  ROLE_PERMISSIONS,
  hasPermission,
  resolvePermissionsForRole,
  resolveRolePermissionsFromSetting,
  resolvePermissions,
  requirePermission,
  requireAnyPermission,
  userHasPermission,
  requireSelfOrPermission,
};
