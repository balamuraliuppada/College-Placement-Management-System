import mongoose from 'mongoose';

const { Schema, model } = mongoose;
export const RefreshSession = model('RefreshSession', new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  digest: { type: String, required: true, unique: true, select: false },
  version: { type: Number, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true }));
