const schemas = require('./schemas/operationalShiftSchemas');
const modelsFor = connection => Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, connection.models[name] || connection.model(name, schema)]));
modelsFor.ensure = async connection => Promise.all(Object.values(modelsFor(connection)).map(model => model.init()));
module.exports = modelsFor;
