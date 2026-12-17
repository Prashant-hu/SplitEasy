import type { RequestHandler } from 'express';
import { prisma } from '../lib/prisma';
import { HttpError } from './errorHandler';

export const requireGroupMember: RequestHandler = async (req, _res, next) => {
  const { groupId } = req.params;
  if (typeof groupId !== 'string') throw new HttpError(400, 'INVALID_GROUP', 'Missing group ID.');
  const member = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId: req.userId } },
    select: { role: true },
  });
  if (!member) throw new HttpError(403, 'FORBIDDEN', 'You are not a member of this group.');
  req.memberRole = member.role;
  next();
};
