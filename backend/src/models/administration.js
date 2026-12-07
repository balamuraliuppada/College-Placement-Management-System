import mongoose from 'mongoose';

const { Schema, model } = mongoose;
export const roles = ['ADMIN', 'PLACEMENT_OFFICER', 'STUDENT'];

export const User = model('User', new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  localDemoCredentials: { type: Boolean, select: false },
  role: { type: String, enum: roles, required: true },
  active: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0 },
  passwordResetDigest: { type: String, select: false, index: { sparse: true } },
  passwordResetExpiresAt: { type: Date, select: false },
}, { timestamps: true }));

export const Department = model('Department', new Schema({
  code: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  archived: { type: Boolean, default: false },
}, { timestamps: true }));

const batchSchema = new Schema({
  admissionYear: { type: Number, required: true },
  graduationYear: { type: Number, required: true },
  active: { type: Boolean, default: true },
}, { timestamps: true });
batchSchema.index({ admissionYear: 1, graduationYear: 1 }, { unique: true });
export const AcademicBatch = model('AcademicBatch', batchSchema);

export const AuditLog = model('AuditLog', new Schema({
  actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  actorEmail: { type: String, required: true },
  action: { type: String, required: true },
  target: { type: String, required: true },
}, { timestamps: true }));

export const SystemSettings = model('SystemSettings', new Schema({
  _id: { type: String },
  collegeName: { type: String, required: true },
  contactEmail: { type: String, required: true },
  placementPolicy: { type: String, default: '' },
  allowMultipleOffers: { type: Boolean, default: false },
}, { timestamps: true }));
