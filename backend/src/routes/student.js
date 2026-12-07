import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { AcademicBatch, Department, SystemSettings, User } from '../models/administration.js';
import { Notification } from '../models/notification.js';
import { Company, PlacementDrive } from '../models/placement.js';
import { Announcement, Student, studentAnnouncementScope } from '../models/students.js';
import { Application, Interview, publishedOffer } from '../models/recruitment.js';
import { applicationEligibility } from '../services/eligibility.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID').toLowerCase();
const name = z.string().trim().min(2).max(120);
const password = z.string().min(10).refine(value => Buffer.byteLength(value) <= 72, 'Password exceeds 72 UTF-8 bytes');
const page = z.coerce.number().int().min(1).max(10000).default(1);
const entries = z.array(z.string().trim().min(1).max(120)).max(30);
const links = host => z.union([z.literal(''), z.string().max(300).url().refine(value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' && (url.hostname === host || url.hostname === 'www.' + host) && !url.username && !url.password;
}, 'Use an HTTPS link on ' + host)]);
const photo = z.string().max(88000).refine(value => {
  if (!value) return true;
  const match = value.match(/^data:image\/(png|jpeg);base64,([a-z0-9+/]+={0,2})$/i);
  if (!match) return false;
  const bytes = Buffer.from(match[2], 'base64');
  return bytes.length <= 65536 && (match[1].toLowerCase() === 'png'
    ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    : bytes.subarray(0, 3).toString('hex') === 'ffd8ff');
}, 'Choose a PNG or JPEG photograph of at most 64 KB');
const profileInput = z.strictObject({
  rollNumber: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,32}$/),
  department: id, batch: id, cgpa: z.number().min(0).max(10), backlogs: z.number().int().min(0).max(100),
  ssc: z.number().min(0).max(100), intermediate: z.number().min(0).max(100), skills: entries,
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,22}$/, 'Enter a valid phone number'),
  certifications: entries, projects: entries, internships: entries,
  github: links('github.com'), linkedin: links('linkedin.com'), photo: photo.optional(),
});
const academicFields = ['rollNumber', 'department', 'batch', 'cgpa', 'backlogs', 'ssc', 'intermediate'];

const ownProfile = user => Student.findOne({ user }).populate('user', 'name email active')
  .populate('department', 'name code archived').populate('batch', 'admissionYear graduationYear active');
const opportunityFields = 'company title description location employmentType salaryLpa vacancies departments batches minCgpa maxBacklogs minSsc minIntermediate skills opensAt deadline driveDate rounds status';

export function studentRoutes({ authenticate, send, fail, parse }) {
  const router = Router();
  router.use(authenticate, (req, _res, next) => {
    if (req.user.role !== 'STUDENT') fail(403, 'FORBIDDEN', 'Student access required');
    next();
  });

  router.patch('/account', async (req, res) => {
    const input = parse(z.strictObject({ name }), req.body);
    const user = await User.findByIdAndUpdate(req.user._id, { $set: input }, { new: true, runValidators: true });
    send(res, { _id: user._id, name: user.name, email: user.email, role: user.role, active: user.active });
  });

  router.post('/password', async (req, res) => {
    const input = parse(z.strictObject({ currentPassword: password, newPassword: password })
      .refine(value => value.currentPassword !== value.newPassword, 'Choose a different password'), req.body);
    const account = await User.findById(req.user._id).select('+passwordHash');
    if (!await bcrypt.compare(input.currentPassword, account.passwordHash)) fail(400, 'INCORRECT_PASSWORD', 'Current password is incorrect');
    const result = await User.updateOne({ _id: account._id, passwordHash: account.passwordHash },
      { $set: { passwordHash: await bcrypt.hash(input.newPassword, 12) }, $inc: { tokenVersion: 1 },
        $unset: { passwordResetDigest: 1, passwordResetExpiresAt: 1 } });
    if (!result.modifiedCount) fail(409, 'PASSWORD_CHANGED', 'Sign in again before changing your password');
    send(res, {});
  });

  router.get('/catalog', async (_req, res) => {
    const [departments, batches] = await Promise.all([
      Department.find({ archived: false }).select('name code').sort({ code: 1 }),
      AcademicBatch.find({ active: true }).select('admissionYear graduationYear').sort({ graduationYear: -1 }),
    ]);
    send(res, { departments, batches });
  });
  router.get('/profile', async (req, res) => send(res, await ownProfile(req.user._id)));
  router.put('/profile', async (req, res) => {
    const input = parse(profileInput, req.body);
    const current = await Student.findOne({ user: req.user._id });
    const changed = !current || academicFields.some(key => String(current[key]) !== String(input[key]));
    if (current?.verification === 'VERIFIED' && changed) {
      fail(403, 'ACADEMIC_RECORD_LOCKED', 'Contact the placement office to change verified academic details');
    }
    if (changed) {
      const [department, batch] = await Promise.all([
        Department.exists({ _id: input.department, archived: false }),
        AcademicBatch.exists({ _id: input.batch, active: true }),
      ]);
      if (!department || !batch) fail(400, 'INVALID_ACADEMIC_REFERENCE', 'Choose an active department and batch');
    }
    if (!current) {
      await Student.create({ ...input, user: req.user._id });
    } else {
      const updates = { $set: input, $inc: { __v: 1 } };
      if (changed) {
        Object.assign(updates.$set, { verification: 'PENDING', reviewNote: '' });
        updates.$unset = { reviewedBy: 1 };
      }
      const result = await Student.updateOne({ _id: current._id, __v: current.__v }, updates, { runValidators: true });
      if (!result.modifiedCount) fail(409, 'PROFILE_CHANGED', 'Reload the profile before editing');
    }
    const result = await ownProfile(req.user._id).select('+photo');
    send(res, result);
  });
  router.get('/photo', async (req, res) => {
    const profile = await Student.findOne({ user: req.user._id }).select('+photo');
    send(res, profile?.photo ?? '');
  });

  async function selectionPolicy(profile) {
    if (!profile) return false;
    const [settings, accepted] = await Promise.all([
      SystemSettings.findById('college').select('allowMultipleOffers'),
      Application.exists({ student: profile._id, offerResponse: 'ACCEPTED' }),
    ]);
    return Boolean(accepted && !settings?.allowMultipleOffers);
  }

  router.get('/opportunities', async (req, res) => {
    const input = parse(z.object({ search: z.string().trim().max(120).optional(), page,
      employmentType: z.enum(['FULL_TIME', 'INTERNSHIP', 'CONTRACT']).optional(),
      sort: z.enum(['deadline', 'newest', 'salary']).default('deadline') }), req.query);
    const companyFilter = { archived: false };
    const driveFilter = { status: 'PUBLISHED' };
    if (input.employmentType) driveFilter.employmentType = input.employmentType;
    const pattern = input.search ? new RegExp(input.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : null;
    const [companies, profile] = await Promise.all([
      Company.find(companyFilter).select('name industry website +logo').lean(), ownProfile(req.user._id),
    ]);
    const companyById = new Map(companies.map(company => [String(company._id), company]));
    driveFilter.company = { $in: companies.map(company => company._id) };
    if (pattern) driveFilter.$or = [{ title: pattern }, { company: { $in: companies.filter(company => pattern.test(company.name)).map(company => company._id) } }];
    const [drives, total, policyBlocked] = await Promise.all([
      PlacementDrive.find(driveFilter).select(opportunityFields).populate('departments', 'name code')
        .populate('batches', 'admissionYear graduationYear') .sort({ deadline: { deadline: 1, _id: 1 }, newest: { createdAt: -1, _id: -1 }, salary: { salaryLpa: -1, _id: 1 } }[input.sort]).skip((input.page - 1) * 20).limit(20).lean(),
      PlacementDrive.countDocuments(driveFilter), selectionPolicy(profile),
    ]);
    const existing = profile ? await Application.find({ student: profile._id, drive: { $in: drives.map(drive => drive._id) } }).distinct('drive') : [];
    const applied = new Set(existing.map(String));
    const now = new Date();
    send(res, { total, page: input.page, limit: 20, records: drives.map(drive => ({
      ...drive, company: companyById.get(String(drive.company)),
      eligibility: applicationEligibility(profile, drive, { now, alreadyApplied: applied.has(String(drive._id)), policyBlocked }),
    })) });
  });

  router.get('/applications', async (req, res) => {
    const { page: current, status } = parse(z.object({ page, status: z.enum(['SELECTED']).optional() }), req.query);
    const profile = await Student.findOne({ user: req.user._id }).select('_id');
    if (!profile) return send(res, { records: [], page: current, limit: 20, total: 0 });
    const filter = { student: profile._id, ...(status && publishedOffer) };
    const [records, total] = await Promise.all([
      Application.find(filter).select('drive status offerResponse offerRespondedAt createdAt updatedAt history offerPublishedAt offerSalaryLpa offerNote')
        .populate({ path: 'drive', select: 'title rounds status salaryLpa deadline company', populate: { path: 'company', select: 'name' } })
        .sort({ createdAt: -1, _id: -1 }).skip((current - 1) * 20).limit(20).lean(),
      Application.countDocuments(filter),
    ]);
    const interviews = await Interview.find({ application: { $in: records.map(record => record._id) } })
      .select('application round startsAt location completedAt').sort({ startsAt: 1 }).lean();
    const grouped = Map.groupBy(interviews, item => String(item.application));
    send(res, { records: records.map(record => {
      const { offerNote, offerSalaryLpa, ...application } = record;
      return { ...application, ...(record.status === 'SELECTED' && record.offerPublishedAt !== null && { offerNote, offerSalaryLpa }),
        interviews: grouped.get(String(record._id)) ?? [] };
    }), page: current, limit: 20, total });
  });
  router.post('/applications/:id/withdraw', async (req, res) => {
    const target = parse(id, req.params.id);
    const profile = await Student.findOne({ user: req.user._id }).select('_id');
    const application = profile && await Application.findOne({ _id: target, student: profile._id }).populate('drive', 'deadline status');
    if (!application) fail(404, 'APPLICATION_NOT_FOUND', 'Application not found');
    const now = new Date();
    if (application.drive?.status !== 'PUBLISHED' || application.drive.deadline <= now) fail(409, 'WITHDRAWAL_CLOSED', 'Withdrawal closes at the application deadline');
    const record = await Application.findOneAndUpdate({ _id: target, student: profile._id, status: 'APPLIED' },
      { $set: { status: 'WITHDRAWN' }, $push: { history: { status: 'WITHDRAWN', at: now } } }, { new: true }).select('status');
    if (!record) fail(409, 'WITHDRAWAL_UNAVAILABLE', 'Only applications awaiting review can be withdrawn');
    send(res, record);
  });

  router.post('/applications/:id/offer', async (req, res) => {
    const { response } = parse(z.strictObject({ response: z.enum(['ACCEPTED', 'DECLINED']) }), req.body);
    const target = parse(id, req.params.id);
    const profile = await Student.findOne({ user: req.user._id }).select('_id');
    const application = profile && await Application.findOne({ _id: target, student: profile._id }).select('status offerResponse offerPublishedAt');
    if (!application) fail(404, 'APPLICATION_NOT_FOUND', 'Application not found');
    if (application.status !== 'SELECTED' || application.offerPublishedAt === null || application.offerResponse) fail(409, 'OFFER_UNAVAILABLE', 'The offer is unavailable or already answered');
    const settings = await SystemSettings.findById('college').select('allowMultipleOffers');
    const exclusiveAcceptance = response === 'ACCEPTED' && !settings?.allowMultipleOffers;
    if (exclusiveAcceptance && await Application.exists({ student: profile._id, offerResponse: 'ACCEPTED' })) {
      fail(409, 'OFFER_LIMIT', 'The college policy permits only one accepted offer');
    }
    const record = await Application.findOneAndUpdate({ _id: target, student: profile._id, ...publishedOffer,
      offerResponse: { $exists: false } }, { $set: { offerResponse: response, offerRespondedAt: new Date(), exclusiveAcceptance } },
    { new: true }).select('status offerResponse offerRespondedAt');
    if (!record) fail(409, 'OFFER_UNAVAILABLE', 'The offer has already been answered');
    await Notification.create({ recipient: req.user._id, title: 'Offer ' + response.toLowerCase(),
      body: 'Your response to the placement offer has been recorded.' });
    send(res, record);
  });

  router.get('/calendar', async (req, res) => {
    const now = new Date();
    const profile = await Student.findOne({ user: req.user._id }).select('_id');
    const applications = profile ? await Application.distinct('_id', { student: profile._id, status: { $in: ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED'] } }) : [];
    const companies = await Company.distinct('_id', { archived: false });
    const [interviews, drives] = await Promise.all([
      Interview.find({ application: { $in: applications } }).select('round startsAt location instructions cancelledAt completedAt').sort({ startsAt: 1 }).limit(100),
      PlacementDrive.find({ company: { $in: companies }, status: 'PUBLISHED', driveDate: { $gte: now } })
        .select('title driveDate').sort({ driveDate: 1 }).limit(100),
    ]);
    send(res, { interviews, drives });
  });

  router.get('/announcements', async (req, res) => {
    const profile = await ownProfile(req.user._id);
    send(res, await Announcement.find(studentAnnouncementScope(profile)).select('title body priority publishedAt createdAt').sort({ _id: -1 }).limit(40));
  });

  router.get('/dashboard', async (req, res) => {
    const profile = await ownProfile(req.user._id);
    const now = new Date();
    const [groups, announcements, published, accepted, upcoming, upcomingDrives, policyBlocked, unread, offers, recentApplications, interviewCount] = await Promise.all([
      profile ? Application.aggregate([{ $match: { student: profile._id } }, { $group: { _id: '$status', count: { $sum: 1 } } }]) : [],
      Announcement.find(studentAnnouncementScope(profile)).select('title body priority publishedAt createdAt').sort({ _id: -1 }).limit(4).lean(),
      Company.distinct('_id', { archived: false }).then(companies => PlacementDrive.find({ status: 'PUBLISHED', company: { $in: companies },
        deadline: { $gt: now }, opensAt: { $lte: now } }).select(opportunityFields).populate('company', 'name').sort({ deadline: 1, _id: 1 }).lean()),
      profile && Application.exists({ student: profile._id, offerResponse: 'ACCEPTED' }),
      profile ? Application.distinct('_id', { student: profile._id, status: { $in: ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED'] } })
        .then(ids => Interview.find({ application: { $in: ids }, startsAt: { $gte: now }, cancelledAt: { $exists: false } }).select('round startsAt location instructions').sort({ startsAt: 1 }).limit(5)) : [],
      Company.distinct('_id', { archived: false }).then(companies => PlacementDrive.find({ status: 'PUBLISHED', company: { $in: companies },
        driveDate: { $gte: now } }).select('title driveDate').sort({ driveDate: 1 }).limit(5)),
      selectionPolicy(profile), Notification.countDocuments({ recipient: req.user._id, read: false }),
      profile ? Application.countDocuments({ student: profile._id, ...publishedOffer }) : 0,
      profile ? Application.find({ student: profile._id }).select('drive status')
        .sort({ createdAt: -1 }).limit(5).populate('drive', 'title') : [],
      profile ? Application.distinct('_id', { student: profile._id, status: { $in: ['SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED'] } })
        .then(ids => Interview.countDocuments({ application: { $in: ids }, startsAt: { $gte: now }, cancelledAt: { $exists: false } })) : 0,
    ]);
    const applied = new Set(profile ? (await Application.distinct('drive', { student: profile._id })).map(String) : []);
    const eligibleDrives = published.filter(drive => applicationEligibility(profile, drive, { now, alreadyApplied: applied.has(String(drive._id)), policyBlocked }).status === 'ELIGIBLE');
    const complete = profile ? [true, Boolean(profile.phone), profile.skills.length > 0, Boolean(profile.resume)].filter(Boolean).length * 25 : 0;
    send(res, { verification: profile?.verification ?? 'INCOMPLETE', complete, groups, eligible: eligibleDrives.length,
      eligiblePreview: eligibleDrives.slice(0, 4).map(({ _id, title, company, location, salaryLpa, deadline }) =>
        ({ _id, title, company: company?.name, location, salaryLpa, deadline })),
      offers, recentApplications, interviewCount, accepted: Boolean(accepted), upcoming, upcomingDrives, announcements, unread });
  });
  return router;
}
