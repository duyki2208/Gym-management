const cron = require('node-cron');
const { getCentralModels, getBranchModels } = require('../db/branchConnectionManager');
const { ensureDailyTeamTasks } = require('../services/dailyTeamTaskService');

const generateDailyTasksForBranches = async () => {
  const central = await getCentralModels();
  const branches = await central.Branch.find({ isActive: true }).select('code').lean();
  for (const branch of branches) {
    try {
      await ensureDailyTeamTasks({ models: await getBranchModels(branch.code) });
    } catch (error) { console.error(`[DailyTasks:${branch.code}]`, error.message); }
  }
};

module.exports = () => {
  const run = () => generateDailyTasksForBranches().catch(error => console.error('[DailyTasks]', error.message));
  // Retry after downtime; API reads also generate today's tasks on demand.
  const job = cron.schedule('*/5 * * * *', run, { timezone: 'Asia/Ho_Chi_Minh', noOverlap: true });
  void run();
  return job;
};
