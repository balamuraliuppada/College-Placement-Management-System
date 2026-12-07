import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const reference = (ref, required = true) => ({ type: Schema.Types.ObjectId, ref, required });

export const Company = model('Company', new Schema({
  name: { type: String, required: true },
  nameKey: { type: String, required: true, unique: true, select: false },
  industry: { type: String, required: true },
  description: { type: String, default: '' },
  website: String,
  logo: { type: String, select: false },
  contactEmail: { type: String, required: true },
  recruiter: reference('User', false),
  demo: { type: Boolean, select: false },
  archived: { type: Boolean, default: false },
}, { timestamps: true }));

export const driveStates = ['DRAFT', 'SUBMITTED', 'APPROVED', 'PUBLISHED', 'CLOSED', 'COMPLETED', 'CANCELLED'];

const drive = new Schema({
  company: reference('Company'),
  createdBy: reference('User'),
  title: { type: String, required: true },
  description: { type: String, required: true },
  location: { type: String, required: true },
  employmentType: { type: String, enum: ['FULL_TIME', 'INTERNSHIP', 'CONTRACT'], required: true },
  salaryLpa: { type: Number, required: true },
  vacancies: { type: Number, required: true },
  departments: [reference('Department')],
  batches: [reference('AcademicBatch')],
  minCgpa: { type: Number, required: true },
  maxBacklogs: { type: Number, required: true },
  minSsc: { type: Number, required: true },
  minIntermediate: { type: Number, required: true },
  skills: [String],
  opensAt: { type: Date, required: true },
  deadline: { type: Date, required: true },
  driveDate: { type: Date, required: true },
  rounds: [String],
  status: { type: String, enum: driveStates, default: 'DRAFT' },
}, { timestamps: true });
drive.index({ company: 1, status: 1, driveDate: 1 });
drive.index({ status: 1, driveDate: 1 });
export const PlacementDrive = model('PlacementDrive', drive);
