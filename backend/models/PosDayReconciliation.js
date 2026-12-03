const mongoose = require('mongoose');
const { createModelProxy } = require('../utils/context');
const schema = require('./schemas/posDayReconciliationSchema');
const model = mongoose.models.PosDayReconciliation || mongoose.model('PosDayReconciliation', schema);
module.exports = createModelProxy('PosDayReconciliation', model);
