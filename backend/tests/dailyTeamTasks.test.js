const request = require('supertest');
const mongoose = require('mongoose');
require('../models/Counter');
const app = require('../server');
const { createTestUserAndGetToken } = require('./testSetup');
const TeamTask = require('../models/TeamTask');
const DailyTaskTemplate = require('../models/DailyTaskTemplate');
const User = require('../models/User');
const { ensureDailyTeamTasks, dailyTaskId } = require('../services/dailyTeamTaskService');
const { vietnamDay } = require('../services/teamTaskLifecycle');
const models = { TeamTask, DailyTaskTemplate };

describe('Daily shift notes', () => {
  test('manager creates one daily team task, subsequent days have independent completion', async () => {
    const { token, user } = await createTestUserAndGetToken('sm');
    const response = await request(app).post('/api/v1/team-tasks/daily').set('Authorization', `Bearer ${token}`)
      .send({ team: 'sale', timeSlot: '09:00-10:00', task: 'Kiểm tra khách cần liên hệ', assignedTo: null }).expect(201);
    const template = response.body.template;
    const today = vietnamDay();
    const first = await TeamTask.findOne({ dailyTemplate: template._id, date: today });
    expect(first.team).toBe('sale');
    expect(first.assignedTo).toBeNull();
    expect(String(first.createdBy)).toBe(String(user._id));
    await TeamTask.updateOne({ _id: first._id }, { $set: { isCompleted: true, status: 'completed' } });
    const tomorrow = new Date(Date.now() + 86400000);
    await ensureDailyTeamTasks({ models, teams: ['sale'], now: tomorrow });
    const next = await TeamTask.findOne({ dailyTemplate: template._id, date: vietnamDay(tomorrow) });
    expect(next.isCompleted).toBe(false);
    expect(next.status).toBe('pending');
    expect(await TeamTask.countDocuments({ dailyTemplate: template._id })).toBe(2);
  });

  test('concurrent generators do not create duplicate daily tasks', async () => {
    const { user } = await createTestUserAndGetToken('admin');
    const template = await DailyTaskTemplate.create({ team: 'pt', task: 'Dọn dụng cụ', timeSlot: '15:00-16:00', createdBy: user._id, startDate: '2026-01-01' });
    const now = new Date('2026-11-30T17:00:00Z');
    await Promise.all(Array.from({ length: 8 }, () => ensureDailyTeamTasks({ models, teams: ['pt'], now })));
    expect(await TeamTask.countDocuments({ dailyTemplate: template._id })).toBe(1);
    const task = await TeamTask.findOne({ dailyTemplate: template._id });
    expect(task.date).toBe('2026-12-01');
    const originalUpdatedAt = task.updatedAt;
    await ensureDailyTeamTasks({ models, teams: ['pt'], now: new Date(+now + 60000) });
    expect((await TeamTask.findById(task._id)).updatedAt).toEqual(originalUpdatedAt);
    expect(String(task._id)).toBe(String(dailyTaskId(template._id, '2026-12-01')));
  });

  test('individual assignment stays with the selected employee; another department cannot be assigned', async () => {
    const manager = await createTestUserAndGetToken('pm');
    const pt = await createTestUserAndGetToken('pt');
    const sale = await createTestUserAndGetToken('sale');
    const auth = { Authorization: `Bearer ${manager.token}` };
    await request(app).post('/api/v1/team-tasks/daily').set(auth).send({ team: 'pt', timeSlot: '09:00-10:00', task: 'Kiểm tra dụng cụ', assignedTo: sale.user._id }).expect(403);
    const result = await request(app).post('/api/v1/team-tasks/daily').set(auth).send({ team: 'pt', timeSlot: '09:00-10:00', task: 'Chuẩn bị lịch tập', assignedTo: pt.user._id }).expect(201);
    const task = await TeamTask.findOne({ dailyTemplate: result.body.template._id });
    expect(String(task.assignedTo)).toBe(String(pt.user._id));
    await User.updateOne({ _id: pt.user._id }, { $set: { isActive: false } });
    await request(app).post('/api/v1/team-tasks').set(auth).send({ timeSlot: '09:00-10:00', task: 'Không giao nhân viên nghỉ', assignedTo: pt.user._id }).expect(403);
  });

  test('stopping a template preserves today and prevents creating a task tomorrow', async () => {
    const { token } = await createTestUserAndGetToken('admin');
    const auth = { Authorization: `Bearer ${token}` };
    const created = await request(app).post('/api/v1/team-tasks/daily').set(auth).send({ team: 'reception', timeSlot: '09:00-10:00', task: 'Bàn giao quầy' }).expect(201);
    await request(app).patch(`/api/v1/team-tasks/daily/${created.body.template._id}/stop`).set(auth).expect(200);
    await ensureDailyTeamTasks({ models, teams: ['reception'], now: new Date(Date.now() + 86400000) });
    expect(await TeamTask.countDocuments({ dailyTemplate: created.body.template._id })).toBe(1);
    const list = await request(app).get('/api/v1/team-tasks/daily?team=reception').set(auth).expect(200);
    expect(list.body.templates).toEqual([]);
  });

  test('staff cannot create routines, team managers cannot inspect or stop another team routine', async () => {
    const admin = await createTestUserAndGetToken('admin');
    const sm = await createTestUserAndGetToken('sm');
    const sale = await createTestUserAndGetToken('sale');
    const created = await request(app).post('/api/v1/team-tasks/daily').set('Authorization', `Bearer ${admin.token}`).send({ team: 'pt', timeSlot: '09:00-10:00', task: 'PT daily' }).expect(201);
    await request(app).post('/api/v1/team-tasks/daily').set('Authorization', `Bearer ${sale.token}`).send({ team: 'sale', timeSlot: '09:00-10:00', task: 'Không được tạo' }).expect(403);
    await request(app).get('/api/v1/team-tasks/daily?team=pt').set('Authorization', `Bearer ${sm.token}`).expect(403);
    await request(app).patch(`/api/v1/team-tasks/daily/${created.body.template._id}/stop`).set('Authorization', `Bearer ${sm.token}`).expect(403);
  });

  test('reading dashboard or notifications recreates today after restart without generating past days', async () => {
    const { token, user } = await createTestUserAndGetToken('admin');
    const template = await DailyTaskTemplate.create({ team: 'sale', task: 'Công việc định kỳ', timeSlot: '00:00-01:00', createdBy: user._id, startDate: '2026-01-01' });
    await request(app).get('/api/v1/dashboard').set('Authorization', `Bearer ${token}`).expect(200);
    expect(await TeamTask.countDocuments({ dailyTemplate: template._id })).toBe(1);
    const task = await TeamTask.findOne({ dailyTemplate: template._id });
    expect(task.date).toBe(vietnamDay());
    await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${token}`).expect(200);
    expect(await TeamTask.countDocuments({ dailyTemplate: template._id })).toBe(1);
  });

  test('template collection is registered on the request branch connection', () => {
    const { dailyTaskTemplateSchema } = require('../models/schemas/branchSchemas');
    const branch = mongoose.connection.useDb('daily_task_isolation_test');
    const template = branch.model('DailyTaskTemplate', dailyTaskTemplateSchema);
    expect(template.db.name).toBe('daily_task_isolation_test');
    expect(template.db).not.toBe(DailyTaskTemplate.db);
  });
});
