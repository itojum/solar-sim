import { clamp, resources } from './core'
import { factoryFor } from './factories'
import { installed } from './industry'
import { mined } from './ore'
import { bidPrice, depletion, open, type Port } from './portQuotes'
import { normal, products, siteRestriction } from './products'
import { canExport } from './stability'
import { separation } from './strategy'
import { tariff } from './tariff'
import type { World } from './types'

// Merchants ask mining towns for ore that other bodies are short of. Without
// this a town plans for its own few buyers, digs nothing to spare, and the first
// cargo that would lead to a supply contract never exists. An inquiry is not a
// sale: no money moves, and each voyage is still priced and refused on its own.
const items = mined.filter((i) => i >= 5)
// Merchants leave this margin for lost cargo, waiting and wrong estimates.
const caution = 1.25
// A town gathers this many months of output for one departure.
export const cargoMonths = 3

// Rough freight in Cr per unit of mass. Voyages between Earth, Mars and Jupiter
// in 300-year runs cost about 0.5 to 3. Only used to decide whom to ask.
export function roughFreight(from: string, to: string, i: number) {
  return products[i].mass * (0.5 + 0.35 * separation(from, to))
}

// Stock kept for merchants, on top of what the town needs for itself.
export function exportStore(b: { plant?: Port['plant'] }, i: number) {
  return cargoMonths * (b.plant?.inquiries?.[i] ?? 0)
}

// Banks lend against these invoices until the ships arrive.
function countAfloat(w: World) {
  for (const id in w.bases) w.bases[id].plant?.afloat?.fill(0)
  const count = (port: string, item: number, value: number) => {
    const p = w.bases[port]?.plant
    if (p) (p.afloat ??= Array<number>(40).fill(0))[item] += value
  }
  for (const id in w.ships) {
    const s = w.ships[id],
      port = s.originId,
      q = s.quote
    if (!port) continue
    if (s.contract) count(port, s.contract.item, s.contract.goodsCr ?? 0)
    if (q)
      count(
        port,
        resources.indexOf(q.resource),
        q.quantity * (q.localPrice ?? q.buyPrice),
      )
    if (s.parcels)
      for (const { contract: c } of s.parcels)
        count(port, c.item, c.goodsCr ?? 0)
  }
}

// Run after the market has cleared. Next month's production reads the result.
export function surveyExports(w: World) {
  countAfloat(w)
  const ports: Port[] = []
  for (const id in w.bases) {
    const b = w.bases[id]
    if (!open(b)) continue
    ports.push(b)
    b.plant.inquiries?.fill(0)
    b.plant.netback?.fill(0)
  }
  for (const i of items) {
    const buyers: { port: Port; gap: number; bid: number }[] = []
    for (const port of ports) {
      const gap = depletion(port, i)
      if (gap > 0) buyers.push({ port, gap, bid: bidPrice(port, i) })
    }
    if (!buyers.length) continue
    for (const from of ports) {
      if (from.ring || !canExport(w, from)) continue
      let best = 0,
        gap = 0
      for (const { port, gap: short, bid } of buyers) {
        if (port.bodyId === from.bodyId) continue
        const net =
          bid / (1 + tariff(w, from.ownerId, port.ownerId, i)) / caution -
          roughFreight(from.bodyId, port.bodyId, i)
        const cost = from.plant.productionCost?.[i] ?? products[i].price
        if (!(net > cost)) continue
        gap += short
        best = Math.max(best, net)
      }
      const f = w.factions[from.ownerId]
      if (!gap || siteRestriction(from, f, i)) continue
      // Ask for a little more than the present mine can dig, so that a paying
      // one has a reason to grow. Contracts already signed are counted apart.
      const mine = from.businesses?.[factoryFor(i)!]
      const rated = installed(from) * normal[i] * (1 + (mine?.expansion ?? 0))
      const p = from.plant
      const orders = (p.inquiries ??= Array<number>(15).fill(0))
      orders[i] = clamp(1.5 * rated - (from.supplyOrders?.[i] ?? 0), gap)
      ;(p.netback ??= Array<number>(15).fill(0))[i] = best
    }
  }
}
