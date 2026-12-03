const cron = require('node-cron');
const { getCentralModels, getBranchModels } = require('../db/branchConnectionManager');
const ledger = require('../services/inventoryLedgerService');
async function runInventoryShadow() {
  const central = await getCentralModels();
  const branches = await central.Branch.find({ isActive: true }).select('code').lean();
  for (const branch of branches) {
    try {
      const models = await getBranchModels(branch.code);
      const control = await ledger.controlFor(models);
      if (!control || control.writesPaused) continue;
      if (control.mode === 'authoritative') {
        await require('../services/inventoryExpiryService').expireReservations(models);
        continue;
      }
      const replay = await ledger.replayShadow(models, 500);
      if (!replay.backlog) await ledger.compare(models);
    } catch (error) {
      // No payload or connection credentials in worker diagnostics.
      console.error(`[InventoryShadow:${branch.code}]`, error.code || error.name);
    }
  }
}
module.exports = () => cron.schedule('*/5 * * * *', runInventoryShadow, { timezone: 'Asia/Ho_Chi_Minh', noOverlap: true });
module.exports.runInventoryShadow = runInventoryShadow;
