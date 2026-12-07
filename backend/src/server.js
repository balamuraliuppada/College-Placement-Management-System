import { RefreshSession } from './models/refresh-session.js';
import { Application, Interview } from './models/recruitment.js';
import { Student } from './models/students.js';
import { Company, PlacementDrive } from './models/placement.js';
import { connectDatabase } from './config/database.js';
import { AcademicBatch, Department, User } from './models/administration.js';
import mongoose from 'mongoose';
import { app } from './app.js';

await connectDatabase();
await Promise.all([User.init(), Department.init(), AcademicBatch.init(), Company.init(), PlacementDrive.init(), Student.init(), Application.init(), Interview.init(), RefreshSession.init()]);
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
