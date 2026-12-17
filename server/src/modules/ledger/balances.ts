import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { calculateBalances } from '../../lib/balances';
import { prisma } from '../../lib/prisma';
import { simplify } from '../../lib/simplify';
import { upiLink } from '../../lib/upi';

// Use the same active expenses and payments for every view of the group's money.
const ledgerView = {
  id: true,
  name: true,
  members: { select: { user: { select: { id: true, name: true, email: true, upiId: true } } } },
  expenses: {
    where: { deletedAt: null },
    select: { paidById: true, amount: true, splits: { select: { userId: true, owedAmount: true } } },
  },
  settlements: { select: { fromUserId: true, toUserId: true, amount: true } },
} satisfies Prisma.GroupSelect;

function toLedger(group: Prisma.GroupGetPayload<{ select: typeof ledgerView }>) {
  const members = group.members.map(m => m.user);
  const nets = calculateBalances(members.map(m => m.id), group.expenses, group.settlements);
  return { members, nets };
}

export async function getLedger(groupId: string, tx?: Prisma.TransactionClient) {
  const args = { where: { id: groupId }, select: ledgerView };
  if (tx) return toLedger(await tx.group.findUniqueOrThrow(args));
  const group = await prisma.$transaction(db => db.group.findUniqueOrThrow(args), {
    isolationLevel: 'RepeatableRead',
  });
  return toLedger(group);
}

export const balances = Router();

balances.get('/me/summary', async (req, res) => {
  const groups = await prisma.$transaction(tx => tx.group.findMany({
    where: { members: { some: { userId: req.userId } } },
    select: ledgerView,
    orderBy: { createdAt: 'desc' },
  }), { isolationLevel: 'RepeatableRead' });
  const perGroup = groups.map(group => ({
    groupId: group.id,
    name: group.name,
    net: toLedger(group).nets[req.userId],
  }));
  const totalYouOwe = perGroup.reduce((sum, g) => sum + Math.max(0, -g.net), 0);
  const totalOwedToYou = perGroup.reduce((sum, g) => sum + Math.max(0, g.net), 0);
  res.json({ totalYouOwe, totalOwedToYou, perGroup });
});

balances.get('/groups/:groupId/balances', async (req, res) => {
  const { members, nets } = await getLedger(req.params.groupId);
  res.json(members.map(({ id, name }) => ({ userId: id, name, net: nets[id] })));
});

balances.get('/groups/:groupId/simplified-debts', async (req, res) => {
  const { members, nets } = await getLedger(req.params.groupId);
  const users = new Map(members.map(member => [member.id, member]));
  res.json(simplify(nets).map(transfer => {
    const recipient = users.get(transfer.to);
    return {
      ...transfer,
      upiLink: recipient?.upiId
        ? upiLink(recipient.upiId, recipient.name, transfer.amount, 'SplitEasy settlement')
        : null,
    };
  }));
});
