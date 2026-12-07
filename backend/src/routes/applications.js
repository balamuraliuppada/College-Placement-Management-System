import { Router } from 'express';
import { z } from 'zod';
import { Notification } from '../models/notification.js';
import { AuditLog, SystemSettings } from '../models/administration.js';
import { Company, PlacementDrive } from '../models/placement.js';
import { Student } from '../models/students.js';
import { Application, Interview } from '../models/recruitment.js';
import { applicationEligibility } from '../services/eligibility.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID');
const page = z.coerce.number().int().min(1).max(10000).default(1);
const statuses = ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED', 'WITHDRAWN'];
const schedule = {
  startsAt: z.iso.datetime({ offset: true }).transform(value => new Date(value)),
  location: z.string().trim().min(2).max(250),
  instructions: z.string().trim().max(2000).default(''),
};
const transitions = { SHORTLISTED: ['APPLIED'], SELECTED: ['SHORTLISTED', 'INTERVIEW_SCHEDULED'], REJECTED: ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED'] };

export function applicationRoutes({ authenticate, send, fail, parse }) {
  const router = Router();
  router.use(authenticate);

  const role = required => (req, _res, next) => {
    if (req.user.role !== required) fail(403, 'FORBIDDEN', 'This operation requires a different role');
    next();
  };
  const student = role('STUDENT');
  const officer = role('PLACEMENT_OFFICER');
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
      Notification.create({ recipient: req.user._id, title: 'Application submitted', destination: 'applications', body: drive.title }),
    ]);
    send(res, record, 201);
  });

  router.get('/applications', officer, async (req, res) => {
    const input = parse(z.object({ page, drive: id.optional(), status: z.enum(statuses).optional(),
      search: z.string().trim().max(120).optional(), results: z.enum(['true']).optional() }), req.query);
    const { page: current, search, results, ...filter } = input;
    if (results && !filter.status) filter.status = { $in: ['SELECTED', 'REJECTED'] };
    if (search) {
      const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const scope = await Application.distinct('student', filter);
      const students = await Student.find({ _id: { $in: scope } }).select('rollNumber user').populate('user', 'name');
      filter.student = { $in: students.filter(student => pattern.test(student.rollNumber) || pattern.test(student.user?.name ?? '')).map(student => student._id) };
    }
    const [records, total] = await Promise.all([
      Application.find(filter).sort({ _id: -1 }).skip((current - 1) * 20).limit(20)
        .populate('drive', 'title rounds salaryLpa').populate({ path: 'student', select: 'user rollNumber resume', populate: { path: 'user', select: 'name' } }).lean(),
      Application.countDocuments(filter),
    ]);
    const interviews = await Interview.find({ application: { $in: records.map(record => record._id) } }).sort({ startsAt: 1 }).lean();
    const byApplication = Map.groupBy(interviews, interview => String(interview.application));
    send(res, { records: records.map(record => ({ ...record, interviews: byApplication.get(String(record._id)) ?? [] })), total, page: current, limit: 20 });
  });

  router.post('/applications/:id/status', officer, async (req, res) => {
    const { status } = parse(z.strictObject({ status: z.enum(Object.keys(transitions)) }), req.body);
    const target = parse(id, req.params.id);
    if (status === 'SELECTED' && !await Interview.exists({ application: target, cancelledAt: { $exists: false } })) {
      fail(409, 'INTERVIEW_REQUIRED', 'Schedule an interview before recording a selection');
    }
    const record = await Application.findOneAndUpdate({ _id: target, status: { $in: transitions[status] } },
      { $set: { status, ...(status === 'SELECTED' && { offerPublishedAt: null }) },
        $push: { history: { status, at: new Date() } } }, { new: true });
    if (!record) fail(409, 'INVALID_TRANSITION', 'Application cannot be moved to the requested status');
    const profile = await Student.findById(record.student).select('user');
    await Promise.all([
      audit(req, 'Application marked ' + status.toLowerCase(), record._id),
      Notification.create({ recipient: profile.user, title: 'Application ' + status.toLowerCase(),
        body: 'Your application moved to the ' + status.toLowerCase() + ' stage.' }),
    ]);
    send(res, record);
  });

  const offerInput = z.strictObject({
    offerSalaryLpa: z.number().min(0).max(1000).optional(),
    offerNote: z.string().trim().max(2000).optional(),
  });
  router.patch('/applications/:id/offer', officer, async (req, res) => {
    const input = parse(offerInput, req.body);
    const record = await Application.findOneAndUpdate({
      _id: parse(id, req.params.id), status: 'SELECTED', offerResponse: { $exists: false },
    }, { $set: input }, { new: true });
    if (!record) fail(409, 'OFFER_UNAVAILABLE', 'Only selected applications with unanswered offers can be edited');
    await audit(req, 'Updated placement offer', record._id);
    send(res, record);
  });

  router.post('/applications/:id/publish-offer', officer, async (req, res) => {
    const input = parse(offerInput, req.body ?? {});
    const record = await Application.findOneAndUpdate({
      _id: parse(id, req.params.id), status: 'SELECTED', offerPublishedAt: { $type: 'null' },
    }, { $set: { ...input, offerPublishedAt: new Date() } }, { new: true });
    if (!record) fail(409, 'OFFER_UNAVAILABLE', 'Only selected applications with unpublished offers can receive a new offer');
    const profile = await Student.findById(record.student).select('user');
    await Promise.all([
      audit(req, 'Published placement offer', record._id),
      Notification.create({ recipient: profile.user, title: 'Placement offer published', destination: 'offers',
        body: 'Review and respond to your offer in My Offers.' }),
    ]);
    send(res, record);
  });

  router.post('/applications/:id/interviews', officer, async (req, res) => {
    const input = parse(z.strictObject({
      round: z.string().trim().min(2).max(160),
      ...schedule,
    }), req.body);
    const target = parse(id, req.params.id);
    const application = await Application.findOne({ _id: target, status: { $in: ['SHORTLISTED', 'INTERVIEW_SCHEDULED'] } }).populate('drive', 'rounds');
    if (!application) fail(409, 'NOT_SHORTLISTED', 'Only shortlisted applications can be scheduled');
    if (!application.drive?.rounds.includes(input.round)) fail(400, 'INVALID_ROUND', 'Select a round from the placement drive');
    if (input.startsAt <= new Date()) fail(400, 'INVALID_SCHEDULE', 'Choose a future interview time');
    const interview = await Interview.create({ ...input, application: application._id, scheduledBy: req.user._id });
    await Application.updateOne({ _id: application._id, status: 'SHORTLISTED' },
      { $set: { status: 'INTERVIEW_SCHEDULED' }, $push: { history: { status: 'INTERVIEW_SCHEDULED', at: new Date() } } });
    const profile = await Student.findById(application.student).select('user');
    await Promise.all([
      audit(req, 'Scheduled placement interview', interview._id),
      Notification.create({ recipient: profile.user, title: 'Interview scheduled', destination: 'calendar',
        body: input.round + ' on ' + input.startsAt.toISOString() + ' Â· ' + input.location }),
    ]);
    send(res, interview, 201);
  });

  router.patch('/interviews/:id', officer, async (req, res) => {
    const input = parse(z.strictObject(schedule), req.body);
    if (input.startsAt <= new Date()) fail(400, 'INVALID_SCHEDULE', 'Choose a future interview time');
    const record = await Interview.findOneAndUpdate({
      _id: parse(id, req.params.id), completedAt: { $exists: false },
      $or: [{ startsAt: { $gt: new Date() } }, { cancelledAt: { $exists: true } }],
    }, { $set: input, $unset: { cancelledAt: 1 } }, { new: true });
    if (!record) fail(409, 'INTERVIEW_UNAVAILABLE', 'This interview can no longer be rescheduled');
    await interviewNotice(req, record, 'Interview rescheduled');
    send(res, record);
  });

  router.delete('/interviews/:id', officer, async (req, res) => {
    const record = await Interview.findOneAndUpdate({
      _id: parse(id, req.params.id), startsAt: { $gt: new Date() },
      cancelledAt: { $exists: false }, completedAt: { $exists: false },
    }, { $set: { cancelledAt: new Date() } }, { new: true });
    if (!record) fail(409, 'INTERVIEW_UNAVAILABLE', 'Only upcoming interviews can be cancelled');
    await interviewNotice(req, record, 'Interview cancelled');
    send(res, record);
  });

  async function interviewNotice(req, interview, title) {
    const application = await Application.findById(interview.application).select('student');
    const profile = application && await Student.findById(application.student).select('user');
    await Promise.all([
      audit(req, title, interview._id),
      profile && Notification.create({ recipient: profile.user, title, destination: 'calendar', body: interview.round }),
    ]);
  }

  router.patch('/applications/:id/interviews/:interviewId/feedback', officer, async (req, res) => {
    const target = parse(id, req.params.id);
    const interviewId = parse(id, req.params.interviewId);
    const { feedback } = parse(z.strictObject({ feedback: z.string().trim().min(3).max(2000) }), req.body);
    const interview = await Interview.findOneAndUpdate({ _id: interviewId, application: target,
      startsAt: { $lte: new Date() }, completedAt: { $exists: false }, cancelledAt: { $exists: false } },
    { $set: { feedback, completedAt: new Date() } }, { new: true }).select('+feedback');
    if (!interview) fail(409, 'FEEDBACK_UNAVAILABLE', 'Feedback can be recorded once after the interview starts');
    await audit(req, 'Completed interview round', interviewId);
    send(res, interview);
  });

  router.get('/interviews', officer, async (req, res) => {
    const current = parse(page, req.query.page);
    const filter = { startsAt: { $gte: new Date() } };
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
