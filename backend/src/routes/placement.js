import { Router } from 'express';
import { z } from 'zod';
import { AcademicBatch, AuditLog, Department, User } from '../models/administration.js';
import { Notification } from '../models/notification.js';
import { Company, PlacementDrive, driveStates } from '../models/placement.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID').toLowerCase();
const text = z.string().trim().min(2).max(160);
const list = schema => z.array(schema).max(30).refine(values => new Set(values).size === values.length, 'List entries must be unique');
const companyInput = z.strictObject({
  name: text, industry: text, description: z.string().trim().max(3000).default(''),
  website: z.string().url().max(500).refine(value => /^https?:\/\//i.test(value), 'Use an HTTP or HTTPS website').optional(),
  contactEmail: z.string().trim().email().max(254).toLowerCase(),
  recruiter: id.nullable().optional(),
});
const timestamp = z.iso.datetime({ offset: true }).transform(value => new Date(value));
const driveInput = z.strictObject({
  company: id, title: text, description: z.string().trim().min(10).max(6000), location: text,
  employmentType: z.enum(['FULL_TIME', 'INTERNSHIP', 'CONTRACT']),
  salaryLpa: z.number().min(0).max(1000), vacancies: z.number().int().min(1).max(10000),
  departments: list(id), batches: list(id), minCgpa: z.number().min(0).max(10),
  maxBacklogs: z.number().int().min(0).max(100), minSsc: z.number().min(0).max(100),
  minIntermediate: z.number().min(0).max(100), skills: list(text),
  opensAt: timestamp, deadline: timestamp, driveDate: timestamp, rounds: list(text),
}).refine(value => value.opensAt < value.deadline && value.deadline <= value.driveDate,
  'Opening must precede the deadline, and the deadline must be on or before the drive');
const pageInput = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(driveStates).optional(),
  search: z.string().trim().max(120).optional(),
});

const transitions = {
  SUBMITTED: { role: 'RECRUITER', from: ['DRAFT'] },
  APPROVED: { role: 'PLACEMENT_OFFICER', from: ['SUBMITTED'] },
  PUBLISHED: { role: 'PLACEMENT_OFFICER', from: ['DRAFT', 'APPROVED'] },
  CLOSED: { role: 'PLACEMENT_OFFICER', from: ['PUBLISHED'] },
  CANCELLED: { role: 'PLACEMENT_OFFICER', from: ['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED'] },
};

export function placementRoutes({ authenticate, send, fail, parse }) {
  const router = Router();
  const officer = (req, _res, next) => {
    if (req.user.role !== 'PLACEMENT_OFFICER') fail(403, 'FORBIDDEN', 'Placement officer access required');
    next();
  };
  const audit = (req, action, target) => AuditLog.create({
    actor: req.user._id, actorEmail: req.user.email, action, target: String(target),
  });

  router.use(authenticate, (req, _res, next) => {
    if (!['PLACEMENT_OFFICER', 'RECRUITER'].includes(req.user.role)) fail(403, 'FORBIDDEN', 'Placement access required');
    next();
  });

  function companyScope(req) {
    return req.user.role === 'RECRUITER' ? { recruiter: req.user._id, archived: false } : {};
  }

  async function companyData(body) {
    const data = parse(companyInput, body);
    if (data.recruiter && !await User.exists({ _id: data.recruiter, role: 'RECRUITER', active: true })) {
      fail(400, 'INVALID_RECRUITER', 'Choose an active recruiter account');
    }
    return { ...data, nameKey: data.name.normalize('NFKC').toLowerCase() };
  }

  async function allowedCompanies(req) {
    const companies = await Company.find(companyScope(req)).select('_id');
    return companies.map(company => company._id);
  }

  async function validateReferences(req, data) {
    const [company, departments, batches] = await Promise.all([
      Company.exists({ _id: data.company, archived: false, ...companyScope(req) }),
      Department.countDocuments({ _id: { $in: data.departments }, archived: false }),
      AcademicBatch.countDocuments({ _id: { $in: data.batches }, active: true }),
    ]);
    if (!company) fail(400, 'INVALID_COMPANY', 'Choose an available company');
    if (departments !== data.departments.length || batches !== data.batches.length) {
      fail(400, 'INVALID_ACADEMIC_CRITERIA', 'Choose active departments and batches');
    }
  }

  async function paginate(model, filter, { page, limit }) {
    const [records, total] = await Promise.all([
      model.find(filter).sort({ _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      model.countDocuments(filter),
    ]);
    return { records, total, page, limit };
  }

  function searchFilter(field, search) {
    if (!search) return {};
    return { [field]: new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') };
  }

  router.get('/companies', async (req, res) => {
    const query = parse(pageInput, req.query);
    send(res, await paginate(Company, { ...companyScope(req), ...searchFilter('name', query.search) }, query));
  });
  router.post('/companies', officer, async (req, res) => {
    const company = await Company.create(await companyData(req.body));
    await audit(req, 'Created company', company._id);
    const { nameKey, ...data } = company.toObject();
    send(res, data, 201);
  });
  router.put('/companies/:id', officer, async (req, res) => {
    const company = await Company.findByIdAndUpdate(parse(id, req.params.id),
      { $set: await companyData(req.body) }, { new: true, runValidators: true });
    if (!company) fail(404, 'COMPANY_NOT_FOUND', 'Company not found');
    await audit(req, 'Updated company', company._id);
    send(res, company);
  });
  router.patch('/companies/:id/archive', officer, async (req, res) => {
    const { archived } = parse(z.strictObject({ archived: z.boolean() }), req.body);
    const company = await Company.findByIdAndUpdate(parse(id, req.params.id), { $set: { archived } }, { new: true });
    if (!company) fail(404, 'COMPANY_NOT_FOUND', 'Company not found');
    await audit(req, archived ? 'Archived company' : 'Restored company', company._id);
    send(res, company);
  });

  router.get('/drives', async (req, res) => {
    const query = parse(pageInput, req.query);
    const filter = searchFilter('title', query.search);
    if (query.status) filter.status = query.status;
    if (req.user.role === 'RECRUITER') filter.company = { $in: await allowedCompanies(req) };
    send(res, await paginate(PlacementDrive, filter, query));
  });
  router.post('/drives', async (req, res) => {
    const data = parse(driveInput, req.body);
    await validateReferences(req, data);
    const drive = await PlacementDrive.create({ ...data, createdBy: req.user._id });
    await audit(req, 'Created placement drive', drive._id);
    send(res, drive, 201);
  });

  async function loadDrive(req) {
    const filter = { _id: parse(id, req.params.id) };
    if (req.user.role === 'RECRUITER') filter.company = { $in: await allowedCompanies(req) };
    const drive = await PlacementDrive.findOne(filter);
    if (!drive) fail(404, 'DRIVE_NOT_FOUND', 'Placement drive not found');
    return drive;
  }
  router.get('/drives/:id', async (req, res) => send(res, await loadDrive(req)));
  router.put('/drives/:id', async (req, res) => {
    const drive = await loadDrive(req);
    const data = parse(driveInput, req.body);
    if (drive.status !== 'DRAFT' || (req.user.role === 'RECRUITER' && !drive.createdBy.equals(req.user._id))) {
      fail(409, 'INVALID_TRANSITION', 'Only authorized draft drives can be edited');
    }
    await validateReferences(req, data);
    const updated = await PlacementDrive.findOneAndUpdate({ _id: drive._id, status: 'DRAFT', updatedAt: drive.updatedAt },
      { $set: data }, { new: true, runValidators: true });
    if (!updated) fail(409, 'DRIVE_CHANGED', 'Reload the drive before editing');
    await audit(req, 'Updated placement drive', updated._id);
    send(res, updated);
  });
  router.post('/drives/:id/transition', async (req, res) => {
    const { status } = parse(z.strictObject({ status: z.enum(Object.keys(transitions)) }), req.body);
    const transition = transitions[status];
    if (req.user.role !== transition.role) fail(403, 'FORBIDDEN', 'This action requires a different role');
    const drive = await loadDrive(req);
    if (!transition.from.includes(drive.status) || (status === 'SUBMITTED' && !drive.createdBy.equals(req.user._id)) ||
      (status === 'PUBLISHED' && drive.status === 'DRAFT' && !drive.createdBy.equals(req.user._id))) {
      fail(409, 'INVALID_TRANSITION', 'This drive cannot move to the requested status');
    }
    if (['SUBMITTED', 'APPROVED', 'PUBLISHED'].includes(status)) {
      await validateReferences(req, drive);
      if (drive.deadline <= new Date()) fail(409, 'DRIVE_EXPIRED', 'The application deadline has passed');
    }
    const updated = await PlacementDrive.findOneAndUpdate(
      { _id: drive._id, status: drive.status, updatedAt: drive.updatedAt },
      { $set: { status } }, { new: true, runValidators: true });
    if (!updated) fail(409, 'DRIVE_CHANGED', 'Reload the drive before changing its status');
    if (status === 'PUBLISHED') {
      const recipients = await User.distinct('_id', { role: 'STUDENT', active: true });
      for (let offset = 0; offset < recipients.length; offset += 500) {
        await Notification.insertMany(recipients.slice(offset, offset + 500).map(recipient => ({
          recipient, title: 'New placement drive', body: updated.title,
        })));
      }
    } else if (['APPROVED', 'CANCELLED'].includes(status)) {
      const company = await Company.findById(updated.company).select('recruiter');
      if (company?.recruiter) await Notification.create({
        recipient: company.recruiter, title: 'Placement drive ' + status.toLowerCase(), body: updated.title,
      });
    }
    await audit(req, 'Placement drive ' + status.toLowerCase(), updated._id);
    send(res, updated);
  });
  return router;
}
