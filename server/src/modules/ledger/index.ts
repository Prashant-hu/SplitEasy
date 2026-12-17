import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../middleware/errorHandler';
import { requireGroupMember } from '../../middleware/groupMember';
import { balances } from './balances';
import { expenses } from './expenses';
import { exportCsv } from './export';
import { groups, withGroupWrite } from './groups';

export const ledgerRouter = Router();
ledgerRouter.use('/groups/:groupId', requireGroupMember);
ledgerRouter.use(groups, expenses, balances);

const settlement = z.object({
  toUserId: z.string().uuid(),
  amount: z.number().int().positive().max(2_147_483_647),
  note: z.string().trim().max(250).optional(),
}).strict();

ledgerRouter.post('/groups/:groupId/settlements', async (req, res) => {
  const input = settlement.parse(req.body);
  const { groupId } = req.params;
  const fromUserId = req.userId;
  if (input.toUserId === fromUserId) throw new HttpError(400, 'SELF_PAYMENT', 'Choose another member.');
  const payment = await withGroupWrite(groupId, fromUserId, (tx, ids) => {
    if (!ids.has(input.toUserId)) throw new HttpError(400, 'INVALID_MEMBER', 'Choose a member of this group.');
    return tx.settlement.create({ data: { groupId, fromUserId, ...input } });
  });
  res.status(201).json(payment);
});

ledgerRouter.get('/groups/:groupId/settlements', async (req, res) => {
  const rows = await prisma.settlement.findMany({
    where: { groupId: req.params.groupId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  res.json(rows);
});

ledgerRouter.get('/groups/:groupId/export.csv', async (req, res) => {
  const csv = await exportCsv(req.params.groupId);
  res.attachment('spliteasy.csv').type('text/csv').send(csv);
});
