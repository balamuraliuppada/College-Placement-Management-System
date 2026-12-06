import { Router } from 'express';
import { z } from 'zod';
import { Notification } from '../models/notification.js';
import { AuditLog, SystemSettings } from '../models/administration.js';
import { Company, PlacementDrive } from '../models/placement.js';
import { Student } from '../models/students.js';
import { Application, Interview } from '../models/recruitment.js';
import { recruiterApplication, recruiterDriveIds } from '../services/recruiter-scope.js';
import { applicationEligibility } from '../services/eligibility.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID');
const page = z.coerce.number().int().min(1).max(10000).default(1);
const statuses = ['APPLIED', 'SHORTLISTED', 'SELECTED', 'REJECTED', 'WITHDRAWN'];
const transitions = { SHORTLISTED: ['APPLIED'], REJECTED: ['APPLIED'] };

export function applicationRoutes({ authenticate, send, fail, parse }) {
  const router = Router();
  router.use(authenticate);

  const role = required => (req, _res, next) => {
    if (req.user.role !== required) fail(403, 'FORBIDDEN', 'This operation requires a different role');
    next();
  };
  const student = role('STUDENT');
  const officer = role('PLACEMENT_OFFICER');
  const recruiter = role('RECRUITER');
  async function ensureRecruitmentAccess(req, target) {
    if (req.user.role === 'PLACEMENT_OFFICER') return;
    if (req.user.role !== 'RECRUITER') fail(403, 'FORBIDDEN', 'Placement officer or recruiter access required');
    if (!await recruiterApplication(req.user._id, target)) fail(404, 'APPLICATION_NOT_FOUND', 'Application not found');
  }
  const audit = (req, action, target) => AuditLog.create({
    actor: req.user._id, actorEmail: req.user.email, action, target: String(target),
  });

  router.post('/drives/:id/apply', student, async (req, res) => {
    const now = new Date();
    const [profile, drive] = await Promise.all([
      Student.findOne({ user: req.user._id }).populate('user', 'active'),
      PlacementDrive.findOne({ _id: parse(id, req.params.id), status: 'PUBLISHED' }),
    ]);
    if (!drive) fail(404, 'DRIVE_NOT_FOUND', 'Placement drive not found');
    if (!await Company.exists({ _id: drive.company, archived: false })) fail(409, 'COMPANY_UNAVAILABLE', 'The company is currently unavailable');
    const [settings, accepted, duplicate] = await Promise.all([
      SystemSettings.findById('college').select('allowMultipleOffers'),
      profile && Application.exists({ student: profile._id, offerResponse: 'ACCEPTED' }),
      profile && Application.exists({ student: profile._id, drive: drive._id }),
    ]);
    const eligibility = applicationEligibility(profile, drive, { now, alreadyApplied: Boolean(duplicate),
      policyBlocked: Boolean(accepted && !settings?.allowMultipleOffers) });
    if (eligibility.status !== 'ELIGIBLE') fail(409, eligibility.status, eligibility.reasons.join('. '));
    const record = await Application.create({ drive: drive._id, student: profile._id, history: [{ status: 'APPLIED', at: now }] });
    await Promise.all([
      audit(req, 'Submitted application', record._id),
      Notification.create({ recipient: req.user._id, title: 'Application submitted', body: drive.title }),
    ]);
    send(res, record, 201);
  });

  router.get('/applications', async (req, res) => {
    const input = parse(z.object({ page, drive: id.optional(), status: z.enum(statuses).optional(),
      search: z.string().trim().max(120).optional() }), req.query);
    const { page: current, search, ...filter } = input;
    if (req.user.role === 'RECRUITER') {
      filter.drive = { $in: await recruiterDriveIds(req.user._id, filter.drive) };
    } else if (req.user.role !== 'PLACEMENT_OFFICER') {
      fail(403, 'FORBIDDEN', 'Placement officer or recruiter access required');
    }
    if (search) {
      const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const scope = await Application.distinct('student', filter);
      const students = await Student.find({ _id: { $in: scope } }).select('rollNumber user').populate('user', 'name');
      filter.student = { $in: students.filter(student => pattern.test(student.rollNumber) || pattern.test(student.user?.name ?? '')).map(student => student._id) };
    }
    const [records, total] = await Promise.all([
      Application.find(filter).sort({ _id: -1 }).skip((current - 1) * 20).limit(20)
        .populate('drive', 'title rounds').populate({ path: 'student', select: 'user rollNumber', populate: { path: 'user', select: 'name' } }).lean(),
      Application.countDocuments(filter),
    ]);
    const interviews = await Interview.find({ application: { $in: records.map(record => record._id) } }).select(req.user.role === 'RECRUITER' ? '+feedback' : '-feedback').sort({ startsAt: 1 }).lean();
    const byApplication = Map.groupBy(interviews, interview => String(interview.application));
    send(res, { records: records.map(record => ({ ...record, interviews: byApplication.get(String(record._id)) ?? [] })), total, page: current, limit: 20 });
  });

  router.post('/applications/:id/status', async (req, res) => {
    const { status } = parse(z.strictObject({ status: z.enum(Object.keys(transitions)) }), req.body);
    const target = parse(id, req.params.id);
    await ensureRecruitmentAccess(req, target);
    const record = await Application.findOneAndUpdate({ _id: target, status: { $in: transitions[status] } },
      { $set: { status }, $push: { history: { status, at: new Date() } } }, { new: true });
    if (!record) fail(409, 'INVALID_TRANSITION', 'Application cannot be moved to the requested status');
    const profile = await Student.findById(record.student).select('user');
    await Promise.all([
      audit(req, 'Application marked ' + status.toLowerCase(), record._id),
      Notification.create({ recipient: profile.user, title: 'Application ' + status.toLowerCase(),
        body: 'Your application moved to the ' + status.toLowerCase() + ' stage.' }),
    ]);
    send(res, record);
  });

  router.post('/applications/:id/recommendation', recruiter, async (req, res) => {
    const input = parse(z.strictObject({
      decision: z.enum(['SELECTED', 'REJECTED']), note: z.string().trim().max(1000),
    }), req.body);
    const target = parse(id, req.params.id);
    await ensureRecruitmentAccess(req, target);
    const record = await Application.findOneAndUpdate({
      _id: target, status: 'SHORTLISTED', 'recommendation.decision': { $exists: false },
    }, { $set: { recommendation: { ...input, recruiter: req.user._id, decidedAt: new Date() } } }, { new: true });
    if (!record) fail(409, 'RECOMMENDATION_UNAVAILABLE', 'Only shortlisted applications without a recommendation can be submitted');
    await audit(req, 'Submitted recruiter recommendation', record._id);
    send(res, record);
  });

  router.post('/applications/:id/approve-result', officer, async (req, res) => {
    const target = parse(id, req.params.id);
    const application = await Application.findOne({ _id: target, status: 'SHORTLISTED', 'recommendation.decision': { $exists: true } });
    if (!application) fail(409, 'NO_PENDING_RESULT', 'No pending recruiter result to approve');
    const status = application.recommendation.decision;
    const record = await Application.findOneAndUpdate({ _id: target, status: 'SHORTLISTED',
      'recommendation.decidedAt': application.recommendation.decidedAt },
    { $set: { status, 'recommendation.reviewedBy': req.user._id, 'recommendation.reviewedAt': new Date() }, $push: { history: { status, at: new Date() } } }, { new: true });
    if (!record) fail(409, 'RESULT_CHANGED', 'Reload before approving the result');
    const profile = await Student.findById(record.student).select('user');
    await Promise.all([
      audit(req, 'Approved recruiter result', record._id),
      Notification.create({ recipient: profile.user, title: 'Application ' + status.toLowerCase(), body: 'The placement office approved your final result.' }),
    ]);
    send(res, record);
  });

  router.post('/applications/:id/interviews', async (req, res) => {
    const input = parse(z.strictObject({
      round: z.string().trim().min(2).max(160),
      startsAt: z.iso.datetime({ offset: true }).transform(value => new Date(value)),
      location: z.string().trim().min(2).max(250),
    }), req.body);
    const target = parse(id, req.params.id);
    await ensureRecruitmentAccess(req, target);
    const application = await Application.findOne({ _id: target, status: 'SHORTLISTED', 'recommendation.decision': { $exists: false } }).populate('drive', 'rounds');
    if (!application) fail(409, 'NOT_SHORTLISTED', 'Only shortlisted applications can be scheduled');
    if (!application.drive?.rounds.includes(input.round)) fail(400, 'INVALID_ROUND', 'Select a round from the placement drive');
    if (input.startsAt <= new Date()) fail(400, 'INVALID_SCHEDULE', 'Choose a future interview time');
    const interview = await Interview.create({ ...input, application: application._id, scheduledBy: req.user._id });
    const profile = await Student.findById(application.student).select('user');
    await Promise.all([
      audit(req, 'Scheduled placement interview', interview._id),
      Notification.create({ recipient: profile.user, title: 'Interview scheduled',
        body: input.round + ' on ' + input.startsAt.toISOString() + ' · ' + input.location }),
    ]);
    send(res, interview, 201);
  });

  router.patch('/applications/:id/interviews/:interviewId/feedback', recruiter, async (req, res) => {
    const target = parse(id, req.params.id);
    const interviewId = parse(id, req.params.interviewId);
    await ensureRecruitmentAccess(req, target);
    const { feedback } = parse(z.strictObject({ feedback: z.string().trim().min(3).max(2000) }), req.body);
    const interview = await Interview.findOneAndUpdate({ _id: interviewId, application: target,
      startsAt: { $lte: new Date() }, completedAt: { $exists: false } },
    { $set: { feedback, completedAt: new Date() } }, { new: true }).select('+feedback');
    if (!interview) fail(409, 'FEEDBACK_UNAVAILABLE', 'Feedback can be recorded once after the interview starts');
    await audit(req, 'Completed interview round', interviewId);
    send(res, interview);
  });

  router.get('/interviews', async (req, res) => {
    if (!['PLACEMENT_OFFICER', 'RECRUITER'].includes(req.user.role)) fail(403, 'FORBIDDEN', 'Placement officer or recruiter access required');
    const current = parse(page, req.query.page);
    const filter = { startsAt: { $gte: new Date() } };
    if (req.user.role === 'RECRUITER') {
      const ids = await recruiterDriveIds(req.user._id);
      filter.application = { $in: await Application.distinct('_id', { drive: { $in: ids }, status: { $ne: 'WITHDRAWN' } }) };
    }
    const [records, total] = await Promise.all([
      Interview.find(filter).sort({ startsAt: 1, _id: 1 }).skip((current - 1) * 20).limit(20)
        .populate({ path: 'application', select: 'drive student status', populate: [
          { path: 'drive', select: 'title' },
          { path: 'student', select: 'rollNumber user', populate: { path: 'user', select: 'name' } },
        ] }).lean(),
      Interview.countDocuments(filter),
    ]);
    send(res, { records, total, page: current, limit: 20 });
  });
  return router;
}
