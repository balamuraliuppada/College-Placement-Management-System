import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/database.js';
import { User } from '../src/models/administration.js';
import { Company, PlacementDrive } from '../src/models/placement.js';
import { Application, Interview } from '../src/models/recruitment.js';
import { Student } from '../src/models/students.js';

const action = process.argv[2];
assert.ok(['upload', 'check'].includes(action));
const password = process.env.DEMO_SEED_PASSWORD;
assert.ok(password);
const response = await fetch('http://127.0.0.1:5000/api/v1/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'student@placement-demo.example.test', password }),
});
assert.equal(response.status, 200);
const { data: { accessToken } } = await response.json();
const headers = { Authorization: 'Bearer ' + accessToken };
const pdf = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n';
const endpoint = 'http://127.0.0.1:5000/api/v1/files/me/resume';
if (action === 'upload') {
  const body = new FormData();
  body.set('resume', new Blob([pdf], { type: 'application/pdf' }), 'resume.pdf');
  const upload = await fetch(endpoint, { method: 'PUT', headers, body });
  assert.equal(upload.status, 200, await upload.text());
}
const download = await fetch(endpoint, { headers });
assert.equal(download.status, 200);
assert.equal(await download.text(), pdf);

try {
  await connectDatabase();
  const accounts = await User.find({ email: /@placement-demo\.example\.test$/, role: 'STUDENT' }).distinct('_id');
  const companies = await Company.find({ contactEmail: /@placement-demo\.example\.test$/ }).distinct('_id');
  const drives = await PlacementDrive.find({ company: { $in: companies } }).distinct('_id');
  const applications = await Application.find({ drive: { $in: drives } }).distinct('_id');
  assert.equal(accounts.length, 100);
  assert.equal(await Student.countDocuments({ user: { $in: accounts } }), 100);
  assert.equal(companies.length, 15);
  assert.equal(drives.length, 20);
  assert.equal(applications.length, 120);
  assert.ok(await Interview.countDocuments({ application: { $in: applications } }) > 0);
} finally {
  await mongoose.disconnect();
}
console.log('Seed counts and private resume bytes verified (' + action + ').');
