import { constants } from 'node:fs';
import { open, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { resolve } from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { recruiterApplication } from '../services/recruiter-scope.js';
import { Student } from '../models/students.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 2 } }).single('resume');
const directory = process.env.RESUME_DIRECTORY ?? '/data/resumes';
const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid record ID');
const pathname = key => resolve(directory, key + '.pdf');
const pdfHeader = /^%PDF-[12]\.\d(?:\r\n|\r|\n)/;
const pdfFooter = /%%EOF[\t\n\f\r ]*$/;

async function remove(key) {
  if (!key) return;
  try {
    await unlink(pathname(key));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Resume cleanup failed', error.code);
  }
}

export function resumeRoutes({ authenticate, send, fail, parse }) {
  const router = Router();
  router.use(authenticate);
  const student = (req, _res, next) => {
    if (req.user.role !== 'STUDENT') fail(403, 'FORBIDDEN', 'Student access required');
    next();
  };
  const receive = (req, res, next) => upload(req, res, error => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return res.status(tooLarge ? 413 : 400).json({
        success: false, code: 'INVALID_UPLOAD',
        message: tooLarge ? 'The resume cannot exceed 5 MB' : 'Upload one PDF in the resume field',
      });
    }
    next(error);
  });

  router.put('/me/resume', student, receive, async (req, res) => {
    const file = req.file;
    if (!file || file.mimetype !== 'application/pdf' || !pdfHeader.test(file.buffer.subarray(0, 16).toString('ascii'))
      || !pdfFooter.test(file.buffer.subarray(-1024).toString('ascii'))) {
      fail(400, 'INVALID_PDF', 'Upload a valid PDF resume');
    }
    const record = await Student.findOne({ user: req.user._id }).select('+resumeKey');
    if (!record) fail(404, 'STUDENT_NOT_FOUND', 'Create an academic profile before uploading a resume');

    const key = randomUUID();
    const resume = { bytes: file.size, uploadedAt: new Date() };
    const match = { _id: record._id, resumeKey: record.resumeKey ?? { $exists: false } };
    await writeFile(pathname(key), file.buffer, { flag: 'wx', mode: 0o600 });
    // A database write can succeed even if its response is lost. Retain the file if the outcome is unknown.
    const updated = await Student.updateOne(match, { $set: { resume, resumeKey: key } });
    if (!updated.modifiedCount) {
      await remove(key);
      fail(409, 'RESUME_CHANGED', 'Reload before modifying the resume');
    }
    await remove(record.resumeKey);
    send(res, resume);
  });

  router.delete('/me/resume', student, async (req, res) => {
    const old = await Student.findOneAndUpdate({ user: req.user._id, resumeKey: { $exists: true } },
      { $unset: { resume: 1, resumeKey: 1 } }).select('+resumeKey');
    await remove(old?.resumeKey);
    send(res, {});
  });

  async function download(filter, res) {
    const record = await Student.findOne(filter).select('+resumeKey');
    if (!record?.resumeKey) fail(404, 'RESUME_NOT_FOUND', 'Resume not found');
    let handle;
    try {
      handle = await open(pathname(record.resumeKey), constants.O_RDONLY);
    } catch (error) {
      if (error.code === 'ENOENT') fail(404, 'RESUME_NOT_FOUND', 'Resume not found');
      throw error;
    }
    res.set('Cache-Control', 'private, no-store').attachment('resume.pdf').type('application/pdf');
    await pipeline(handle.createReadStream(), res);
  }

  router.get('/me/resume', student, (req, res) => download({ user: req.user._id }, res));
  router.get('/students/:id/resume', (req, _res, next) => {
    if (req.user.role !== 'PLACEMENT_OFFICER') fail(403, 'FORBIDDEN', 'Placement officer access required');
    next();
  }, (req, res) => download({ _id: parse(id, req.params.id) }, res));
  router.get('/applications/:id/resume', async (req, res) => {
    if (req.user.role !== 'RECRUITER') fail(403, 'FORBIDDEN', 'Recruiter access required');
    const application = await recruiterApplication(req.user._id, parse(id, req.params.id));
    if (!application) fail(404, 'APPLICATION_NOT_FOUND', 'Application not found');
    await download({ _id: application.student }, res);
  });
  return router;
}
