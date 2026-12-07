import { Router } from 'express';
import { Department, SystemSettings, User } from '../models/administration.js';
import { Company, PlacementDrive } from '../models/placement.js';
import { Student } from '../models/students.js';
import { Application } from '../models/recruitment.js';

export const publicRoutes = Router();
publicRoutes.get('/overview', async (_req, res) => {
  const [settings, departmentCount, companies, registered, selected, accepted, verified] = await Promise.all([
    SystemSettings.findById('college').select('collegeName contactEmail').lean(),
    Department.countDocuments({ archived: false }),
    Company.find({ archived: false }).select('name industry website +logo +demo').lean(),
    User.countDocuments({ role: 'STUDENT', active: true }),
    Application.distinct('student', { status: 'SELECTED' }),
    Application.distinct('student', { status: 'SELECTED', offerResponse: 'ACCEPTED' }),
    User.distinct('_id', { role: 'STUDENT', active: true }).then(users =>
      Student.distinct('_id', { user: { $in: users }, verification: 'VERIFIED' })),
  ]);
  const companiesById = new Map(companies.map(company => [String(company._id), company]));
  const published = { status: { $in: ['PUBLISHED', 'CLOSED', 'COMPLETED'] }, company: { $in: companies.map(company => company._id) } };
  const [driveCount, recruiting] = await Promise.all([
    PlacementDrive.countDocuments(published),
    PlacementDrive.distinct('company', published),
  ]);
  const selectedIds = new Set(selected.map(String));
  const placementPercentage = verified.length
    ? Math.round(1000 * verified.filter(id => selectedIds.has(String(id))).length / verified.length) / 10
    : null;
  res.json({ success: true, message: 'Operation successful', data: {
    college: { name: settings?.collegeName ?? 'College Placement Cell', contactEmail: settings?.contactEmail ?? null },
    statistics: { activeStudents: registered, departments: departmentCount, recruitingCompanies: recruiting.length,
      placementDrives: driveCount, selectedStudents: selected.length, placementPercentage, acceptedStudents: accepted.length },
    sampleData: companies.some(company => company.demo || company.name.endsWith(' (Synthetic)')),
    companies: recruiting.map(id => companiesById.get(String(id))).filter(Boolean).map(company => ({
      _id: company._id, name: company.name.replace(/\s*\(Synthetic\)$/, ''), industry: company.industry, website: company.website,
      logo: /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(company.logo ?? '') ? company.logo : undefined,
    })),
  } });
});
