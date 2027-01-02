import type { Depot, Request, Supply, Region } from './ground'
import { engine } from '../wasm/engine'
import { products } from './products'
import { stock } from './portQuotes'

// A contract has already been served, so only the remaining quantities
// belong in this book. Keep references to the original physical lots.
export function poolLots(
  book: Region[],
  item: number,
  orders: Request[],
  shipping: boolean,
  add: (
    seller: Supply,
    buyer: Request,
    days: number,
    grade: number,
    freight: number,
  ) => void,
) {
  const sites: Depot[] = []
  let demand = 0,
    supply = 0
  const owners = new Map<string, number>()
  for (const region of book)
    for (const d of region.sites) {
      sites.push(d)
      if (!d.deferBid && d.order && d.order.columns.left[d.order.id] > 0) demand++
      if (!owners.has(d.b.ownerId)) owners.set(d.b.ownerId, owners.size)
      if (!d.deferAsk && d.offer && d.offer.columns.left[d.offer.id] > 0 && d.sent > 0) supply++
    }
  if (!demand || !supply) return true
  const start = 4 + sites.length
  const extra = start + sites.length * 20
  const out = extra + sites.length * 9
  const data = engine!.world!.ledger(240, out + 5 * demand * supply, (row) => {
    row[0] = -1 - item
    row[1] = +shipping
    row[2] = products[item].mass
    row[3] = sites.length
    let t = extra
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
        row[k++] = o && !d.deferBid ? o.columns.left[o.id] : 0
        row[k++] = +!!o?.resale
        row[k++] = o?.bid ?? 0
        row[k++] = s && !d.deferAsk ? s.columns.left[s.id] : -1
        row[k++] = s?.ask ?? 0
        row[k++] = s?.preference ?? 0
        k += 5
        row[t++] = o ? o.columns.budget[o.id] : 0
        row[t++] = +d.closed
        row[t++] = d.b.merchants ?? 0
        row[t++] = d.b.office?.last?.sales ?? 0
        row[t++] = s?.keep ?? 0
        row[t++] = s?.use ?? 0
        row[t++] = region.sites.length
        row[t++] = owners.get(d.b.ownerId)!
        row[t++] = o?.resale
          ? sites.findIndex((site) => site.b.id === o.resale!.outlet)
          : -1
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
  for (let j = 0, t = out; j < data[3]; j++, t += 5)
    add(
      sites[data[t + 1]].offer!,
      sites[data[t]].order!,
      data[t + 2],
      data[t + 3],
      data[t + 4],
    )
  return !!data[1]
}
