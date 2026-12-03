const schemas = require('../models/schemas/inventorySchemas');
module.exports = connection => Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, connection.models[name] || connection.model(name, schema)]));
