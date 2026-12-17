import { formatRupees } from './money'

export function upiLink(upiId: string, name: string, amount: number, note: string): string {
  if (amount <= 0) throw new RangeError('Payment amount must be positive.')
  const fields = { pa: upiId, pn: name, am: formatRupees(amount), cu: 'INR', tn: note }
  const query = Object.entries(fields).map(([key, value]) => key + '=' + encodeURIComponent(value))
  return 'upi://pay?' + query.join('&')
}
