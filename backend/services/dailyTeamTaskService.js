const { createHash } = require('crypto');
const mongoose = require('mongoose');
const { vietnamDay, normalizeTimeSlot } = require('./teamTaskLifecycle');
const { visibilityQuery } = require('./teamTaskAccessService');

// Stable IDs make concurrent cron/API requests idempotent even before indexes finish building.
const dailyTaskId = (templateId, date) => new mongoose.Types.ObjectId(
  createHash('sha256').update(`daily-team-task:${templateId}:${date}`).digest('hex').slice(0, 24)
);

async function ensureDailyTeamTasks({ models, teams, user, now = new Date() }) {
  if (!models.DailyTaskTemplate || (teams && !teams.length && !user)) return;
  const date = vietnamDay(now);
  const templates = await models.DailyTaskTemplate.find({
    isActive: true, startDate: { $lte: date },
    ...(user ? visibilityQuery(user) : teams ? { team: { $in: teams } } : {}),
  }).lean();
  if (!templates.length) return;
  const result = await models.TeamTask.bulkWrite(templates.map(template => ({
    updateOne: {
      filter: { _id: dailyTaskId(template._id, date) },
      update: { $setOnInsert: {
        timeSlot: normalizeTimeSlot(template.timeSlot) || template.timeSlot, task: template.task, date, team: template.team,
        assignedTo: template.assignedTo || null, createdBy: template.createdBy,
        createdByRole: template.createdByRole,
        assigneeType: template.assigneeType || (template.assignedTo ? 'user' : 'team'),
        remindBeforeMinutes: template.remindBeforeMinutes === undefined ? 15 : template.remindBeforeMinutes,
        repeat: 'daily', dailyTemplate: template._id, isCompleted: false, status: 'pending', createdAt: now, updatedAt: now,
      } },
      upsert: true, timestamps: false,
    },
  })), { ordered: false }).catch(error => {
    // An existing instance may win an upsert race; other database errors must surface.
    if (error.code === 11000 && (!error.writeErrors?.length || error.writeErrors.every(item => item.code === 11000))) return null;
    throw error;
  });
  return result;
}

module.exports = { ensureDailyTeamTasks, dailyTaskId };
