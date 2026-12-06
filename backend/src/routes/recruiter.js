import { Router } from 'express';
import { z } from 'zod';
import { AcademicBatch, AuditLog, Department } from '../models/administration.js';
import { Company, PlacementDrive } from '../models/placement.js';
import { Application, Interview } from '../models/recruitment.js';
import { Announcement, Student } from '../models/students.js';
import { assignedCompanies, recruiterApplication, recruiterDriveIds } from '../services/recruiter-scope.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID');
const companyData = z.strictObject({
  industry: z.string().trim().min(2).max(160),
  description: z.string().trim().max(3000),
  website: z.union([z.literal(''), z.url().max(500).refine(value => /^https?:\/\//i.test(value), 'Enter an HTTP or HTTPS website')]),
  contactEmail: z.string().trim().email().max(254).toLowerCase(),
  logo: z.string().max(88000).refine(value => {
    if (!value) return true;
    const match = value.match(/^data:image\/(png|jpeg);base64,([a-z0-9+/]+={0,2})$/i);
    if (!match) return false;
    const bytes = Buffer.from(match[2], 'base64');
    return bytes.length <= 65536 && (match[1].toLowerCase() === 'png'
      ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' : bytes.subarray(0, 3).toString('hex') === 'ffd8ff');
  }, 'Choose a PNG or JPEG logo of at most 64 KB').optional(),
});

function csv(value) {
  const text = String(value ?? '');
  const safe = /^[\s]*[=+\-@]|^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function recruiterRoutes({ authenticate, send, fail, parse }) {
  const router = Router();
  router.use(authenticate, (req, _res, next) => {
    if (req.user.role !== 'RECRUITER') fail(403, 'FORBIDDEN', 'Recruiter access required');
    next();
  });

  router.get('/catalog', async (req, res) => {
    const [companies, departments, batches] = await Promise.all([
      Company.find(assignedCompanies(req.user._id)).select('name industry description website contactEmail +logo').sort({ name: 1 }),
      Department.find({ archived: false }).select('name code').sort({ code: 1 }),
      AcademicBatch.find({ active: true }).select('admissionYear graduationYear').sort({ graduationYear: -1 }),
    ]);
    send(res, { companies, departments, batches });
  });

  router.patch('/companies/:id', async (req, res) => {
    const input = parse(companyData, req.body);
    const company = await Company.findOneAndUpdate({ _id: parse(id, req.params.id), ...assignedCompanies(req.user._id) },
      { $set: input }, { new: true, runValidators: true }).select('name industry description website contactEmail +logo');
    if (!company) fail(404, 'COMPANY_NOT_FOUND', 'Assigned company not found');
    await AuditLog.create({ actor: req.user._id, actorEmail: req.user.email, action: 'Updated assigned company profile', target: String(company._id) });
    send(res, company);
  });

  router.get('/dashboard', async (req, res) => {
    const ids = await recruiterDriveIds(req.user._id);
    const now = new Date();
    const [openings, pending, groups, interviews] = await Promise.all([
      PlacementDrive.countDocuments({ _id: { $in: ids }, status: 'PUBLISHED', opensAt: { $lte: now }, deadline: { $gt: now } }),
      PlacementDrive.countDocuments({ _id: { $in: ids }, status: 'SUBMITTED' }),
      Application.aggregate([{ $match: { drive: { $in: ids } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Application.distinct('_id', { drive: { $in: ids }, status: 'SHORTLISTED' })
        .then(applications => Interview.countDocuments({ application: { $in: applications }, startsAt: { $gte: now }, completedAt: { $exists: false } })),
    ]);
    const counts = Object.fromEntries(groups.map(row => [row._id, row.count]));
    send(res, { openings, pending, interviews, counts, applicants: groups.reduce((total, row) => total + row.count, 0) });
  });

  router.get('/applications/:id/candidate', async (req, res) => {
    const application = await recruiterApplication(req.user._id, parse(id, req.params.id));
    if (!application) fail(404, 'APPLICATION_NOT_FOUND', 'Application not found');
    const profile = await Student.findById(application.student)
      .select('rollNumber department batch cgpa backlogs ssc intermediate skills certifications projects internships github linkedin resume verification')
      .populate('user', 'name').populate('department', 'name code').populate('batch', 'admissionYear graduationYear');
    if (!profile) fail(404, 'CANDIDATE_NOT_FOUND', 'Candidate not found');
    send(res, profile);
  });

  router.get('/selected.csv', async (req, res) => {
    const drive = parse(id.optional(), req.query.drive);
    const ids = await recruiterDriveIds(req.user._id, drive);
    const records = await Application.find({ drive: { $in: ids }, status: 'SELECTED' }).sort({ _id: -1 }).limit(10001)
      .populate('drive', 'title').populate({ path: 'student', select: 'rollNumber user', populate: { path: 'user', select: 'name' } }).lean();
    if (records.length > 10000) fail(413, 'EXPORT_TOO_LARGE', 'Choose one drive before exporting');
    const rows = [['Drive', 'Roll number', 'Candidate', 'Offer response']];
    for (const record of records) rows.push([record.drive?.title, record.student?.rollNumber, record.student?.user?.name, record.offerResponse ?? 'Pending']);
    res.attachment('selected-candidates.csv').type('text/csv').send(rows.map(row => row.map(csv).join(',')).join('\r\n'));
  });

  router.get('/announcements', async (_req, res) => {
    send(res, await Announcement.find({ audience: { $in: ['RECRUITER', 'ALL'] } }).select('title body createdAt').sort({ _id: -1 }).limit(40));
  });

  return router;
}
