import mongoose from 'mongoose';
import { app } from './app.js';

const password = process.env.MONGO_APP_PASSWORD;
if (!password) throw new Error('MONGO_APP_PASSWORD is required');

const uri = `mongodb://placement:${encodeURIComponent(password)}@mongodb:27017/college_placement_db`;
await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
const server = app.listen(5000, '0.0.0.0', () => console.log('API listening on port 5000'));

function shutdown() {
  const deadline = setTimeout(() => process.exit(1), 8000);
  deadline.unref();
  server.close(async () => {
    try {
      await mongoose.disconnect();
      process.exitCode = 0;
    } catch {
      process.exitCode = 1;
    } finally {
      clearTimeout(deadline);
    }
  });
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
