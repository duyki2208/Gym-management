const request = require('supertest');
const jwt = require('jsonwebtoken');
require('../models/Counter');
const app = require('../server');
const { createTestUserAndGetToken } = require('./testSetup');
const User = require('../models/User');
const TeamTask = require('../models/TeamTask');
const DailyTaskTemplate = require('../models/DailyTaskTemplate');
const { ensureDailyTeamTasks } = require('../services/dailyTeamTaskService');
const { vietnamDay } = require('../services/teamTaskLifecycle');
const { buildNotificationFeed } = require('../services/notificationFeedService');
const auth = actor => ({ Authorization: `Bearer ${actor.token}` });
const create = (actor, body) => request(app).post('/api/v1/team-tasks').set(auth(actor)).send({ timeSlot: '09:00-10:00', title: 'Việc kiểm thử', ...body });
const extraSale = async () => {
  const user = await User.create({ username: 'second-sale', password: 'password123', fullName: 'Sale thứ hai', role: 'sale' });
  return { user, token: jwt.sign({ id: user._id, role: user.role, activeBranch: 'HN01', branchCode: 'HN01', allowedBranches: ['HN01'] }, process.env.JWT_SECRET, { expiresIn: '1h' }) };
};

describe('Shift todo design specification', () => {
  test.each(['admin', 'accountant', 'sm', 'pm', 'om', 'sale', 'pt', 'reception'])('%s can create private personal tasks and receives the correct tabs', async role => {
    const actor = await createTestUserAndGetToken(role);
    const saved = await create(actor, { assigneeType: 'self' }).expect(201);
    expect(saved.body.data.assigneeType).toBe('self');
    const list = await request(app).get('/api/v1/team-tasks?tab=self').set(auth(actor)).expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ canEdit: true, canComplete: true });
    const expected = role === 'admin' ? ['self', 'sale', 'pt', 'reception'] : ({ sm: ['self', 'sale'], pm: ['self', 'pt'], om: ['self', 'reception'] })[role] || ['self'];
    expect(list.body.tabs.map(tab => tab.id)).toEqual(expected);
  });

  test('private work is invisible even to admin, team leads and coworkers by ID or list', async () => {
    const sale = await createTestUserAndGetToken('sale');
    const admin = await createTestUserAndGetToken('admin');
    const sm = await createTestUserAndGetToken('sm');
    const coworker = await extraSale();
    const saved = await create(sale, { assigneeType: 'self', title: 'Nội dung riêng tư' }).expect(201);
    for (const actor of [admin, sm, coworker]) {
      const list = await request(app).get('/api/v1/team-tasks?tab=self').set(auth(actor)).expect(200);
      expect(list.body.data).toEqual([]);
      await request(app).put(`/api/v1/team-tasks/${saved.body.data._id}`).set(auth(actor)).send({ isCompleted: true }).expect(403);
      await request(app).delete(`/api/v1/team-tasks/${saved.body.data._id}`).set(auth(actor)).expect(403);
    }
    const team = await request(app).get('/api/v1/team-tasks?tab=sale').set(auth(sm)).expect(200);
    expect(team.body.data).toEqual([]);
    expect(team.body.members.find(member => String(member._id) === String(sale.user._id)).total).toBe(0);
  });

  test('sender and recipient see an assignment, only sender edits/deletes, recipient only checks done', async () => {
    const sm = await createTestUserAndGetToken('sm');
    const sale = await createTestUserAndGetToken('sale');
    const saved = await create(sm, { assigneeType: 'user', team: 'sale', assignedTo: sale.user._id }).expect(201);
    const taskId = saved.body.data._id;
    const sender = await request(app).get('/api/v1/team-tasks?tab=sale').set(auth(sm)).expect(200);
    const receiver = await request(app).get('/api/v1/team-tasks?tab=self').set(auth(sale)).expect(200);
    expect(sender.body.data[0].canEdit).toBe(true);
    expect(receiver.body.data[0].canEdit).toBe(false);
    await request(app).put(`/api/v1/team-tasks/${taskId}`).set(auth(sale)).send({ title: 'Không được sửa' }).expect(403);
    await request(app).delete(`/api/v1/team-tasks/${taskId}`).set(auth(sale)).expect(403);
    await request(app).put(`/api/v1/team-tasks/${taskId}`).set(auth(sale)).send({ isCompleted: true }).expect(200);
    await request(app).put(`/api/v1/team-tasks/${taskId}`).set(auth(sale)).send({ isCompleted: false }).expect(403);
    expect(String((await TeamTask.findById(taskId)).completedBy)).toBe(String(sale.user._id));
    await request(app).put(`/api/v1/team-tasks/${taskId}`).set(auth(sm)).send({ title: 'Người giao được sửa' }).expect(200);
    await request(app).delete(`/api/v1/team-tasks/${taskId}`).set(auth(sm)).expect(200);
    expect((await request(app).get('/api/v1/team-tasks?tab=self').set(auth(sale))).body.data).toEqual([]);
  });

  test('server rejects foreign team assignment even with fabricated client fields', async () => {
    const sm = await createTestUserAndGetToken('sm');
    const pt = await createTestUserAndGetToken('pt');
    const accountant = await createTestUserAndGetToken('accountant');
    for (const target of [pt, accountant]) await create(sm, { assigneeType: 'user', team: 'sale', assignedTo: target.user._id }).expect(403);
    await create(sm, { assigneeType: 'team', team: 'pt' }).expect(403);
    await create(accountant, { assigneeType: 'team', team: 'sale' }).expect(403);
    await request(app).get('/api/v1/team-tasks?tab=sale').set(auth(accountant)).expect(403);
    await request(app).get('/api/v1/team-tasks/assignees?team=pt').set(auth(sm)).expect(403);
  });

  test('admin assignment pickers and writes are restricted to the selected team, including its lead', async () => {
    const admin = await createTestUserAndGetToken('admin');
    const actors = {};
    for (const role of ['sm', 'pm', 'om', 'sale', 'pt', 'reception', 'accountant']) actors[role] = await createTestUserAndGetToken(role);
    for (const [team, roles] of [['sale', ['sale', 'sm']], ['pt', ['pt', 'pm']], ['reception', ['reception', 'om']]]) {
      const picker = await request(app).get(`/api/v1/team-tasks/assignees?team=${team}`).set(auth(admin)).expect(200);
      expect(picker.body.members.map(member => member.role).sort()).toEqual([...roles].sort());
      for (const [targetRole, actor] of Object.entries(actors)) {
        await create(admin, { assigneeType: 'user', team, assignedTo: actor.user._id }).expect(roles.includes(targetRole) ? 201 : 403);
      }
    }
    const accountant = await request(app).get('/api/v1/team-tasks?tab=self').set(auth(actors.accountant)).expect(200);
    expect(accountant.body.data).toEqual([]);
  });

  test('a shared team task completes once and records the first person under concurrent requests', async () => {
    const sm = await createTestUserAndGetToken('sm');
    const sale = await createTestUserAndGetToken('sale');
    const other = await extraSale();
    const saved = await create(sm, { assigneeType: 'team', team: 'sale' }).expect(201);
    const taskId = saved.body.data._id;
    const results = await Promise.all([sale, other].map(actor => request(app).put(`/api/v1/team-tasks/${taskId}`).set(auth(actor)).send({ isCompleted: true })));
    expect(results.map(result => result.status)).toEqual([200, 200]);
    const task = await TeamTask.findById(taskId);
    expect([String(sale.user._id), String(other.user._id)]).toContain(String(task.completedBy));
    const storedAt = task.completedAt;
    await request(app).put(`/api/v1/team-tasks/${taskId}`).set(auth(other)).send({ isCompleted: true }).expect(200);
    expect((await TeamTask.findById(taskId)).completedAt).toEqual(storedAt);
  });

  test('daily private tasks preserve privacy, reminder settings and separate per-day completion', async () => {
    const actor = await createTestUserAndGetToken('accountant');
    const admin = await createTestUserAndGetToken('admin');
    const saved = await create(actor, { assigneeType: 'self', repeat: 'daily', remindBeforeMinutes: 10 }).expect(201);
    expect(saved.body.data.repeat).toBe('daily');
    const template = await DailyTaskTemplate.findById(saved.body.data.dailyTemplate);
    expect(template.assigneeType).toBe('self');
    const tomorrow = new Date(Date.now() + 86400000);
    await Promise.all(Array.from({ length: 4 }, () => ensureDailyTeamTasks({ models: { TeamTask, DailyTaskTemplate }, user: actor.user, now: tomorrow })));
    const next = await TeamTask.findOne({ dailyTemplate: template._id, date: vietnamDay(tomorrow) });
    expect(next).toMatchObject({ assigneeType: 'self', remindBeforeMinutes: 10, isCompleted: false });
    expect(await TeamTask.countDocuments({ dailyTemplate: template._id })).toBe(2);
    const visible = await request(app).get(`/api/v1/team-tasks?tab=self&date=${vietnamDay(tomorrow)}`).set(auth(admin)).expect(200);
    expect(visible.body.data).toEqual([]);
  });

  test('automatic reminders use the deadline, respect disabled pre-reminders, and notify recipients only', async () => {
    const sm = await createTestUserAndGetToken('sm');
    const sale = await createTestUserAndGetToken('sale');
    const modelSet = { TeamTask, DailyTaskTemplate };
    const first = await TeamTask.create({ task: 'Nhắc theo cuối khung giờ', timeSlot: '09:00-10:00', date: '2026-11-15', assigneeType: 'user', createdBy: sm.user._id, assignedTo: sale.user._id, team: 'sale', remindBeforeMinutes: 15 });
    const disabled = await TeamTask.create({ task: 'Tắt nhắc trước', timeSlot: '10:00', date: '2026-11-15', assigneeType: 'self', createdBy: sale.user._id, remindBeforeMinutes: null });
    const feed = (user, now) => buildNotificationFeed({ models: modelSet, user, capabilities: { canReadTeamTasks: true }, now: new Date(now) });
    expect((await feed(sale.user, '2026-11-15T09:06:00+07:00')).notifications).toEqual([]);
    const upcoming = (await feed(sale.user, '2026-11-15T09:50:00+07:00')).notifications;
    expect(upcoming).toHaveLength(1);
    expect(String(upcoming[0].taskId)).toBe(String(first._id));
    expect((await feed(sm.user, '2026-11-15T09:50:00+07:00')).notifications).toEqual([]);
    const late = (await feed(sale.user, '2026-11-15T10:01:00+07:00')).notifications;
    expect(late.map(item => String(item.taskId)).sort()).toEqual([String(first._id), String(disabled._id)].sort());
    expect(late.every(item => item.severity === 'high')).toBe(true);
  });

  test('only sender can manually remind; each new reminder has a new persistent unread identity', async () => {
    const sm = await createTestUserAndGetToken('sm');
    const sale = await createTestUserAndGetToken('sale');
    const saved = await create(sm, { assigneeType: 'user', assignedTo: sale.user._id, team: 'sale', date: '2026-01-01' }).expect(201);
    const route = `/api/v1/team-tasks/${saved.body.data._id}/remind`;
    await request(app).post(route).set(auth(sale)).expect(403);
    await request(app).post(route).set(auth(sm)).expect(200);
    await request(app).post(route).set(auth(sm)).expect(429);
    const response = await request(app).get('/api/v1/notifications').set(auth(sale)).expect(200);
    expect(response.body.notifications.some(item => item.id.includes(':manual:') && !item.readAt)).toBe(true);
  });
});
