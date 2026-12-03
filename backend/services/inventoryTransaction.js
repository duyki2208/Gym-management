const { isReplicaSetConnected } = require('../utils/dbTransaction');
const fail = (code, message, statusCode = 409) => Object.assign(new Error(message), { code, statusCode });
// Bounded transaction retries; ambiguous commit retries commit itself, never
// repeats the callback after a possibly successful commit.
async function inventoryTransaction(connection, work) {
  if (!isReplicaSetConnected(connection)) throw fail('MONGO_TRANSACTIONS_REQUIRED', 'Sổ kho cần MongoDB replica set.', 503);
  const deadline = Date.now() + 15000;
  for (let attempt = 0; attempt < 6; attempt++) {
    const session = await connection.startSession();
    try {
      session.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 5000 });
      const result = await work(session);
      for (let commitAttempt = 0; ; commitAttempt++) {
        try { await session.commitTransaction(); break; }
        catch (error) {
          if (error.hasErrorLabel?.('UnknownTransactionCommitResult') && commitAttempt < 3 && Date.now() < deadline) continue;
          error.inventoryCommitUncertain = error.hasErrorLabel?.('UnknownTransactionCommitResult');
          throw error;
        }
      }
      return result;
    } catch (error) {
      if (session.inTransaction() && !error.inventoryCommitUncertain) await session.abortTransaction().catch(() => {});
      if (!error.inventoryCommitUncertain && (error.hasErrorLabel?.('TransientTransactionError') || error.code === 11000) && attempt < 5 && Date.now() < deadline) {
        // Yield to the transaction holding the branch fence rather than burn
        // the retry budget while that transaction is still doing useful work.
        await new Promise(resolve => setTimeout(resolve, Math.min(250, 20 * 2 ** attempt) + Math.floor(Math.random() * 15)));
        continue;
      }
      throw error;
    } finally { await session.endSession(); }
  }
}
module.exports = { inventoryTransaction, fail };
