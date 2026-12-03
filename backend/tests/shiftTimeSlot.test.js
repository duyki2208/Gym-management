const { normalizeTimeSlot, taskDeadline } = require('../services/teamTaskLifecycle');
const request = require('supertest');
const app = require('../server');
const { createTestUserAndGetToken } = require('./testSetup');
const { buildNotificationFeed } = require('../services/notificationFeedService');
const TeamTask = require('../models/TeamTask');
const DailyTaskTemplate = require('../models/DailyTaskTemplate');

describe('Flexible shift time input', () => {
  test.each(['8-9', '8 -9', '8- 9', '8 - 9', '8 h - 9 h', '08 – 09'])('%s always means eight to nine in the morning', input => {
    expect(normalizeTimeSlot(input)).toBe('08:00-09:00');
    expect(taskDeadline({ date: '2026-11-30', timeSlot: input })).toEqual(new Date('2026-11-30T09:00:00+07:00'));
  });
  test.each(['16 - 17 h', '16-17h', '16 h - 17 h', '16 -17 H'])('%s uses 24-hour afternoon time', input => {
    expect(normalizeTimeSlot(input)).toBe('16:00-17:00');
    expect(taskDeadline({ date: '2026-11-30', timeSlot: input })).toEqual(new Date('2026-11-30T17:00:00+07:00'));
  });
  test.each([['8', '08:00'], ['8 h', '08:00'], ['8:30 - 9:45', '08:30-09:45'], ['8h30 - 9h45', '08:30-09:45'], ['23 - 1 h', '23:00-01:00']])('also normalizes %s', (input, expected) => {
    expect(normalizeTimeSlot(input)).toBe(expected);
  });
  test.each(['25-26', '8:75-9', '8-9-10', 'abc8-9', '-8', '8-', '', '123-9'])('rejects invalid or ambiguous input %s', input => {
    expect(normalizeTimeSlot(input)).toBeNull();
  });
  test('short-form input is stored canonically and reminders use nine AM as the deadline', async () => {
    const actor = await createTestUserAndGetToken('sale');
    const response = await request(app).post('/api/v1/team-tasks').set('Authorization', `Bearer ${actor.token}`).send({ task: 'Việc buổi sáng', timeSlot: '8 - 9', assigneeType: 'self', date: '2026-11-15', remindBeforeMinutes: 15 }).expect(201);
    expect(response.body.data.timeSlot).toBe('08:00-09:00');
    const feed = now => buildNotificationFeed({ models: { TeamTask, DailyTaskTemplate }, user: actor.user, capabilities: { canReadTeamTasks: true }, now: new Date(now) });
    expect((await feed('2026-11-15T08:30:00+07:00')).notifications).toEqual([]);
    const reminder = (await feed('2026-11-15T08:45:00+07:00')).notifications;
    expect(reminder).toHaveLength(1);
    expect(reminder[0].severity).toBe('medium');
    expect((await feed('2026-11-15T09:01:00+07:00')).notifications[0].severity).toBe('high');
  });
});
