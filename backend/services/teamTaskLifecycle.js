const vietnamDay = (now = new Date()) => new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10);

// Hours are always 24-hour Vietnam time: 8-9 means 08:00-09:00, never 20:00-21:00.
const parseTimeSlot = value => {
  if (typeof value !== 'string') return null;
  const parts = value.toLowerCase().replace(/\s+/g, '').split(/[-–—]/);
  if (!parts.length || parts.length > 2) return null;
  const times = parts.map(part => {
    const match = part.match(/^(\d{1,2})(?:(?::|h)(\d{1,2}))?h?$/);
    if (!match) return null;
    const hour = Number(match[1]), minute = Number(match[2] || 0);
    if (hour > 23 || minute > 59) return null;
    return { minutes: hour * 60 + minute, label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` };
  });
  if (times.some(time => !time)) return null;
  const startMinutes = times[0].minutes;
  const endMinutes = times.at(-1).minutes + (times.at(-1).minutes < startMinutes ? 1440 : 0);
  return { startMinutes, endMinutes, normalized: times.map(time => time.label).join('-') };
};
const normalizeTimeSlot = value => parseTimeSlot(value)?.normalized || null;
const taskDeadline = task => {
  const slot = parseTimeSlot(task.timeSlot);
  if (!slot || !/^\d{4}-\d{2}-\d{2}$/.test(task.date || '')) return null;
  const midnight = new Date(`${task.date}T00:00:00+07:00`);
  if (!Number.isFinite(+midnight) || vietnamDay(midnight) !== task.date) return null;
  return new Date(+midnight + slot.endMinutes * 60000);
};
const isTaskOverdue = (task, now = new Date()) => !task.isCompleted && !task.closedAt && Boolean(taskDeadline(task) && now > taskDeadline(task));
const presentTask = (task, now = new Date()) => ({ ...task, timeSlot: normalizeTimeSlot(task.timeSlot) || task.timeSlot, deadline: taskDeadline(task), isOverdue: isTaskOverdue(task, now) });
module.exports = { vietnamDay, parseTimeSlot, normalizeTimeSlot, taskDeadline, isTaskOverdue, presentTask };
