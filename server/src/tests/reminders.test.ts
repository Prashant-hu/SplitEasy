import { describe, expect, it } from 'vitest'
import { remindersFor } from '../reminders'

const members = [
  { id: 'a', name: 'Aarav', email: 'aarav@example.test' },
  { id: 'm', name: 'Mira', email: 'mira@example.test' },
  { id: 'k', name: 'Kabir', email: 'kabir@example.test' },
]

describe('reminder previews', () => {
  it('combines two payments into one private reminder for the debtor', () => {
    const messages = remindersFor('Goa', members, { a: -1509, m: 1100, k: 409 })
    expect(messages).toHaveLength(1)
    expect(messages[0].to).toBe('aarav@example.test')
    expect(messages[0].text).toContain('Goa is ₹15.09')
    expect(messages[0].text).toContain('Mira — ₹11.00')
    expect(messages[0].text).toContain('Kabir — ₹4.09')
    expect(messages[0].text).not.toContain('@')
  })

  it('skips settled groups and refuses unknown creditors', () => {
    expect(remindersFor('Goa', members, { a: 0, m: 0, k: 0 })).toEqual([])
    expect(() => remindersFor('Goa', members, { a: -1, x: 1 })).toThrow('unknown member')
  })
})
