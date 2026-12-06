import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { User } from '../models/administration.js';
import { connectDatabase } from '../config/database.js';

const email = z.string().trim().email().toLowerCase().parse(process.env.BOOTSTRAP_ADMIN_EMAIL);
const password = z.string().min(14).refine(value => Buffer.byteLength(value) <= 72).parse(process.env.BOOTSTRAP_ADMIN_PASSWORD);

try {
  await connectDatabase();
  await User.init();
  const existing = await User.findOne({ email });
  if (existing && (existing.role !== 'ADMIN' || !existing.active)) throw new Error('Email belongs to another account');
  if (!existing) await User.create({ name: 'Administrator', email, role: 'ADMIN', passwordHash: await bcrypt.hash(password, 12) });
  console.log('Administrator account is available.');
} finally {
  await mongoose.disconnect();
}
