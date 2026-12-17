type Entry = { id: string; amount: number }
export type Transfer = { from: string; to: string; amount: number }

function larger(a: Entry, b: Entry) {
  return a.amount > b.amount || (a.amount === b.amount && a.id < b.id)
}

// A max-heap keeps the largest outstanding amount at the root. After a payment
// only the root changes, so restoring order visits at most log₂(n) levels.
class MaxHeap {
  constructor(private readonly entries: Entry[]) {
    for (let i = Math.floor(entries.length / 2) - 1; i >= 0; i--) this.siftDown(i)
  }

  get top() {
    return this.entries[0]
  }

  pay(amount: number) {
    this.top.amount -= amount
    if (this.top.amount === 0) {
      const last = this.entries.pop()!
      if (this.entries.length) this.entries[0] = last
    }
    this.siftDown(0)
  }

  private siftDown(i: number) {
    const heap = this.entries
    while (2 * i + 1 < heap.length) {
      let child = 2 * i + 1
      if (child + 1 < heap.length && larger(heap[child + 1], heap[child])) child++
      if (!larger(heap[child], heap[i])) break
      const parent = heap[i]
      heap[i] = heap[child]
      heap[child] = parent
      i = child
    }
  }
}

export function simplify(nets: Record<string, number>): Transfer[] {
  const positive: Entry[] = []
  const negative: Entry[] = []
  for (const [id, amount] of Object.entries(nets)) {
    if (!Number.isSafeInteger(amount)) throw new RangeError('Balances must be whole paise.')
    if (amount > 0) positive.push({ id, amount })
    if (amount < 0) negative.push({ id, amount: -amount })
  }
  const creditors = new MaxHeap(positive)
  const debtors = new MaxHeap(negative)
  const transfers: Transfer[] = []
  while (debtors.top && creditors.top) {
    const amount = Math.min(debtors.top.amount, creditors.top.amount)
    transfers.push({ from: debtors.top.id, to: creditors.top.id, amount })
    debtors.pay(amount)
    creditors.pay(amount)
  }
  if (debtors.top || creditors.top) throw new RangeError('Balances must sum to zero.')
  return transfers
}
