import argon2 from 'argon2'
import { env } from '../src/config/env'
import { prisma } from '../src/lib/prisma'
import { splitExpense, type SplitType } from '../src/lib/splits'

const demoId = (id: number) => 'ade00000-0000-4000-8000-' + String(id).padStart(12, '0')
const users = [
  { id: demoId(1), name: 'Aarav Mehta', email: 'aarav@example.test' },
  { id: demoId(2), name: 'Mira Shah', email: 'mira@example.test' },
  { id: demoId(3), name: 'Kabir Rao', email: 'kabir@example.test' },
]
const [aarav, mira, kabir] = users

// All amounts are paise. Values follow the same Aarav, Mira, Kabir order as users.
type Bill = [string, number, typeof aarav, SplitType, [number, number, number]?]
const groups: { id: string; name: string; bills: Bill[] }[] = [
  {
    id: demoId(101), name: 'Goa getaway',
    bills: [
      ['Airport cab', 98_000, kabir, 'EQUAL'],
      ['Beachside dinner', 174_500, aarav, 'EXACT', [61_000, 52_000, 61_500]],
      ['Boat tour', 150_000, mira, 'EQUAL'],
      ['Scooter rentals', 132_000, kabir, 'SHARES', [2, 1, 1]],
      ['Bakery breakfast', 56_750, aarav, 'EXACT', [20_000, 17_500, 19_250]],
      ['Fort entry tickets', 30_000, mira, 'EQUAL'],
      ['Lunch in Panaji', 121_000, kabir, 'PERCENT', [3000, 3500, 3500]],
      ['Fuel', 46_550, aarav, 'SHARES', [2, 1, 1]],
      ['Homestay', 690_000, mira, 'PERCENT', [3500, 3500, 3000]],
      ['Train tickets', 384_000, kabir, 'EQUAL'],
    ],
  },
  {
    id: demoId(102), name: 'Flat 302',
    bills: [
      ['Weekly groceries', 148_925, aarav, 'EQUAL'],
      ['Internet bill', 94_282, mira, 'EQUAL'],
      ['Cleaning supplies', 67_400, kabir, 'EQUAL'],
      ['Electricity bill', 287_500, aarav, 'PERCENT', [3000, 4000, 3000]],
      ['Water delivery', 24_000, kabir, 'SHARES', [1, 1, 2]],
      ['Vegetable market', 64_000, mira, 'EXACT', [22_000, 22_000, 20_000]],
      ['Gas refill', 87_500, aarav, 'EQUAL'],
      ['Balcony plants', 58_000, mira, 'SHARES', [1, 2, 1]],
      ['Plumber visit', 78_000, kabir, 'EQUAL'],
      ['Kitchen shelves', 230_000, aarav, 'SHARES', [2, 2, 1]],
    ],
  },
]

async function seed() {
  if (env.NODE_ENV === 'production') throw new Error('Demo data is for local use only.')
  const accounts = await Promise.all(users.map(async user => ({
    ...user, passwordHash: await argon2.hash('SplitDemo!42'),
  })))
  const now = Date.now()
  await prisma.$transaction(async tx => {
    for (const account of accounts) {
      // Never take over an existing email or reset a password on a repeat run.
      const existing = await tx.user.findUnique({ where: { id: account.id } })
      if (!existing) await tx.user.create({ data: account })
      else if (existing.email !== account.email) throw new Error('Demo user ID conflict.')
    }
    for (const [index, group] of groups.entries()) {
      if (await tx.group.findUnique({ where: { id: group.id } })) continue
      const expenses = group.bills.map(([description, amount, payer, splitType, values], i) => {
        const people = users.map(({ id }, j) => ({ userId: id, value: values?.[j] }))
        const inputs = new Map(people.map(p => [p.userId, p.value]))
        const splits = splitExpense(amount, splitType, people).map(s => ({ ...s, value: inputs.get(s.userId) }))
        const hoursAgo = (i + 1) * (index === 0 ? 9 : 48)
        return {
          id: demoId(1000 + index * 100 + i),
          description, amount, splitType, paidById: payer.id,
          date: new Date(now - hoursAgo * 3_600_000), splits: { create: splits },
        }
      })
      await tx.group.create({ data: {
        id: group.id, name: group.name, createdById: aarav.id,
        members: { create: users.map(u => ({ userId: u.id, role: u === aarav ? 'ADMIN' : 'MEMBER' })) },
        expenses: { create: expenses },
      } })
    }
  })
  console.log('Demo groups are ready. Existing data was preserved.')
}

seed().catch(() => {
  console.error('Demo seed failed. Check the local database, migrations and demo account conflicts.')
  process.exitCode = 1
}).finally(() => prisma.$disconnect())
