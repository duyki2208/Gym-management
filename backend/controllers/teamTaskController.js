const mongoose = require('mongoose');
const TeamTask = require('../models/TeamTask');
const DailyTaskTemplate = require('../models/DailyTaskTemplate');
const User = require('../models/User');
const { ensureDailyTeamTasks } = require('../services/dailyTeamTaskService');
const { parseTaskInput } = require('../services/shiftTaskInputService');
const { vietnamDay, taskDeadline, isTaskOverdue, presentTask } = require('../services/teamTaskLifecycle');
const access = require('../services/teamTaskAccessService');
const modelSet = req => req.models || { TeamTask, DailyTaskTemplate };
const populated = query => query.populate('assignedTo', 'fullName username role').populate('createdBy', 'fullName username role').populate('completedBy', 'fullName username role');
const fail = (res, error) => res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Không thể xử lý công việc ca trực.' });
const describe = (task, user) => ({ ...presentTask(task), title: task.task, assigneeType: access.taskType(task), canEdit: access.canEditTask(task, user), canComplete: access.canCompleteTask(task, user), canRemind: access.canEditTask(task, user) && access.taskType(task) !== 'self' && isTaskOverdue(task) });
const findTask = async id => {
  if (!mongoose.isObjectIdOrHexString(id)) throw Object.assign(new Error('Công việc không hợp lệ.'), { statusCode: 400 });
  const task = await TeamTask.findOne({ _id: id, deletedAt: null });
  if (!task) throw Object.assign(new Error('Không tìm thấy công việc.'), { statusCode: 404 });
  return task;
};

exports.getTodayTasks = async (req, res) => {
  try {
    const today = vietnamDay();
    const date = req.query.date || today;
    if (!taskDeadline({ date, timeSlot: '00:00' })) return res.status(400).json({ message: 'Ngày không hợp lệ.' });
    const tabs = access.tabsFor(req.user);
    const selected = req.query.tab || req.query.team || 'self';
    if (!tabs.some(tab => tab.id === selected)) return res.status(403).json({ message: 'Không có quyền xem tab này.' });
    await ensureDailyTeamTasks({ models: modelSet(req), user: req.user });
    const range = req.query.includeOverdue === 'true' ? { $or: [{ date }, { date: { $lt: date }, isCompleted: false }] } : { date };
    const all = await populated(TeamTask.find({ $and: [access.visibilityQuery(req.user), range], deletedAt: null, closedAt: null })).sort({ date: 1, timeSlot: 1 }).limit(1000).lean();
    const startMinutes = task => { const match = String(task.timeSlot).match(/(\d+)(?::(\d+))?/); return match ? Number(match[1]) * 60 + Number(match[2] || 0) : 0; };
    all.sort((a, b) => a.date.localeCompare(b.date) || startMinutes(a) - startMinutes(b));
    const inTab = (task, tab) => tab === 'self' ? access.recipient(task, req.user) : access.taskType(task) !== 'self' && task.team === tab;
    const rows = all.filter(task => inTab(task, selected));
    const roster = selected === 'self' ? [] : await User.find({ role: selected, isActive: { $ne: false } }).select('fullName username role').sort({ fullName: 1 }).lean();
    const members = roster.map(member => {
      const assigned = rows.filter(task => access.taskType(task) === 'team' || access.id(task.assignedTo) === String(member._id));
      return { ...member, total: assigned.length, completed: assigned.filter(task => task.isCompleted).length, overdue: assigned.filter(task => isTaskOverdue(task)).length };
    });
    res.json({ success: true, data: rows.map(task => describe(task, req.user)), tabs: tabs.map(tab => ({ ...tab, count: all.filter(task => inTab(task, tab.id)).length })), members, date });
  } catch (error) { fail(res, error); }
};

exports.createTask = async (req, res) => {
  try {
    const input = await parseTaskInput({ data: req.body, user: req.user, User });
    const metadata = { createdBy: req.user._id, createdByRole: req.user.role };
    let saved;
    if (input.repeat === 'daily') {
      const template = await DailyTaskTemplate.create({ ...input, ...metadata, startDate: input.date });
      await ensureDailyTeamTasks({ models: modelSet(req), user: req.user });
      saved = await TeamTask.findOne({ dailyTemplate: template._id, date: input.date });
    } else saved = await TeamTask.create({ ...input, ...metadata });
    res.status(201).json({ success: true, data: saved, message: 'Đã thêm công việc.' });
  } catch (error) { fail(res, error); }
};

exports.updateTask = async (req, res) => {
  try {
    const task = await findTask(req.params.id);
    if (!access.canReadTask(task, req.user)) return res.status(403).json({ message: 'Không có quyền truy cập việc này.' });
    if (req.body.status && !['todo', 'done', 'pending', 'completed'].includes(req.body.status)) return res.status(400).json({ message: 'Trạng thái không hợp lệ.' });
    if (req.body.isCompleted !== undefined && typeof req.body.isCompleted !== 'boolean') return res.status(400).json({ message: 'Trạng thái hoàn thành không hợp lệ.' });
    const fields = ['task', 'title', 'timeSlot', 'date', 'assigneeType', 'assignedTo', 'assigneeUserId', 'team', 'remindBeforeMinutes', 'repeat'];
    const editing = fields.some(field => req.body[field] !== undefined);
    if (editing && !access.canEditTask(task, req.user)) return res.status(403).json({ message: 'Chỉ người tạo hoặc người giao được sửa việc.' });
    if (task.closedAt) return res.status(400).json({ message: 'Công việc đã đóng.' });
    if (editing) {
      const input = await parseTaskInput({ data: req.body, user: req.user, User, existing: { ...task.toObject(), assigneeType: access.taskType(task) } });
      Object.assign(task, input);
      // Editing the repeat chip changes future instances, while existing days keep their history.
      if (task.dailyTemplate) {
        await DailyTaskTemplate.updateOne({ _id: task.dailyTemplate, createdBy: req.user._id }, { $set: { ...input, isActive: input.repeat === 'daily' } });
      } else if (input.repeat === 'daily') {
        const template = await DailyTaskTemplate.create({ ...input, createdBy: task.createdBy, createdByRole: task.createdByRole || req.user.role, startDate: task.date });
        task.dailyTemplate = template._id;
      }
    }
    const completed = req.body.isCompleted !== undefined ? req.body.isCompleted : req.body.status === 'done' || req.body.status === 'completed' ? true : req.body.status === 'todo' ? false : undefined;
    if (completed !== undefined) {
      if (typeof completed !== 'boolean') return res.status(400).json({ message: 'Trạng thái hoàn thành không hợp lệ.' });
      if (!access.canCompleteTask(task, req.user)) return res.status(403).json({ message: 'Không có quyền hoàn thành việc này.' });
      if (!completed && !access.canEditTask(task, req.user)) return res.status(403).json({ message: 'Người nhận chỉ được đánh dấu xong.' });
      // First completion wins, including two members completing a shared team task at once.
      if (completed && !task.isCompleted && !editing) {
        await TeamTask.updateOne({ _id: task._id, isCompleted: false, deletedAt: null }, { $set: { isCompleted: true, status: 'completed', completedAt: new Date(), completedBy: req.user._id, completedLate: isTaskOverdue(task) } });
        return res.json({ success: true, data: await populated(TeamTask.findById(task._id)).lean() });
      }
      if (completed && !task.isCompleted) { task.completedAt = new Date(); task.completedBy = req.user._id; task.completedLate = isTaskOverdue(task); }
      if (!completed) { task.completedAt = undefined; task.completedBy = undefined; task.completedLate = false; }
      task.isCompleted = completed; task.status = completed ? 'completed' : 'pending';
    }
    await task.save();
    res.json({ success: true, data: task });
  } catch (error) { fail(res, error); }
};

exports.deleteTask = async (req, res) => {
  try {
    const task = await findTask(req.params.id);
    if (!access.canEditTask(task, req.user)) return res.status(403).json({ message: 'Chỉ người tạo hoặc người giao được xóa việc.' });
    await TeamTask.updateOne({ _id: task._id }, { $set: { deletedAt: new Date() } });
    if (task.dailyTemplate) await DailyTaskTemplate.updateOne({ _id: task.dailyTemplate, createdBy: req.user._id }, { $set: { isActive: false, stoppedAt: new Date(), stoppedBy: req.user._id } });
    res.json({ success: true, message: 'Đã xóa việc và dừng lặp nếu có.' });
  } catch (error) { fail(res, error); }
};

exports.remind = async (req, res) => {
  try {
    const task = await findTask(req.params.id);
    if (!access.canEditTask(task, req.user) || access.taskType(task) === 'self') return res.status(403).json({ message: 'Chỉ người giao việc được gửi nhắc.' });
    if (!isTaskOverdue(task)) return res.status(400).json({ message: 'Chỉ nhắc lại công việc đã quá hạn và chưa xong.' });
    const now = new Date();
    const result = await TeamTask.updateOne({ _id: task._id, isCompleted: false, deletedAt: null, $or: [{ manualRemindedAt: null }, { manualRemindedAt: { $lt: new Date(+now - 60000) } }] }, { $set: { manualRemindedAt: now, manualRemindedBy: req.user._id } });
    if (!result.modifiedCount) return res.status(429).json({ message: 'Đã gửi nhắc gần đây. Vui lòng chờ một phút.' });
    res.json({ success: true, message: 'Đã gửi nhắc trong ứng dụng tới người nhận.' });
  } catch (error) { fail(res, error); }
};

exports.getAssignees = async (req, res) => {
  try {
    const team = req.query.team;
    if (!access.getManageTeams(req.user.role).includes(team)) return res.status(403).json({ message: 'Không có quyền giao việc cho đội này.' });
    const roles = access.getAssignableRoles(req.user.role, team);
    const members = await User.find({ role: { $in: roles }, isActive: { $ne: false } }).select('fullName username role').sort({ fullName: 1 }).lean();
    res.json({ success: true, members });
  } catch (error) { fail(res, error); }
};
