import { engine } from '../wasm/engine'
import { products } from './products'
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
  if (engine?.world) return fleetOrders(w, byPort)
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
    for (const o of b.shipOrders ?? []) own(o.targetId, o.hull.maxMass)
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

function fleetOrders(w: World, byPort: Map<string, SupplyLine[]>) {
  if (!byPort.size) return
  const fleet = new Map<string, number[]>()
  function register(id: string | undefined, mass: number, wear = 0) {
    if (!id || !byPort.has(id)) return
    let list = fleet.get(id)
    if (!list) fleet.set(id, (list = []))
    list.push(mass, wear)
  }
  for (const id of byPort.keys())
    for (const h of w.bases[id]?.parked ?? [])
      register(id, h.maxMass, h.usage?.wear)
  for (const id of shipIds(w)) {
    const s = w.ships[id]
    if (!s) continue
    const h = s.freighter
    if (s.delivery) register(s.targetId, s.delivery.hull.maxMass)
    else if (h && s.ownerId === w.bases[h.home]?.ownerId)
      register(h.home, h.maxMass)
  }
  for (const b of baseIndex(w).all)
    for (const o of b.shipOrders ?? []) register(o.targetId, o.hull.maxMass)
  const data = [unit.maxMass, unit.maxVolume, cargoMonths],
    starts: number[] = [],
    routes: SupplyLine[] = []
  for (const [id, lines] of byPort) {
    const b = w.bases[id]
    if (!b || !open(b)) continue
    const grouped = new Map<number, SupplyLine[]>()
    for (const l of lines) {
      if (
        !l.cycle ||
        l.misses > 1 ||
        (l.item < 5 && !w.slots?.routes[lineKeyForFleet(l)])
      )
        continue
      let group = grouped.get(l.item)
      if (!group) grouped.set(l.item, (group = []))
      group.push(l)
    }
    if (!grouped.size) continue
    const capacities = fleet.get(id) ?? []
    starts.push(data.length)
    data.push(grouped.size, capacities.length / 2, -1, 0, 0)
    for (const [i, lines] of grouped) {
      const p = products[i]
      data.push(
        lines.length,
        p.mass,
        p.volume,
        b.plant.available?.[i] ?? 0,
        b.plant.used[i],
        maxQuantity(w.factions[b.ownerId], i),
        askPrice(b, i),
        0,
      )
      for (const l of lines) {
        const to = w.bases[l.to],
          slot = w.slots?.routes[lineKeyForFleet(l)]
        const active = !!to && open(to)
        data.push(
          routes.length,
          l.quantity,
          l.interval,
          l.cycle!,
          +active,
          active ? bidPrice(to, i) : 0,
          active ? 1 + tariff(w, b.ownerId, to.ownerId, i) : 1,
          slot?.fee ?? 0,
          slot?.units ?? 1,
        )
        routes.push(l)
      }
    }
    for (const value of capacities) data.push(value)
  }
  if (!starts.length) return
  // Hull orders below can reuse the ledger. Only materialise winners before
  // the first yard books a transfer or pays for a local construction job.
  const out = engine!.world!.ledger(192, data.length, (d) => d.set(data))
  const winners: { line: SupplyLine; quantity: number; gain: number }[] = []
  for (const k of starts)
    if (out[k + 2] >= 0)
      winners.push({
        line: routes[out[k + 2]],
        quantity: out[k + 3],
        gain: out[k + 4],
      })
  for (const { line: l, quantity, gain } of winners) {
    const from = w.bases[l.from],
      route = cargoRoute(w, from, w.bases[l.to])
    if (route)
      requestFreighter(
        w,
        from,
        productSize(l.item, quantity),
        route,
        gain,
        undefined,
        true,
      )
  }
}
function lineKeyForFleet(l: SupplyLine) {
  return l.from + '|' + l.to + '|' + l.item
}
