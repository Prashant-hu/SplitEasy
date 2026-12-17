import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { HttpError } from './errorHandler';

declare module 'express-serve-static-core' {
  interface Request {
    userId: string;
    memberRole: string;
  }
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  const denied = new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
  if (!token) throw denied;
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] });
    if (typeof payload === 'string' || !payload.sub) throw denied;
    req.userId = payload.sub;
  } catch {
    throw denied;
  }
  next();
};
