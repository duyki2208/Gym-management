// src/utils/dateUtils.js

// Calendar days in Vietnam, shared by the customer list and check-in page.
const vietnamDay = value => Math.floor((new Date(value).getTime() + 7 * 3600000) / 86400000);
const CUSTOMER_STATUSES = {
  active: { label: 'Đang hoạt động', color: 'bg-green-50 text-green-700 border-green-200 dark:bg-green-950 dark:text-green-300 dark:border-green-800' },
  not_activated: { label: 'Chưa kích hoạt', color: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-800' },
  expiring: { label: 'Sắp hết hạn', color: 'bg-yellow-50 text-yellow-700 border-yellow-200 dark:bg-yellow-950 dark:text-yellow-300 dark:border-yellow-800' },
  expired: { label: 'Hết hạn', color: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800' },
  frozen: { label: 'Bảo lưu', color: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950 dark:text-purple-300 dark:border-purple-800' },
  transferred: { label: 'Đã chuyển nhượng', color: 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600' },
};
export const getCustomerStatus = (startDate, endDate, status, now = new Date()) => {
  let state;
  if (status === 'transferred') state = 'transferred';
  else if (status === 'frozen') state = 'frozen';
  else if (status === 'pending' || status === 'not_activated' || (startDate && vietnamDay(startDate) > vietnamDay(now))) state = 'not_activated';
  else if (status === 'expired' || (endDate && vietnamDay(endDate) < vietnamDay(now))) state = 'expired';
  else if (endDate && vietnamDay(endDate) - vietnamDay(now) <= 14) state = 'expiring';
  else state = 'active';
  return { status: state, ...CUSTOMER_STATUSES[state] };
};

// Hàm tính số ngày còn lại thực tế
export const calculateDaysLeft = (endDate) => {
  if (!endDate) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  const end = new Date(endDate);
  end.setHours(0, 0, 0, 0);
  
  const diffTime = end - today;
  const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return days > 0 ? days : 0;
};

// Hàm định dạng ngày tháng (dd/mm/yyyy)
export const formatDate = (dateString) => {
  if (!dateString) return '';
  // Sử dụng toLocaleDateString với locale tiếng Việt
  return new Date(dateString).toLocaleDateString('vi-VN');
};