import { engine } from '../wasm/engine'
import type { Request, Quote, Supply } from './ground'
import type { sourceRisk } from './sourceRisk'

export class GroundAuction {
  private ids: Map<string, number>
  private owners = new Map<string, number>()
  constructor(ids: Iterable<string>) {
    this.ids = new Map(
      Array.from(ids)
        .sort()
        .map((id, i) => [id, i]),
    )
  }

  sellerId(supply: Supply) {
    return this.ids.get(supply.depot.b.id)!
  }

  ownerId(supply: Supply) {
    const id = supply.depot.b.ownerId
    if (!this.owners.has(id)) this.owners.set(id, this.owners.size)
    return this.owners.get(id)!
  }

  buyerId(order: Request) {
    return this.ids.get(order.depot.b.id)!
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
    checkFlights = false,
  ) {
    let next = 0,
      count = 0
    // A sole returning bidder has already had its flight and risk checks.
    // Its ladder is sorted and there are no rival bids to rank. The actual
    // sale still goes through the same settlement and stock checks.
    if (active === 1 && !checkFlights && orders[0].next > 0) {
      const o = orders[0]
      if (o.quantity > 0) {
        while (o.start + o.next < o.end) {
          const q = quotes[o.start + o.next++]
          if (!(q.supply.quantity > 0)) continue
          bids[count++] = q
          if (o.start + o.next < o.end) next = 1
          break
        }
      }
      return { next, count }
    }
    const data: number[] = []
    const ends: number[] = []
    const checks: number[] = []
    const owners: Request[] = []
    for (let j = 0; j < active; j++) {
      const o = orders[j]
      if (o.start + o.next >= o.end || !(o.quantity > 0)) continue
      if (checkFlights) {
        const start = checks.length
        checks.push(0)
        for (let lot: Request | undefined = o; lot; lot = lot.nextLot) {
          const d = lot.depot
          checks.push(
            lot.left,
            lot.budget,
            +d.closed,
            +!!lot.resale,
            d.b.merchants ?? 0,
            d.b.office?.last?.sales ?? 0,
          )
          checks[start]++
        }
      }
      const first = quotes[o.start]
      const origin = first.supply.depot.b.ownerId
      const risk =
        o.next === 0 && o.end - o.start > 1
          ? premium(o.depot.b, origin, item)
          : 0
      for (let k = o.start + o.next; k < o.end; k++) {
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
          q.net,
          this.ids.get(q.order.depot.b.id)!,
        )
        if (!risk && q.supply.quantity > 0) break
      }
      owners.push(o)
      ends.push(1 + data.length - 11)
    }
    if (!data.length) return { next, count }
    const n = data.length / 11
    const size = 1 + 16 * n
    const out = engine!.world!.ledger(
      62,
      size + (checkFlights ? 1 + checks.length : 0),
      (a) => {
        a[0] = checkFlights ? -n : 0
        a.set(data, 1)
        if (checkFlights) {
          a[size] = item
          a.set(checks, size + 1)
        }
      },
    )
    const chosenBids: Quote[] = []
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
      chosenBids.push(quotes[o.start + chosen])
      o.next = chosen + 1
      if (o.start + o.next < o.end) orders[next++] = o
    }
    count = out[0]
    for (let i = 0; i < count; i++) bids[i] = chosenBids[out[1 + 15 * n + i]]
    return { next, count }
  }
}
