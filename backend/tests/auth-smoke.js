import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const api = 'http://127.0.0.1:5000/api/v1/';
const email = 'auth-' + randomUUID() + '@example.test';
const password = 'Integration-credential-52';
const csrf = { 'X-Placement-Request': 'browser', Origin: 'http://localhost:5173' };
const post = (path, body, headers = {}) => fetch(api + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const bearer = accessToken => ({ Authorization: 'Bearer ' + accessToken });
const auth = async response => {
  assert.equal(response.status, 200);
  const cookie = response.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  assert.match(cookie, /Path=\/api\/v1\/auth/i);
  const { data } = await response.json();
  assert.equal(data.refreshToken, undefined);
  return { cookie: cookie.split(';')[0], accessToken: data.accessToken };
};
assert.equal((await post('student/register', { name: 'Auth Test Student', email, password })).status, 401);
const adminEmail = 'auth-admin-' + randomUUID() + '@example.test';
execFileSync(process.execPath, ['src/scripts/bootstrap-admin.js'], {
  env: { ...process.env, BOOTSTRAP_ADMIN_EMAIL: adminEmail, BOOTSTRAP_ADMIN_PASSWORD: password },
});
const creator = await auth(await post('auth/login', { email: adminEmail, password }, csrf));
assert.equal((await post('admin/users', { name: 'Auth Test Student', email, password, role: 'STUDENT' },
  bearer(creator.accessToken))).status, 201);
const mismatch = await post('auth/login', { email, password, portalRole: 'ADMIN' }, csrf);
assert.equal(mismatch.status, 403);
assert.equal(mismatch.headers.get('set-cookie'), null);
assert.equal((await mismatch.json()).code, 'PORTAL_ROLE_MISMATCH');
const first = await auth(await post('auth/login', { email, password, portalRole: 'STUDENT' }, csrf));
assert.equal((await post('auth/refresh', undefined, { Cookie: first.cookie })).status, 403);
assert.equal((await post('auth/refresh', undefined, { ...csrf, Origin: 'https://untrusted.example.test', Cookie: first.cookie })).status, 403);
const second = await auth(await post('auth/refresh', undefined, { ...csrf, Cookie: first.cookie }));
assert.notEqual(first.cookie, second.cookie);
assert.equal((await post('auth/refresh', undefined, { ...csrf, Cookie: first.cookie })).status, 401);
assert.equal((await post('auth/logout', undefined, { ...csrf, Cookie: second.cookie })).status, 200);
assert.equal((await fetch(api + 'auth/me', { headers: bearer(second.accessToken) })).status, 401);
assert.equal((await post('auth/refresh', undefined, { ...csrf, Cookie: second.cookie })).status, 401);

const beforeReset = await auth(await post('auth/login', { email, password }, csrf));
const resetRequest = await post('auth/forgot-password', { email }, csrf);
const unknownRequest = await post('auth/forgot-password', { email: 'unknown-' + email }, csrf);
assert.equal(resetRequest.status, 200);
assert.deepEqual(await resetRequest.json(), await unknownRequest.json());
let resetToken;
const directory = process.env.RESET_OUTBOX_DIRECTORY || '/tmp/placement-reset-outbox';
for (let attempt = 0; attempt < 30 && !resetToken; attempt += 1) {
  for (const file of await readdir(directory).catch(() => [])) {
    const contents = await readFile(join(directory, file), 'utf8');
    if (!contents) continue;
    const delivery = JSON.parse(contents);
    if (delivery.email === email) resetToken = new URLSearchParams(new URL(delivery.link).hash.slice(1)).get('reset');
  }
  if (!resetToken) await wait(100);
}
assert.ok(resetToken);
const replacement = 'Reset-integration-password-62';
assert.equal((await post('auth/reset-password', { token: resetToken, password: replacement }, csrf)).status, 200);
assert.equal((await post('auth/reset-password', { token: resetToken, password }, csrf)).status, 400);
assert.equal((await fetch(api + 'auth/me', { headers: bearer(beforeReset.accessToken) })).status, 401);
assert.equal((await post('auth/refresh', undefined, { ...csrf, Cookie: beforeReset.cookie })).status, 401);
assert.equal((await post('auth/login', { email, password }, csrf)).status, 401);
await auth(await post('auth/login', { email, password: replacement }, csrf));
console.log('Auth smoke test passed: cookie flags, origin and header checks, rotation, replay rejection, logout and reset.');
