import { Router } from 'express';
import { Department, SystemSettings, User } from '../models/administration.js';
import { Company, PlacementDrive } from '../models/placement.js';
import { Application } from '../models/recruitment.js';

export const publicRoutes = Router();
publicRoutes.get('/overview', async (_req, res) => {
  const [settings, departmentCount, companies, registered, selected, accepted] = await Promise.all([
    SystemSettings.findById('college').select('collegeName contactEmail').lean(),
    Department.countDocuments({ archived: false }),
    Company.find({ archived: false }).select('name industry website +logo').lean(),
    User.countDocuments({ role: 'STUDENT', active: true }),
    Application.distinct('student', { status: 'SELECTED' }),
    Application.distinct('student', { status: 'SELECTED', offerResponse: 'ACCEPTED' }),
  ]);
  const companiesById = new Map(companies.map(company => [String(company._id), company]));
  const now = new Date();
  const published = { status: 'PUBLISHED', company: { $in: companies.map(company => company._id) } };
  const [drives, recruiting] = await Promise.all([
    PlacementDrive.find({ ...published, driveDate: { $gte: now } }).sort({ driveDate: 1 }).limit(8)
      .select('title company location driveDate deadline').lean(),
    PlacementDrive.distinct('company', published),
  ]);
  res.json({ success: true, message: 'Operation successful', data: {
    college: { name: settings?.collegeName ?? 'College Placement Cell', contactEmail: settings?.contactEmail ?? null },
    statistics: { activeStudents: registered, departments: departmentCount, recruitingCompanies: recruiting.length,
      selectedStudents: selected.length, acceptedStudents: accepted.length },
    sampleData: companies.some(company => company.name.endsWith(' (Synthetic)')),
    companies: recruiting.map(id => companiesById.get(String(id))).filter(Boolean).map(company => ({
      ...company, logo: /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(company.logo ?? '') ? company.logo : undefined,
    })),
    upcoming: drives.map(drive => ({ ...drive, company: companiesById.get(String(drive.company))?.name })),
  } });
});
