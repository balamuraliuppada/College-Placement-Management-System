import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { roles, User } from '../models/administration.js';
import { RefreshSession } from '../models/refresh-session.js';
import { sendPasswordReset } from '../services/reset-mail.js';

const secure = process.env.NODE_ENV === 'production';
const cookieName = 'placement_refresh';
const cookie = { path: '/api/v1/auth', httpOnly: true, sameSite: 'strict', secure };
const sessionLifetime = 14 * 24 * 60 * 60 * 1000;
const tokenOptions = { issuer: 'college-placement', audience: 'placement-web' };
const opaque = () => randomBytes(32).toString('base64url');
const digest = token => createHash('sha256').update(token).digest('hex');
const tokenFormat = /^[A-Za-z0-9_-]{43}$/;
const email = z.string().trim().email().max(254).toLowerCase();
const password = z.string().min(10).refine(value => Buffer.byteLength(value) <= 72, 'Password must fit within 72 UTF-8 bytes');
const publicUser = ({ _id, name, email, role, active }) => ({ _id, name, email, role, active });

function readCookie(req) {
  const value = req.get('cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  return tokenFormat.test(value ?? '') ? value : null;
}

export function authenticationRoutes({ secret, send, fail, parse }) {
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('JWT_SECRET must be at least 32 bytes');
  const publicOrigin = new URL(process.env.PUBLIC_APP_ORIGIN || 'http://localhost:5173');
  if (secure && (!process.env.PUBLIC_APP_ORIGIN || publicOrigin.protocol !== 'https:' || publicOrigin.origin !== process.env.PUBLIC_APP_ORIGIN)) {
    throw new Error('PUBLIC_APP_ORIGIN must be an HTTPS origin in production');
  }
  const router = Router();
  const limit = requests => rateLimit({
    windowMs: 15 * 60 * 1000, limit: requests,
    handler: (_req, res) => res.status(429).json({ success: false, code: 'RATE_LIMITED', message: 'Try again later' }),
  });
  const fallbackHash = bcrypt.hashSync('unused-fallback-password', 12);
  router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  function checkOrigin(req, _res, next) {
    const origin = req.get('origin');
    const allowed = origin === publicOrigin.origin || (!secure && ['http://localhost:5173', 'http://127.0.0.1:5173',
      'http://localhost:5000', 'http://127.0.0.1:5000'].includes(origin));
    if ((origin && !allowed) || req.get('sec-fetch-site') === 'cross-site') fail(403, 'CSRF_REJECTED', 'Request origin is not allowed');
    next();
  }

  function requireCsrfHeader(req, _res, next) {
    if (req.get('x-placement-request') !== 'browser') fail(403, 'CSRF_REJECTED', 'Request header is required');
    next();
  }

  function respond(res, user, session, token) {
    const accessToken = jwt.sign({ version: user.tokenVersion, sid: String(session._id) }, secret, {
      ...tokenOptions, subject: String(user._id), expiresIn: '15m', algorithm: 'HS256',
    });
    res.cookie(cookieName, token, { ...cookie, expires: session.expiresAt });
    send(res, { user: publicUser(user), accessToken });
  }

  router.post('/login', checkOrigin, limit(20), async (req, res) => {
    const input = parse(z.object({ email, password, portalRole: z.enum(roles).optional() }), req.body);
    const user = await User.findOne({ email: input.email }).select('+passwordHash');
    const valid = await bcrypt.compare(input.password, user?.passwordHash ?? fallbackHash);
    if (!valid || !user?.active) fail(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    if (input.portalRole && input.portalRole !== user.role) {
      fail(403, 'PORTAL_ROLE_MISMATCH', 'This account belongs to a different portal.');
    }
    const previous = readCookie(req);
    if (previous) await RefreshSession.deleteOne({ digest: digest(previous) });
    const token = opaque();
    const session = await RefreshSession.create({ user: user._id, version: user.tokenVersion, digest: digest(token),
      expiresAt: new Date(Date.now() + sessionLifetime) });
    respond(res, user, session, token);
  });

  router.post('/refresh', checkOrigin, requireCsrfHeader, limit(120), async (req, res) => {
    const prior = readCookie(req);
    const filter = prior && { digest: digest(prior), expiresAt: { $gt: new Date() } };
    const session = filter && await RefreshSession.findOne(filter);
    const user = session && await User.findById(session.user);
    if (!user?.active || user.tokenVersion !== session.version) fail(401, 'UNAUTHENTICATED', 'Sign in to continue');
    const nextToken = opaque();
    const rotated = await RefreshSession.findOneAndUpdate({ _id: session._id, ...filter },
      { $set: { digest: digest(nextToken) } }, { new: true });
    if (!rotated) fail(401, 'UNAUTHENTICATED', 'Sign in to continue');
    respond(res, user, rotated, nextToken);
  });

  router.post('/logout', checkOrigin, requireCsrfHeader, async (req, res) => {
    const token = readCookie(req);
    if (token) await RefreshSession.deleteOne({ digest: digest(token) });
    res.clearCookie(cookieName, cookie);
    send(res, {});
  });

  router.post('/forgot-password', checkOrigin, limit(8), async (req, res) => {
    const input = parse(z.strictObject({ email }), req.body);
    const token = opaque();
    const user = await User.findOneAndUpdate({ email: input.email, active: true }, {
      $set: { passwordResetDigest: digest(token), passwordResetExpiresAt: new Date(Date.now() + 20 * 60 * 1000) },
    });
    send(res, {});
    if (user) {
      const link = new URL('/', publicOrigin);
      link.hash = 'reset=' + token;
      await sendPasswordReset(user.email, link.toString()).catch(() => console.error('Password reset delivery failed'));
    }
  });

  router.post('/reset-password', checkOrigin, limit(15), async (req, res) => {
    const input = parse(z.strictObject({ token: z.string().regex(tokenFormat), password }), req.body);
    const user = await User.findOneAndUpdate({
      active: true, passwordResetDigest: digest(input.token), passwordResetExpiresAt: { $gt: new Date() },
    }, { $set: { passwordHash: await bcrypt.hash(input.password, 12) }, $inc: { tokenVersion: 1 },
      $unset: { passwordResetDigest: 1, passwordResetExpiresAt: 1 } });
    if (!user) fail(400, 'INVALID_RESET_TOKEN', 'This reset link is invalid or expired');
    await RefreshSession.deleteMany({ user: user._id });
    res.clearCookie(cookieName, cookie);
    send(res, {});
  });

  async function authenticate(req, _res, next) {
    const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    let claims;
    try {
      claims = jwt.verify(token, secret, { ...tokenOptions, algorithms: ['HS256'] });
    } catch {
      fail(401, 'UNAUTHENTICATED', 'Sign in to continue');
    }
    const [user, session] = await Promise.all([
      User.findById(claims.sub),
      claims.sid && RefreshSession.exists({ _id: claims.sid, user: claims.sub, expiresAt: { $gt: new Date() } }),
    ]);
    if (!user?.active || (claims.version ?? 0) !== user.tokenVersion || (claims.sid && !session)) {
      fail(401, 'UNAUTHENTICATED', 'Sign in to continue');
    }
    req.user = user;
    next();
  }

  router.get('/me', authenticate, (req, res) => send(res, publicUser(req.user)));
  return { router, authenticate };
}
