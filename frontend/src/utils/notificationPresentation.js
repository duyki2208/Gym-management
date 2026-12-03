const NOTIFICATION_META = {
  sale_renewal: { path: '/customers', actionLabel: 'Xem khách để chăm sóc', iconClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300', statusClass: 'text-amber-700 dark:text-amber-300' },
  sale_inactive: { path: '/customers', actionLabel: 'Xem khách để hỏi thăm', iconClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300', statusClass: 'text-amber-700 dark:text-amber-300' },
  expiring_customer: {
    actionLabel: 'Sắp hết hạn',
    path: '/customers?status=expiring',
    iconClass: 'bg-amber-100 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400',
    statusClass: 'text-amber-600 dark:text-amber-400',
  },
  team_task: {
    actionLabel: 'Cần thực hiện ngay',
    path: '/?openTasks=true',
    iconClass: 'bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400',
    statusClass: 'text-rose-600 dark:text-rose-400',
  },
  kpi_warning: {
    actionLabel: 'Cần cải thiện KPI',
    path: '/',
    iconClass: 'bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400',
    statusClass: 'text-rose-600 dark:text-rose-400',
  },
  commission_ready: {
    actionLabel: 'Kỳ hoa hồng đã sẵn sàng',
    path: '/commissions',
    iconClass: 'bg-blue-100 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400',
    statusClass: 'text-blue-600 dark:text-blue-400',
  },
  stock_alert: {
    actionLabel: 'Cần nhập thêm hàng',
    path: '/products/inventory',
    iconClass: 'bg-amber-100 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400',
    statusClass: 'text-amber-600 dark:text-amber-400',
  },
  revenue_milestone: {
    actionLabel: 'Đang tiến gần mục tiêu',
    path: '/reports/revenue',
    iconClass: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400',
    statusClass: 'text-emerald-600 dark:text-emerald-400',
  },
};

const getNotificationDisplay = (notification) => {
  const base = NOTIFICATION_META[notification.type] || {
    actionLabel: 'Cần kiểm tra',
    path: '/',
    iconClass: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
    statusClass: 'text-gray-600 dark:text-gray-400',
  };

  if (notification.type === 'team_task' && /^\d{4}-\d{2}-\d{2}$/.test(notification.date || '')) return { ...base, path: `/?openTasks=true&taskDate=${notification.date}&taskTab=self` };
  if (notification.type !== 'expiring_customer') return base;

  const daysLeft = Number(notification.daysLeft);
  if (!Number.isFinite(daysLeft)) {
    return { ...base, actionLabel: 'Kiểm tra hạn gói tập' };
  }
  if (daysLeft <= 0) {
    return {
      ...base,
      actionLabel: 'Đã hết hạn',
      iconClass: 'bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400',
      statusClass: 'text-rose-600 dark:text-rose-400',
    };
  }
  return {
    ...base,
    actionLabel: `Còn ${daysLeft} ngày`,
    iconClass: daysLeft <= 3
      ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
      : base.iconClass,
    statusClass: daysLeft <= 3
      ? 'text-rose-600 dark:text-rose-400'
      : base.statusClass,
  };
};

export const formatNotificationDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
};

export const NOTIFICATION_CATEGORIES = {
  customers: 'Chăm sóc khách hàng', tasks: 'Công việc', kpi: 'KPI',
  commissions: 'Hoa hồng', inventory: 'Kho hàng', revenue: 'Doanh thu', other: 'Khác',
};
const TYPE_DETAILS = {
  sale_renewal: { category: 'customers', label: 'Gợi ý gia hạn' },
  sale_inactive: { category: 'customers', label: 'Gợi ý hỏi thăm' },
  expiring_customer: { category: 'customers', label: 'Khách sắp hết hạn' },
  team_task: { category: 'tasks', label: 'Nhắc công việc' },
  kpi_warning: { category: 'kpi', label: 'Nhắc chỉ tiêu KPI' },
  commission_ready: { category: 'commissions', label: 'Cập nhật hoa hồng' },
  stock_alert: { category: 'inventory', label: 'Cảnh báo tồn kho' },
  revenue_milestone: { category: 'revenue', label: 'Mốc doanh thu' },
};
export const getNotificationMeta = notification => {
  const base = getNotificationDisplay(notification);
  const path = typeof notification.path === 'string' && notification.path.startsWith('/') && !notification.path.startsWith('//')
    ? notification.path : base.path;
  const details = TYPE_DETAILS[notification.type] || { category: 'other', label: 'Thông báo' };
  const links = { customers: 'Xem khách hàng', tasks: 'Xem công việc', kpi: 'Xem chỉ tiêu', commissions: 'Xem hoa hồng', inventory: 'Xem tồn kho', revenue: 'Xem báo cáo' };
  return { ...base, ...details, linkLabel: links[details.category] || 'Xem chi tiết', path };
};
const normalizeSearch = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
export const filterNotifications = (items, { category = 'all', priorityOnly = false, search = '' } = {}) => {
  const query = normalizeSearch(search.trim());
  return items.filter(item => {
    const meta = getNotificationMeta(item);
    return (category === 'all' || meta.category === category) && (!priorityOnly || item.severity === 'high')
      && (!query || normalizeSearch([item.title, item.subtitle, item.code, item.phone, meta.label].join(' ')).includes(query));
  });
};
