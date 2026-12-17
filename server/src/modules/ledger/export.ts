import { formatRupees } from '../../lib/money';
import { prisma } from '../../lib/prisma';

function csvRow(...fields: string[]) {
  return fields.map(field => {
    // Quotes alone do not stop spreadsheet programs interpreting user text as a formula.
    const safe = /^\s*[=+@\-＝＋＠－]/u.test(field) ? "'" + field : field;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',');
}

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
  const rows = [
    csvRow('Type', 'Date (UTC)', 'Description', 'Paid by', 'Paid to', 'Amount (₹)', 'Split', 'Shares (₹)'),
    ...expenses.map(e => csvRow(
      'Expense', e.date.toISOString(), e.description, e.paidBy.name, '', formatRupees(e.amount),
      e.splitType, e.splits.map(s => s.user.name + ' ' + formatRupees(s.owedAmount)).join(' | '),
    )),
    ...settlements.map(p => csvRow(
      'Settlement', p.createdAt.toISOString(), p.note ?? '', p.from.name, p.to.name, formatRupees(p.amount), '', '',
    )),
  ];
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}
