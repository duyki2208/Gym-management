const mongoose = require('mongoose');
const { vietnamDay, taskDeadline, normalizeTimeSlot } = require('./teamTaskLifecycle');
const { resolveRequestedTeam, canAssignRole } = require('./teamTaskAccessService');
const bad = message => Object.assign(new Error(message), { statusCode: 400 });

async function parseTaskInput({ data, user, User, existing }) {
  const task = data.title ?? data.task ?? existing?.task;
  const timeSlot = data.timeSlot ?? existing?.timeSlot;
  const date = data.date ?? existing?.date ?? vietnamDay();
  if (typeof task !== 'string' || !task.trim() || task.length > 1000 || typeof timeSlot !== 'string' || timeSlot.length > 50 || !taskDeadline({ date, timeSlot })) throw bad('Nhập nội dung và khung giờ hợp lệ, ví dụ 8-9, 16 - 17 h hoặc 10:30.');
  const type = data.assigneeType ?? existing?.assigneeType ?? (data.assignedTo || data.assigneeUserId ? 'user' : data.team ? 'team' : 'self');
  if (!['self', 'user', 'team'].includes(type)) throw bad('Đối tượng nhận việc không hợp lệ.');
  let team = null, assignedTo = null;
  if (type !== 'self') {
    team = resolveRequestedTeam(user.role, data.team ?? existing?.team);
    if (!team) throw Object.assign(bad('Bạn không được giao việc cho đội này.'), { statusCode: 403 });
    if (type === 'user') {
      assignedTo = data.assigneeUserId ?? data.assignedTo ?? existing?.assignedTo;
      if (!mongoose.isObjectIdOrHexString(assignedTo)) throw bad('Vui lòng chọn người nhận việc.');
      const target = await User.findById(assignedTo).select('role isActive');
      if (!target || target.isActive === false || !canAssignRole(user.role, target.role, team)) throw Object.assign(bad('Không có quyền giao việc cho người này.'), { statusCode: 403 });
    }
  }
  const remindBeforeMinutes = data.remindBeforeMinutes !== undefined ? data.remindBeforeMinutes : existing?.remindBeforeMinutes !== undefined ? existing.remindBeforeMinutes : 15;
  if (remindBeforeMinutes !== null && (!Number.isInteger(remindBeforeMinutes) || remindBeforeMinutes < 0 || remindBeforeMinutes > 1440)) throw bad('Số phút nhắc trước phải từ 0 đến 1440, hoặc tắt nhắc.');
  const repeat = data.repeat ?? existing?.repeat ?? 'none';
  if (!['none', 'daily'].includes(repeat)) throw bad('Kiểu lặp không hợp lệ.');
  return { task: task.trim(), timeSlot: normalizeTimeSlot(timeSlot), date, team, assignedTo, assigneeType: type, remindBeforeMinutes, repeat };
}
module.exports = { parseTaskInput };
