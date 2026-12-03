const request = require('supertest');
const app = require('../server');
const Setting = require('../models/Setting');
const { createTestUserAndGetToken } = require('./testSetup');
const { ROLE_PERMISSIONS, PERMISSIONS, AUTHORIZATION_POLICY_VERSION, resolveRolePermissionsFromSetting } = require('../middleware/permissions');

describe('account role matrix', () => {
  test('department defaults are separate and staff is not a supported role', () => {
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual(['admin','manager','sm','pm','om','accountant','sale','pt','reception'].sort());
    expect(ROLE_PERMISSIONS.sm).not.toBe(ROLE_PERMISSIONS.manager);
    expect(ROLE_PERMISSIONS.sm).toContain(PERMISSIONS.KPI_READ_ALL);
    expect(ROLE_PERMISSIONS.pm).toContain(PERMISSIONS.KPI_MANAGE);
    expect(ROLE_PERMISSIONS.pm).not.toContain(PERMISSIONS.INVENTORY_READ);
    expect(ROLE_PERMISSIONS.sm).not.toContain(PERMISSIONS.REPORT_READ_ALL);
    expect(ROLE_PERMISSIONS.om).toContain(PERMISSIONS.INVENTORY_READ);
    expect(ROLE_PERMISSIONS.om).not.toContain(PERMISSIONS.KPI_READ_ALL);
  });
  test('old manager overrides never leak into department leads', () => {
    const old = { rolePermissionsVersion: 4, rolePermissions: { manager: ['*'], sm: ROLE_PERMISSIONS.manager, pm: ROLE_PERMISSIONS.manager } };
    expect(resolveRolePermissionsFromSetting('sm', old)).toEqual(ROLE_PERMISSIONS.sm);
    expect(resolveRolePermissionsFromSetting('pm', old)).toEqual(ROLE_PERMISSIONS.pm);
    expect(resolveRolePermissionsFromSetting('om', old)).toEqual(ROLE_PERMISSIONS.om);
    expect(resolveRolePermissionsFromSetting('staff', old)).toEqual([]);
  });
  test('current-version explicit denials are preserved', () => {
    expect(resolveRolePermissionsFromSetting('sm', { rolePermissionsVersion: AUTHORIZATION_POLICY_VERSION, rolePermissions: { sm: [] } })).toEqual([]);
    expect(resolveRolePermissionsFromSetting('admin', { rolePermissions: { admin: [] } })).toEqual(['*']);
  });
  test('todo policy upgrade preserves version-five denials and only adds accountant personal access', () => {
    expect(resolveRolePermissionsFromSetting('sm', { rolePermissionsVersion: 5, rolePermissions: { sm: [] } })).toEqual([]);
    const upgraded = resolveRolePermissionsFromSetting('accountant', { rolePermissionsVersion: 5, rolePermissions: { accountant: [PERMISSIONS.SETTINGS_READ] } });
    expect(upgraded).toEqual(expect.arrayContaining([PERMISSIONS.SETTINGS_READ, PERMISSIONS.TEAM_TASK_READ, PERMISSIONS.TEAM_TASK_COMPLETE]));
    expect(upgraded).not.toContain(PERMISSIONS.TEAM_TASK_MANAGE);
  });
  test('settings returns and persists the same effective matrix for all eight editable roles', async () => {
    const admin = await createTestUserAndGetToken('admin');
    const auth = { Authorization: `Bearer ${admin.token}` };
    await Setting.create({ rolePermissionsVersion: 4, rolePermissions: { manager: ROLE_PERMISSIONS.manager } });
    const loaded = await request(app).get('/api/v1/settings').set(auth);
    expect(loaded.status).toBe(200);
    expect(Object.keys(loaded.body.data.rolePermissions)).toHaveLength(8);
    expect(loaded.body.data.rolePermissions.sm).toEqual(ROLE_PERMISSIONS.sm);
    expect(loaded.body.data.defaultRolePermissions.pm).toEqual(ROLE_PERMISSIONS.pm);
    const matrix = { ...loaded.body.data.rolePermissions, sm: [PERMISSIONS.NOTIFICATION_READ] };
    const saved = await request(app).put('/api/v1/settings').set(auth).send({ rolePermissions: matrix });
    expect(saved.status).toBe(200);
    const session = await createTestUserAndGetToken('sm');
    const denied = await request(app).get('/api/v1/kpi/leaderboard').set('Authorization', `Bearer ${session.token}`);
    // A board is not an authorization shortcut for reading another member's individual KPI.
    const forbidden = await request(app).get(`/api/v1/kpi/${admin.user._id}`).set('Authorization', `Bearer ${session.token}`);
    expect(forbidden.status).toBe(403);
    expect((await Setting.findOne()).rolePermissionsVersion).toBe(AUTHORIZATION_POLICY_VERSION);
    expect(denied.status).toBe(403);
    const reloaded = await request(app).get('/api/v1/settings').set(auth);
    expect(reloaded.body.data.rolePermissions.sm).toEqual([PERMISSIONS.NOTIFICATION_READ]);
    expect(reloaded.body.data.rolePermissions.pm).toEqual(ROLE_PERMISSIONS.pm);
  });
  test('matrix rejects retired roles, unknown permission names and wildcard escalation', async () => {
    const admin = await createTestUserAndGetToken('admin');
    for (const matrix of [{ staff: [] }, { sm: ['*'] }, { pm: ['invented.permission'] }]) {
      const response = await request(app).put('/api/v1/settings').set('Authorization', `Bearer ${admin.token}`).send({ rolePermissions: matrix });
      expect(response.status).toBe(400);
    }
  });
  test('SM and PM cannot read or set KPI targets across departments', async () => {
    const sm = await createTestUserAndGetToken('sm');
    const pm = await createTestUserAndGetToken('pm');
    const pt = await createTestUserAndGetToken('pt');
    const sale = await createTestUserAndGetToken('sale');
    for (const [actor, target] of [[sm,pt],[pm,sale]]) {
      const header = { Authorization: `Bearer ${actor.token}` };
      const read = await request(app).get(`/api/v1/kpi/${target.user._id}`).set(header);
      expect(read.status).toBe(403);
      const write = await request(app).post('/api/v1/kpi/target').set(header).send({ staffId: String(target.user._id), month: 11, year: 2026, ptSessionTarget: 10 });
      expect(write.status).toBe(403);
    }
    const ownTeam = await request(app).get(`/api/v1/kpi/${pt.user._id}`).set('Authorization', `Bearer ${pm.token}`);
    expect(ownTeam.status).toBe(200);
  });
});
