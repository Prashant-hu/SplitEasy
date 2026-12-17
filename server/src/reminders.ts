import nodemailer from 'nodemailer'
import { env } from './config/env'
import { money } from './lib/money'
import { prisma } from './lib/prisma'
import { simplify } from './lib/simplify'
import { getLedger } from './modules/ledger/balances'

type Member = { id: string; name: string; email: string }

export function remindersFor(group: string, members: Member[], nets: Record<string, number>) {
  const users = new Map(members.map(m => [m.id, m]))
  const lines = new Map<string, string[]>()
  for (const { from, to, amount } of simplify(nets)) {
    const recipient = users.get(to)
    if (!recipient || !users.has(from)) throw new Error('Group balance includes an unknown member.')
    const list = lines.get(from) ?? []
    list.push('• ' + recipient.name + ' — ' + money(amount))
    lines.set(from, list)
  }
  return Array.from(lines, ([id, payments]) => {
    const member = users.get(id)!
    return {
      to: member.email,
      subject: 'Your SplitEasy balance',
      text: [
        'Hi ' + member.name + ',',
        'Your outstanding balance in ' + group + ' is ' + money(-nets[id]) + '.',
        'Suggested payments\n' + payments.join('\n'),
        'Check the latest balance in SplitEasy before paying.',
      ].join('\n\n'),
    }
  })
}

async function main() {
  const smtp = process.argv.includes('--send') && env.SMTP_URL && env.SMTP_FROM
    ? nodemailer.createTransport(env.SMTP_URL)
    : null
  if (!smtp) console.log('Preview only. No email will be sent.')
  const groups = await prisma.group.findMany({ select: { id: true, name: true } })
  let count = 0
  for (const group of groups) {
    const { members, nets } = await getLedger(group.id)
    for (const message of remindersFor(group.name, members, nets)) {
      if (smtp && !message.to.toLowerCase().endsWith('.test')) {
        await smtp.sendMail({ from: env.SMTP_FROM, ...message })
      } else {
        console.log('\n[Preview] ' + message.to + '\n' + message.text)
      }
      count++
    }
  }
  if (count === 0) console.log('No outstanding balances.')
}

if (require.main === module) {
  main().catch(() => {
    console.error('Could not finish reminders. Check the database and mail settings.')
    process.exitCode = 1
  }).finally(() => prisma.$disconnect())
}
