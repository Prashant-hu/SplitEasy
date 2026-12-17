import { resolve } from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { env } from './config/env';
import { requireAuth } from './middleware/auth';
import { errorHandler, HttpError } from './middleware/errorHandler';
import { authRouter } from './modules/auth';
import { ledgerRouter } from './modules/ledger';

function limitRequests(limit: number) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMIT', message: 'Try again in a minute.', details: {} } },
  });
}

export const app = express();
// Render terminates HTTPS at its proxy. Rate-limit the forwarded client IP.
if (process.env.RENDER === 'true') app.set('trust proxy', 1);
app.use(helmet());
app.use('/api', cors({
  credentials: true,
  origin(origin, callback) {
    if (origin && origin !== env.CLIENT_ORIGIN) {
      return callback(new HttpError(403, 'ORIGIN_DENIED', 'This origin is not allowed.'));
    }
    callback(null, env.CLIENT_ORIGIN);
  },
}));
app.use('/api', limitRequests(300));
app.use('/api/auth', limitRequests(30));
app.use('/api', express.json({ limit: '64kb' }), cookieParser());
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api', authRouter);
app.use('/api', requireAuth, ledgerRouter);
if (env.NODE_ENV === 'production') {
  const web = resolve(__dirname, '../../client/dist');
  app.use(express.static(web, { index: false, redirect: false }));
  app.get(['/', '/login', '/register', '/settings', '/groups/:id'], (_req, res) => {
    res.set('Cache-Control', 'no-cache').sendFile(resolve(web, 'index.html'));
  });
}
app.use((_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Endpoint not found.')));
app.use(errorHandler);
