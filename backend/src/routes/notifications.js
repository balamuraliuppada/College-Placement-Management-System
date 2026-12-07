import { Router } from 'express';
import { z } from 'zod';
import { Notification } from '../models/notification.js';

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid notification ID');
const page = z.coerce.number().int().min(1).max(10000).default(1);

export function notificationRoutes({ authenticate, send, fail, parse }) {
  const router = Router();
  router.use(authenticate);
  router.get('/unread', async (req, res) => {
    send(res, { unread: await Notification.countDocuments({ recipient: req.user._id, read: false }) });
  });
  router.get('/', async (req, res) => {
    const recipient = req.user._id;
    const current = parse(page, req.query.page);
    const [records, unread, total] = await Promise.all([
      Notification.find({ recipient }).sort({ _id: -1 }).skip((current - 1) * 20).limit(20),
      Notification.countDocuments({ recipient, read: false }),
      Notification.countDocuments({ recipient }),
    ]);
    send(res, { records, unread, total, page: current, limit: 20 });
  });
  router.patch('/read-all', async (req, res) => {
    await Notification.updateMany({ recipient: req.user._id, read: false }, { $set: { read: true } });
    send(res, {});
  });
  router.patch('/:id/read', async (req, res) => {
    const record = await Notification.findOneAndUpdate({ _id: parse(id, req.params.id), recipient: req.user._id },
      { $set: { read: true } }, { new: true });
    if (!record) fail(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
    send(res, record);
  });
  return router;
}
