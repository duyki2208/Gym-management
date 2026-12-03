export const vietnamDateKey = (value = new Date()) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = name => parts.find(part => part.type === name).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
};

export const vietnamTodayRange = (now = new Date()) => {
  const start = new Date(`${vietnamDateKey(now)}T00:00:00+07:00`);
  return { start, end: new Date(start.getTime() + 86400000 - 1) };
};

export const customerDetailPath = customer => {
  const params = new URLSearchParams();
  const id = customer.customerId || customer._id;
  const code = customer.customerCode || customer.code;
  if (id) params.set('id', id);
  if (code) params.set('search', code);
  return `/customers?${params}`;
};

export const dashboardIssueKeys = role => ({
  admin: ['payment', 'tasks', 'stock'], accountant: ['payment', 'stock'], manager: ['payment', 'tasks'],
  sm: ['expiring', 'tasks'], pm: ['expiring', 'tasks'], om: ['payment', 'tasks', 'stock'], reception: ['payment', 'tasks', 'stock'],
  sale: ['expiring', 'inactive', 'tasks'], pt: ['expiring', 'tasks'],
})[role] || [];

export const activityTypeLabel = type => ({
  checkin: 'Check-in', in: 'Check-in', out: 'Check-out', registration: 'Đăng ký hội viên',
  payment: 'Thanh toán', sale: 'Hợp đồng', workout: 'Buổi tập PT',
})[type] || 'Hoạt động';

export const presentDashboardActivity = (activity, now = new Date()) => {
  const value = activity.occurredAt;
  const occurredAt = value ? new Date(value) : null;
  const validDate = occurredAt && Number.isFinite(occurredAt.getTime());
  const hasAmount = activity.amount != null && Number.isFinite(Number(activity.amount));
  let description = String(activity.note || '').trim();
  // The amount is displayed separately; avoid repeating a generic payment sentence.
  if (hasAmount && /^Thanh toán\s+[\d.,\s]+(?:đ|₫|VND)?$/iu.test(description)) description = '';
  if (['in', 'checkin'].includes(activity.type) && /^Check-in thành công$/iu.test(description)) description = '';
  if (activity.type === 'registration') description = description.replace(/^Đăng ký\s+/iu, '');
  const time = validDate ? occurredAt.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) : activity.time || '—';
  const day = validDate ? vietnamDateKey(occurredAt).slice(5).split('-').reverse().join('/') : '';
  return {
    label: activityTypeLabel(activity.type), description,
    amount: hasAmount ? `${Number(activity.amount).toLocaleString('vi-VN')} đ` : null,
    time: validDate && vietnamDateKey(occurredAt) !== vietnamDateKey(now) ? `${day} · ${time}` : time,
    fullTime: validDate ? occurredAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : activity.time || '—',
    dateTime: validDate ? occurredAt.toISOString() : undefined,
  };
};
