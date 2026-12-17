import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: unknown = {},
  ) {
    super(message);
  }
}

function publicError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  if (error instanceof ZodError) {
    return new HttpError(400, 'VALIDATION', 'Check the submitted fields.', error.flatten());
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002' && error.meta?.modelName === 'User') {
      return new HttpError(409, 'EMAIL_IN_USE', 'This email is already registered.');
    }
    if (error.code === 'P2002') return new HttpError(409, 'CONFLICT', 'This record already exists.');
    if (error.code === 'P2025') return new HttpError(404, 'NOT_FOUND', 'Record not found.');
  }
  if (error instanceof Error && 'type' in error) {
    if (error.type === 'entity.parse.failed') return new HttpError(400, 'INVALID_JSON', 'Invalid JSON.');
    if (error.type === 'entity.too.large') return new HttpError(413, 'TOO_LARGE', 'Request too large.');
  }
  return new HttpError(500, 'INTERNAL', 'Something went wrong. Try again later.');
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const { status, code, message, details } = publicError(error);
  res.status(status).json({ error: { code, message, details } });
};
