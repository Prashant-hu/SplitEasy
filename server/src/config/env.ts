import 'dotenv/config';
import { z } from 'zod';

const secret = z.string().trim().min(32);
const config = z.object({
  DATABASE_URL: z.string().url().regex(/^postgres(ql)?:\/\//),
  JWT_ACCESS_SECRET: secret,
  REFRESH_TOKEN_PEPPER: secret,
  CLIENT_ORIGIN: z.string().refine(value => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && value === url.origin;
    } catch {
      return false;
    }
  }, 'Use the exact client origin without a path or trailing slash.'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SMTP_URL: z.union([z.literal(''), z.string().url().regex(/^smtps?:\/\//)]).optional(),
  SMTP_FROM: z.union([z.literal(''), z.string().email()]).optional(),
}).refine(value => value.JWT_ACCESS_SECRET !== value.REFRESH_TOKEN_PEPPER, {
  message: 'Access and refresh tokens need different secrets.',
  path: ['REFRESH_TOKEN_PEPPER'],
});

const parsed = config.safeParse({
  ...process.env,
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN || process.env.RENDER_EXTERNAL_URL,
});
if (!parsed.success) {
  const keys = parsed.error.issues.map(issue => issue.path.join('.'));
  throw new Error('Check these server environment variables: ' + keys.join(', '));
}
export const env = parsed.data;
