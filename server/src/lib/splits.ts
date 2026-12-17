export type SplitType = 'EQUAL' | 'EXACT' | 'PERCENT' | 'SHARES'
export type Participant = { userId: string; value?: number }
export const MAX_AMOUNT = 10_000_000

export function splitExpense(amount: number, splitType: SplitType, participants: readonly Participant[]) {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_AMOUNT) {
    throw new RangeError('Enter an amount between ₹0.01 and ₹1,00,000.')
  }
  if (!['EQUAL', 'EXACT', 'PERCENT', 'SHARES'].includes(splitType)) {
    throw new RangeError('Choose a valid split type.')
  }
  if (participants.length === 0) throw new RangeError('Choose at least one participant.')

  const seen = new Set<string>()
  const parts = participants.map(({ userId, value }) => {
    if (!userId.trim() || seen.has(userId)) throw new RangeError('Choose each participant once.')
    seen.add(userId)
    const weight = splitType === 'EQUAL' ? 1 : value
    if (weight === undefined || !Number.isSafeInteger(weight) || weight < 0 || weight > 2_147_483_647) {
      throw new RangeError('Enter a valid whole number of paise, basis points or shares.')
    }
    if (splitType === 'SHARES' && weight === 0) throw new RangeError('Each share must be positive.')
    return { userId, weight: BigInt(weight) }
  })

  const total = parts.reduce((sum, part) => sum + part.weight, BigInt(0))
  if (splitType === 'EXACT' && total !== BigInt(amount)) {
    throw new RangeError('Exact amounts must add up to the expense total.')
  }
  if (splitType === 'PERCENT' && total !== BigInt(10_000)) {
    throw new RangeError('Percentages must add up to 100%.')
  }

  // BigInt keeps amount × weight exact even when the product exceeds Number.MAX_SAFE_INTEGER.
  // Equal shares have weight 1. Exact splits use the amount itself as the denominator.
  let leftover = amount
  const shares = parts.map(({ userId, weight }) => {
    const numerator = BigInt(amount) * weight
    const owedAmount = Number(numerator / total)
    leftover -= owedAmount
    return { userId, owedAmount, remainder: numerator % total }
  })

  // Largest remainder first. A stable ID tie-break makes the result independent of input order.
  shares.sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1
    return a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0
  })
  return shares.map(({ userId, owedAmount }, index) => ({
    userId,
    owedAmount: owedAmount + (index < leftover ? 1 : 0),
  }))
}
