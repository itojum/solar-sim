import { engine } from '../wasm/engine'
import type { Agreement } from './agreements'
import type { Request, Quote, Supply } from './ground'
import type { sourceRisk } from './sourceRisk'

function sorted<T>(rows: T[], key: (v: T) => number[]): T[] {
  const n = rows.length
  if (n < 2) return rows
  const order = engine!.world!.ledger(64, 5 * n, (data) => {
    for (let i = 0; i < n; i++) data.set(key(rows[i]), n + 4 * i)
  })
  return Array.from(order.subarray(0, n), (i) => rows[i])
}

export class GroundAuction {
  private ids: Map<string, number>
  constructor(ids: Iterable<string>) {
    this.ids = new Map(
      Array.from(ids)
        .sort()
        .map((id, i) => [id, i]),
    )
  }

  contracts(rows: Agreement[]) {
    const ranked = sorted(rows, (a) => [
      a.start,
      this.ids.get(a.from)!,
      this.ids.get(a.to)!,
      0,
    ])
    for (let i = 0; i < rows.length; i++) rows[i] = ranked[i]
  }

  sellers(rows: Supply[]) {
    const ranked = sorted(rows, (s) => [s.ask, 0, 0, 0])
    for (let i = 0; i < rows.length; i++) rows[i] = ranked[i]
  }

  // Order ranges can have gaps after competing flight bookings. Flatten
  // only the live ladders and scatter back to their original ranges.
  costs(orders: Request[], quotes: Quote[]) {
    const positions: number[] = []
    const groups = new Map<Request, number>()
    for (const o of orders) {
      if (o.end - o.start < 2) continue
      groups.set(o, o.start)
      for (let i = o.start; i < o.end; i++) positions.push(i)
    }
    const ranked = sorted(
      positions.map((i) => quotes[i]),
      (q) => [
        groups.get(q.order)!,
        q.assessed,
        q.days,
        this.ids.get(q.supply.depot.b.id)!,
      ],
    )
    for (let i = 0; i < positions.length; i++) quotes[positions[i]] = ranked[i]
  }

  // Keep IDs on the host. Risk is a read-only lookup against the common
  // trade window. Zig chooses both the alternative and the next live bid.
  round(
    active: number,
    orders: Request[],
    quotes: Quote[],
    bids: Quote[],
    item: number,
    premium: ReturnType<typeof sourceRisk>,
  ) {
    let next = 0,
      count = 0
    const data: number[] = []
    const ends: number[] = []
    const owners: Request[] = []
    function flush() {
      if (!data.length) return
      const out = engine!.world!.run(62, data, (2 * data.length) / 9)
      for (let j = 0; j < owners.length; j++) {
        const o = owners[j],
          k = ends[j],
          move = out[k],
          chosen = out[k + 1]
        if (move >= 0) {
          const q = quotes[o.start + move]
          quotes.copyWithin(o.start + 1, o.start, o.start + move)
          quotes[o.start] = q
        }
        if (chosen < 0) {
          o.next = o.end - o.start
          continue
        }
        bids[count++] = quotes[o.start + chosen]
        o.next = chosen + 1
        if (o.start + o.next < o.end) orders[next++] = o
      }
      owners.length = ends.length = data.length = 0
    }
    for (let j = 0; j < active; j++) {
      const o = orders[j]
      if (o.start + o.next >= o.end || !(o.quantity > 0)) continue
      const first = quotes[o.start]
      const origin = first.supply.depot.b.ownerId
      const risk =
        o.next === 0 && o.end - o.start > 1
          ? premium(o.depot.b, origin, item)
          : 0
      for (let k = o.start + o.next; k < o.end; k++) {
        if (data.length + 9 > 4096) flush()
        const q = quotes[k]
        data.push(
          +(k === o.start + o.next),
          k - o.start,
          o.quantity,
          q.supply.quantity,
          risk,
          q.landed,
          q.days,
          +(q.supply.depot.b.ownerId !== origin),
          q.assessed,
        )
        if (!risk && q.supply.quantity > 0) break
      }
      owners.push(o)
      ends.push((2 * data.length) / 9 - 2)
    }
    flush()
    if (count > 1) {
      const ranked = sorted(bids.slice(0, count), (q) => [
        -q.net,
        q.days,
        this.ids.get(q.order.depot.b.id)!,
        0,
      ])
      for (let i = 0; i < count; i++) bids[i] = ranked[i]
    }
    return { next, count }
  }
}
