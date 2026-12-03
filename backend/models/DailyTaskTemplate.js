const mongoose = require('mongoose');
const { dailyTaskTemplateSchema } = require('./schemas/branchSchemas');
const { createModelProxy } = require('../utils/context');
const model = mongoose.models.DailyTaskTemplate || mongoose.model('DailyTaskTemplate', dailyTaskTemplateSchema);
module.exports = createModelProxy('DailyTaskTemplate', model);
