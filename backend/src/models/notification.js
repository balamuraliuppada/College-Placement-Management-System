import mongoose from 'mongoose';

const { Schema, model } = mongoose;

const notification = new Schema({
  recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true },
  body: { type: String, required: true },
  destination: { type: String, enum: ['announcements', 'opportunities', 'calendar', 'offers', 'applications'] },
  read: { type: Boolean, default: false },
}, { timestamps: true });
notification.index({ recipient: 1, read: 1, _id: -1 });
notification.index({ recipient: 1, _id: -1 });
export const Notification = model('Notification', notification);
