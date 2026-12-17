import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../middleware/errorHandler';
import { getLedger } from './balances';

const groupView = {
  id: true,
  name: true,
  createdById: true,
  createdAt: true,
  members: {
    orderBy: { joinedAt: 'asc' },
    select: {
      role: true,
      user: { select: { id: true, name: true, email: true, upiId: true } },
    },
  },
} satisfies Prisma.GroupSelect;

function presentGroup(group: Prisma.GroupGetPayload<{ select: typeof groupView }>) {
  return { ...group, members: group.members.map(({ user, role }) => ({ ...user, role })) };
}

// A concurrent expense must not pass its membership check while another
// request is removing that member. All writes to a group take the same lock.
export function withGroupWrite<T>(
  groupId: string,
  userId: string,
  write: (tx: Prisma.TransactionClient, memberIds: Set<string>) => Promise<T>,
) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Group" WHERE id = ${groupId} FOR UPDATE`;
    const members = await tx.groupMember.findMany({ where: { groupId }, select: { userId: true } });
    const ids = new Set(members.map(member => member.userId));
    if (!ids.has(userId)) throw new HttpError(403, 'NOT_A_MEMBER', 'You are no longer a member.');
    return write(tx, ids);
  });
}

const createGroup = z.object({ name: z.string().trim().min(1).max(100) }).strict();
const addMember = z.object({ email: z.string().trim().email().max(254).toLowerCase() }).strict();
export const groups = Router();

groups.post('/groups', async (req, res) => {
  const { name } = createGroup.parse(req.body);
  const group = await prisma.group.create({
    data: {
      name,
      createdById: req.userId,
      members: { create: { userId: req.userId, role: 'ADMIN' } },
    },
    select: groupView,
  });
  res.status(201).json(presentGroup(group));
});

groups.get('/groups', async (req, res) => {
  const rows = await prisma.group.findMany({
    where: { members: { some: { userId: req.userId } } },
    orderBy: { createdAt: 'desc' },
    select: groupView,
  });
  res.json(rows.map(presentGroup));
});

groups.get('/groups/:groupId', async (req, res) => {
  const group = await prisma.group.findUniqueOrThrow({
    where: { id: req.params.groupId },
    select: groupView,
  });
  res.json(presentGroup(group));
});

groups.use('/groups/:groupId/members', (req, _res, next) => {
  if (req.memberRole !== 'ADMIN') throw new HttpError(403, 'ADMIN_ONLY', 'Only admins can manage members.');
  next();
});

groups.post('/groups/:groupId/members', async (req, res) => {
  const { email } = addMember.parse(req.body);
  const { groupId } = req.params;
  const group = await withGroupWrite(groupId, req.userId, async (tx, ids) => {
    const user = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw new HttpError(404, 'NOT_REGISTERED', 'Ask this person to register first.');
    if (ids.has(user.id)) throw new HttpError(409, 'ALREADY_MEMBER', 'This person is already a member.');
    return tx.group.update({
      where: { id: groupId },
      data: { members: { create: { userId: user.id } } },
      select: groupView,
    });
  });
  res.status(201).json(presentGroup(group));
});

groups.delete('/groups/:groupId/members/:userId', async (req, res) => {
  const { groupId, userId } = req.params;
  await withGroupWrite(groupId, req.userId, async (tx, ids) => {
    if (!ids.has(userId)) throw new HttpError(404, 'NOT_FOUND', 'Member not found.');
    if (userId === req.userId) throw new HttpError(409, 'GROUP_ADMIN', 'The group must keep its admin.');
    const { nets } = await getLedger(groupId, tx);
    if (nets[userId] !== 0) throw new HttpError(409, 'OPEN_BALANCE', 'Settle this member’s balance first.');
    await tx.groupMember.delete({ where: { groupId_userId: { groupId, userId } } });
  });
  res.sendStatus(204);
});
