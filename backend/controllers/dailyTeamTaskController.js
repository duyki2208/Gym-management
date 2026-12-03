const mongoose = require('mongoose');
const DailyTaskTemplate = require('../models/DailyTaskTemplate');
const TeamTask = require('../models/TeamTask');
const User = require('../models/User');
const { visibilityQuery, getManageTeams, id } = require('../services/teamTaskAccessService');
const { parseTaskInput } = require('../services/shiftTaskInputService');
const { ensureDailyTeamTasks } = require('../services/dailyTeamTaskService');
exports.list = async (req, res) => {
  try {
    if (req.query.team && !getManageTeams(req.user.role).includes(req.query.team)) return res.status(403).json({ message: 'Không có quyền xem đội này.' });
    const templates = await DailyTaskTemplate.find({ ...visibilityQuery(req.user), isActive: true, ...(req.query.team ? { team: req.query.team, assigneeType: { $ne: 'self' } } : {}) }).populate('assignedTo', 'fullName username role').lean();
    res.json({ success: true, templates });
  } catch { res.status(500).json({ message: 'Không thể tải việc hằng ngày.' }); }
};
exports.create = async (req, res) => {
  try {
    const input = await parseTaskInput({ data: { ...req.body, repeat: 'daily' }, user: req.user, User });
    const template = await DailyTaskTemplate.create({ ...input, createdBy: req.user._id, createdByRole: req.user.role, startDate: input.date });
    await ensureDailyTeamTasks({ models: req.models || { TeamTask, DailyTaskTemplate }, user: req.user });
    res.status(201).json({ success: true, template });
  } catch (error) { res.status(error.statusCode || 500).json({ message: error.statusCode ? error.message : 'Không thể tạo việc hằng ngày.' }); }
};
exports.stop = async (req, res) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.status(400).json({ message: 'Mẫu công việc không hợp lệ.' });
    const template = await DailyTaskTemplate.findById(req.params.id);
    if (!template) return res.status(404).json({ message: 'Không tìm thấy việc hằng ngày.' });
    if (id(template.createdBy) !== String(req.user._id)) return res.status(403).json({ message: 'Chỉ người tạo được dừng lặp.' });
    template.isActive = false; template.stoppedAt = new Date(); template.stoppedBy = req.user._id;
    await template.save();
    res.json({ success: true });
  } catch { res.status(500).json({ message: 'Không thể dừng lặp.' }); }
};
