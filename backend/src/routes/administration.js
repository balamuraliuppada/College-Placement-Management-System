import { Company, PlacementDrive } from '../models/placement.js';
import { Student } from '../models/students.js';
import { Application } from '../models/recruitment.js';
import { recruiterRoutes } from './recruiter.js';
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
  router.use('/recruiter', recruiterRoutes({ authenticate, send, fail, parse }));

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
      eligibility, selections, responses, reviewGroups] = await Promise.all([
      User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 }, active: { $sum: { $cond: ['$active', 1, 0] } } } }]),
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
    ]);
    const selected = new Set(selections.map(String));
    const placementGroups = [...Map.groupBy(eligibility, record => String(record.department?._id)).values()].map(records => ({
      name: records[0].department?.name ?? 'Unknown department', eligible: records.length,
      selected: records.filter(record => selected.has(String(record._id))).length,
    }));
    const selectedEligible = placementGroups.reduce((sum, group) => sum + group.selected, 0);
    send(res, { groups, departments, academicBatches, recentActivity, activeCompanies, activeDrives,
      acceptedOffers: responses.length, selectionRate: eligibility.length ? 100 * selectedEligible / eligibility.length : null,
      placementGroups, reviewGroups });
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
    const user = await User.findOneAndUpdate({ _id: target, role: { $ne: 'ADMIN' } },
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

  admin.get('/users', async (req, res) => {
    const { page, limit, search, role, active } = parse(pagination, req.query);
    const filter = {};
    if (search) {
      const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ name: pattern }, { email: pattern }];
    }
    if (role) filter.role = role;
    if (active !== undefined) filter.active = active === 'true';
    const [records, total] = await Promise.all([
      User.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
      User.countDocuments(filter),
    ]);
    send(res, { records: records.map(publicUser), total, page, limit });
  });

  const managedRole = z.enum(['PLACEMENT_OFFICER', 'STUDENT', 'RECRUITER']);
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
      _id: parse(id, req.params.id), role: { $ne: 'ADMIN' },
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
