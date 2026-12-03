export const normalizeTaskRole = role => role === 'recep' ? 'reception' : role;
export const taskRoleLabels = { admin: 'Admin', accountant: 'Kế toán', sm: 'SM', pm: 'PM', om: 'OM', sale: 'Sale', pt: 'PT', reception: 'Lễ tân', manager: 'Quản lý' };
export const taskAssigneeTeam = role => ({ sale: 'sale', sm: 'sale', pt: 'pt', pm: 'pt', reception: 'reception', om: 'reception' })[normalizeTaskRole(role)];
export const taskTeamLabels = { sale: 'Đội Sale', pt: 'Đội PT', reception: 'Đội Lễ tân' };
export const todoTabs = role => {
  const normalized = normalizeTaskRole(role);
  const teams = normalized === 'admin' ? ['sale', 'pt', 'reception'] : ({ sm: ['sale'], pm: ['pt'], om: ['reception'] })[normalized] || [];
  return [{ id: 'self', label: 'Việc của tôi' }, ...teams.map(id => ({ id, label: taskTeamLabels[id] }))];
};
export const taskInitials = name => String(name || '?').trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toUpperCase();
export const normalizeTaskTimeSlot = value => {
  if (typeof value !== 'string') return null;
  const parts = value.toLowerCase().replace(/\s+/g, '').split(/[-–—]/);
  if (!parts.length || parts.length > 2) return null;
  const times = parts.map(part => {
    const match = part.match(/^(\d{1,2})(?:(?::|h)(\d{1,2}))?h?$/);
    if (!match || Number(match[1]) > 23 || Number(match[2] || 0) > 59) return null;
    return `${match[1].padStart(2, '0')}:${String(Number(match[2] || 0)).padStart(2, '0')}`;
  });
  return times.some(time => !time) ? null : times.join('-');
};
export const taskDeadlineMs = task => {
  if (task.deadline) return +new Date(task.deadline);
  const normalized = normalizeTaskTimeSlot(task.timeSlot);
  if (!normalized) return NaN;
  const times = normalized.split('-');
  const minutes = time => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
  const start = minutes(times[0]);
  let end = minutes(times.at(-1));
  if (end < start) end += 1440;
  return +new Date(`${task.date}T00:00:00+07:00`) + end * 60000;
};
export const taskTimeState = (task, now = Date.now()) => {
  const minutes = (taskDeadlineMs(task) - now) / 60000;
  return { overdue: !task.isCompleted && minutes < 0, soon: !task.isCompleted && minutes >= 0 && minutes <= 65, minutes };
};
export const taskDuration = minutes => {
  const value = Math.max(1, Math.ceil(Math.abs(minutes)));
  if (value < 60) return `${value} phút`;
  if (value < 1440) return `${Math.floor(value / 60)} giờ${value % 60 ? ` ${value % 60} phút` : ''}`;
  return `${Math.floor(value / 1440)} ngày`;
};
export const todoTaskGroup = task => Number(String(task.timeSlot).match(/\d+/)?.[0] || 0) < 12 ? 'Buổi sáng' : 'Buổi chiều';
