export { formatRupees as decimal, money } from '../../../server/src/lib/money';

// Parsing decimal text avoids the rounding error in Number("1.15") * 100.
export function hundredths(text: string) {
  const input = text.trim();
  if (!/^(?:\d{1,8}(?:\.\d{0,2})?|\.\d{1,2})$/.test(input)) return NaN;
  const [whole, fraction = ''] = input.split('.');
  return Number(whole + fraction.padEnd(2, '0'));
}

export const prettyDate = (iso: string) => new Date(iso).toLocaleDateString('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
});
export const today = () => new Date().toLocaleDateString('sv-SE');
