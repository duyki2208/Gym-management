const { ensureDailyTeamTasks } = require('./dailyTeamTaskService');
const { staffKpi } = require("./staffKpiService");
const { isTaskOverdue } = require("./teamTaskLifecycle");
const { loadTeamKpi } = require('./teamKpiService');
const { loadExpiringContracts, canReceiveStock, canReceiveExpiry } = require('./notificationPolicyService');
const { loadSaleSuggestions, SALE_ROLES } = require("./saleSuggestionService");
const { startOfMonth, endOfMonth, differenceInDays } = require("date-fns");
const { recipientQuery } = require("./teamTaskAccessService");
const { taskDeadline } = require("./teamTaskLifecycle");

const DAY_MS = 24 * 60 * 60 * 1000;

const formatCurrency = (amount) => new Intl.NumberFormat("vi-VN", {
  style: "currency",
  currency: "VND",
}).format(amount || 0);

const toVietnamTime = (date) => {
  const utc = date.getTime() + date.getTimezoneOffset() * 60000;
  return new Date(utc + 7 * 60 * 60 * 1000);
};

const getShiftStartTime = (timeSlot) => {
  if (!timeSlot) return null;
  const match = String(timeSlot).match(/(\d+)(?::(\d+))?/);
  if (!match) return null;
  let hour = Number.parseInt(match[1], 10);
  const minute = match[2] ? Number.parseInt(match[2], 10) : 0;
  if (hour < 5) hour += 24;
  return { hour, minute };
};

const loadExpiringCustomerNotifications = async ({ Customer, CustomerPackage, now }) => {
  const fourteenDaysLater = new Date(now.getTime() + 14 * DAY_MS);
  const range = { startDate: { $lte: now }, endDate: { $gte: now, $lte: fourteenDaysLater } };
  const customers = CustomerPackage
    ? (await CustomerPackage.find({ ...range, status: 'active', transferStatus: { $nin: ['transfer_pending', 'transferred_out'] } })
      .select('customer packageName endDate')
      .populate('customer', 'name phone code isDeleted')
      .sort({ endDate: 1 }).limit(100).lean())
      .filter(pkg => pkg.customer && !pkg.customer.isDeleted)
      .map(pkg => ({ ...pkg.customer, notificationId: pkg._id, packageType: pkg.packageName, endDate: pkg.endDate }))
    : await Customer.find(range).select('name phone packageType endDate code').sort({ endDate: 1 }).limit(20).lean();

  return customers.map((customer) => {
    const daysLeft = Math.ceil((new Date(customer.endDate) - now) / DAY_MS);
    return {
      id: customer.notificationId || customer._id,
      customerId: customer._id,
      type: "expiring_customer",
      title: customer.name,
      subtitle: `${customer.phone} • ${customer.packageType}`,
      daysLeft,
      endDate: customer.endDate,
      code: customer.code,
      severity: daysLeft <= 3 ? "high" : "medium",
    };
  });
};

const loadTeamTaskNotifications = async ({ TeamTask, DailyTaskTemplate, user, now }) => {
  await ensureDailyTeamTasks({ models: { TeamTask, DailyTaskTemplate }, user, now });
  const tasks = await TeamTask.find({ ...recipientQuery(user), date: { $lte: new Date(+now + 7 * 3600000).toISOString().slice(0, 10) }, isCompleted: false, closedAt: null, deletedAt: null }).lean();
  return tasks.flatMap(task => {
    const deadline = taskDeadline(task);
    if (!deadline) return [];
    const minutes = (+deadline - +now) / 60000;
    const remind = task.remindBeforeMinutes === undefined ? 15 : task.remindBeforeMinutes;
    const notifications = [];
    const base = { type: 'team_task', taskId: task._id, date: task.date, subtitle: task.task, daysLeft: 0, endDate: deadline, code: 'TASK', team: task.team };
    if (minutes < 0) notifications.push({ ...base, id: `${task._id}:overdue`, title: `Việc quá hạn ngày ${task.date} lúc ${task.timeSlot}`, severity: 'high' });
    else if (remind !== null && minutes <= remind) notifications.push({ ...base, id: `${task._id}:upcoming`, title: `Sắp đến hạn lúc ${task.timeSlot}`, severity: 'medium' });
    if (task.manualRemindedAt && +new Date(task.manualRemindedAt) > +now - 86400000) notifications.push({ ...base, id: `${task._id}:manual:${+new Date(task.manualRemindedAt)}`, title: `Người giao nhắc lại: ${task.timeSlot}`, severity: 'high' });
    return notifications;
  });
};

const resolveKpiMetric = (role) => {
  if (["pt", "pm"].includes(role)) return "pt";
  if (["sale", "sm"].includes(role)) return "sale";
  return null;
};

const loadKpiNotification = async ({ models, user, now }) => {
  const metric = resolveKpiMetric(user.role);
  if (!metric) return null;
  const monthEnd = endOfMonth(now);
  const daysLeft = differenceInDays(monthEnd, now) + 1;
  if (daysLeft > 7) return null;

  let metrics;
  if (['sm', 'pm'].includes(user.role)) {
    const team = await loadTeamKpi({ models, role: user.role, now });
    metrics = team.metrics;
  } else {
    const vn = new Date(+now + 7 * 3600000);
    const kpi = await staffKpi({ models, staffId: user._id, role: metric, month: vn.getUTCMonth() + 1, year: vn.getUTCFullYear() });
    metrics = metric === 'pt' ? { sessions: kpi, revenue: kpi.revenue } : kpi;
  }
  const labels = { sessions: 'buổi dạy', revenue: 'doanh thu', newContracts: 'hợp đồng mới', renewContracts: 'tái ký' };
  const missing = Object.entries(metrics || {}).filter(([, value]) => value.configured && value.percentage < 50).map(([key, value]) => `${labels[key]} ${value.percentage}%`);
  if (!missing.length) return null;
  return { id: 'kpi_warning', type: 'kpi_warning', title: ['sm', 'pm'].includes(user.role) ? 'Cảnh báo KPI nhóm' : 'Cảnh báo chỉ tiêu KPI', subtitle: `Chỉ tiêu còn thấp: ${missing.join(', ')}. Còn ${daysLeft} ngày.`, severity: 'high' };
};

const resolveCommissionTypes = ({ role, canReadCommissions, canReadAllCommissions }) => {
  if (role === "sm") return canReadCommissions ? ["sale"] : [];
  if (role === "pm") return canReadCommissions ? ["pt"] : [];
  if (canReadAllCommissions) return ["pt", "sale"];
  if (!canReadCommissions) return [];
  if (["pt", "pm"].includes(role)) return ["pt"];
  if (["sale", "sm"].includes(role)) return ["sale"];
  return [];
};

const loadCommissionNotifications = async ({ CommissionPeriod, user, capabilities, now }) => {
  const visibleTypes = resolveCommissionTypes({ role: user.role, ...capabilities });
  if (visibleTypes.length === 0) return [];
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const previousMonth = currentMonth === 1 ? 12 : currentMonth - 1;
  const previousYear = currentMonth === 1 ? currentYear - 1 : currentYear;
  const periods = await CommissionPeriod.find({
    type: { $in: visibleTypes },
    status: { $in: ["approved", "paid"] },
    $or: [
      { month: currentMonth, year: currentYear },
      { month: previousMonth, year: previousYear },
    ],
  }).lean();

  return periods.map((period) => ({
    id: `commission_${period._id}`,
    type: "commission_ready",
    title: `Hoa hồng T${period.month}/${period.year}`,
    subtitle: `Kỳ hoa hồng ${period.type.toUpperCase()} đã được ${period.status === "paid" ? "thanh toán" : "duyệt"}.`,
    severity: "medium",
  }));
};

const loadStockNotifications = async ({ Product, Setting }) => {
  const setting = await Setting.findOne().lean();
  const minimum = setting?.minStockAlert || 5;
  const products = await Product.find({ stockQuantity: { $lte: minimum } })
    .select("name stockQuantity")
    .lean();
  return products.map((product) => ({
    id: `stock_${product._id}`,
    type: "stock_alert",
    title: `Sản phẩm ${product.name} sắp hết`,
    subtitle: `Chỉ còn ${product.stockQuantity} sản phẩm trong kho. Vui lòng nhập hàng thêm!`,
    severity: "medium",
  }));
};

const loadRevenueNotification = async ({ Transaction, Setting, now }) => {
  const monthEnd = endOfMonth(now);
  const setting = await Setting.findOne().lean();
  const target = setting?.targetRevenue || 100000000;
  const revenue = await Transaction.aggregate([
    {
      $match: {
        type: { $in: ["package_purchase", "pos_sale", "pt_session"] },
        status: "success",
        createdAt: { $gte: startOfMonth(now), $lte: monthEnd },
      },
    },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);
  const total = revenue[0]?.total || 0;
  const percentage = target > 0 ? (total / target) * 100 : 0;
  if (percentage < 80) return null;
  return {
    id: "revenue_milestone",
    type: "revenue_milestone",
    title: `Mốc doanh thu: ${Math.round(percentage)}%`,
    subtitle: `Doanh thu phòng tập đạt ${formatCurrency(total)} / ${formatCurrency(target)}.`,
    severity: "medium",
  };
};

const safelyLoad = async (label, loader, fallback) => {
  try {
    return await loader();
  } catch (error) {
    console.error(`Lỗi tạo thông báo ${label}:`, error);
    return fallback;
  }
};

const buildNotificationFeed = async ({ models, user, capabilities, now = new Date() }) => {
  const notifications = [];
  if (capabilities.canReadCustomers && canReceiveExpiry(user.role)) {
    if (models.CustomerPackage && models.Package) {
      const contracts = await loadExpiringContracts({ models, user, now });
      notifications.push(...contracts.map(pkg => ({
        id: String(pkg._id), customerId: pkg.customer._id, type: 'expiring_customer',
        title: pkg.customer.name, code: pkg.customer.code, daysLeft: pkg.daysLeft,
        path: `/customers?id=${pkg.customer._id}&search=${encodeURIComponent(pkg.customer.code || '')}`,
        endDate: pkg.endDate, packageKind: pkg.kind, remainingSessions: pkg.remainingSessions,
        subtitle: `${pkg.packageName} · ${pkg.daysLeft} ngày còn lại${pkg.kind === 'session' ? ` · ${pkg.remainingSessions || 0} buổi còn lại` : ''}`,
        severity: pkg.daysLeft <= 3 || (pkg.kind === 'session' && pkg.remainingSessions <= 1) ? 'high' : 'medium',
      })));
      if (SALE_ROLES.includes(user.role) && models.CheckIn) {
        const suggestions = await loadSaleSuggestions({ models, user, now });
        notifications.push(...suggestions.filter(item => item.type !== 'sale_renewal'));
      }
    } else {
      notifications.push(...await loadExpiringCustomerNotifications({ Customer: models.Customer, CustomerPackage: models.CustomerPackage, now }));
    }
  }
  if (capabilities.canReadTeamTasks) {
    notifications.push(...await loadTeamTaskNotifications({
      TeamTask: models.TeamTask,
      DailyTaskTemplate: models.DailyTaskTemplate,
      user,
      now,
    }));
  }

  const kpi = ["sm", "pm"].includes(user.role) && !capabilities.canReadTeamKpi ? null
    : await safelyLoad("KPI", () => loadKpiNotification({ models, user, now }), null);
  if (kpi) notifications.push(kpi);
  notifications.push(...await safelyLoad(
    "hoa hồng",
    () => loadCommissionNotifications({ CommissionPeriod: models.CommissionPeriod, user, capabilities, now }),
    []
  ));
  if (capabilities.canReadInventory && canReceiveStock(user.role)) {
    notifications.push(...await safelyLoad(
      "tồn kho",
      () => loadStockNotifications({ Product: models.Product, Setting: models.Setting }),
      []
    ));
  }
  if (capabilities.canReadReports) {
    const revenue = await safelyLoad(
      "cột mốc doanh thu",
      () => loadRevenueNotification({ Transaction: models.Transaction, Setting: models.Setting, now }),
      null
    );
    if (revenue) notifications.push(revenue);
  }
  return { total: notifications.length, notifications };
};

module.exports = {
  buildNotificationFeed,
  loadStockNotifications,
  getShiftStartTime,
  resolveCommissionTypes,
  resolveKpiMetric,
};
