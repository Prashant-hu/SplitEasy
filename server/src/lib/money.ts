/** Decimal INR without currency symbol or grouping, for CSV and UPI. */
export function formatRupees(paise: number): string {
  if (!Number.isSafeInteger(paise)) throw new RangeError('Expected whole paise.')
  const digits = String(Math.abs(paise)).padStart(3, '0')
  return (paise < 0 ? '-' : '') + digits.slice(0, -2) + '.' + digits.slice(-2)
}

const indian = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 })

/** Display INR consistently in the web app and email reminders. */
export function money(paise: number): string {
  const [whole, fraction] = formatRupees(Math.abs(paise)).split('.')
  return (paise < 0 ? '−' : '') + '₹' + indian.format(BigInt(whole)) + '.' + fraction
}
