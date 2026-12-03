// Định nghĩa các hằng số dùng chung trong Backend
const CUSTOMER_STATUS = {
  ACTIVE: "active",
  NOT_ACTIVATED: "not_activated",
  EXPIRED: "expired",
  EXPIRING: "expiring",
  ALL: "all"
};

const ROLES = {
  ADMIN: "admin",
  ACCOUNTANT: "accountant",
  MANAGER: "manager",
  SM: "sm", PM: "pm", OM: "om",
  SALE: "sale", PT: "pt", RECEPTION: "reception"
};

module.exports = {
  CUSTOMER_STATUS,
  ROLES
};
