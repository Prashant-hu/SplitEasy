import { describe, expect, it } from 'vitest'
import { calculateBalances } from '../lib/balances'
import { formatRupees, money } from '../lib/money'
import { simplify } from '../lib/simplify'
import { MAX_AMOUNT, splitExpense, type Participant, type SplitType } from '../lib/splits'
import { upiLink } from '../lib/upi'

// Repeatable pseudo-random inputs make a failed case reproducible.
function randomGenerator() {
  let seed = 571
  return (limit: number) => {
    seed = (seed * 16807) % 2147483647
    return seed % limit
  }
}

const ids = ['a', 'b', 'c']
const people = ids.map(userId => ({ userId }))
const values = (...weights: number[]) => weights.map((value, i) => ({ userId: ids[i], value }))

describe('splitExpense', () => {
  it('gives extra paise to the first IDs for equal splits, even in reverse order', () => {
    expect(splitExpense(10000, 'EQUAL', [...people].reverse())).toEqual([
      { userId: 'a', owedAmount: 3334 },
      { userId: 'b', owedAmount: 3333 },
      { userId: 'c', owedAmount: 3333 },
    ])
    expect(splitExpense(1, 'EQUAL', people).map(x => x.owedAmount)).toEqual([1, 0, 0])
    expect(splitExpense(MAX_AMOUNT, 'EQUAL', [{ userId: 'a' }])[0].owedAmount).toBe(MAX_AMOUNT)
  })

  it('preserves exact shares and assigns leftovers by remainder, then by user ID', () => {
    expect(splitExpense(11, 'EXACT', values(7, 0, 4)).map(x => x.owedAmount)).toEqual([7, 0, 4])
    expect(splitExpense(3, 'PERCENT', values(5000, 2500, 2500))).toEqual([
      { userId: 'b', owedAmount: 1 },
      { userId: 'c', owedAmount: 1 },
      { userId: 'a', owedAmount: 1 },
    ])
    expect(splitExpense(6, 'SHARES', values(2, 1, 1))).toEqual([
      { userId: 'b', owedAmount: 2 },
      { userId: 'c', owedAmount: 1 },
      { userId: 'a', owedAmount: 3 },
    ])
  })

  it('rejects invalid totals, duplicate participants and invalid weights', () => {
    for (const amount of [0, -1, 1.2, MAX_AMOUNT + 1, NaN]) {
      expect(() => splitExpense(amount, 'EQUAL', people)).toThrow(RangeError)
    }
    const cases: [SplitType, Participant[]][] = [
      ['EQUAL', []], ['EQUAL', [...people, people[0]]], ['EQUAL', [{ userId: '' }]],
      ['EXACT', values(20, 90)], ['EXACT', values(-1, 101)], ['EXACT', people],
      ['PERCENT', values(9999)], ['PERCENT', values(10001)], ['PERCENT', values(0.5)],
      ['SHARES', values(0)], ['SHARES', values(0, 1)], ['SHARES', values(2147483648)],
      ['invalid' as SplitType, people],
    ]
    for (const [mode, participants] of cases) {
      expect(() => splitExpense(100, mode, participants)).toThrow(RangeError)
    }
  })

  it.each(['EQUAL', 'EXACT', 'PERCENT', 'SHARES'] as const)('conserves every paisa for %s', mode => {
    const random = randomGenerator()
    for (let i = 0; i < 150; i++) {
      const count = 1 + random(30)
      const amount = 1 + random(MAX_AMOUNT)
      let remaining = mode === 'PERCENT' ? 10_000 : amount
      const participants = Array.from({ length: count }, (_, index) => {
        const userId = String(index)
        if (mode === 'EQUAL') return { userId }
        if (mode === 'SHARES') return { userId, value: 1 + random(2147483647) }
        const value = index === count - 1 ? remaining : random(remaining + 1)
        remaining -= value
        return { userId, value }
      })
      const shares = splitExpense(amount, mode, participants)
      expect(shares).toHaveLength(count)
      expect(shares.every(s => Number.isSafeInteger(s.owedAmount) && s.owedAmount >= 0)).toBe(true)
      expect(shares.reduce((sum, s) => sum + s.owedAmount, 0)).toBe(amount)
      expect(splitExpense(amount, mode, participants.reverse())).toEqual(shares)
    }
  })
})

describe('calculateBalances', () => {
  const expenses = [
    { paidById: 'a', amount: 10000, splits: splitExpense(10000, 'EQUAL', people) },
    { paidById: 'c', amount: 300, splits: splitExpense(300, 'EXACT', values(100, 200, 0)) },
  ]

  it('credits the sender, debits the recipient and ignores soft-deleted expenses', () => {
    const before = calculateBalances(ids, expenses, [])
    expect(before).toEqual({ a: 6566, b: -3533, c: -3033 })
    const after = calculateBalances(ids, [...expenses, { ...expenses[0], deletedAt: new Date() }], [
      { fromUserId: 'b', toUserId: 'a', amount: 2000 },
    ])
    expect(after).toEqual({ a: 4566, b: -1533, c: -3033 })
    expect(Object.values(after).reduce((sum, n) => sum + n, 0)).toBe(0)
  })

  it('keeps inactive members and omits former members after they settle', () => {
    expect(calculateBalances(['a', 'c', 'd'], expenses, [
      { fromUserId: 'b', toUserId: 'a', amount: 3533 },
    ])).toEqual({ a: 3033, c: -3033, d: 0 })
  })
})

describe('simplify', () => {
  it('handles empty, circular, single and invalid debts', () => {
    expect(simplify({})).toEqual([])
    const cycle = ids.map((paidById, index) => ({
      paidById, amount: 65, splits: [{ userId: ids[(index + 1) % 3], owedAmount: 65 }],
    }))
    expect(simplify(calculateBalances(ids, cycle, []))).toEqual([])
    expect(simplify({ a: 50, b: -50 })).toEqual([{ from: 'b', to: 'a', amount: 50 }])
    expect(() => simplify({ a: -1 })).toThrow(RangeError)
    expect(() => simplify({ a: 1.5, b: -1.5 })).toThrow(RangeError)
  })

  it('always matches the largest positions and zeroes n nonzero accounts in at most n - 1 transfers', () => {
    const random = randomGenerator()
    for (let group = 0; group < 40; group++) {
      const nets: Record<string, number> = { payer: 0 }
      for (let i = 0; i < 100; i++) {
        nets[i] = random(1001) - 500
        nets.payer -= nets[i]
      }
      const n = Object.values(nets).filter(Boolean).length
      const transfers = simplify(nets)
      expect(transfers.length).toBeLessThanOrEqual(n - 1)
      for (const { from, to, amount } of transfers) {
        expect(nets[from]).toBe(Math.min(...Object.values(nets)))
        expect(nets[to]).toBe(Math.max(...Object.values(nets)))
        expect(amount).toBe(Math.min(-nets[from], nets[to]))
        nets[from] += amount
        nets[to] -= amount
      }
      expect(Object.values(nets).every(amount => amount === 0)).toBe(true)
    }
  })
})

describe('money formatting and UPI', () => {
  it('formats integer paise as decimal strings', () => {
    expect([0, 5, -5, 250, MAX_AMOUNT].map(formatRupees)).toEqual(['0.00', '0.05', '-0.05', '2.50', '100000.00'])
    expect(money(-5)).toBe('−₹0.05')
    expect(money(12345678)).toBe('₹1,23,456.78')
    expect(() => formatRupees(1.5)).toThrow(RangeError)
  })
  it('encodes each value and always includes two decimal places', () => {
    expect(upiLink('abc@bank', 'A & B', 5, 'Tea #1?')).toBe(
      'upi://pay?pa=abc%40bank&pn=A%20%26%20B&am=0.05&cu=INR&tn=Tea%20%231%3F',
    )
    expect(() => upiLink('abc@bank', 'A', 0, '')).toThrow(RangeError)
  })
})
