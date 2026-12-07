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
const existingBatches = await api('/admin/academic-batches', { token });
const takenYears = new Set(existingBatches.filter(record => record.graduationYear === record.admissionYear + 4)
  .map(record => record.admissionYear));
const year = Array.from({ length: 297 }, (_, offset) => 1900 + offset).find(value => !takenYears.has(value));
const batch = year === undefined ? existingBatches.find(record => record.active) : await api('/admin/academic-batches', {
  method: 'POST', token, body: { admissionYear: year, graduationYear: year + 4 }, status: 201,
});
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

// Reuse the accounts and academic fixtures created earlier in this isolated test.
await api('/admin/users/' + officer._id, { method: 'PATCH', token, body: { active: true } });
await api('/auth/me', { token: officerLogin.accessToken, status: 401 });
const officerToken = (await api('/auth/login', { method: 'POST', body })).accessToken;
async function recruiterAccount(prefix) {
  const credentials = { name: 'Campus Recruiter', email: prefix + suffix + '@example.test', password, role: 'RECRUITER' };
  const user = await api('/admin/users', { method: 'POST', token, body: credentials, status: 201 });
  const session = await api('/auth/login', { method: 'POST', body: credentials });
  return { user, token: session.accessToken };
}
const recruiter = await recruiterAccount('recruiter-');
const outsider = await recruiterAccount('outsider-');
const companyData = { name: 'Fictional Engineering ' + suffix, industry: 'Technology', contactEmail: 'careers@example.test', recruiter: recruiter.user._id };
await api('/placement/companies', { method: 'POST', token: recruiter.token, body: companyData, status: 403 });
const company = await api('/placement/companies', { method: 'POST', token: officerToken, body: companyData, status: 201 });
assert.equal(company.nameKey, undefined);
assert.equal((await api('/placement/companies', { token: outsider.token })).total, 0);
const future = days => new Date(Date.now() + days * 86400000).toISOString();
const driveBody = {
  company: company._id, title: 'Software Engineer', description: 'Build test engineering tools.',
  location: 'Hyderabad', employmentType: 'FULL_TIME', salaryLpa: 8, vacancies: 2,
  departments: [], batches: [batch._id], minCgpa: 7, maxBacklogs: 0, minSsc: 65,
  minIntermediate: 65, skills: ['JavaScript'], rounds: ['Technical interview'],
  opensAt: future(1), deadline: future(5), driveDate: future(6),
};
await api('/placement/drives', { method: 'POST', token: outsider.token, body: driveBody, status: 400 });
await api('/placement/drives', { method: 'POST', token: recruiter.token, body: { ...driveBody, departments: [created._id] }, status: 400 });
await api('/placement/drives', { method: 'POST', token: recruiter.token, body: { ...driveBody, opensAt: future(7) }, status: 400 });
const drive = await api('/placement/drives', { method: 'POST', token: recruiter.token, body: driveBody, status: 201 });
const drivePath = '/placement/drives/' + drive._id;
const transition = (status, token, expected = 200) => api(drivePath + '/transition',
  { method: 'POST', token, body: { status }, status: expected });
await api(drivePath, { token: outsider.token, status: 404 });
await transition('PUBLISHED', officerToken, 409);
await transition('SUBMITTED', recruiter.token);
await transition('APPROVED', recruiter.token, 403);
await transition('APPROVED', officerToken);
await transition('PUBLISHED', officerToken);
await transition('PUBLISHED', officerToken, 409);
assert.ok((await api('/placement/drives?status=PUBLISHED', { token: officerToken })).records.some(record => record._id === drive._id));
await transition('CLOSED', officerToken);
await api('/placement/companies/' + company._id + '/archive', {
  method: 'PATCH', token: officerToken, body: { archived: true },
});
await api('/placement/drives', { method: 'POST', token: recruiter.token, body: driveBody, status: 400 });
console.log('Placement API smoke test passed.');

const studentCredentials = { name: 'Placement Student', email: 'student-' + suffix + '@example.test', password, role: 'STUDENT' };
const studentUser = await api('/admin/users', { method: 'POST', token, body: studentCredentials, status: 201 });
const studentToken = (await api('/auth/login', { method: 'POST', body: studentCredentials })).accessToken;
await api('/officer/dashboard', { token: studentToken, status: 403 });
const activeDepartment = await api('/admin/departments', { method: 'POST', token, body: { name: 'Electronics', code: 'EC-' + suffix.slice(0, 8) }, status: 201 });
const academic = { user: studentUser._id, rollNumber: 'TEST-' + suffix.slice(0, 8), department: activeDepartment._id,
  batch: batch._id, cgpa: 8, backlogs: 0, ssc: 85, intermediate: 82, skills: ['javascript'] };
const profile = await api('/officer/students', { method: 'POST', token: officerToken, body: academic, status: 201 });
assert.equal(profile.verification, 'PENDING');
await api('/officer/students/' + profile._id + '/review', { method: 'POST', token: officerToken, body: { verification: 'REJECTED' }, status: 400 });
await api('/officer/students/' + profile._id + '/review', { method: 'POST', token: officerToken, body: { verification: 'VERIFIED' } });
const students = await api('/officer/students?verification=VERIFIED&minCgpa=8&maxBacklogs=0&search=' + academic.rollNumber, { token: officerToken });
assert.equal(students.total, 1);
const csvResponse = await fetch('http://127.0.0.1:5000/api/v1/officer/students.csv?search=' + academic.rollNumber,
  { headers: { Authorization: 'Bearer ' + officerToken } });
assert.equal(csvResponse.status, 200);
assert.ok((await csvResponse.text()).includes(academic.rollNumber.toUpperCase()));
await api('/officer/announcements', { method: 'POST', token: officerToken,
  body: { title: 'Placement briefing', body: 'Review the academic criteria before applying.', audience: 'STUDENT' }, status: 201 });

await api('/placement/companies/' + company._id + '/archive', {
  method: 'PATCH', token: officerToken, body: { archived: false },
});
const openDrive = await api('/placement/drives', { method: 'POST', token: officerToken,
  body: { ...driveBody, opensAt: future(-1), departments: [activeDepartment._id] }, status: 201 });
await api('/placement/drives/' + openDrive._id + '/transition', { method: 'POST', token: officerToken, body: { status: 'PUBLISHED' } });
const eligible = await api('/officer/drives/' + openDrive._id + '/eligibility?search=' + academic.rollNumber, { token: officerToken });
assert.ok(eligible.records.some(record => record.rollNumber === academic.rollNumber.toUpperCase() && record.eligible));
const apply = status => api('/recruitment/drives/' + openDrive._id + '/apply', { method: 'POST', token: studentToken, status });
const application = await apply(201);
await apply(409);
await api('/recruitment/applications/' + application._id + '/status', {
  method: 'POST', token: officerToken, body: { status: 'SHORTLISTED' },
});
await api('/recruitment/applications/' + application._id + '/interviews', {
  method: 'POST', token: officerToken,
  body: { round: 'Technical interview', startsAt: future(2), location: 'Placement cell' }, status: 201,
});
const resultPath = '/recruitment/applications/' + application._id;
await api(resultPath + '/approve-result', { method: 'POST', token: officerToken, status: 409 });
const recommendation = { decision: 'SELECTED', note: 'Passed the technical interview.' };
await api(resultPath + '/recommendation', { method: 'POST', token: outsider.token, body: recommendation, status: 404 });
await api(resultPath + '/recommendation', { method: 'POST', token: recruiter.token, body: recommendation });
assert.equal((await api(resultPath + '/approve-result', { method: 'POST', token: officerToken })).status, 'SELECTED');
const officerDashboard = await api('/officer/dashboard', { token: officerToken });
assert.ok(officerDashboard.placed >= 1);
assert.ok(officerDashboard.salary.highest >= 8);
assert.ok((await api('/recruitment/interviews', { token: officerToken })).total >= 1);
console.log('Placement officer workflow smoke test passed.');

async function uploadResume(bytes) {
  const form = new FormData();
  form.set('resume', new Blob([bytes], { type: 'application/pdf' }), 'resume.pdf');
  return fetch('http://127.0.0.1:5000/api/v1/files/me/resume', {
    method: 'PUT', headers: { Authorization: 'Bearer ' + studentToken }, body: form,
  });
}
assert.equal((await uploadResume('Plain text with a PDF extension')).status, 400);
const pdf = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n';
const uploaded = await uploadResume(pdf);
assert.equal(uploaded.status, 200, await uploaded.text());
const officerResume = await fetch('http://127.0.0.1:5000/api/v1/files/students/' + profile._id + '/resume',
  { headers: { Authorization: 'Bearer ' + officerToken } });
assert.equal(officerResume.status, 200);
assert.equal(await officerResume.text(), pdf);
const recruiterResume = await fetch('http://127.0.0.1:5000/api/v1/files/students/' + profile._id + '/resume',
  { headers: { Authorization: 'Bearer ' + recruiter.token } });
assert.equal(recruiterResume.status, 403);
await api('/files/me/resume', { method: 'DELETE', token: studentToken });
await api('/files/students/' + profile._id + '/resume', { token: officerToken, status: 404 });
console.log('Private resume smoke test passed.');

const notifications = await api('/notifications', { token: studentToken });
assert.ok(notifications.records.some(record => record.title === 'Interview scheduled'));
const notice = notifications.records[0];
await api('/notifications/' + notice._id + '/read', { method: 'PATCH', token: recruiter.token, status: 404 });
await api('/notifications/' + notice._id + '/read', { method: 'PATCH', token: studentToken });
await api('/notifications/read-all', { method: 'PATCH', token: studentToken });
assert.equal((await api('/notifications', { token: studentToken })).unread, 0);
console.log('Notification smoke test passed.');

const reportQuery = '?department=' + activeDepartment._id + '&company=' + company._id + '&status=SELECTED';
const report = await api('/officer/reports/applications' + reportQuery, { token: officerToken });
assert.equal(report.total, 1);
assert.equal(report.selectedStudents, 1);
assert.equal(report.counts.SELECTED, 1);
assert.equal(report.placement.placed, 1);
assert.equal(report.placement.percentage, 100);
assert.equal(report.salary['6 to under 10 LPA'], 1);
assert.ok(report.rounds.some(round => round._id === 'Technical interview' && round.scheduled === 1));
assert.ok(report.roster.some(record => record.rollNumber === academic.rollNumber.toUpperCase() && record.placed));
await api('/officer/reports/applications?from=2026-12-30&to=2026-01-01', { token: officerToken, status: 400 });
const reportCsv = await fetch('http://127.0.0.1:5000/api/v1/officer/reports/applications.csv' + reportQuery,
  { headers: { Authorization: 'Bearer ' + officerToken } });
assert.equal(reportCsv.status, 200);
assert.ok((await reportCsv.text()).includes(academic.rollNumber.toUpperCase()));
assert.equal((await api('/recruitment/applications?drive=' + openDrive._id, { token: outsider.token })).total, 0);
assert.equal((await api('/recruitment/applications?drive=' + openDrive._id, { token: recruiter.token })).total, 1);
console.log('Placement report and recruiter visibility smoke test passed.');

const registeredCredentials = { name: 'Registered Student', email: 'registered-' + suffix + '@example.test', password };
await api('/student/register', { method: 'POST', body: { ...registeredCredentials, role: 'ADMIN' }, status: 400 });
const registered = await api('/student/register', { method: 'POST', body: registeredCredentials, status: 201 });
assert.equal(registered.role, 'STUDENT');
await api('/student/register', { method: 'POST', body: registeredCredentials, status: 409 });
const registeredToken = (await api('/auth/login', { method: 'POST', body: registeredCredentials })).accessToken;
assert.equal(await api('/student/profile', { token: registeredToken }), null);
await api('/student/dashboard', { token: officerToken, status: 403 });

const { user: _registeredOwner, ...existingAcademics } = academic;
const newProfile = { ...existingAcademics, rollNumber: 'NEW-' + suffix.slice(0, 8),
  phone: '+91 9876543210', github: 'https://github.com/example', linkedin: '', projects: ['Placement tracker'],
  certifications: [], internships: [] };
const registeredProfile = await api('/student/profile', { method: 'PUT', token: registeredToken, body: newProfile });
assert.equal(registeredProfile.verification, 'PENDING');
assert.equal(registeredProfile.rollNumber, newProfile.rollNumber.toUpperCase());
const byCompany = '/student/opportunities?search=' + encodeURIComponent(company.name);
const opportunity = async studentAccess => (await api(byCompany, { token: studentAccess })).records
  .find(record => record._id === openDrive._id);
assert.equal((await opportunity(registeredToken)).eligibility.status, 'VERIFICATION_PENDING');
await api('/officer/students/' + registeredProfile._id + '/review', { method: 'POST', token: officerToken, body: { verification: 'VERIFIED' } });
const personalEdit = await api('/student/profile', { method: 'PUT', token: registeredToken, body: { ...newProfile, phone: '+91 9876543211' } });
assert.equal(personalEdit.verification, 'VERIFIED');
const edits = { ...newProfile, cgpa: 9 };
const academicEdit = await api('/student/profile', { method: 'PUT', token: registeredToken, body: edits });
assert.equal(academicEdit.verification, 'PENDING');
await api('/recruitment/drives/' + openDrive._id + '/apply', { method: 'POST', token: registeredToken, status: 409 });
await api('/officer/students/' + registeredProfile._id + '/review', { method: 'POST', token: officerToken, body: { verification: 'VERIFIED' } });
assert.equal((await opportunity(registeredToken)).eligibility.status, 'ELIGIBLE');

const own = await api('/recruitment/drives/' + openDrive._id + '/apply', { method: 'POST', token: registeredToken, status: 201 });
await api('/student/applications/' + application._id + '/offer', { method: 'POST', token: registeredToken, body: { response: 'ACCEPTED' }, status: 404 });
await api('/student/applications/' + own._id + '/withdraw', { method: 'POST', token: studentToken, status: 404 });
await api('/student/applications/' + own._id + '/withdraw', { method: 'POST', token: registeredToken });
const withdrawn = await api('/student/applications', { token: registeredToken });
assert.equal(withdrawn.records[0].status, 'WITHDRAWN');
assert.deepEqual(withdrawn.records[0].history.map(entry => entry.status), ['APPLIED', 'WITHDRAWN']);
assert.equal((await opportunity(registeredToken)).eligibility.status, 'ALREADY_APPLIED');
const selected = await api('/student/applications?status=SELECTED', { token: studentToken });
assert.equal(selected.total, 1);
assert.ok(selected.records[0].history.some(entry => entry.status === 'SELECTED'));
assert.equal(selected.records[0].recommendation.note, undefined);
assert.ok((await api('/student/calendar', { token: studentToken })).interviews.length >= 1);
assert.ok((await api('/student/announcements', { token: registeredToken })).some(record => record.title === 'Placement briefing'));

const alternate = await api('/placement/drives', { method: 'POST', token: officerToken,
  body: { ...driveBody, title: 'Second engineering offer', opensAt: future(-1), departments: [activeDepartment._id] }, status: 201 });
await api('/placement/drives/' + alternate._id + '/transition', { method: 'POST', token: officerToken, body: { status: 'PUBLISHED' } });
const alternateApplication = await api('/recruitment/drives/' + alternate._id + '/apply', { method: 'POST', token: studentToken, status: 201 });
const alternatePath = '/recruitment/applications/' + alternateApplication._id;
await api(alternatePath + '/status', { method: 'POST', token: officerToken, body: { status: 'SHORTLISTED' } });
await api(alternatePath + '/recommendation', { method: 'POST', token: recruiter.token, body: recommendation });
await api(alternatePath + '/approve-result', { method: 'POST', token: officerToken });

const reply = await api('/student/applications/' + application._id + '/offer',
  { method: 'POST', token: studentToken, body: { response: 'ACCEPTED' } });
assert.equal(reply.offerResponse, 'ACCEPTED');

await api('/student/applications/' + alternateApplication._id + '/offer',
  { method: 'POST', token: studentToken, body: { response: 'ACCEPTED' }, status: 409 });
const declined = await api('/student/applications/' + alternateApplication._id + '/offer',
  { method: 'POST', token: studentToken, body: { response: 'DECLINED' } });
assert.equal(declined.offerResponse, 'DECLINED');

await api('/student/applications/' + application._id + '/offer', { method: 'POST', token: studentToken, body: { response: 'DECLINED' }, status: 409 });
assert.equal((await api('/student/dashboard', { token: studentToken })).accepted, true);
const updatedAdminDashboard = await api('/admin/dashboard', { token });
assert.ok(updatedAdminDashboard.acceptedOffers >= 1);
assert.ok(updatedAdminDashboard.activeCompanies >= 1);
assert.ok(updatedAdminDashboard.placementGroups.some(group => group.selected >= 1));
await api('/student/account', { method: 'PATCH', token: registeredToken, body: { name: 'Updated Student' } });
const changedPassword = 'Student-Replacement-Password-52';
await api('/student/password', { method: 'POST', token: registeredToken, body: { currentPassword: password, newPassword: changedPassword } });
await api('/student/dashboard', { token: registeredToken, status: 401 });
const newSession = await api('/auth/login', { method: 'POST', body: { email: registeredCredentials.email, password: changedPassword } });
assert.equal(newSession.user.name, 'Updated Student');
console.log('Student portal workflow smoke test passed.');

const recruiterCatalog = await api('/recruiter/catalog', { token: recruiter.token });
assert.ok(recruiterCatalog.companies.some(record => record._id === company._id));
assert.equal((await api('/recruiter/catalog', { token: outsider.token })).companies.length, 0);
const branding = { industry: 'Engineering', description: 'Fictional company for integration tests.',
  website: 'https://example.test', contactEmail: 'campus@example.test' };
await api('/recruiter/companies/' + company._id, { method: 'PATCH', token: outsider.token, body: branding, status: 404 });
await api('/recruiter/companies/' + company._id, { method: 'PATCH', token: recruiter.token,
  body: { ...branding, recruiter: outsider.user._id }, status: 400 });
assert.equal((await api('/recruiter/companies/' + company._id, { method: 'PATCH', token: recruiter.token, body: branding })).industry, 'Engineering');

const recruitment = await api('/placement/drives', { method: 'POST', token: recruiter.token, status: 201,
  body: { ...driveBody, title: 'Recruiter portal workflow ' + suffix, rounds: ['Technical interview', 'HR interview'], departments: [activeDepartment._id], opensAt: future(-1) } });
const changeDrive = (status, access, expected = 200) => api('/placement/drives/' + recruitment._id + '/transition',
  { method: 'POST', token: access, body: { status }, status: expected });
await changeDrive('SUBMITTED', outsider.token, 404);
await changeDrive('SUBMITTED', recruiter.token);
assert.ok((await api('/recruiter/dashboard', { token: recruiter.token })).pending > 0);
await changeDrive('APPROVED', officerToken);
await changeDrive('PUBLISHED', officerToken);
const candidateApplication = await api('/recruitment/drives/' + recruitment._id + '/apply', { method: 'POST', token: newSession.accessToken, status: 201 });
const candidatePath = '/recruitment/applications/' + candidateApplication._id;
const detailsPath = '/recruiter/applications/' + candidateApplication._id + '/candidate';
await api(detailsPath, { token: outsider.token, status: 404 });
const details = await api(detailsPath, { token: recruiter.token });
assert.equal(details.rollNumber, newProfile.rollNumber.toUpperCase());
assert.equal(details.phone, undefined);
assert.equal((await api('/recruitment/applications?drive=' + recruitment._id + '&search=' + newProfile.rollNumber,
  { token: recruiter.token })).total, 1);
assert.equal((await api('/recruitment/applications?search=' + newProfile.rollNumber, { token: outsider.token })).total, 0);

const candidateResume = new FormData();
candidateResume.set('resume', new Blob([pdf], { type: 'application/pdf' }), 'resume.pdf');
const sentResume = await fetch('http://127.0.0.1:5000/api/v1/files/me/resume', {
  method: 'PUT', headers: { Authorization: 'Bearer ' + newSession.accessToken }, body: candidateResume,
});
assert.equal(sentResume.status, 200);
const resumePath = '/files/applications/' + candidateApplication._id + '/resume';
await api(resumePath, { token: outsider.token, status: 404 });
const scopedResume = await fetch('http://127.0.0.1:5000/api/v1' + resumePath,
  { headers: { Authorization: 'Bearer ' + recruiter.token } });
assert.equal(scopedResume.status, 200);
assert.equal(await scopedResume.text(), pdf);

await api(candidatePath + '/status', { method: 'POST', token: outsider.token, body: { status: 'SHORTLISTED' }, status: 404 });
await api(candidatePath + '/status', { method: 'POST', token: recruiter.token, body: { status: 'SHORTLISTED' } });
const feedback = { feedback: 'Candidate demonstrated strong JavaScript skills.' };
const futureRound = { round: 'HR interview', startsAt: future(1), location: 'Campus interview room' };
await api(candidatePath + '/interviews', { method: 'POST', token: outsider.token, body: futureRound, status: 404 });
const upcomingMeeting = await api(candidatePath + '/interviews', { method: 'POST', token: recruiter.token, body: futureRound, status: 201 });
const earlyFeedbackPath = candidatePath + '/interviews/' + upcomingMeeting._id + '/feedback';
await api(earlyFeedbackPath, { method: 'PATCH', token: outsider.token, body: feedback, status: 404 });
await api(earlyFeedbackPath, { method: 'PATCH', token: recruiter.token, body: feedback, status: 409 });
assert.ok((await api('/recruitment/interviews', { token: recruiter.token })).records.some(record => record._id === upcomingMeeting._id));
const starts = Date.now() + 6000;
const schedule = { ...futureRound, round: 'Technical interview', startsAt: new Date(starts).toISOString() };
const meeting = await api(candidatePath + '/interviews', { method: 'POST', token: recruiter.token, body: schedule, status: 201 });
const feedbackPath = candidatePath + '/interviews/' + meeting._id + '/feedback';
await new Promise(resolve => setTimeout(resolve, Math.max(0, starts - Date.now() + 100)));
assert.equal((await api(feedbackPath, { method: 'PATCH', token: recruiter.token, body: feedback })).feedback, feedback.feedback);
const studentApplications = await api('/student/applications', { token: newSession.accessToken });
const studentMeeting = studentApplications.records.find(record => record._id === candidateApplication._id).interviews[0];
assert.equal(studentMeeting.feedback, undefined);

await api(candidatePath + '/recommendation', { method: 'POST', token: recruiter.token, body: recommendation });
await api(candidatePath + '/approve-result', { method: 'POST', token: recruiter.token, status: 403 });
assert.equal((await api('/student/applications?status=SELECTED', { token: newSession.accessToken })).total, 0);
await api(candidatePath + '/approve-result', { method: 'POST', token: officerToken });
const selectedCsv = async access => {
  const response = await fetch('http://127.0.0.1:5000/api/v1/recruiter/selected.csv?drive=' + recruitment._id,
    { headers: { Authorization: 'Bearer ' + access } });
  assert.equal(response.status, 200);
  return response.text();
};
assert.ok((await selectedCsv(recruiter.token)).includes(newProfile.rollNumber.toUpperCase()));
assert.ok(!(await selectedCsv(outsider.token)).includes(newProfile.rollNumber.toUpperCase()));
assert.ok((await api('/recruiter/dashboard', { token: recruiter.token })).counts.SELECTED >= 1);
console.log('Recruiter portal workflow smoke test passed.');
