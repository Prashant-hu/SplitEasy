import { expect, it } from 'vitest';
import { calculateBalances } from '../lib/balances';
import { sampleGroups, users } from '../lib/fixtures';

it('seeds both demo groups with balanced expenses and stable identities', () => {
  const now = Date.UTC(2026, 11, 17);
  const groups = sampleGroups(now);
  const ids = users.map(user => user.id);
  expect(new Set(ids).size).toBe(3);
  expect(groups.map(g => g.name)).toEqual(['Goa getaway', 'Flat 302']);
  const bills = groups.flatMap(g => g.expenses);
  expect(new Set(bills.map(b => b.id)).size).toBe(20);
  expect(new Set(bills.map(b => b.splitType)).size).toBe(4);
  for (const bill of bills) {
    expect(ids).toContain(bill.paidById);
    expect(bill.date.getTime()).toBeLessThan(now);
    expect(bill.splits.reduce((total, split) => total + split.owedAmount, 0)).toBe(bill.amount);
  }
  expect(groups.map(g => calculateBalances(ids, g.expenses, [])[ids[0]])).toEqual([-390942, 374471]);
});
