import { Router } from 'express';
import { z } from 'zod';
import { AcademicBatch, AuditLog, Department, User } from '../models/administration.js';
import { Notification } from '../models/notification.js';
import { Company, PlacementDrive, driveStates } from '../models/placement.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID').toLowerCase();
const text = z.string().trim().min(2).max(160);
const list = schema => z.array(schema).max(30).refine(values => new Set(values).size === values.length, 'List entries must be unique');
const logo = z.string().max(88000).refine(value => {
  if (!value) return true;
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const bytes = Buffer.from(match[2], 'base64');
  return bytes.length <= 65536 && (match[1] === 'png'
    ? bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
    : bytes.subarray(0, 3).toString('hex') === 'ffd8ff');
}, 'Choose a PNG or JPEG logo of at most 64 KB');
const companyInput = z.strictObject({
  name: text, industry: text, description: z.string().trim().max(3000).default(''),
  website: z.string().url().max(500).refine(value => /^https?:\/\//i.test(value), 'Use an HTTP or HTTPS website').optional(),
  contactEmail: z.string().trim().email().max(254).toLowerCase(),
  logo: logo.optional(),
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
  PUBLISHED: ['DRAFT', 'SUBMITTED', 'APPROVED'],
  CLOSED: ['PUBLISHED'],
  COMPLETED: ['CLOSED'],
  CANCELLED: ['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED', 'CLOSED'],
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

  router.use(authenticate, officer);

  function companyData(body) {
    const data = parse(companyInput, body);
    return { ...data, nameKey: data.name.normalize('NFKC').toLowerCase() };
  }

  async function validateReferences(data) {
    const [company, departments, batches] = await Promise.all([
      Company.exists({ _id: data.company, archived: false }),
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
      model.find(filter).select(model === Company ? '+logo' : '').sort({ _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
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
    send(res, await paginate(Company, { ...searchFilter('name', query.search) }, query));
  });
  router.post('/companies', async (req, res) => {
    const company = await Company.create(companyData(req.body));
    await audit(req, 'Created company', company._id);
    const { nameKey, ...data } = company.toObject();
    send(res, data, 201);
  });
  router.put('/companies/:id', async (req, res) => {
    const company = await Company.findByIdAndUpdate(parse(id, req.params.id),
      { $set: companyData(req.body) }, { new: true, runValidators: true });
    if (!company) fail(404, 'COMPANY_NOT_FOUND', 'Company not found');
    await audit(req, 'Updated company', company._id);
    send(res, company);
  });
  router.patch('/companies/:id/archive', async (req, res) => {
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
    send(res, await paginate(PlacementDrive, filter, query));
  });
  router.post('/drives', async (req, res) => {
    const data = parse(driveInput, req.body);
    await validateReferences(data);
    const drive = await PlacementDrive.create({ ...data, createdBy: req.user._id });
    await audit(req, 'Created placement drive', drive._id);
    send(res, drive, 201);
  });

  async function loadDrive(req) {
    const filter = { _id: parse(id, req.params.id) };
    const drive = await PlacementDrive.findOne(filter);
    if (!drive) fail(404, 'DRIVE_NOT_FOUND', 'Placement drive not found');
    return drive;
  }
  router.get('/drives/:id', async (req, res) => send(res, await loadDrive(req)));
  router.put('/drives/:id', async (req, res) => {
    const drive = await loadDrive(req);
    const data = parse(driveInput, req.body);
    if (!['DRAFT', 'SUBMITTED', 'APPROVED'].includes(drive.status)) {
      fail(409, 'INVALID_TRANSITION', 'Only authorized draft drives can be edited');
    }
    await validateReferences(data);
    const updated = await PlacementDrive.findOneAndUpdate({ _id: drive._id, status: drive.status, updatedAt: drive.updatedAt },
      { $set: data }, { new: true, runValidators: true });
    if (!updated) fail(409, 'DRIVE_CHANGED', 'Reload the drive before editing');
    await audit(req, 'Updated placement drive', updated._id);
    send(res, updated);
  });
  router.post('/drives/:id/transition', async (req, res) => {
    const { status } = parse(z.strictObject({ status: z.enum(Object.keys(transitions)) }), req.body);
    const drive = await loadDrive(req);
    if (!transitions[status].includes(drive.status)) {
      fail(409, 'INVALID_TRANSITION', 'This drive cannot move to the requested status');
    }
    if (status === 'PUBLISHED') {
      await validateReferences(drive);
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
          recipient, title: 'New placement drive', destination: 'opportunities', body: updated.title,
        })));
      }
    }
    await audit(req, 'Placement drive ' + status.toLowerCase(), updated._id);
    send(res, updated);
  });
  return router;
}
