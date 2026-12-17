import argon2 from 'argon2'
import { env } from '../src/config/env'
import { prisma } from '../src/lib/prisma'
import { sampleGroups, users } from '../src/lib/fixtures'

async function seed() {
  if (env.NODE_ENV === 'production') throw new Error('Demo data is for local use only.')
  const accounts = await Promise.all(users.map(async user => ({
    ...user, passwordHash: await argon2.hash('SplitDemo!42'),
  })))
  const groups = sampleGroups(Date.now())
  await prisma.$transaction(async tx => {
    for (const account of accounts) {
      // Never take over an existing email or reset a password on a repeat run.
      const existing = await tx.user.findUnique({ where: { id: account.id } })
      if (!existing) await tx.user.create({ data: account })
      else if (existing.email !== account.email) throw new Error('Demo user ID conflict.')
    }
    for (const group of groups) {
      if (await tx.group.findUnique({ where: { id: group.id } })) continue
      await tx.group.create({ data: {
        id: group.id, name: group.name, createdById: group.createdById,
        members: { create: users.map(u => ({ userId: u.id, role: u.id === group.createdById ? 'ADMIN' : 'MEMBER' })) },
        expenses: { create: group.expenses.map(({ splits, ...expense }) => ({ ...expense, splits: { create: splits } })) },
      } })
    }
  })
  console.log('Demo groups are ready. Existing data was preserved.')
}

seed().catch(() => {
  console.error('Demo seed failed. Check the local database, migrations and demo account conflicts.')
  process.exitCode = 1
}).finally(() => prisma.$disconnect())
