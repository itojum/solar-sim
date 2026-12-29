import type { Depot, Request, Supply, Region } from './ground'
import { engine } from '../wasm/engine'
import { stock } from './portQuotes'

// A contract has already been served, so only the remaining quantities
// belong in this book. Keep references to the original physical lots.
export function poolLots(
  book: Region[],
  item: number,
  orders: Request[],
  sellers: Supply[],
) {
  const sites: Depot[] = []
  let demand = false,
    supply = false
  for (const region of book)
    for (const d of region.sites) {
      sites.push(d)
      demand ||= !!d.order && d.order.left > 0
      supply ||= !!d.offer && d.offer.left > 0 && d.sent > 0
    }
  if (!demand || !supply) return true
  const start = 4 + sites.length
  const data = engine!.world!.ledger(240, start + sites.length * 20, (row) => {
    row[0] = item
    let k = start
    for (const [index, region] of book.entries()) {
      const shared = item >= 5 && region.sites.length > 1
      for (const d of region.sites) {
        const o = d.order,
          s = d.offer
        row[k++] = index
        row[k++] = +d.emergency
        row[k++] = d.domesticDays
        row[k++] = d.foreignDays
        row[k++] = d.b.plant.quality?.[item] ?? 1
        row[k++] = d.received
        row[k++] = d.manualRoom
        row[k++] = d.sent
        row[k++] = shared ? stock(d.b, item) : 0
        row[k++] = o?.left ?? 0
        row[k++] = +!!o?.resale
        row[k++] = o?.bid ?? 0
        row[k++] = s?.left ?? -1
        row[k++] = s?.ask ?? 0
        row[k++] = s?.preference ?? 0
        k += 5
      }
    }
  })
  let k = start + 15
  for (const d of sites) {
    const r = d.region
    if (r.sites[0] === d) r.inventory = data[k + 4]
    if (d.order) {
      d.order.quantity = data[k]
      d.order.nextLot = sites[data[k + 2]]?.order
      if (d.order.quantity > 0) orders.push(d.order)
    }
    if (d.offer) {
      if (item >= 5 && r.sites.length > 1) d.offer.use = r.value
      d.offer.quantity = data[k + 1]
      d.offer.nextLot = sites[data[k + 3]]?.offer
    }
    k += 20
  }
  for (let i = 0; i < data[2]; i++) sellers.push(sites[data[4 + i]].offer!)
  return !!data[1]
}
