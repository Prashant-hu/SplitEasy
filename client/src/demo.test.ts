import { expect, it, vi } from 'vitest';
import type { Balance, Debt, Expense, Group, Summary } from './api';
import { demoApi, demoCsv } from './demo';

it('keeps the demo ledger, settlement suggestions and CSV in sync', async () => {
  const summary = await demoApi<Summary>('/me/summary');
  expect(summary).toMatchObject({ totalYouOwe: 390942, totalOwedToYou: 374471 });
  const group = await demoApi<Group>('/groups', 'POST', { name: 'Snacks' });
  const path = '/groups/' + group.id;
  const { members } = await demoApi<Group>(path + '/members', 'POST', { email: 'mira@example.test' });
  const bill = {
    description: '=1+2', date: '2026-01-02', amount: 10001, paidById: members[1].id,
    splitType: 'EQUAL', participants: members.map(m => ({ userId: m.id })),
  };
  const created = await demoApi<Expense>(path + '/expenses', 'POST', bill);
  expect(created.splits.map(s => s.owedAmount)).toEqual([5001, 5000]);
  await demoApi('/expenses/' + created.id, 'PATCH', { ...bill, amount: 12000 });
  const debts = await demoApi<Debt[]>(path + '/simplified-debts');
  expect(debts).toEqual([{ from: members[0].id, to: members[1].id, amount: 6000, upiLink: null }]);
  await demoApi(path + '/settlements', 'POST', { amount: debts[0].amount, toUserId: debts[0].to });
  const balances = await demoApi<Balance[]>(path + '/balances');
  expect(balances.map(m => m.net)).toEqual([0, 0]);
  const csv = demoCsv(group.id);
  expect(csv).toContain("'=1+2");
  expect(csv).toContain('"120.00"');
  expect(csv).toContain('"Settlement"');
  expect(csv).toContain('"60.00"');
});

it('rejects an old link after reloading a temporary group', async () => {
  const group = await demoApi<Group>('/groups', 'POST', { name: 'Temporary' });
  vi.resetModules();
  const fresh = await import('./demo');
  await expect(fresh.demoApi('/groups/' + group.id)).rejects.toThrow(/no longer exists/);
  expect(await fresh.demoApi('/groups')).toHaveLength(2);
});
