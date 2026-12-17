type Expense = {
  paidById: string
  amount: number
  deletedAt?: Date | string | null
  splits: readonly { userId: string; owedAmount: number }[]
}
type Settlement = { fromUserId: string; toUserId: string; amount: number }

export function calculateBalances(
  userIds: readonly string[],
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
): Record<string, number> {
  const members = new Set(userIds)
  const net = new Map<string, number>(userIds.map(id => [id, 0]))
  function add(id: string, amount: number) {
    const next = (net.get(id) ?? 0) + amount
    if (!Number.isSafeInteger(next)) throw new RangeError('Invalid balance in paise.')
    net.set(id, next)
  }

  for (const expense of expenses) {
    if (expense.deletedAt != null) continue
    add(expense.paidById, expense.amount)
    for (const split of expense.splits) add(split.userId, -split.owedAmount)
  }
  for (const settlement of settlements) {
    add(settlement.fromUserId, settlement.amount)
    add(settlement.toUserId, -settlement.amount)
  }

  // Former members still appear in old expenses. Hide them once their books balance.
  for (const [id, amount] of net) {
    if (!members.has(id) && amount === 0) net.delete(id)
  }
  return Object.fromEntries(net)
}
