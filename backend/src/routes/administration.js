import { Company, PlacementDrive } from '../models/placement.js';
import { csv } from '../services/csv.js';
import { Student } from '../models/students.js';
import { Application } from '../models/recruitment.js';
import { studentRoutes } from './student.js';
import { notificationRoutes } from './notifications.js';
import { resumeRoutes } from './resumes.js';
import { applicationRoutes } from './applications.js';
import { officerRoutes } from './officer.js';
import { placementRoutes } from './placement.js';
import { Router } from 'express';
import bcrypt from 'bcrypt';
import { authenticationRoutes } from './authentication.js';
import { z } from 'zod';
import { AcademicBatch, AuditLog, Department, SystemSettings, User, roles } from '../models/administration.js';

const send = (res, data, status = 200) => res.status(status).json({ success: true, message: 'Operation successful', data });
const fail = (status, code, message) => { throw Object.assign(new Error(message), { status, code }); };
const parse = (schema, input) => {
  const result = schema.safeParse(input);
  if (!result.success) fail(400, 'INVALID_INPUT', result.error.issues[0].message);
  return result.data;
};
const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID');
const name = z.string().trim().min(2).max(120);
const email = z.string().trim().email().max(254).toLowerCase();
const password = z.string().min(10).refine(value => Buffer.byteLength(value) <= 72, 'Password must fit within 72 UTF-8 bytes');
const publicUser = ({ _id, name, email, role, active }) => ({ _id, name, email, role, active });

export function administrationRoutes(secret) {
  const router = Router();
  const { router: auth, authenticate } = authenticationRoutes({ secret, send, fail, parse });
  router.use('/auth', auth);

  router.use('/placement', placementRoutes({ authenticate, send, fail, parse }));
  router.use('/officer', officerRoutes({ authenticate, send, fail, parse }));
  router.use('/recruitment', applicationRoutes({ authenticate, send, fail, parse }));
  router.use('/files', resumeRoutes({ authenticate, send, fail, parse }));
  router.use('/notifications', notificationRoutes({ authenticate, send, fail, parse }));
  router.use('/student', studentRoutes({ authenticate, send, fail, parse }));

  const admin = Router();
  admin.use(authenticate, (req, _res, next) => {
    if (req.user.role !== 'ADMIN') fail(403, 'FORBIDDEN', 'Administrator access required');
    next();
  });
  router.use('/admin', admin);

  const audit = (req, action, target) => AuditLog.create({
    actor: req.user._id, actorEmail: req.user.email, action, target: String(target),
  });

  admin.get('/dashboard', async (_req, res) => {
    const now = new Date();
    const [groups, departments, academicBatches, recentActivity, activeCompanies, activeDrives,
      eligibility, selections, responses, reviewGroups, totalDrives, topPackage, inProgress, studentProfiles] = await Promise.all([
      User.aggregate([{ $match: { role: { $in: roles } } }, { $group: { _id: '$role', count: { $sum: 1 }, active: { $sum: { $cond: ['$active', 1, 0] } } } }]),
      Department.countDocuments(),
      AcademicBatch.countDocuments(),
      AuditLog.find().sort({ _id: -1 }).limit(8).lean(),
      Company.countDocuments({ archived: false }),
      Company.distinct('_id', { archived: false }).then(companies => PlacementDrive.countDocuments({
        company: { $in: companies }, status: 'PUBLISHED', opensAt: { $lte: now }, deadline: { $gt: now },
      })),
      User.distinct('_id', { role: 'STUDENT', active: true }).then(users =>
        Student.find({ user: { $in: users }, verification: 'VERIFIED' }).select('department').populate('department', 'name code').lean()),
      Application.distinct('student', { status: 'SELECTED' }),
      Application.distinct('student', { status: 'SELECTED', offerResponse: 'ACCEPTED' }),
      Student.aggregate([{ $group: { _id: '$verification', count: { $sum: 1 } } }]),
      PlacementDrive.countDocuments(),
      Application.aggregate([{ $match: { status: 'SELECTED' } },
        { $lookup: { from: PlacementDrive.collection.name, localField: 'drive', foreignField: '_id', as: 'drive' } },
        { $unwind: '$drive' }, { $group: { _id: null, amount: { $max: '$drive.salaryLpa' } } }]),
      Application.distinct('student', { status: { $in: ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED'] } }),
      Student.find().select('user').populate('user', 'role').lean(),
    ]);
    const selected = new Set(selections.map(String));
    const inProgressSet = new Set(inProgress.map(String));
    const profiles = studentProfiles.filter(row => row.user?.role === 'STUDENT');
    const selectedStudents = profiles.filter(row => selected.has(String(row._id))).length;
    const reviewing = profiles.filter(row => !selected.has(String(row._id)) && inProgressSet.has(String(row._id))).length;
    const totalStudents = groups.find(row => row._id === 'STUDENT')?.count ?? 0;
    const placementGroups = [...Map.groupBy(eligibility, record => String(record.department?._id)).values()].map(records => ({
      code: records[0].department?.code,
      name: records[0].department?.name ?? 'Unknown department', eligible: records.length,
      selected: records.filter(record => selected.has(String(record._id))).length,
    }));
    const selectedEligible = placementGroups.reduce((sum, group) => sum + group.selected, 0);
    send(res, { groups, departments, academicBatches, recentActivity, activeCompanies, activeDrives,
      acceptedOffers: responses.length, selectionRate: eligibility.length ? 100 * selectedEligible / eligibility.length : null,
      placementGroups, reviewGroups, totalDrives, selectedStudents, highestPackage: topPackage[0]?.amount ?? null,
      placementStatus: { Selected: selectedStudents, 'In process': reviewing, 'Not placed': totalStudents - selectedStudents - reviewing } });
  });

  const settings = z.strictObject({
    collegeName: name,
    contactEmail: email,
    placementPolicy: z.string().trim().max(5000),
    allowMultipleOffers: z.boolean(),
  });

  admin.get('/settings', async (_req, res) => send(res, await SystemSettings.findById('college')));
  admin.put('/settings', async (req, res) => {
    const record = await SystemSettings.findByIdAndUpdate('college', { $set: parse(settings, req.body) },
      { upsert: true, new: true, runValidators: true });
    await audit(req, 'Updated college settings', record._id);
    send(res, record);
  });

  admin.patch('/profile', async (req, res) => {
    const input = parse(z.strictObject({ name }), req.body);
    const user = await User.findByIdAndUpdate(req.user._id, { $set: input }, { new: true, runValidators: true });
    await audit(req, 'Updated administrator profile', user._id);
    send(res, publicUser(user));
  });

  admin.post('/users/:id/password', async (req, res) => {
    const target = parse(id, req.params.id);
    const input = parse(z.strictObject({ password }), req.body);
    const user = await User.findOneAndUpdate({ _id: target, role: { $in: ['PLACEMENT_OFFICER', 'STUDENT'] } },
      { $set: { passwordHash: await bcrypt.hash(input.password, 12) }, $inc: { tokenVersion: 1 },
        $unset: { passwordResetDigest: 1, passwordResetExpiresAt: 1 } });
    if (!user) fail(404, 'MANAGED_USER_NOT_FOUND', 'Managed account not found');
    await audit(req, 'Reset managed account password', target);
    send(res, {});
  });

  const pagination = z.object({
    page: z.coerce.number().int().min(1).max(100000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional(),
    role: z.enum(roles).optional(),
    active: z.enum(['true', 'false']).optional(),
  });
  admin.get('/audit-logs', async (req, res) => {
    const { page, limit } = parse(pagination, req.query);
    const [records, total] = await Promise.all([
      AuditLog.find().sort({ _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AuditLog.countDocuments(),
    ]);
    send(res, { records, total, page, limit });
  });

  const accountFilters = pagination.extend({
    department: id.optional(), batch: id.optional(), placement: z.enum(['SELECTED', 'IN_PROCESS', 'NOT_PLACED']).optional(),
  });

  async function accountQuery(query) {
    const filter = { role: query.role ?? { $in: roles } };
    if (query.active !== undefined) filter.active = query.active === 'true';
    const profiles = query.role === 'STUDENT';
    const criteria = { ...(query.department && { department: query.department }), ...(query.batch && { batch: query.batch }) };
    if (query.placement) {
      const [selected, pending] = await Promise.all([
        Application.distinct('student', { status: 'SELECTED' }),
        Application.distinct('student', { status: { $in: ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED'] } }),
      ]);
      if (query.placement === 'NOT_PLACED' && !query.department && !query.batch) {
        filter._id = { $nin: await Student.distinct('user', { _id: { $in: [...selected, ...pending] } }) };
      } else {
        criteria._id = query.placement === 'SELECTED' ? { $in: selected } : query.placement === 'IN_PROCESS'
          ? { $in: pending, $nin: selected } : { $nin: [...selected, ...pending] };
      }
    }
    if (Object.keys(criteria).length) filter._id = { $in: await Student.distinct('user', criteria) };
    if (query.search) {
      const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(escaped, 'i');
      filter.$or = [{ name: pattern }, { email: pattern }];
      if (profiles) filter.$or.push({ _id: { $in: await Student.distinct('user', { rollNumber: pattern }) } });
    }
    return { filter, profiles };
  }

  async function attachProfiles(accounts) {
    const profiles = await Student.find({ user: { $in: accounts.map(account => account._id) } })
      .populate('department', 'name').populate('batch', 'admissionYear graduationYear').lean();
    const [selected, active] = await Promise.all([
      Application.distinct('student', { student: { $in: profiles.map(profile => profile._id) }, status: 'SELECTED' }),
      Application.distinct('student', { student: { $in: profiles.map(profile => profile._id) }, status: { $in: ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED'] } }),
    ]);
    const selectedIds = new Set(selected.map(String));
    const activeIds = new Set(active.map(String));
    const byAccount = new Map(profiles.map(profile => [String(profile.user), profile]));
    return accounts.map(account => {
      const profile = byAccount.get(String(account._id));
      return { ...publicUser(account), profile, placement: selectedIds.has(String(profile?._id)) ? 'Selected'
        : activeIds.has(String(profile?._id)) ? 'In process' : 'Not placed' };
    });
  }

  admin.get('/users', async (req, res) => {
    const query = parse(accountFilters, req.query);
    const { page, limit } = query;
    const { filter, profiles } = await accountQuery(query);
    const [records, total] = await Promise.all([
      User.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      User.countDocuments(filter),
    ]);
    send(res, { records: profiles ? await attachProfiles(records) : records.map(publicUser), total, page, limit });
  });

  admin.get('/students.csv', async (req, res) => {
    const query = parse(accountFilters, { ...req.query, role: 'STUDENT' });
    const { filter } = await accountQuery(query);
    const accounts = await User.find(filter).sort({ name: 1, _id: 1 }).limit(10001).lean();
    if (accounts.length > 10000) fail(413, 'EXPORT_TOO_LARGE', 'Narrow the filters before exporting');
    const rows = [['Name', 'Email', 'Roll number', 'Department', 'Graduation year', 'CGPA', 'Backlogs', 'Contact', 'Active', 'Placement']];
    for (const record of await attachProfiles(accounts)) {
      const { profile } = record;
      rows.push([record.name, record.email, profile?.rollNumber, profile?.department?.name, profile?.batch?.graduationYear,
        profile?.cgpa, profile?.backlogs, profile?.phone, record.active ? 'Yes' : 'No', record.placement]);
    }
    res.attachment('college-students.csv').type('text/csv').send(rows.map(row => row.map(csv).join(',')).join('\r\n'));
  });

  admin.get('/student-catalog', async (_req, res) => {
    const [departments, batches] = await Promise.all([
      Department.find({ archived: false }).select('name code').sort({ name: 1 }),
      AcademicBatch.find({ active: true }).select('admissionYear graduationYear').sort({ graduationYear: 1 }),
    ]);
    send(res, { departments, batches });
  });

  admin.put('/student-profiles/:id', async (req, res) => {
    const user = parse(id, req.params.id);
    const input = parse(z.strictObject({
      rollNumber: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,32}$/),
      department: id, batch: id, cgpa: z.number().min(0).max(10),
      backlogs: z.number().int().min(0).max(100),
      ssc: z.number().min(0).max(100), intermediate: z.number().min(0).max(100),
      phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,22}$/),
    }), req.body);
    const references = await Promise.all([
      User.exists({ _id: user, role: 'STUDENT' }),
      Department.exists({ _id: input.department, archived: false }),
      AcademicBatch.exists({ _id: input.batch, active: true }),
    ]);
    if (references.some(record => !record)) fail(400, 'INVALID_PROFILE_REFERENCE', 'Choose a student, active department and active batch');
    const record = await Student.findOneAndUpdate({ user },
      { $set: { ...input, verification: 'PENDING', reviewNote: '' }, $unset: { reviewedBy: 1 }, $inc: { __v: 1 } },
      { new: true, upsert: true, runValidators: true });
    await audit(req, 'Updated student academic record', record._id);
    send(res, record);
  });

  const managedRole = z.enum(['PLACEMENT_OFFICER', 'STUDENT']);
  admin.post('/users', async (req, res) => {
    const input = parse(z.strictObject({ name, email, password, role: managedRole }), req.body);
    const user = await User.create({
      name: input.name, email: input.email, role: input.role,
      passwordHash: await bcrypt.hash(input.password, 12),
    });
    await audit(req, 'Created managed account', user._id);
    send(res, publicUser(user), 201);
  });
  admin.patch('/users/:id', async (req, res) => {
    const input = parse(z.strictObject({ name, email, role: managedRole, active: z.boolean() })
      .partial().refine(value => Object.keys(value).length > 0, 'Provide changes'), req.body);
    const user = await User.findOneAndUpdate({
      _id: parse(id, req.params.id), role: { $in: ['PLACEMENT_OFFICER', 'STUDENT'] },
    }, { $set: input, ...((input.email !== undefined || input.role !== undefined || input.active !== undefined) && {
      $inc: { tokenVersion: 1 }, $unset: { passwordResetDigest: 1, passwordResetExpiresAt: 1 },
    }) }, { new: true, runValidators: true });
    if (!user) fail(404, 'MANAGED_USER_NOT_FOUND', 'Managed account not found');
    await audit(req, 'Updated managed account', user._id);
    send(res, publicUser(user));
  });

  const department = z.strictObject({
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,16}$/),
    name,
    archived: z.boolean().optional(),
  });
  const year = z.number().int().min(1900).max(2200);
  const batch = z.strictObject({
    admissionYear: year, graduationYear: year, active: z.boolean().optional(),
  }).refine(value => value.graduationYear > value.admissionYear, 'Graduation year must follow admission year');

  for (const [path, model, schema, sort] of [
    ['/departments', Department, department, { code: 1 }],
    ['/academic-batches', AcademicBatch, batch, { admissionYear: -1, graduationYear: -1 }],
  ]) {
    admin.get(path, async (_req, res) => send(res, await model.find().sort(sort)));
    admin.post(path, async (req, res) => {
      const record = await model.create(parse(schema, req.body));
      await audit(req, 'Created ' + model.modelName, record._id);
      send(res, record, 201);
    });
    admin.put(path + '/:id', async (req, res) => {
      const record = await model.findByIdAndUpdate(parse(id, req.params.id),
        { $set: parse(schema, req.body) }, { new: true, runValidators: true });
      if (!record) fail(404, 'RECORD_NOT_FOUND', 'Academic record not found');
      await audit(req, 'Updated ' + model.modelName, record._id);
      send(res, record);
    });
  }

  return router;
}
