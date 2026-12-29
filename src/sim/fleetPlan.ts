import { baseIndex } from './baseIndex'
import { shipIds } from './shipIds'
import { cargoMonths } from './exports'
import { hulls, loadRatio, maxQuantity, productSize } from './freighter'
import { cargoRoute } from './haul'
import type { SupplyLine } from './lines'
import { askPrice, bidPrice, open, type Port } from './portQuotes'
import { requestFreighter } from './shipyard'
import { tariff } from './tariff'
import type { World } from './types'

// A hull bound for another planet is away for years. A port that looks for one
// only when a cargo is left behind is always short, so it sets the ships it
// owns against what its running lines will carry in one round trip.

// Fleets are counted in holds of this class.
const unit = hulls[2]
// Hulls worn beyond this rarely survive another long voyage.
const worn = 0.7

type Trade = { item: number; lines: SupplyLine[]; flow: number }

// What the port can ship each month on its running lines: what buyers take, but
// no more than it can make beyond its own use.
export function lineTrades(
  from: Port,
  lines: SupplyLine[],
  slots?: World['slots'],
) {
  const trades = new Map<number, Trade>()
  for (const l of lines) {
    // Only prepaid resource capacity supplements the spot estimates in trade.ts.
    if (!l.cycle || l.misses > 1) continue
    if (l.item < 5 && !slots?.routes[l.from + '|' + l.to + '|' + l.item])
      continue
    let t = trades.get(l.item)
    if (!t) trades.set(l.item, (t = { item: l.item, lines: [], flow: 0 }))
    t.lines.push(l)
    t.flow += (30 * l.quantity) / l.interval
  }
  const p = from.plant
  for (const [i, t] of trades) {
    t.flow = Math.min(t.flow, Math.max(0, (p.available?.[i] ?? 0) - p.used[i]))
    if (!(t.flow > 0)) trades.delete(i)
  }
  return [...trades.values()]
}
// Holds under way at any time if all of it is to be carried.
export function holdsNeeded(trades: Trade[]) {
  let need = 0
  for (const { item, lines, flow } of trades) {
    let days = 0
    for (const l of lines) days += l.cycle!
    const carried = (flow * days) / lines.length / 30
    need += loadRatio(productSize(item, carried), unit)
  }
  return need
}

export function planFleets(w: World) {
  const byPort = new Map<string, SupplyLine[]>()
  for (const key in w.lines) {
    const l = w.lines[key]
    const list = byPort.get(l.from)
    if (list) list.push(l)
    else byPort.set(l.from, [l])
  }
  const needs = new Map<string, { trades: Trade[]; short: number }>()
  for (const [id, lines] of byPort) {
    const from = w.bases[id]
    if (!from || !open(from)) continue
    const trades = lineTrades(from, lines, w.slots)
    let short = holdsNeeded(trades)
    for (const h of from.parked ?? [])
      if ((h.usage?.wear ?? 0) < worn) short -= h.maxMass / unit.maxMass
    if (short > 0) needs.set(id, { trades, short })
  }
  if (!needs.size) return
  const own = (id: string | undefined, maxMass: number) => {
    const n = id ? needs.get(id) : undefined
    if (n) n.short -= maxMass / unit.maxMass
  }
  for (const id of shipIds(w)) {
    const s = w.ships[id]
    if (!s) continue
    const h = s.freighter
    if (s.delivery) own(s.targetId, s.delivery.hull.maxMass)
    else if (h && s.ownerId === w.bases[h.home]?.ownerId) own(h.home, h.maxMass)
  }
  for (const b of baseIndex(w).all)
    for (const o of b.shipOrders ?? [])
      own(o.targetId, o.hull.maxMass)
  // One hull a month at most. The yards, parts and money are those of any order.
  for (const [id, { trades, short }] of needs)
    if (short > 0) orderAhead(w, w.bases[id] as Port, trades, short)
}

function orderAhead(w: World, from: Port, trades: Trade[], short: number) {
  const f = w.factions[from.ownerId]
  let best: { to: Port; item: number; quantity: number } | undefined,
    most = 0
  for (const { item, lines, flow } of trades)
    for (const l of lines) {
      const to = w.bases[l.to]
      if (!open(to)) continue
      const bid =
        bidPrice(to, item) / (1 + tariff(w, from.ownerId, to.ownerId, item))
      // One hull collects a few months of output, and is no larger than the gap.
      const quantity = Math.min(
        maxQuantity(f, item),
        maxQuantity(f, item, {
          maxMass: short * unit.maxMass,
          maxVolume: short * unit.maxVolume,
        }),
        cargoMonths * flow,
      )
      const margin = quantity * (bid - askPrice(from, item))
      const slot = w.slots?.routes[l.from + '|' + l.to + '|' + item]
      // Discount the paid premium to one sailing at the proposed payload.
      const gain =
        margin +
        (slot && margin > 0 ? slot.fee * Math.min(1, quantity / slot.units) : 0)
      if (gain > most) {
        most = gain
        best = { to, item, quantity }
      }
    }
  if (!best) return
  const route = cargoRoute(w, from, best.to)
  if (route)
    requestFreighter(
      w,
      from,
      productSize(best.item, best.quantity),
      route,
      most,
      undefined,
      true,
    )
}
