import { Company, PlacementDrive } from '../models/placement.js';
import { Application } from '../models/recruitment.js';

export function assignedCompanies(recruiter) {
  return { recruiter, archived: false };
}

export async function recruiterDriveIds(recruiter, drive) {
  const companies = await Company.distinct('_id', assignedCompanies(recruiter));
  return PlacementDrive.distinct('_id', { company: { $in: companies }, ...(drive && { _id: drive }) });
}

export async function recruiterApplication(recruiter, id, { includeWithdrawn = false } = {}) {
  const application = await Application.findById(id);
  if (!application || (!includeWithdrawn && application.status === 'WITHDRAWN')) return null;
  const drive = await PlacementDrive.findById(application.drive).select('company');
  return drive && await Company.exists({ _id: drive.company, ...assignedCompanies(recruiter) }) ? application : null;
}
