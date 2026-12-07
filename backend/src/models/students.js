import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = name => ({ type: Schema.Types.ObjectId, ref: name, required: true });

const studentSchema = new Schema({
  user: { ...ref('User'), unique: true },
  rollNumber: { type: String, required: true, unique: true },
  department: ref('Department'),
  batch: ref('AcademicBatch'),
  cgpa: { type: Number, required: true },
  backlogs: { type: Number, required: true },
  ssc: { type: Number, required: true },
  intermediate: { type: Number, required: true },
  skills: [String],
  phone: String,
  certifications: [String],
  projects: [String],
  internships: [String],
  github: String,
  linkedin: String,
  photo: { type: String, select: false },
  resume: { type: new Schema({ bytes: Number, uploadedAt: Date }, { _id: false }) },
  resumeKey: { type: String, select: false },
  verification: { type: String, enum: ['PENDING', 'VERIFIED', 'REJECTED'], default: 'PENDING' },
  reviewNote: { type: String, default: '' },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
studentSchema.index({ department: 1, batch: 1, verification: 1 });
export const Student = model('Student', studentSchema);

export const Announcement = model('Announcement', new Schema({
  title: { type: String, required: true },
  body: { type: String, required: true },
  audience: { type: String, enum: ['STUDENT', 'RECRUITER', 'ALL'], required: true },
  author: ref('User'),
  department: { type: Schema.Types.ObjectId, ref: 'Department' },
  batch: { type: Schema.Types.ObjectId, ref: 'AcademicBatch' },
  priority: { type: String, enum: ['NORMAL', 'IMPORTANT'], default: 'NORMAL' },
  draft: { type: Boolean, default: false },
  archived: { type: Boolean, default: false },
  publishedAt: Date,
}, { timestamps: true }));

export const visibleAnnouncement = { audience: { $in: ['STUDENT', 'ALL'] }, draft: { $ne: true }, archived: { $ne: true } };

export function studentAnnouncementScope(profile) {
  return { ...visibleAnnouncement, $and: ['department', 'batch'].map(key => ({
    $or: [{ [key]: null }, ...(profile?.[key] ? [{ [key]: profile[key]._id ?? profile[key] }] : [])],
  })) };
}
