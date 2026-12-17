import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';

export const publicUser = { id: true, name: true, email: true, upiId: true } as const;
type User = Prisma.UserGetPayload<{ select: typeof publicUser }>;
export const sessionLifetime = 7 * 24 * 60 * 60 * 1000;

function tokenHash(token: string) {
  return createHmac('sha256', env.REFRESH_TOKEN_PEPPER).update(token).digest('hex');
}

export async function issueSession(db: Prisma.TransactionClient, user: User) {
  const refreshToken = randomBytes(32).toString('base64url');
  await db.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: tokenHash(refreshToken),
      expiresAt: new Date(Date.now() + sessionLifetime),
    },
  });
  const accessToken = jwt.sign({}, env.JWT_ACCESS_SECRET, {
    subject: user.id, jwtid: randomUUID(), algorithm: 'HS256', expiresIn: '15m',
  });
  return { user, accessToken, refreshToken };
}

export function rotateSession(token: string) {
  const hash = tokenHash(token);
  return prisma.$transaction(async db => {
    // Serialize rotations per account. A replay must also catch a replacement
    // issued concurrently for a different session belonging to the same user.
    await db.$queryRaw`
      SELECT u.id FROM "User" u JOIN "RefreshToken" t ON u.id = t."userId"
      WHERE t."tokenHash" = ${hash} FOR UPDATE OF u
    `;
    const now = new Date();
    const stored = await db.refreshToken.findUnique({
      where: { tokenHash: hash },
      select: { id: true, expiresAt: true, revokedAt: true, user: { select: publicUser } },
    });
    if (!stored) return null;
    if (stored.revokedAt) {
      await db.refreshToken.updateMany({
        where: { userId: stored.user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      // Commit the revocations before the route sends 401.
      return null;
    }
    if (stored.expiresAt <= now) return null;
    const claimed = await db.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: now },
    });
    return claimed.count === 1 ? issueSession(db, stored.user) : null;
  });
}

export function endSession(userId: string, token: string) {
  return prisma.refreshToken.updateMany({
    where: { userId, tokenHash: tokenHash(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
