import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import nodemailer from 'nodemailer';

export async function sendPasswordReset(email, link) {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, RESET_FROM, NODE_ENV } = process.env;
  const message = 'Reset your placement portal password using this link within 20 minutes: ' + link;
  if (SMTP_HOST) {
    const port = Number(SMTP_PORT || 587);
    const transport = nodemailer.createTransport({
      host: SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
      ...(SMTP_USER && { auth: { user: SMTP_USER, pass: SMTP_PASSWORD } }),
      connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    });
    await transport.sendMail({ from: RESET_FROM, to: email, subject: 'Placement portal password reset', text: message });
    return;
  }
  if (NODE_ENV !== 'development') throw new Error('SMTP is required for password recovery');
  const directory = process.env.RESET_OUTBOX_DIRECTORY || '/tmp/placement-reset-outbox';
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await writeFile(join(directory, randomUUID() + '.json'), JSON.stringify({ email, link }), { flag: 'wx', mode: 0o600 });
}
