import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import morgan from 'morgan';

export const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.json({ limit: '128kb' }));

app.get('/api/health', (_req, res) => {
  res.json({ success: true, message: 'API is running', data: {} });
});

app.get('/api/ready', async (_req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) throw new Error('Disconnected');
    await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
    res.json({ success: true, message: 'Database is ready', data: {} });
  } catch {
    res.status(503).json({ success: false, message: 'Database is unavailable', code: 'DB_UNAVAILABLE' });
  }
});

app.use((_req, res) => {
  res.status(404).json({ success: false, message: 'Route not found', code: 'NOT_FOUND' });
});

app.use((error, _req, res, _next) => {
  const invalidJson = error.type === 'entity.parse.failed';
  const tooLarge = error.type === 'entity.too.large';
  if (!invalidJson && !tooLarge) console.error(error);
  res.status(invalidJson ? 400 : tooLarge ? 413 : 500).json({
    success: false,
    message: invalidJson ? 'Invalid JSON' : tooLarge ? 'Request body is too large' : 'Unexpected server error',
    code: invalidJson ? 'INVALID_JSON' : tooLarge ? 'BODY_TOO_LARGE' : 'INTERNAL_ERROR',
  });
});
