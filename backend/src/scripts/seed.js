import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { AcademicBatch, AuditLog, Department, User } from '../models/administration.js';
import { Notification } from '../models/notification.js';
import { Company, PlacementDrive } from '../models/placement.js';
import { Application, Interview } from '../models/recruitment.js';
import { Announcement, Student } from '../models/students.js';
import { academicEligibility } from '../services/eligibility.js';

const seedOptions = new Set(process.argv.slice(2));
if ([...seedOptions].some(option => !['--refresh-dates', '--reset-passwords', '--local-credentials'].includes(option))) {
  throw new Error('Supported seed options are --refresh-dates, --reset-passwords and --local-credentials');
}
const localCredentials = seedOptions.has('--local-credentials');
const password = process.env.DEMO_SEED_PASSWORD;
const adminPassword = localCredentials ? process.env.DEMO_ADMIN_PASSWORD : password;
const officerPassword = localCredentials ? process.env.DEMO_OFFICER_PASSWORD : password;
if (process.env.NODE_ENV !== 'development' || (!localCredentials && !password)) {
  throw new Error('Demo seeding requires development mode and either DEMO_SEED_PASSWORD or --local-credentials');
}
if (localCredentials && [adminPassword, officerPassword].some(value => !value || Buffer.byteLength(value) > 72)) {
  throw new Error('Set DEMO_ADMIN_PASSWORD and DEMO_OFFICER_PASSWORD for local staff accounts (1 to 72 UTF-8 bytes)');
}
if (!localCredentials && (password.length < 14 || Buffer.byteLength(password) > 72)) {
  throw new Error('Use 14 characters or more, within 72 UTF-8 bytes');
}

const id = key => new mongoose.Types.ObjectId(createHash('sha256').update('placement-demo-v1:' + key).digest('hex').slice(0, 24));
const demoEmail = alias => alias + '@placement-demo.example.test';
const staffEmails = {
  admin: 'admin@cpms.in',
  officer: 'officer@cpms.in',
  'officer-2': 'officer2@cpms.in',
};
const firstNames = ['Aditi', 'Aarav', 'Ananya', 'Dev', 'Ishita', 'Kabir', 'Meera', 'Nikhil', 'Priya', 'Rohan'];
const lastNames = ['Iyer', 'Sharma', 'Patel', 'Reddy', 'Singh', 'Das', 'Rao', 'Menon', 'Joshi', 'Nair'];
const branches = ['Computer Science', 'Information Technology', 'Electronics', 'Electrical', 'Mechanical', 'Civil'];
const industries = ['Software', 'Engineering', 'Analytics', 'Cloud infrastructure', 'Industrial automation'];
const firms = ['Copper Banyan', 'Indigo Circuit', 'Jade Ledger', 'Mango Logic', 'Monsoon Metrics',
  'Sandal Cloud', 'Kaveri Systems', 'Cobalt River', 'Amber Robotics', 'Lotus Digital',
  'Tamarind Labs', 'Orchid Data', 'Coral Networks', 'Pebble Foundry', 'Silver Loom', 'Juniper Grid', 'Aster Stack', 'Mica Works', 'Cedar Signal', 'Violet Forge'];
const day = 86400000;
const studentCount = 100;
const rollNumberFor = index => 'A' + (23126510268 + index);
const projects = ['Campus energy monitor', 'Library inventory tracker', 'Workshop scheduling dashboard',
  'Irrigation controller', 'Academic results explorer', 'Campus transport planner'];
const certificates = ['SQL fundamentals', 'Collaborative development with Git', 'Python programming', 'Spreadsheet data analysis'];
const descriptions = ['Support engineering design reviews and document test findings.',
  'Build internal web features, investigate issues and contribute to code reviews.',
  'Prepare datasets and explain findings to product and operations teams.',
  'Assist with system monitoring and document recurring support issues.'];
let anchor;

async function insert(model, key, values) {
  const _id = id(key);
  return model.findOneAndUpdate({ _id }, { $setOnInsert: {
    ...values, createdAt: values.createdAt ?? anchor, updatedAt: values.updatedAt ?? anchor,
  } }, { upsert: true, new: true, runValidators: true, timestamps: false });
}

function sampleResume(student, department) {
  const escape = value => value.replace(/[\\()]/g, '\\$&');
  const lines = [student.user.name, student.rollNumber + ' / ' + department,
    'Skills: ' + student.skills.join(', '), 'Project: ' + (student.projects[0] ?? 'Academic project')];
  const content = 'BT /F1 14 Tf 55 760 Td ' + lines.map(line => '(' + escape(line) + ') Tj 0 -25 Td').join(' ') + ' ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(content) + ' >>\nstream\n' + content + '\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = Buffer.byteLength(pdf);
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(offset).padStart(10, '0') + ' 00000 n \n';
  });
  const xref = Buffer.byteLength(pdf);
  return Buffer.from(pdf + 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
}

async function seedResume(student, department) {
  if (student.resume) return;
  const bytes = sampleResume(student, department);
  const directory = process.env.RESUME_DIRECTORY ?? '/data/resumes';
  const key = id('resume-' + student._id).toHexString();
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(resolve(directory, key + '.pdf'), bytes, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  await Student.updateOne({ _id: student._id, user: student.user._id, resumeKey: { $exists: false } },
    { $set: { resumeKey: key, resume: { bytes: bytes.length, uploadedAt: anchor } } }, { timestamps: false });
}

async function main() {
  await connectDatabase();
  const existingAdmin = await User.findById(id('admin'));
  anchor = seedOptions.has('--refresh-dates') ? new Date() : existingAdmin?.createdAt ?? new Date();
  const passwordHashes = new Map();
  async function account(key, name, role, accountPassword = password) {
    const email = staffEmails[key] ?? demoEmail(key);
    const localDemoCredentials = localCredentials && Boolean(staffEmails[key]);
    let existing = await User.findById(id(key));
    if (existing && existing.role === role && existing.email === demoEmail(key) && email !== existing.email) {
      existing = await User.findOneAndUpdate({ _id: existing._id, email: existing.email, role }, {
        $set: { email }, $inc: { tokenVersion: 1 },
        $unset: { passwordResetDigest: 1, passwordResetExpiresAt: 1 },
      }, { new: true, runValidators: true });
    }
    if (existing && !seedOptions.has('--reset-passwords')) return existing;
    if (!passwordHashes.has(accountPassword)) passwordHashes.set(accountPassword, await bcrypt.hash(accountPassword, 12));
    const hash = passwordHashes.get(accountPassword);
    const record = existing ?? await insert(User, key, { name, role, email, passwordHash: hash, localDemoCredentials });
    if (seedOptions.has('--reset-passwords')) {
      await User.updateOne({ _id: record._id, email, role }, {
        $set: { passwordHash: hash, localDemoCredentials }, $inc: { tokenVersion: 1 },
        $unset: { passwordResetDigest: 1, passwordResetExpiresAt: 1 },
      }, { timestamps: false });
    }
    return record;
  }
  await account('admin', 'Demo Administrator', 'ADMIN', adminPassword);
  const officers = await Promise.all([account('officer', 'Kavya Raman', 'PLACEMENT_OFFICER', officerPassword),
    account('officer-2', 'Arjun Desai', 'PLACEMENT_OFFICER', officerPassword)]);
  const departments = await Promise.all(branches.map((name, i) =>
    insert(Department, 'department-' + i, { code: 'DEMO-' + ['CSE', 'IT', 'ECE', 'EEE', 'ME', 'CE'][i], name })));
  const graduationYear = anchor.getUTCFullYear() + 1;
  const batches = await Promise.all(Array.from({ length: 4 }, async (_, i) => {
    const graduation = graduationYear + i;
    return await AcademicBatch.findOne({ admissionYear: graduation - 4, graduationYear: graduation }) ??
      await insert(AcademicBatch, 'batch-' + i, { admissionYear: graduation - 4, graduationYear: graduation });
  }));
  const students = [];
  for (let i = 0; i < studentCount; i += 1) {
    const key = i === 0 ? 'student' : 'student-' + (i + 1);
    const existing = await Student.findOne({ _id: id('profile-' + i), user: id(key) });
    const formerRoll = 'DEMO-' + String(i + 1).padStart(3, '0');
    const migrateRoll = seedOptions.has('--reset-passwords') && existing?.rollNumber === formerRoll;
    const rollNumber = migrateRoll ? rollNumberFor(i) : existing?.rollNumber ?? rollNumberFor(i);
    if (migrateRoll) {
      await Student.updateOne({ _id: existing._id, user: id(key), rollNumber: formerRoll }, { $set: { rollNumber } });
    }
    const user = await account(key, firstNames[i % 10] + ' ' + lastNames[Math.floor(i / 10)], 'STUDENT', rollNumber);
    const profile = await insert(Student, 'profile-' + i, {
      user: user._id, rollNumber,
      department: departments[i % departments.length]._id, batch: batches[i % batches.length]._id,
      cgpa: (65 + (i * 7 % 33)) / 10, backlogs: i % 7 === 0 ? 1 : 0,
      ssc: 72 + (i * 5 % 27), intermediate: 70 + (i * 3 % 28),
      skills: i % 2 ? ['Python', 'SQL'] : ['JavaScript', 'SQL'],
      projects: [projects[i % projects.length]], certifications: [certificates[i % certificates.length]],
      internships: ['Department project practicum'],
      phone: '+91 90000' + String(i).padStart(5, '0'),
      verification: 'VERIFIED', reviewedBy: officers[0]._id,
    });
    const student = { ...profile.toObject(), user };
    await seedResume(student, branches[i % branches.length]);
    students.push(student);
  }

  const companies = [];
  for (let i = 0; i < firms.length; i += 1) {
    const name = firms[i];
    const company = await insert(Company, 'company-' + i, {
      name, nameKey: name.toLowerCase(), industry: industries[i % industries.length],
      description: firms[i] + ' develops products and services in ' + industries[i % industries.length].toLowerCase() + '.',
      demo: true,
      contactEmail: demoEmail('company-' + i),
    });
    companies.push(company);
  }

  const date = days => new Date(anchor.getTime() + day * days);
  let applicationCount = 0;
  for (let i = 0; i < 30; i += 1) {
    const company = companies[i % companies.length];
    const closed = i < 15;
    const drive = await insert(PlacementDrive, 'drive-' + i, {
      company: company._id, createdBy: officers[i % officers.length]._id,
      title: ['Graduate Engineer', 'Associate Developer', 'Data Analyst', 'Systems Intern'][i % 4],
      description: descriptions[i % descriptions.length],
      employmentType: i % 4 === 3 ? 'INTERNSHIP' : 'FULL_TIME',
      location: ['Bengaluru', 'Hyderabad', 'Pune', 'Chennai', 'Kochi'][i % 5],
      salaryLpa: [3.5, 4.5, 6, 8, 12][i % 5], vacancies: 12, departments: [], batches: [], minCgpa: 6.5,
      maxBacklogs: 1, minSsc: 70, minIntermediate: 70, skills: ['SQL'],
      opensAt: date(closed ? -24 : -2), deadline: date(closed ? -12 : 12 + i),
      driveDate: date(closed ? -10 : 14 + i), rounds: ['Technical interview', 'HR interview'],
      status: closed ? 'COMPLETED' : 'PUBLISHED',
    });
    if (seedOptions.has('--refresh-dates') && drive.status === 'PUBLISHED' && !closed) {
      await PlacementDrive.updateOne({ _id: drive._id, status: 'PUBLISHED', company: company._id },
        { $set: { opensAt: date(-2), deadline: date(12 + i), driveDate: date(14 + i) } }, { timestamps: false });
    }
    for (let j = 0; j < 8; j += 1) {
      const demoStudent = (i === 14 && j === 2) || (i === 20 && j === 0);
      const profile = students[demoStudent ? 0 : (i * 8 + j) % students.length];
      if (academicEligibility(profile, drive).length) continue;
      const status = closed ? ['SELECTED', 'REJECTED', 'SELECTED', 'REJECTED', 'APPLIED', 'REJECTED', 'SELECTED', 'REJECTED'][j]
        : j === 0 ? 'INTERVIEW_SCHEDULED' : j === 1 ? 'SHORTLISTED' : 'APPLIED';
      const completed = status === 'SELECTED' || status === 'REJECTED';
      const appliedAt = date(closed ? -20 : -1);
      const history = [{ status: 'APPLIED', at: appliedAt }];
      if (status !== 'APPLIED') history.push({ status: 'SHORTLISTED', at: date(closed ? -11 : 0) });
      if (status === 'INTERVIEW_SCHEDULED' || completed) history.push({ status: 'INTERVIEW_SCHEDULED', at: date(closed ? -10 : 0) });
      if (completed) history.push({ status, at: date(-8) });
      const acceptedOffer = status === 'SELECTED' && j === 0 && profile.user.email !== demoEmail('student')
        && !await Application.exists({ student: profile._id, offerResponse: 'ACCEPTED' });
      const application = await insert(Application, 'application-' + i + '-' + j, {
        drive: drive._id, student: profile._id, status, createdAt: appliedAt, updatedAt: history.at(-1).at, history,
        ...(status === 'SELECTED' && { offerPublishedAt: date(-8) }),
        ...(acceptedOffer && { offerResponse: 'ACCEPTED', offerRespondedAt: date(-7), exclusiveAcceptance: true }),
      });
      applicationCount += 1;
      if (String(application.student) !== String(profile._id)) continue;
      if (status === 'INTERVIEW_SCHEDULED' || completed) {
        const interview = await insert(Interview, 'interview-' + i + '-' + j, {
          application: application._id, round: 'Technical interview', startsAt: date(closed ? -10 : 3 + i),
          location: 'Placement cell interview room', scheduledBy: officers[i % officers.length]._id,
          ...(completed && { completedAt: date(-10), feedback: 'Reviewed practical problem solving and communication.' }),
        });
        if (seedOptions.has('--refresh-dates') && !closed && ['SHORTLISTED', 'INTERVIEW_SCHEDULED'].includes(application.status)) {
          await Interview.updateOne({ _id: interview._id, application: application._id, completedAt: { $exists: false } },
            { $set: { startsAt: date(3 + i) } }, { timestamps: false });
        }
      }
      await insert(Notification, 'notice-' + i + '-' + j, {
        recipient: profile.user._id, title: 'Placement application update', body: drive.title + ' · ' + status, read: j % 2 === 0,
      });
    }
  }

  for (const [i, [audience, title]] of Array.from({ length: 20 }, (_, n) => ['STUDENT', ['Placement calendar', 'Resume workshop', 'Campus interview schedule', 'Eligibility reminder'][n % 4] + ' ' + (n + 1)]).entries()) {
    await insert(Announcement, 'announcement-' + i, {
      title, body: 'Check the placement portal for schedules, deadlines and instructions from the placement office.', audience, author: officers[0]._id, publishedAt: date(-i), priority: i % 5 === 0 ? 'IMPORTANT' : 'NORMAL',
    });
    await insert(AuditLog, 'audit-' + i, {
      actor: officers[0]._id, actorEmail: officers[0].email, action: 'Published placement announcement', target: String(id('announcement-' + i)),
    });
  }
  console.log('Demo records available: 100 students, 20 companies, 30 drives, ' + applicationCount + ' applications.');
}

try {
  await main();
} finally {
  await mongoose.disconnect();
}
