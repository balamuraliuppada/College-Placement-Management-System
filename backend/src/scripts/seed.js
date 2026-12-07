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

if (process.env.NODE_ENV !== 'development' || !process.env.DEMO_SEED_PASSWORD) {
  throw new Error('Demo seeding requires development mode and DEMO_SEED_PASSWORD');
}
const password = process.env.DEMO_SEED_PASSWORD;
if (password.length < 14 || Buffer.byteLength(password) > 72) throw new Error('Use 14 characters or more, within 72 UTF-8 bytes');

const id = key => new mongoose.Types.ObjectId(createHash('sha256').update('placement-demo-v1:' + key).digest('hex').slice(0, 24));
const demoEmail = alias => alias + '@placement-demo.example.test';
const firstNames = ['Aditi', 'Aarav', 'Ananya', 'Dev', 'Ishita', 'Kabir', 'Meera', 'Nikhil', 'Priya', 'Rohan'];
const lastNames = ['Iyer', 'Sharma', 'Patel', 'Reddy', 'Singh', 'Das', 'Rao', 'Menon', 'Joshi', 'Nair'];
const branches = ['Computer Science', 'Information Technology', 'Electronics', 'Electrical', 'Mechanical', 'Civil'];
const industries = ['Software', 'Engineering', 'Analytics', 'Cloud infrastructure', 'Industrial automation'];
const firms = ['Copper Banyan', 'Indigo Circuit', 'Jade Ledger', 'Mango Logic', 'Monsoon Metrics',
  'Sandal Cloud', 'Kaveri Systems', 'Cobalt River', 'Amber Robotics', 'Lotus Digital',
  'Tamarind Labs', 'Orchid Data', 'Coral Networks', 'Pebble Foundry', 'Silver Loom'];
const day = 86400000;
let anchor;

async function insert(model, key, values) {
  const _id = id(key);
  return model.findOneAndUpdate({ _id }, { $setOnInsert: {
    ...values, createdAt: values.createdAt ?? anchor, updatedAt: values.updatedAt ?? anchor,
  } }, { upsert: true, new: true, runValidators: true, timestamps: false });
}

async function main() {
  await connectDatabase();
  const existingAdmin = await User.findById(id('admin'));
  anchor = existingAdmin?.createdAt ?? new Date();
  const passwordHash = await bcrypt.hash(password, 12);
  const account = (key, name, role) => insert(User, key, { name, role, email: demoEmail(key), passwordHash });
  await account('admin', 'Demo Administrator', 'ADMIN');
  const officers = await Promise.all([account('officer', 'Kavya Raman', 'PLACEMENT_OFFICER'),
    account('officer-2', 'Arjun Desai', 'PLACEMENT_OFFICER')]);
  const departments = await Promise.all(branches.map((name, i) =>
    insert(Department, 'department-' + i, { code: 'DEMO-' + ['CSE', 'IT', 'ECE', 'EEE', 'ME', 'CE'][i], name })));
  const graduationYear = anchor.getUTCFullYear() + 1;
  const batches = await Promise.all(Array.from({ length: 4 }, async (_, i) => {
    const graduation = graduationYear + i;
    return await AcademicBatch.findOne({ admissionYear: graduation - 4, graduationYear: graduation }) ??
      await insert(AcademicBatch, 'batch-' + i, { admissionYear: graduation - 4, graduationYear: graduation });
  }));
  const students = [];
  for (let i = 0; i < 100; i += 1) {
    const user = await account(i === 0 ? 'student' : 'student-' + (i + 1),
      firstNames[i % 10] + ' ' + lastNames[Math.floor(i / 10)], 'STUDENT');
    const profile = await insert(Student, 'profile-' + i, {
      user: user._id, rollNumber: 'DEMO-' + String(i + 1).padStart(3, '0'),
      department: departments[i % departments.length]._id, batch: batches[i % batches.length]._id,
      cgpa: (65 + (i * 7 % 33)) / 10, backlogs: i % 7 === 0 ? 1 : 0,
      ssc: 72 + (i * 5 % 27), intermediate: 70 + (i * 3 % 28),
      skills: i % 2 ? ['Python', 'SQL'] : ['JavaScript', 'SQL'],
      projects: ['Department capstone project'], certifications: [], internships: [],
      verification: 'VERIFIED', reviewedBy: officers[0]._id,
    });
    students.push({ ...profile.toObject(), user });
  }

  const companies = [];
  for (let i = 0; i < firms.length; i += 1) {
    const recruiter = await account(i === 0 ? 'recruiter' : 'recruiter-' + (i + 1),
      firstNames[(i + 2) % 10] + ' ' + lastNames[(i + 3) % 10], 'RECRUITER');
    const name = firms[i] + ' (Synthetic)';
    const company = await insert(Company, 'company-' + i, {
      name, nameKey: name.toLowerCase(), industry: industries[i % industries.length],
      description: 'Fictional company for the placement demonstration.',
      contactEmail: demoEmail('company-' + i), recruiter: recruiter._id,
    });
    companies.push(company);
  }

  const date = days => new Date(anchor.getTime() + day * days);
  let applicationCount = 0;
  for (let i = 0; i < 20; i += 1) {
    const company = companies[i % companies.length];
    const closed = i < 8;
    const drive = await insert(PlacementDrive, 'drive-' + i, {
      company: company._id, createdBy: closed ? officers[0]._id : company.recruiter,
      title: ['Graduate Engineer', 'Associate Developer', 'Data Analyst', 'Systems Intern'][i % 4],
      description: 'Synthetic campus placement opportunity for demonstration purposes.',
      employmentType: i % 4 === 3 ? 'INTERNSHIP' : 'FULL_TIME',
      location: ['Bengaluru', 'Hyderabad', 'Pune', 'Chennai', 'Kochi'][i % 5],
      salaryLpa: 5.5 + i * 0.5, vacancies: 12, departments: [], batches: [], minCgpa: 6.5,
      maxBacklogs: 1, minSsc: 70, minIntermediate: 70, skills: ['SQL'],
      opensAt: date(closed ? -24 : -2), deadline: date(closed ? -12 : 12 + i),
      driveDate: date(closed ? -10 : 14 + i), rounds: ['Technical interview', 'HR interview'],
      status: closed ? 'CLOSED' : 'PUBLISHED',
    });
    for (let j = 0; j < 6; j += 1) {
      const profile = students[(i * 6 + j) % students.length];
      if (academicEligibility(profile, drive).length) continue;
      const status = closed ? ['SELECTED', 'REJECTED', 'SELECTED', 'REJECTED', 'APPLIED', 'REJECTED'][j]
        : j < 2 ? 'SHORTLISTED' : 'APPLIED';
      const completed = status === 'SELECTED' || status === 'REJECTED';
      const appliedAt = date(closed ? -20 : -1);
      const history = [{ status: 'APPLIED', at: appliedAt }];
      if (status !== 'APPLIED') history.push({ status: 'SHORTLISTED', at: date(closed ? -11 : 0) });
      if (completed) history.push({ status, at: date(-8) });
      const application = await insert(Application, 'application-' + i + '-' + j, {
        drive: drive._id, student: profile._id, status, createdAt: appliedAt, updatedAt: history.at(-1).at, history,
        ...(completed && { recommendation: { decision: status, note: 'Synthetic recruiter decision.',
          recruiter: company.recruiter, decidedAt: date(-9), reviewedAt: date(-8), reviewedBy: officers[0]._id } }),
        ...(status === 'SELECTED' && j === 0 && { offerResponse: 'ACCEPTED', offerRespondedAt: date(-7), exclusiveAcceptance: true }),
      });
      applicationCount += 1;
      if (status !== 'APPLIED') await insert(Interview, 'interview-' + i + '-' + j, {
        application: application._id, round: 'Technical interview', startsAt: date(closed ? -10 : 3 + i),
        location: 'Placement cell interview room', scheduledBy: company.recruiter,
        ...(completed && { completedAt: date(-10), feedback: 'Synthetic assessment record.' }),
      });
      await insert(Notification, 'notice-' + i + '-' + j, {
        recipient: profile.user._id, title: 'Demo application update', body: drive.title + ' · ' + status, read: j % 2 === 0,
      });
    }
  }

  for (const [i, [audience, title]] of [['ALL', 'Demo placement calendar'], ['STUDENT', 'Resume workshop'], ['RECRUITER', 'Campus interview coordination']].entries()) {
    await insert(Announcement, 'announcement-' + i, {
      title: '[Synthetic] ' + title, body: 'Demonstration records for a fictional engineering college.', audience, author: officers[0]._id,
    });
    await insert(AuditLog, 'audit-' + i, {
      actor: officers[0]._id, actorEmail: demoEmail('officer'), action: 'Seeded synthetic announcement', target: String(id('announcement-' + i)),
    });
  }
  console.log('Synthetic fixtures available: 100 students, 15 companies, 20 drives, ' + applicationCount + ' applications.');
}

try {
  await main();
} finally {
  await mongoose.disconnect();
}
