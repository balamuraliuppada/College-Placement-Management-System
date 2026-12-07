import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = name => ({ type: Schema.Types.ObjectId, ref: name, required: true });
const application = new Schema({
  drive: ref('PlacementDrive'),
  student: ref('Student'),
  recommendation: {
    decision: { type: String, enum: ['SELECTED', 'REJECTED'] },
    note: String,
    recruiter: { type: Schema.Types.ObjectId, ref: 'User' },
    decidedAt: Date,
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
  },
  status: { type: String, enum: ['APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'SELECTED', 'REJECTED', 'WITHDRAWN'], default: 'APPLIED' },
  history: [{ _id: false, status: String, at: Date }],
  offerPublishedAt: Date,
  offerSalaryLpa: Number,
  offerNote: String,
  offerResponse: { type: String, enum: ['ACCEPTED', 'DECLINED'] },
  offerRespondedAt: Date,
  exclusiveAcceptance: Boolean,
}, { timestamps: true });
application.index({ student: 1, exclusiveAcceptance: 1 }, { unique: true, partialFilterExpression: { exclusiveAcceptance: true } });
application.index({ student: 1, drive: 1 }, { unique: true });
export const Application = model('Application', application);

// Legacy selected records issued an offer as part of recording the result.
export const publishedOffer = {
  status: 'SELECTED',
  $or: [{ offerPublishedAt: { $exists: false } }, { offerPublishedAt: { $type: 'date' } }],
};

const interview = new Schema({
  application: ref('Application'),
  round: { type: String, required: true },
  startsAt: { type: Date, required: true },
  location: { type: String, required: true },
  instructions: String,
  cancelledAt: Date,
  scheduledBy: ref('User'),
  feedback: { type: String, select: false },
  completedAt: Date,
}, { timestamps: true });
interview.index({ application: 1, round: 1 }, { unique: true });
export const Interview = model('Interview', interview);
