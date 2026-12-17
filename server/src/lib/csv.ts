import { formatRupees } from './money';

type Person = { name: string };
type Bill = {
  description: string; date: Date; paidBy: Person; amount: number; splitType: string;
  splits: { user: Person; owedAmount: number }[];
};
type Payment = { createdAt: Date; note: string | null; from: Person; to: Person; amount: number };

function csvRow(...fields: string[]) {
  return fields.map(field => {
    // Quotes alone do not stop spreadsheet programs interpreting user text as a formula.
    const safe = /^\s*[=+@\-＝＋＠－]/u.test(field) ? "'" + field : field;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',');
}

export function ledgerCsv(expenses: Bill[], settlements: Payment[]) {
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
