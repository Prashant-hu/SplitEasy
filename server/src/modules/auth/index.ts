import argon2 from 'argon2';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { requireAuth } from '../../middleware/auth';
import { HttpError } from '../../middleware/errorHandler';
import { endSession, issueSession, publicUser, rotateSession, sessionLifetime } from './sessions';

const name = z.string().trim().min(1).max(100).regex(/^\P{Cc}+$/u);
const emptyBody = z.object({}).strict().optional();
const credentials = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
  password: z.string().min(8).max(256),
}).strict();
const registration = credentials.extend({ name });
const profile = z.object({
  name: name.optional(),
  upiId: z.string().trim().max(100).regex(/^([a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+)?$/)
    .nullable().transform(value => value || null).optional(),
}).strict().refine(body => Object.keys(body).length > 0, 'Enter a name or UPI ID.');

const cookie = { path: '/api/auth', httpOnly: true, secure: true, sameSite: 'lax' } as const;
const refreshCookie = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
function sendSession(res: Response, session: Awaited<ReturnType<typeof issueSession>>) {
  res.cookie('refreshToken', session.refreshToken, { ...cookie, maxAge: sessionLifetime });
  res.json({ user: session.user, accessToken: session.accessToken });
}

export const authRouter = Router();

authRouter.post('/auth/register', async (req, res) => {
  const { name, email, password } = registration.parse(req.body);
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const session = await prisma.$transaction(async db => {
    const user = await db.user.create({ data: { name, email, passwordHash }, select: publicUser });
    return issueSession(db, user);
  });
  sendSession(res.status(201), session);
});

authRouter.post('/auth/login', async (req, res) => {
  const { email, password } = credentials.parse(req.body);
  const record = await prisma.user.findUnique({
    where: { email },
    select: { ...publicUser, passwordHash: true },
  });
  if (!record || !await argon2.verify(record.passwordHash, password)) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  }
  const { id, name, upiId } = record;
  sendSession(res, await issueSession(prisma, { id, name, email, upiId }));
});

authRouter.post('/auth/refresh', async (req, res) => {
  emptyBody.parse(req.body);
  const token = refreshCookie.safeParse(req.cookies.refreshToken);
  const session = token.success ? await rotateSession(token.data) : null;
  if (!session) {
    res.clearCookie('refreshToken', cookie);
    throw new HttpError(401, 'SESSION_EXPIRED', 'Sign in again to continue.');
  }
  sendSession(res, session);
});

authRouter.post('/auth/logout', requireAuth, async (req, res) => {
  emptyBody.parse(req.body);
  const token = refreshCookie.safeParse(req.cookies.refreshToken);
  if (token.success) await endSession(req.userId, token.data);
  res.clearCookie('refreshToken', cookie).sendStatus(204);
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.userId }, select: publicUser });
  if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  res.json(user);
});

authRouter.patch('/me', requireAuth, async (req, res) => {
  const data = profile.parse(req.body);
  res.json(await prisma.user.update({ where: { id: req.userId }, data, select: publicUser }));
});
