import { sampleGroups, users } from '../../server/src/lib/fixtures';
import { ledgerCsv } from '../../server/src/lib/csv';
import { calculateBalances } from '../../server/src/lib/balances';
import { simplify } from '../../server/src/lib/simplify';
import { splitExpense, type Participant } from '../../server/src/lib/splits';
import type { Expense, ExpensePage, Group, Member, Payment, Summary, User } from './api';

// Only the static Pages build loads this module. A fresh page gets a fresh ledger.
export const demoUser: User = { ...users[0], upiId: null };
type Ledger = { group: Group; expenses: Expense[]; payments: Payment[] };
const members: Member[] = users.map(u => ({
  ...u, upiId: null, role: u.id === demoUser.id ? 'ADMIN' : 'MEMBER',
}));
const ledgers: Ledger[] = sampleGroups(Date.now()).map(({ expenses, ...group }) => ({
  group: { ...group, members: [...members] },
  expenses: expenses.map(e => ({ ...e, date: e.date.toISOString(), groupId: group.id })),
  payments: [],
})).reverse();

function ledgerFor(id: string) {
  const ledger = ledgers.find(entry => entry.group.id === id);
  if (!ledger) throw new Error('This demo group no longer exists. Return to all groups.');
  return ledger;
}

function balances({ group, expenses, payments }: Ledger) {
  return calculateBalances(group.members.map(m => m.id), expenses, payments);
}

function summary(): Summary {
  const perGroup = ledgers.map(ledger => ({
    groupId: ledger.group.id, name: ledger.group.name, net: balances(ledger)[demoUser.id],
  }));
  return {
    totalYouOwe: perGroup.reduce((sum, g) => sum + Math.max(0, -g.net), 0),
    totalOwedToYou: perGroup.reduce((sum, g) => sum + Math.max(0, g.net), 0),
    perGroup,
  };
}

function listExpenses(expenses: Expense[], params: URLSearchParams): ExpensePage {
  const page = Number(params.get('page') || 1);
  const pageSize = Number(params.get('pageSize') || 20);
  const { from, to, paidById, q } = Object.fromEntries(params);
  if (from && to && from > to) throw new Error('The end date precedes the start date.');
  const filtered = expenses.filter(e => {
    const day = e.date.slice(0, 10);
    return (!from || day >= from) && (!to || day <= to) && (!paidById || paidById === e.paidById)
      && (!q || e.description.toLowerCase().includes(q.trim().toLowerCase()));
  }).sort((a, b) => b.date.localeCompare(a.date));
  return { items: filtered.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: filtered.length };
}

type ExpenseForm = Pick<Expense, 'amount' | 'splitType' | 'paidById' | 'date' | 'description'> & {
  participants: Participant[];
};

function buildExpense(group: Group, body: ExpenseForm, id: string = crypto.randomUUID()): Expense {
  const { amount, splitType, paidById, date, participants } = body;
  const description = body.description.trim();
  if (!description) throw new Error('Enter a description.');
  const ids = new Set(group.members.map(m => m.id));
  if (!ids.has(paidById) || participants.some(p => !ids.has(p.userId))) {
    throw new Error('Choose a payer and participants in this group.');
  }
  const values = new Map(participants.map(p => [p.userId, p.value]));
  const splits = splitExpense(amount, splitType, participants).map(s => ({
    ...s, value: splitType === 'EQUAL' ? null : values.get(s.userId) ?? null,
  }));
  return { id, groupId: group.id, date: new Date(date).toISOString(), description, paidById, amount, splitType, splits };
}

function dispatch(path: string, method: string, body: unknown) {
  const [pathname, query] = path.split('?');
  const [, resource, id, section, memberId] = pathname.split('/');
  if (pathname === '/me/summary') return summary();
  if (pathname === '/groups' && method === 'GET') return ledgers.map(entry => entry.group);
  if (pathname === '/groups' && method === 'POST') {
    const name = (body as { name: string }).name.trim();
    if (!name) throw new Error('Enter a group name.');
    const group = { id: crypto.randomUUID(), name, createdById: demoUser.id, members: [members[0]] };
    ledgers.unshift({ group, expenses: [], payments: [] });
    return group;
  }
  if (resource === 'expenses') {
    const ledger = ledgers.find(l => l.expenses.some(e => e.id === id));
    if (!ledger) throw new Error('Expense not found.');
    const index = ledger.expenses.findIndex(e => e.id === id);
    const existing = ledger.expenses[index];
    if (method === 'GET') return existing;
    const ids = new Set(ledger.group.members.map(m => m.id));
    if (!ids.has(existing.paidById) || existing.splits.some(s => !ids.has(s.userId))) {
      throw new Error('Add the former member back before changing this expense.');
    }
    if (method === 'DELETE') {
      ledger.expenses.splice(index, 1);
      return;
    }
    if (method === 'PATCH') {
      const item = buildExpense(ledger.group, body as ExpenseForm, id);
      ledger.expenses[index] = item;
      return item;
    }
  }
  if (resource !== 'groups') throw new Error('Unavailable in this demo.');
  const ledger = ledgerFor(id);
  const { group, expenses, payments } = ledger;
  if (!section) return group;
  if (section === 'members' && method === 'POST') {
    const email = (body as { email: string }).email.trim().toLowerCase();
    const person = members.find(m => m.email === email);
    if (!person) throw new Error('Try mira@example.test or kabir@example.test in this demo.');
    if (group.members.includes(person)) throw new Error('This person is already a member.');
    group.members.push(person);
    return group;
  }
  if (section === 'members' && method === 'DELETE') {
    if (memberId === demoUser.id) throw new Error('The group must keep its admin.');
    if (balances(ledger)[memberId] !== 0) throw new Error('Settle this member’s balance first.');
    group.members = group.members.filter(m => m.id !== memberId);
    return;
  }
  if (section === 'expenses' && method === 'POST') {
    const item = buildExpense(group, body as ExpenseForm);
    expenses.unshift(item);
    return item;
  }
  if (section === 'expenses') return listExpenses(expenses, new URLSearchParams(query));
  if (section === 'settlements' && method === 'POST') {
    const { toUserId, amount, note } = body as Payment;
    if (toUserId === demoUser.id || !group.members.some(m => m.id === toUserId)) throw new Error('Choose another member.');
    if (!Number.isInteger(amount) || amount < 1 || amount > 2147483647) throw new Error('Enter a valid amount.');
    const payment: Payment = {
      id: crypto.randomUUID(), createdAt: new Date().toISOString(), fromUserId: demoUser.id,
      toUserId, amount, note: note?.trim() || null,
    };
    payments.unshift(payment);
    return payment;
  }
  if (section === 'settlements') return payments;
  const nets = balances(ledger);
  if (section === 'balances') return group.members.map(m => ({ userId: m.id, name: m.name, net: nets[m.id] }));
  if (section === 'simplified-debts') return simplify(nets).map(t => ({ ...t, upiLink: null }));
  throw new Error('Unavailable in this demo.');
}

export async function demoApi<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  // React Query needs immutable snapshots even when the next action edits the ledger.
  return structuredClone(dispatch(path, method, body)) as T;
}

export function demoCsv(groupId: string): string {
  const { expenses, payments } = ledgerFor(groupId);
  const person = (id: string) => members.find(m => m.id === id)!;
  return ledgerCsv(
    [...expenses].sort((a,b) => a.date.localeCompare(b.date)).map(e => ({
      ...e, date: new Date(e.date), paidBy: person(e.paidById),
      splits: e.splits.map(s => ({ ...s, user: person(s.userId) })),
    })),
    [...payments].reverse().map(p => ({
      ...p, createdAt: new Date(p.createdAt), from: person(p.fromUserId), to: person(p.toUserId),
    })),
  );
}
