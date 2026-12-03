const ALL_TEAMS = Object.freeze(['sale', 'pt', 'reception']);
const normalizeRole = role => role === 'recep' ? 'reception' : role;
const memberTeam = role => ({ sale: 'sale', pt: 'pt', reception: 'reception' })[normalizeRole(role)];
const managedTeam = role => ({ sm: 'sale', pm: 'pt', om: 'reception' })[normalizeRole(role)];
const getManageTeams = role => role === 'admin' ? [...ALL_TEAMS] : managedTeam(role) ? [managedTeam(role)] : [];
const getVisibleTeams = role => [...new Set([...getManageTeams(role), ...(memberTeam(role) ? [memberTeam(role)] : [])])];
const resolveRequestedTeam = (role, requested) => { const teams = getManageTeams(role); return requested ? (teams.includes(requested) ? requested : null) : teams.length === 1 ? teams[0] : null; };
const canAccessTeam = (role, team) => getVisibleTeams(role).includes(team);
const id = value => String(value?._id || value || '');
const taskType = task => task.assigneeType || (task.assignedTo ? 'user' : 'team');
const own = (task, user) => id(task.createdBy) === id(user._id);
const recipient = (task, user) => taskType(task) === 'self' ? own(task, user) : taskType(task) === 'user' ? id(task.assignedTo) === id(user._id) : memberTeam(user.role) === task.team;
const canReadTask = (task, user) => taskType(task) === 'self' ? own(task, user) : own(task, user) || recipient(task, user);
const canEditTask = (task, user) => own(task, user);
const canCompleteTask = (task, user) => canReadTask(task, user) && (own(task, user) || recipient(task, user));
const recipientQuery = user => ({ $or: [
  { assigneeType: 'self', createdBy: user._id },
  { assigneeType: { $ne: 'self' }, assignedTo: user._id },
  ...(memberTeam(user.role) ? [{ assigneeType: { $ne: 'self' }, assignedTo: null, team: memberTeam(user.role) }] : []),
] });
const visibilityQuery = user => ({ $or: [{ createdBy: user._id }, ...recipientQuery(user).$or] });
const getAssignableRoles = (actorRole, team) => {
  if (!getManageTeams(actorRole).includes(team)) return [];
  const lead = { sale: 'sm', pt: 'pm', reception: 'om' }[team];
  return actorRole === 'admin' ? [team, lead] : [team];
};
const canAssignRole = (actorRole, targetRole, team) => getAssignableRoles(actorRole, team).includes(normalizeRole(targetRole));
const teamLabel = team => ({ sale: 'Đội Sale', pt: 'Đội PT', reception: 'Đội Lễ tân' })[team];
const tabsFor = user => [{ id: 'self', label: 'Việc của tôi' }, ...getManageTeams(user.role).map(team => ({ id: team, label: teamLabel(team) }))];
module.exports = { ALL_TEAMS, normalizeRole, memberTeam, managedTeam, getManageTeams, getVisibleTeams, resolveRequestedTeam, canAccessTeam, taskType, own, recipient, canReadTask, canEditTask, canCompleteTask, recipientQuery, visibilityQuery, getAssignableRoles, canAssignRole, tabsFor, teamLabel, id };
