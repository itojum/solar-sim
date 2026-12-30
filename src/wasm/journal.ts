import type { Accounts, Deal } from '../sim/accounts'
import type { World } from '../sim/types'

export type JournalAPI = {
  accountRows(): number
  receiptRows(): number
  postReceipts(accounts: number, count: number): number
}

export function journal(
  memory: WebAssembly.Memory,
  api: JournalAPI,
  counts: Uint32Array,
) {
  return (
    w: World,
    bodies: NonNullable<World['bodyAccounts']>,
    receipts: Deal[],
  ) => {
    if (!receipts.length) return
    const books = new Float64Array(memory.buffer, api.accountRows(), 256 * 84)
    const ids = new Uint32Array(memory.buffer, api.receiptRows(), 1024 * 16)
    const values = new Float64Array(memory.buffer, ids.byteOffset, 1024 * 8)
    const index = new Map<Accounts, number>()
    let count = 0
    function id(a: Accounts) {
      const prev = index.get(a)
      if (prev !== undefined) return prev
      const next = index.size,
        k = next * 84
      index.set(a, next)
      books[k] = a.profit
      books[k + 1] = a.exports
      books[k + 2] = a.imports
      books[k + 3] = a.customs
      books.set(a.outgoing, k + 4)
      books.set(a.incoming, k + 44)
      return next
    }
    function flush() {
      if (!api.postReceipts(index.size, count))
        throw Error('取引の記帳に失敗しました')
      counts[32]++
      for (const [a, i] of index) {
        const k = 84 * i
        a.profit = books[k]
        a.exports = books[k + 1]
        a.imports = books[k + 2]
        a.customs = books[k + 3]
        for (let j = 0; j < 40; j++) {
          a.outgoing[j] = books[k + 4 + j]
          a.incoming[j] = books[k + 44 + j]
        }
      }
      index.clear()
      count = 0
    }
    for (const d of receipts) {
      // A receipt touches at most seven books. Reopen each subsequent batch
      // at the balances just posted, preserving floating-point addition order.
      if (count === 1024 || index.size + 7 > 256) flush()
      const from = w.bases[d.from],
        to = w.bases[d.to],
        k = count * 16
      ids[k] = id(from.accounts!)
      ids[k + 1] = id(w.factions[d.seller].accounts!)
      ids[k + 2] = id(bodies[from.bodyId])
      ids[k + 3] = id(to.accounts!)
      ids[k + 4] = id(w.factions[d.buyer].accounts!)
      ids[k + 5] = id(bodies[to.bodyId])
      ids[k + 6] = d.haulage
        ? id(w.factions[d.haulage.owner].accounts!)
        : 0xffffffff
      ids[k + 7] = d.item
      const r = count * 8
      values[r + 4] = d.value
      values[r + 5] = d.profit
      values[r + 6] = d.tariff
      values[r + 7] = d.haulage?.amount ?? 0
      count++
    }
    flush()
  }
}
