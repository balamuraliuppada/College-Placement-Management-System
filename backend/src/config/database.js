import mongoose from 'mongoose';

export function connectDatabase() {
  const password = process.env.MONGO_APP_PASSWORD;
  if (!password) throw new Error('MONGO_APP_PASSWORD is required');
  const uri = `mongodb://placement:${encodeURIComponent(password)}@mongodb:27017/college_placement_db`;
  return mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
}
