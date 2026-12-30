import { engine } from '../wasm/engine'
import { resources, YEAR } from './core'
import { consumerBasket } from './cpi'
import { cargoMonths } from './exports'
import { stock, type Port } from './portQuotes'
import { products } from './products'
import type { PortOrders } from './orderBook'
import type { Depot } from './ground'
import type { Base, World } from './types'
import type { Chain } from './chain'

// Mirrors the f64 layouts in monthlyPorts.zig. These views belong to one
// close only. Never retain a view on the port, a reusable order book or a save.
const header = 242, site = 14, item = 36
const width = site + 40 * item
export function portItem(i: number) {
  return site + item * i
}
// The next two words are this port's production and consumption totals.
export function portOutput(siteIndex: number, product: number) {
  return header + siteIndex * width + site + product * item + 4
}

type Data = Float64Array
type Pool = { prices: Data, size: number }
type Monthly = NonNullable<typeof engine>['production']
export class PortPlans extends Map<Base, { data: Data, pool?: Pool }> {
  private readonly run: number
  private readonly monthly: Monthly

  constructor(monthly: Monthly) {
    super()
    this.monthly = monthly
    this.run = monthly.runs + 1
  }

  override get(b: Base) {
    if (engine?.production !== this.monthly || this.monthly.runs !== this.run) return
    const entry = super.get(b)
    if (entry && entry.data.buffer === engine.memory.buffer) return entry
  }
}
export function portWords(areas: number, sites: number) {
  return header * areas + width * sites
}

// The mass table, consumption basket and previous price chain are shared
// by all ports at this close. Never reuse a chain after closing accounts.
export function portTerms(w: World) {
  const data = new Float64Array(162)
  for (let i = 0; i < 40; i++) {
    data[i] = products[i].mass
    data[40 + i] = 0
    data[80 + i] = w.chain ? w.chain.price[i] * w.chain.factor : NaN
    data[120 + i] = w.chain ? w.chain.price[40 + i] * w.chain.factor : NaN
  }
  for (const [id, qty] of consumerBasket) data[40 + id] = qty
  data[160] = YEAR / 30
  data[161] = cargoMonths
  return data
}

export function preparePorts(
  terms: Float64Array,
  sites: Base[],
  market: Base,
  monthly: Monthly,
) {
  const data = monthly.allocate(portWords(1, sites.length))
  data.set(terms)
  // The ground book adds warehouses in port ID order, not factory order.
  const indices = sites.length > 1 ? sites.map((_, i) => i) : undefined
  indices?.sort((a, b) => sites[a].id < sites[b].id ? -1 : sites[a].id > sites[b].id ? 1 : 0)
  const m = market.plant!
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j], p = b.plant!
    const start = header + width * j
    data[start] = b.population
    data[start + 1] = b.labor?.force ?? b.population
    data[start + 2] = b.maintenancePaid ?? 1
    data[start + 3] = b.infrastructure?.coverage ?? 1
    data[start + 4] = +(b.kind === 'city')
    data[start + 5] = +!!b.blockade
    data[start + 6] = p.consumerBase ?? 0
    data[start + 7] = indices?.[j] ?? 0
    for (let i = 0, k = start + site; i < 40; i++, k += item) {
      // Production itself supplies quantities, demand, lot quality and
      // replacement costs. Basic goods retain their local utility meters.
      const q = i < 5 ? p : m
      if (i < 5) {
        data[k + 2] = b.reserves[resources[i]]
        data[k + 3] = p.target[i]
        data[k + 4] = p.made[i]
        data[k + 10] = p.price[i]
        data[k + 13] = +(!!p.lastBasicCost?.[i] || !!p.deliveries?.[i]?.share)
      }
      data[k + 6] = q.spoiled?.[i] ?? 0
      data[k + 7] = p.unpaid?.[i] ?? 0
      data[k + 8] = q.productionCost?.[i] ?? -1
      data[k + 9] = p.inquiries?.[i] ?? 0
      data[k + 11] = q.unitCost?.[i] ?? q.price[i]
      data[k + 19] = q.outputGrade?.[i] ?? 1
      data[k + 20] = q.quality?.[i] ?? 1
    }
  }
  return data
}

export function publishPorts(plans: PortPlans, sites: Base[], data: Data) {
  const pool = sites.length > 1 ? { prices: data.subarray(162, header), size: sites.length } : undefined
  for (let j = 0, at = header; j < sites.length; j++, at += width)
    plans.set(sites[j], { data: data.subarray(at, at + width), pool })
}

// Confirm every input to market.orders before marking all four values
// current. Shipments and new construction only invalidate their own items.
export function acceptOrders(b: Port, row: PortOrders, data: Data) {
  const p = b.plant
  for (let i = 0, k = site; i < 40; i++, k += item) {
    data[k] = -1
    const held = stock(b, i)
    if (data[k + 1] !== held || data[k + 3] !== p.target[i] ||
        data[k + 4] !== p.made[i] || data[k + 5] !== p.used[i] ||
        data[k + 6] !== (p.spoiled?.[i] ?? 0) || data[k + 7] !== (p.unpaid?.[i] ?? 0) ||
        data[k + 8] !== (p.productionCost?.[i] ?? -1) ||
        data[k + 9] !== (p.inquiries?.[i] ?? 0) ||
        data[k + 10] !== p.price[i] || data[k + 11] !== (p.unitCost?.[i] ?? p.price[i]) ||
        (i === 26 && data[k + 12] !== (p.robotBid ?? Infinity))) continue
    if (i < 5 && (data[k + 2] !== b.reserves[resources[i]] ||
        data[k + 13] !== +(!!p.lastBasicCost?.[i] || (!!p.deliveries?.[i]?.share && held > 0)))) continue
    data[k] = i
    row.accept(i, data, k, data, k + 14)
  }
}

// One application per commodity, before any local transfer. Keep resale
// offers separate and subtract incoming cargo only after summing all sites.
export function capSharedOrders(
  plans: PortPlans,
  members: Pick<Depot, 'b' | 'resale' | 'flow' | 'pending' | 'bids'>[],
  i: number,
) {
  const pool = plans.get(members[0].b)?.pool
  if (!pool || pool.size !== members.length || !Number.isFinite(pool.prices[i])) return false
  let pending = 0, total = 0
  for (const member of members) {
    const plan = plans.get(member.b)
    if (plan?.pool !== pool || plan.data[site + item * i] !== i || member.resale?.has(i)) return false
    pending += member.pending?.[i] ?? 0
    total += member.flow.ordered[i]
  }
  if (!(total > 0)) return true
  const share = Math.min(1, Math.max(0, pool.prices[i] - pending) / total)
  for (const member of members) {
    member.flow.ordered[i] *= share
    member.bids[i] = Math.min(member.bids[i], pool.prices[i + 40])
  }
  return true
}

export function portHandling(b: Port, data: Data) {
  if (data[0] !== b.population || data[1] !== (b.labor?.force ?? b.population) ||
      data[2] !== (b.maintenancePaid ?? 1) || data[3] !== (b.infrastructure?.coverage ?? 1) ||
      data[4] !== +(b.kind === 'city') || data[5] !== +!!b.blockade || data[8] !== b.damage) return
  for (let i = 0; i < 40; i++) if (b.plant.target[i] !== data[site + item * i + 3]) return
  return { capacity: data[9], manualRoom: data[10], domesticDays: data[11], foreignDays: data[12] }
}

export function portIndex(b: Base, data: Data) {
  const p = b.plant!
  if (data[6] !== (p.consumerBase ?? 0)) return
  for (const [i] of consumerBasket) {
    const k = site + i * item
    if (p.price[i] !== data[k + 10] || (p.quality?.[i] ?? 1) !== data[k + 20]) return
  }
  return data[13]
}

// Transfers can change the final store but are not domestic production.
// Validate the gross output and intermediate use independently of orders.
export function postPortGood(
  b: Base, data: Data, i: number, chain: Chain,
) {
  const k = site + i * item, p = b.plant!
  if (data[k + 4] !== p.made[i] || data[k + 18] !== p.inputs[i] ||
      data[k + 10] !== p.price[i] || data[k + 19] !== (p.outputGrade?.[i] ?? 1) ||
      data[k + 20] !== (p.inputGrade?.[i] ?? 1) || !Number.isFinite(data[k + 26])) return
  if (!p.made[i] && !p.inputs[i]) return k
  const a = b.accounts!
  chain.volume[i] += data[k + 21]
  chain.value[i] += data[k + 23]
  chain.volume[40 + i] += data[k + 22]
  chain.value[40 + i] += data[k + 24]
  a.real += data[k + 26]
  a.gross += data[k + 27]
  a.intermediate += data[k + 28]
  return k
}
