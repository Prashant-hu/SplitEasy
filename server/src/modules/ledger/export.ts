import { ledgerCsv } from '../../lib/csv';
import { prisma } from '../../lib/prisma';

export async function exportCsv(groupId: string) {
  const name = { select: { name: true } };
  const [expenses, settlements] = await prisma.$transaction([
    prisma.expense.findMany({
      where: { groupId, deletedAt: null },
      orderBy: { date: 'asc' },
      select: {
        description: true, date: true, amount: true, splitType: true, paidBy: name,
        splits: { select: { owedAmount: true, user: name } },
      },
    }),
    prisma.settlement.findMany({
      where: { groupId },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true, note: true, amount: true, from: name, to: name },
    }),
  ], { isolationLevel: 'RepeatableRead' });
  return ledgerCsv(expenses, settlements);
}
