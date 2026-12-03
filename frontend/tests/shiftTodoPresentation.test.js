import test from 'node:test';
import assert from 'node:assert/strict';
import { todoTabs, taskTimeState, taskDuration, todoTaskGroup, taskInitials, taskAssigneeTeam, normalizeTaskTimeSlot, taskDeadlineMs } from '../src/utils/shiftTodoPresentation.js';
test('tabs match the specification and reception alias', () => {
  assert.deepEqual(todoTabs('admin').map(tab => tab.id), ['self', 'sale', 'pt', 'reception']);
  assert.deepEqual(todoTabs('sm').map(tab => tab.id), ['self', 'sale']);
  for (const role of ['accountant', 'sale', 'pt', 'recep']) assert.deepEqual(todoTabs(role).map(tab => tab.id), ['self']);
});
test('time status uses the end of a range, rather than locking five minutes after start', () => {
  const task = { timeSlot: '09:00-10:00', date: '2026-11-30', isCompleted: false };
  assert.equal(taskTimeState(task, +new Date('2026-11-30T09:06:00+07:00')).overdue, false);
  assert.equal(taskTimeState(task, +new Date('2026-11-30T10:25:00+07:00')).overdue, true);
  assert.equal(taskTimeState({ ...task, isCompleted: true }, +new Date('2026-11-30T10:25:00+07:00')).overdue, false);
  assert.equal(taskDuration(-25), '25 phút');
  assert.equal(todoTaskGroup(task), 'Buổi sáng');
  assert.equal(todoTaskGroup({ timeSlot: '14:00' }), 'Buổi chiều');
  assert.equal(taskInitials('Minh Anh'), 'MA');
});

test('task notifications open the recipient personal tab on the task date', async () => {
  const { getNotificationMeta } = await import('../src/utils/notificationPresentation.js');
  assert.equal(getNotificationMeta({ type: 'team_task', date: '2026-07-18' }).path, '/?openTasks=true&taskDate=2026-07-18&taskTab=self');
});

test('flexible hours and suffix spacing normalize without shifting morning to evening', () => {
  for (const value of ['8-9', '8 -9', '8- 9', '8 - 9', '8 h - 9 h']) {
    assert.equal(normalizeTaskTimeSlot(value), '08:00-09:00');
    assert.equal(taskDeadlineMs({ date: '2026-11-30', timeSlot: value }), +new Date('2026-11-30T09:00:00+07:00'));
  }
  assert.equal(normalizeTaskTimeSlot('16 - 17 h'), '16:00-17:00');
  assert.equal(normalizeTaskTimeSlot('8h30 - 9h45'), '08:30-09:45');
  assert.equal(normalizeTaskTimeSlot('25-26'), null);
});

test('individual assignees belong only to the selected team', () => {
  for (const [role, team] of [['sale','sale'], ['sm','sale'], ['pt','pt'], ['pm','pt'], ['reception','reception'], ['recep','reception'], ['om','reception']]) assert.equal(taskAssigneeTeam(role), team);
  assert.equal(taskAssigneeTeam('accountant'), undefined);
  assert.equal(taskAssigneeTeam('admin'), undefined);
});
