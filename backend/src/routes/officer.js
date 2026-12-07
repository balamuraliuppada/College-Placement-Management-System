import { csv } from '../services/csv.js';
import { Router } from 'express';
import { z } from 'zod';
import { AcademicBatch, AuditLog, Department, User } from '../models/administration.js';
import { Notification } from '../models/notification.js';
import { publishedOffer, Application, Interview } from '../models/recruitment.js';
import { Company, PlacementDrive } from '../models/placement.js';
import { Announcement, Student, visibleAnnouncement } from '../models/students.js';
import { academicEligibility } from '../services/eligibility.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID');
const profile = z.strictObject({
  user: id, rollNumber: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,32}$/),
  department: id, batch: id, cgpa: z.number().min(0).max(10), backlogs: z.number().int().min(0).max(100),
  ssc: z.number().min(0).max(100), intermediate: z.number().min(0).max(100),
  skills: z.array(z.string().trim().min(1).max(80)).max(30),
});
const review = z.strictObject({
  verification: z.enum(['VERIFIED', 'REJECTED']),
  reviewNote: z.string().trim().max(1000).default(''),
}).refine(input => input.verification === 'VERIFIED' || input.reviewNote.length > 0, 'Enter a reason for rejection');
const filters = z.object({
  search: z.string().trim().max(120).optional(), department: id.optional(), batch: id.optional(),
  verification: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).optional(),
  minCgpa: z.coerce.number().min(0).max(10).optional(), maxBacklogs: z.coerce.number().int().min(0).max(100).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
});
const reportFilters = z.object({
  department: id.optional(), batch: id.optional(), company: id.optional(),
  status: z.enum(['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED', 'WITHDRAWN']).optional(),
  from: z.iso.date().optional(), to: z.iso.date().optional(),
}).refine(input => !input.from || !input.to || input.from <= input.to, 'Start date must be on or before end date');

const announcement = z.strictObject({
  title: z.string().trim().min(3).max(160), body: z.string().trim().min(5).max(3000),
  audience: z.enum(['STUDENT', 'ALL']).default('STUDENT'),
  department: id.nullable().optional(),
  batch: id.nullable().optional(),
  priority: z.enum(['NORMAL', 'IMPORTANT']).default('NORMAL'),
  draft: z.boolean().optional(),
});

const studentRecords = filter => Student.find(filter)
  .populate('user', 'name email active').populate('department', 'name code').populate('batch', 'admissionYear graduationYear')
  .sort({ rollNumber: 1 }).lean();

export function officerRoutes({ authenticate, send, fail, parse }) {
  const router = Router();
  router.use(authenticate, (req, _res, next) => {
    if (req.user.role !== 'PLACEMENT_OFFICER') fail(403, 'FORBIDDEN', 'Placement officer access required');
    next();
  });
  const audit = (req, action, target) => AuditLog.create({
    actor: req.user._id, actorEmail: req.user.email, action, target: String(target),
  });

  router.get('/catalog', async (_req, res) => {
    const [departments, batches, companies, drives] = await Promise.all([
      Department.find({ archived: false }).select('name code').sort({ code: 1 }),
      AcademicBatch.find({ active: true }).select('admissionYear graduationYear').sort({ graduationYear: -1 }),
      Company.find({ archived: false }).select('name').sort({ name: 1 }),
      PlacementDrive.find({ status: { $in: ['PUBLISHED', 'CLOSED', 'COMPLETED'] } }).select('title company').sort({ _id: -1 }).limit(100),
    ]);
    send(res, { departments, batches, companies, drives });
  });

  router.get('/dashboard', async (_req, res) => {
    const [registered, verified, profiles, companies, published, upcoming, groups, recentActivity, interviews, offers, announcements, upcomingCount, interviewCount, activeDrives] = await Promise.all([
      User.countDocuments({ role: 'STUDENT' }),
      Student.countDocuments({ verification: 'VERIFIED' }),
      Student.countDocuments(),
      Company.countDocuments({ archived: false }),
      PlacementDrive.countDocuments({ status: 'PUBLISHED' }),
      PlacementDrive.find({ status: 'PUBLISHED', driveDate: { $gte: new Date() } }).sort({ driveDate: 1 }).limit(10).select('title driveDate'),
      Student.aggregate([{ $group: { _id: '$department', total: { $sum: 1 },
        verified: { $sum: { $cond: [{ $eq: ['$verification', 'VERIFIED'] }, 1, 0] } } } }]),
      AuditLog.find({ action: /^(Placement drive|Updated placement drive|Created placement drive|Reviewed student|Recorded student|Updated student)/ })
        .sort({ _id: -1 }).limit(8).select('actorEmail action createdAt'),
      Interview.find({ startsAt: { $gt: new Date() }, cancelledAt: { $exists: false } }).sort({ startsAt: 1 }).limit(5)
        .populate({ path: 'application', select: 'drive', populate: { path: 'drive', select: 'title' } }),
      Application.countDocuments(publishedOffer),
      Announcement.find(visibleAnnouncement).sort({ _id: -1 }).limit(4),
      PlacementDrive.countDocuments({ status: 'PUBLISHED', driveDate: { $gte: new Date() } }),
      Interview.countDocuments({ startsAt: { $gt: new Date() }, cancelledAt: { $exists: false } }),
      PlacementDrive.countDocuments({ status: 'PUBLISHED', opensAt: { $lte: new Date() }, deadline: { $gt: new Date() } }),
    ]);
    const departmentRows = await Department.find({ _id: { $in: groups.map(group => group._id) } }).select('name').lean();
    const names = new Map(departmentRows.map(record => [String(record._id), record.name]));
    const [applicationGroups, selected, eligibleIds] = await Promise.all([
      Application.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Application.find({ status: 'SELECTED' }).select('student drive updatedAt').populate({ path: 'drive', select: 'salaryLpa company', populate: { path: 'company', select: 'name' } }).lean(),
      Student.distinct('_id', {
        verification: 'VERIFIED', user: { $in: await User.distinct('_id', { role: 'STUDENT', active: true }) },
      }),
    ]);
    const selectedIds = new Set(selected.map(record => String(record.student)));
    const placed = selectedIds.size;
    const eligiblePopulation = eligibleIds.length;
    const selectionRate = eligiblePopulation ? 100 * eligibleIds.filter(student => selectedIds.has(String(student))).length / eligiblePopulation : null;
    const placedProfiles = await Student.find({ _id: { $in: [...selectedIds] } }).select('department batch').lean();
    const countBy = (data, key) => {
      const result = new Map();
      for (const record of data) {
        const value = key(record);
        if (value) result.set(value, (result.get(value) ?? 0) + 1);
      }
      return result;
    };
    const departmentSelections = countBy(placedProfiles, profile => String(profile.department));
    const companySelections = [...countBy(selected, record => record.drive?.company?.name)]
      .map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    const monthlySelections = [...countBy(selected, record => record.updatedAt?.toISOString().slice(0, 7))]
      .sort(([a], [b]) => a.localeCompare(b)).map(([month, count]) => ({ month, count }));
    const salaries = selected.map(record => record.drive?.salaryLpa).filter(Number.isFinite).sort((a, b) => a - b);
    const middle = Math.floor(salaries.length / 2);
    const salary = salaries.length ? {
      highest: salaries.at(-1),
      average: salaries.reduce((sum, value) => sum + value, 0) / salaries.length,
      median: salaries.length % 2 ? salaries[middle] : (salaries[middle - 1] + salaries[middle]) / 2,
    } : null;
    send(res, { registered, verified, profiles, companies, published, upcoming, recentActivity, interviews, offers, announcements, upcomingCount, interviewCount, activeDrives,
      applicationGroups, placed, eligiblePopulation, selectionRate, salary, companySelections, monthlySelections,
      departments: groups.map(group => ({ ...group, name: names.get(String(group._id)), selected: departmentSelections.get(String(group._id)) ?? 0 })) });
  });

  async function studentFilter(query) {
    const filter = {};
    for (const key of ['department', 'batch', 'verification']) if (query[key]) filter[key] = query[key];
    if (query.minCgpa !== undefined) filter.cgpa = { $gte: query.minCgpa };
    if (query.maxBacklogs !== undefined) filter.backlogs = { $lte: query.maxBacklogs };
    if (query.search) {
      const pattern = new RegExp(query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const accounts = await User.find({ role: 'STUDENT', name: pattern }).distinct('_id');
      filter.$or = [{ rollNumber: pattern }, { user: { $in: accounts } }];
    }
    return filter;
  }

  router.get('/students', async (req, res) => {
    const query = parse(filters, req.query);
    const filter = await studentFilter(query);
    const [records, total] = await Promise.all([
      studentRecords(filter).skip((query.page - 1) * 20).limit(20), Student.countDocuments(filter),
    ]);
    send(res, { records, total, page: query.page, limit: 20 });
  });

  router.get('/students/:id/profile', async (req, res) => {
    const [record] = await studentRecords({ _id: parse(id, req.params.id) }).limit(1);
    if (!record) fail(404, 'STUDENT_NOT_FOUND', 'Student profile not found');
    send(res, record);
  });

  router.get('/students.csv', async (req, res) => {
    const filter = await studentFilter(parse(filters, req.query));
    const records = await studentRecords(filter).limit(10001);
    if (records.length > 10000) fail(413, 'EXPORT_TOO_LARGE', 'Narrow the filters before exporting');
    const rows = [['Roll number', 'Name', 'Email', 'Department', 'Admission year', 'Graduation year', 'CGPA', 'Backlogs', 'SSC', 'Intermediate', 'Verification']];
    for (const student of records) {
      rows.push([student.rollNumber, student.user?.name, student.user?.email, student.department?.name,
        student.batch?.admissionYear, student.batch?.graduationYear, student.cgpa, student.backlogs, student.ssc, student.intermediate, student.verification]);
    }
    res.attachment('placement-students.csv').type('text/csv').send(rows.map(row => row.map(csv).join(',')).join('\r\n'));
  });

  router.get('/student-accounts', async (_req, res) => {
    const [assigned, accounts] = await Promise.all([
      Student.distinct('user'),
      User.find({ role: 'STUDENT', active: true }).select('name email').sort({ name: 1 }).lean(),
    ]);
    const assignedIds = new Set(assigned.map(String));
    send(res, accounts.filter(account => !assignedIds.has(String(account._id))));
  });

  async function validateProfile(input) {
    const references = await Promise.all([
      User.exists({ _id: input.user, role: 'STUDENT', active: true }),
      Department.exists({ _id: input.department, archived: false }),
      AcademicBatch.exists({ _id: input.batch, active: true }),
    ]);
    if (references.some(record => !record)) fail(400, 'INVALID_PROFILE_REFERENCE', 'Choose an active student, department and batch');
  }

  router.post('/students', async (req, res) => {
    const input = parse(profile, req.body);
    await validateProfile(input);
    const record = await Student.create(input);
    await audit(req, 'Recorded student profile', record._id);
    send(res, record, 201);
  });

  router.put('/students/:id', async (req, res) => {
    const input = parse(profile, req.body);
    await validateProfile(input);
    const record = await Student.findOneAndUpdate({ _id: parse(id, req.params.id), user: input.user },
      { $set: { ...input, verification: 'PENDING', reviewNote: '' }, $unset: { reviewedBy: 1 }, $inc: { __v: 1 } },
      { new: true, runValidators: true });
    if (!record) fail(404, 'STUDENT_NOT_FOUND', 'Student profile not found');
    await audit(req, 'Updated student profile', record._id);
    send(res, record);
  });

  router.post('/students/:id/review', async (req, res) => {
    const input = parse(review, req.body);
    const record = await Student.findOneAndUpdate({ _id: parse(id, req.params.id), verification: 'PENDING' },
      { $set: { ...input, reviewedBy: req.user._id }, $inc: { __v: 1 } }, { new: true });
    if (!record) fail(409, 'PROFILE_NOT_PENDING', 'Only pending profiles can be reviewed');
    await Promise.all([
      audit(req, 'Reviewed student profile', record._id),
      Notification.create({ recipient: record.user, title: 'Academic profile ' + input.verification.toLowerCase(),
        body: input.reviewNote || 'The placement office reviewed your academic profile.' }),
    ]);
    send(res, record);
  });

  router.get('/drives/:id/eligibility', async (req, res) => {
    const drive = await PlacementDrive.findById(parse(id, req.params.id));
    if (!drive) fail(404, 'DRIVE_NOT_FOUND', 'Placement drive not found');
    const query = parse(filters, req.query);
    const { page } = query;
    const filter = await studentFilter(query);
    const [students, total] = await Promise.all([studentRecords(filter).skip((page - 1) * 20).limit(20), Student.countDocuments(filter)]);
    send(res, { page, limit: 20, total, records: students.map(student => {
      const reasons = academicEligibility(student, drive);
      return { rollNumber: student.rollNumber, name: student.user?.name, eligible: reasons.length === 0, reasons };
    }) });
  });

  async function reportRows(query) {
    const filter = {};
    const profileFilter = {};
    if (query.department) profileFilter.department = query.department;
    if (query.batch) profileFilter.batch = query.batch;
    if (Object.keys(profileFilter).length) filter.student = { $in: await Student.distinct('_id', profileFilter) };
    if (query.company) filter.drive = { $in: await PlacementDrive.distinct('_id', { company: query.company }) };
    if (query.status) filter.status = query.status;
    if (query.from || query.to) {
      filter.updatedAt = {};
      if (query.from) filter.updatedAt.$gte = new Date(query.from);
      if (query.to) {
        const end = new Date(query.to);
        end.setUTCDate(end.getUTCDate() + 1);
        filter.updatedAt.$lt = end;
      }
    }

    const records = await Application.find(filter).sort({ updatedAt: -1, _id: -1 }).limit(10001)
      .populate({ path: 'student', select: 'rollNumber department batch user', populate: [
        { path: 'user', select: 'name' }, { path: 'department', select: 'name' },
        { path: 'batch', select: 'admissionYear graduationYear' },
      ] }).populate({ path: 'drive', select: 'title salaryLpa company', populate: { path: 'company', select: 'name' } }).lean();
    if (records.length > 10000) fail(413, 'REPORT_TOO_LARGE', 'Narrow the filters before viewing the report');
    return records.map(record => ({
      id: record._id, student: record.student?.user?.name, studentId: record.student?._id, rollNumber: record.student?.rollNumber,
      department: record.student?.department?.name, batch: record.student?.batch ? record.student.batch.admissionYear + 'â€“' + record.student.batch.graduationYear : null,
      company: record.drive?.company?.name, drive: record.drive?.title, driveId: record.drive?._id, salaryLpa: record.drive?.salaryLpa,
      status: record.status, updatedAt: record.updatedAt,
    }));
  }
  router.get('/reports/applications', async (req, res) => {
    const query = parse(reportFilters, req.query);
    const records = await reportRows(query);
    const counts = { APPLIED: 0, SHORTLISTED: 0, INTERVIEW_SCHEDULED: 0, SELECTED: 0, REJECTED: 0, WITHDRAWN: 0 };
    for (const record of records) counts[record.status] += 1;
    const selectedStudents = new Set(records.filter(record => record.status === 'SELECTED' && record.studentId)
      .map(record => String(record.studentId))).size;
    const populationFilter = { verification: 'VERIFIED',
      user: { $in: await User.distinct('_id', { role: 'STUDENT', active: true }) } };
    if (query.department) populationFilter.department = query.department;
    if (query.batch) populationFilter.batch = query.batch;
    const population = await studentRecords(populationFilter).limit(10001);
    if (population.length > 10000) fail(413, 'REPORT_TOO_LARGE', 'Choose a department or batch before viewing the report');
    const selected = records.filter(record => record.status === 'SELECTED');
    const selectedIds = new Set(selected.map(record => String(record.studentId)));
    const placed = population.filter(record => selectedIds.has(String(record._id))).length;
    const populationBy = field => {
      const groups = Map.groupBy(population, record => String(record[field]?._id ?? 'Unknown'));
      return [...groups.values()].map(group => {
        const value = group[0][field];
        return { name: field === 'department' ? value?.name : value && value.admissionYear + 'â€“' + value.graduationYear,
          eligible: group.length, placed: group.filter(record => selectedIds.has(String(record._id))).length };
      });
    };
    const recruitmentBy = (field, name) => [...Map.groupBy(records, record => record[field]).values()].map(group => ({
      name: group[0][name] ?? 'Unknown', applications: group.length,
      selected: group.filter(record => record.status === 'SELECTED').length,
    }));
    const salary = { 'Under 6 LPA': 0, '6 to under 10 LPA': 0, '10 to under 15 LPA': 0, '15 LPA and above': 0 };
    for (const record of selected) {
      const amount = record.salaryLpa;
      if (!Number.isFinite(amount)) continue;
      const band = amount < 6 ? 'Under 6 LPA' : amount < 10 ? '6 to under 10 LPA' : amount < 15 ? '10 to under 15 LPA' : '15 LPA and above';
      salary[band] += 1;
    }
    const rounds = await Interview.aggregate([
      { $match: { application: { $in: records.map(record => record.id) } } },
      { $group: { _id: '$round', scheduled: { $sum: 1 },
        completed: { $sum: { $cond: [{ $ifNull: ['$completedAt', false] }, 1, 0] } } } },
      { $sort: { _id: 1 } },
    ]);
    const roster = population.map(record => ({
      name: record.user?.name, rollNumber: record.rollNumber, department: record.department?.name,
      placed: selectedIds.has(String(record._id)),
    }));
    send(res, { records: records.slice(0, 100), total: records.length, counts, selectedStudents,
      placement: { eligible: population.length, placed, unplaced: population.length - placed,
        percentage: population.length ? 100 * placed / population.length : null },
      departments: populationBy('department'), batches: populationBy('batch'),
      companies: recruitmentBy('company', 'company'), drives: recruitmentBy('driveId', 'drive'),
      salary, rounds, roster,
    });
  });
  router.get('/reports/applications.csv', async (req, res) => {
    const records = await reportRows(parse(reportFilters, req.query));
    const rows = [['Student', 'Roll number', 'Department', 'Batch', 'Company', 'Drive', 'Salary LPA', 'Status', 'Updated (UTC)']];
    for (const record of records) rows.push([record.student, record.rollNumber, record.department, record.batch,
      record.company, record.drive, record.salaryLpa, record.status, record.updatedAt?.toISOString()]);
    res.attachment('placement-applications.csv').type('text/csv').send(rows.map(row => row.map(csv).join(',')).join('\r\n'));
  });

  async function announcementData(body) {
    const { draft, ...data } = parse(announcement, body);
    if (data.department && !await Department.exists({ _id: data.department, archived: false })) {
      fail(400, 'INVALID_DEPARTMENT', 'Choose an active department');
    }
    if (data.batch && !await AcademicBatch.exists({ _id: data.batch, active: true })) {
      fail(400, 'INVALID_BATCH', 'Choose an active academic batch');
    }
    return { ...data, department: data.department ?? null, batch: data.batch ?? null, draft };
  }

  async function notifyAnnouncement(record) {
    const scope = { active: true, role: record.audience === 'ALL' ? { $in: ['STUDENT', 'PLACEMENT_OFFICER'] } : 'STUDENT' };
    if (record.department || record.batch) {
      scope.role = 'STUDENT';
      scope._id = { $in: await Student.distinct('user', {
        ...(record.department && { department: record.department }), ...(record.batch && { batch: record.batch }),
      }) };
    }
    const recipients = await User.distinct('_id', scope);
    for (let offset = 0; offset < recipients.length; offset += 500) {
      await Notification.insertMany(recipients.slice(offset, offset + 500).map(recipient => ({
        recipient, title: record.title, body: record.body, destination: 'announcements',
      })));
    }
  }

  router.get('/announcements', async (_req, res) => {
    send(res, await Announcement.find({ archived: { $ne: true }, audience: { $in: ['STUDENT', 'ALL'] } }).sort({ createdAt: -1 }).limit(50));
  });
  router.post('/announcements', async (req, res) => {
    const { draft, ...data } = await announcementData(req.body);
    const record = await Announcement.create({ ...data, draft: draft ?? false, author: req.user._id,
      ...(draft !== true && { publishedAt: new Date() }) });
    if (!record.draft) await notifyAnnouncement(record);
    await audit(req, record.draft ? 'Created announcement draft' : 'Published announcement', record._id);
    send(res, record, 201);
  });
  router.put('/announcements/:id', async (req, res) => {
    const { draft: _draft, ...data } = await announcementData(req.body);
    const record = await Announcement.findOneAndUpdate({ _id: parse(id, req.params.id), archived: { $ne: true }, draft: true },
      { $set: data }, { new: true, runValidators: true });
    if (!record) fail(409, 'ANNOUNCEMENT_UNAVAILABLE', 'Only active drafts can be edited');
    await audit(req, 'Updated announcement draft', record._id);
    send(res, record);
  });
  router.post('/announcements/:id/publish', async (req, res) => {
    const record = await Announcement.findOneAndUpdate({ _id: parse(id, req.params.id), archived: { $ne: true }, draft: true },
      { $set: { draft: false, publishedAt: new Date() } }, { new: true });
    if (!record) fail(409, 'ANNOUNCEMENT_UNAVAILABLE', 'Only active drafts can be published');
    await notifyAnnouncement(record);
    await audit(req, 'Published announcement', record._id);
    send(res, record);
  });
  router.delete('/announcements/:id', async (req, res) => {
    const record = await Announcement.findOneAndUpdate({ _id: parse(id, req.params.id), archived: { $ne: true } },
      { $set: { archived: true } });
    if (!record) fail(404, 'ANNOUNCEMENT_NOT_FOUND', 'Announcement not found');
    await audit(req, 'Archived announcement', record._id);
    send(res, {});
  });

  return router;
}
