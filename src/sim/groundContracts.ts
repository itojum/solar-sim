import { engine } from '../wasm/engine'
import type { Agreement } from './agreements'
import { resources } from './core'
import type { Depot, Quote, Request, Supply } from './ground'
import type { GroundAuction } from './groundAuction'
import { localFreight } from './portQuotes'
import { retention } from './products'
import { tariff } from './tariff'
import type { World } from './types'

const width = 18

// Keep the same opening snapshot for every contract of one commodity.
// IDs and unresolved references stay local. A buyer's grade can change
// before delivery, so the returned list includes zero-price candidates.
export function contractQuotes(
  w: World,
  i: number,
  rows: Agreement[],
  nodes: Map<string, Depot>,
  auction: GroundAuction,
  quotes: Quote[],
  manualReceipt: (to: Depot, i: number) => boolean,
) {
  const entries: { a: Agreement; supply: Supply; order: Request }[] = []
  for (const a of rows) {
    const supply = nodes.get(a.from)?.offer
    const order = nodes.get(a.to)?.order
    if (!supply || !order || order.resale) continue
    const from = supply.depot.b,
      to = order.depot.b
    if (from.bodyId !== to.bodyId || (!supply.nextLot && from === to)) continue
    entries.push({ a, supply, order })
  }
  const n = entries.length
  if (!n) return 0
  const start = 1 + 5 * n
  const out = engine!.world!.ledger(256, start + width * n, (d) => {
    d[0] = i
    for (const [j, { a, supply, order }] of entries.entries()) {
      const seller = supply.depot,
        buyer = order.depot
      const from = seller.b,
        to = buyer.b,
        p = to.plant
      const manual = manualReceipt(buyer, i)
      // Preserve the host's trigonometry and fractional spoilage powers.
      const days =
        from.ownerId === to.ownerId
          ? Math.max(seller.domesticDays, manual ? 60 : buyer.domesticDays)
          : Math.max(seller.foreignDays, manual ? 160 : buyer.foreignDays)
      d.set(
        [a.start, auction.sellerId(supply), auction.buyerId(order), 0],
        1 + n + 4 * j,
      )
      d.set(
        [
          supply.ask,
          order.bid,
          localFreight(from, to, i, supply.ask),
          from.plant.quality?.[i] ?? 1,
          p.quality?.[i] ?? 1,
          days <= 30 ? 1 : retention(i, days - 30),
          tariff(w, from.ownerId, to.ownerId, i),
          supply.preference,
          a.unitPrice,
          +!!a.reprice,
          i < 5 ? to.balance[resources[i]] : 0,
          p.used[i],
          p.made[i],
          supply.left,
          order.left,
          buyer.received,
          manual ? buyer.manualRoom : 0,
          days,
        ],
        start + width * j,
      )
    }
  })
  for (let j = 0; j < out[0]; j++) {
    const index = out[1 + j]
    const { a, supply, order } = entries[index]
    const k = start + width * index
    quotes[j] = {
      agreement: a,
      supply,
      order,
      price: out[k],
      unit: out[k + 1],
      freight: out[k + 2],
      grade: out[k + 3],
      landed: out[k + 4],
      assessed: out[k + 5],
      duty: out[k + 6],
      net: out[k + 7],
      days: out[k + 17],
    }
  }
  return out[0]
}
