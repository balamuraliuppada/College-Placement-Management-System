import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const suffix = randomUUID();
const password = 'Integration-test-credential-42';
const email = `admin-${suffix}@example.test`;
execFileSync(process.execPath, ['src/scripts/bootstrap-admin.js'], {
  env: { ...process.env, BOOTSTRAP_ADMIN_EMAIL: email, BOOTSTRAP_ADMIN_PASSWORD: password },
  stdio: 'inherit',
});

async function api(path, { method = 'GET', body, token, status = 200 } = {}) {
  const response = await fetch('http://127.0.0.1:5000/api/v1' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  assert.equal(response.status, status, JSON.stringify(result));
  return result.data;
}

await api('/admin/users', { status: 401 });
await api('/auth/login', { method: 'POST', body: { email, password: 'wrong-password' }, status: 401 });
const admin = await api('/auth/login', { method: 'POST', body: { email, password } });
const token = admin.accessToken;
assert.equal(admin.user.role, 'ADMIN');
assert.equal(admin.user.passwordHash, undefined);
await api('/admin/users/' + admin.user._id, { method: 'PATCH', token, body: { active: false }, status: 404 });

const body = { name: 'Placement Officer', email: `officer-${suffix}@example.test`, password, role: 'PLACEMENT_OFFICER' };
await api('/admin/users', { method: 'POST', token, body: { ...body, role: 'ADMIN' }, status: 400 });
const officer = await api('/admin/users', { method: 'POST', token, body, status: 201 });
await api('/admin/users', { method: 'POST', token, body, status: 409 });
const officerLogin = await api('/auth/login', { method: 'POST', body });
await api('/admin/users', { token: officerLogin.accessToken, status: 403 });
const filtered = await api('/admin/users?role=PLACEMENT_OFFICER&active=true&search=' + suffix, { token });
assert.equal(filtered.total, 1);
await api('/admin/users/' + officer._id, { method: 'PATCH', token, body: { active: false } });
await api('/auth/me', { token: officerLogin.accessToken, status: 401 });

const department = { name: 'Computer Science', code: 'CS-' + suffix.slice(0, 8) };
const created = await api('/admin/departments', { method: 'POST', token, body: department, status: 201 });
await api('/admin/departments', { method: 'POST', token, body: department, status: 409 });
const archived = await api('/admin/departments/' + created._id, {
  method: 'PUT', token, body: { ...department, archived: true },
});
assert.equal(archived.archived, true);
await api('/admin/academic-batches', { method: 'POST', token, body: { admissionYear: 2026, graduationYear: 2025 }, status: 400 });
const year = 1900 + (parseInt(suffix.slice(0, 6), 16) % 290);
const batch = await api('/admin/academic-batches', { method: 'POST', token,
  body: { admissionYear: year, graduationYear: year + 4 }, status: 201 });
assert.equal(batch.active, true);


const resetBody = { ...body, email: `reset-${suffix}@example.test` };
const resetUser = await api('/admin/users', { method: 'POST', token, body: resetBody, status: 201 });
const oldLogin = await api('/auth/login', { method: 'POST', body: resetBody });
const newPassword = 'Replacement-password-42';
await api('/admin/users/' + resetUser._id + '/password', {
  method: 'POST', token, body: { password: newPassword },
});
await api('/auth/me', { token: oldLogin.accessToken, status: 401 });
await api('/auth/login', { method: 'POST', body: resetBody, status: 401 });
await api('/auth/login', { method: 'POST', body: { ...resetBody, password: newPassword } });

const settings = { collegeName: 'Test Engineering College', contactEmail: 'cell@example.test',
  placementPolicy: 'Only verified students can apply.', allowMultipleOffers: false };
await api('/admin/settings', { method: 'PUT', token, body: settings });
assert.equal((await api('/admin/settings', { token })).collegeName, settings.collegeName);
await api('/admin/profile', { method: 'PATCH', token, body: { name: 'Placement Administrator' } });
assert.equal((await api('/auth/me', { token })).name, 'Placement Administrator');
const dashboard = await api('/admin/dashboard', { token });
assert.ok(dashboard.departments > 0);
assert.ok(dashboard.groups.some(group => group._id === 'PLACEMENT_OFFICER'));
const activity = await api('/admin/audit-logs?limit=20', { token });
assert.ok(activity.records.some(record => record.action === 'Reset managed account password'));
assert.ok(activity.records.every(record => !JSON.stringify(record).includes(newPassword)));

console.log('Administration API smoke test passed.');
