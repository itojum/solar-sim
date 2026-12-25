import { shipReserve } from './allocation'
import { basicName } from './basicCatalog'
import { resources } from './core'
import { factoryFor } from './factories'
import { products, processRecipe, siteRestriction } from './products'
import { canExport } from './stability'
import type { Base, Business, Faction, World } from './types'

export type TradeProfile = {
  unemployment: number
  competitive: number[]
  protect: boolean[]
  need: number[]
  /** Exposure to job cuts at the facilities producing each good. */
  pressure: number[]
  /** Fraction of feasible monthly output available after local requirements. */
  spare: number[]
  /** Domestic quotes and costs, in internal units per good. */
  price: number[]
  cost: number[]
}

const unit = (x: number) => Math.max(0, Math.min(1, x))
const vector = (): number[] => Array(products.length).fill(0)
function ledger() {
  return {
    force: 0,
    unemployed: 0,
    jobs: vector(),
    cuts: vector(),
    demand: vector(),
    stock: vector(),
    target: vector(),
    capacity: vector(),
    tradable: vector(),
    weight: vector(),
    quotes: vector(),
    costs: vector(),
    exportWeight: vector(),
    exportCost: vector(),
    exportPrice: vector(),
    bids: vector(),
  }
}
type Ledger = ReturnType<typeof ledger>

// Open but unfilled jobs are a shortage of workers. A reduction in the
// number of positions offered, losses and unpaid wages instead signal
// jobs at risk. Several products can depend on the same facility.
function pressure(x: Business) {
  const jobs = x.jobs ?? 0
  if (!jobs) return 0
  const withdrawn =
    x.state === '休止'
      ? 1
      : unit(1 - Math.min(x.rate, (x.openings ?? jobs) / jobs))
  const unpaid = x.payroll ? unit((x.arrears ?? 0) / x.payroll) : 0
  return unit(0.65 * withdrawn + 0.2 * unit(x.losses / 6) + 0.15 * unpaid)
}

// The plant quote includes landed materials, labor and overhead. Check
// current material costs as a floor when the quote predates a delivery.
// Never add the same materials to the quoted production cost twice.
function cost(b: Base, i: number) {
  const p = b.plant!
  let raw = 0
  for (const [r, n] of processRecipe(b, i))
    raw += n * (p.unitCost?.[r] ?? p.price[r])
  return Math.max(raw, p.productionCost?.[i] ?? p.unitCost?.[i] ?? p.price[i])
}

function accumulate(
  w: World,
  b: Base,
  f: Faction,
  local: Ledger,
  world: Ledger,
) {
  if (!b.unmanned && b.labor) {
    local.force += b.labor.force
    local.unemployed += b.labor.unemployed
  }
  const p = b.plant
  if (!p || b.status === 'evacuating') return
  const exporting = canExport(w, b)
  for (let i = 0; i < products.length; i++) {
    const name = i < 15 ? basicName(b, i) : factoryFor(i)
    const shop = name ? b.businesses?.[name] : undefined
    const room = p.available?.[i] ?? p.made[i]
    const current = i < 5 ? b.stock[resources[i]] : p.stock[i]
    // Forecast already includes contracted deliveries and their ingredients.
    const demand = Math.max(
      p.used[i],
      p.forecast?.[i] ?? 0,
      b.supplyOrders?.[i] ?? 0,
    )
    const target = Math.max(p.target[i], shipReserve(b, i))
    local.demand[i] += demand
    local.stock[i] += current
    local.target[i] += target
    local.bids[i] += demand * p.price[i]
    if (b.blockade || shop?.state === '閉鎖' || siteRestriction(b, f, i))
      continue
    if (shop?.jobs && !b.unmanned) {
      local.jobs[i] += shop.jobs
      local.cuts[i] += shop.jobs * pressure(shop)
    }
    if (!(room > 0) || shop?.state === '休止') continue
    local.capacity[i] += room
    if (exporting) local.tradable[i] += room
    // Do not let an importer with no domestic line establish an artificial
    // international benchmark. Give recent output more weight than idle plant.
    const weight = 0.75 * p.made[i] + 0.25 * room
    const value = cost(b, i) * weight
    const quote = p.price[i] * weight
    local.weight[i] += weight
    local.costs[i] += value
    local.quotes[i] += quote
    if (exporting) {
      local.exportWeight[i] += weight
      local.exportCost[i] += value
      local.exportPrice[i] += quote
      world.weight[i] += weight
      world.costs[i] += value
      world.quotes[i] += quote
    }
  }
}

function profile(f: Faction, a: Ledger, world: Ledger): TradeProfile {
  const unemployment = a.force ? unit(a.unemployed / a.force) : 0
  const competitive = vector(),
    need = vector(),
    spare = vector(),
    price = vector(),
    cost = vector(),
    pressure = vector()
  const protect = products.map(() => false)
  for (let i = 0; i < products.length; i++) {
    const item = products[i]
    const demand = a.demand[i]
    const room = a.capacity[i]
    const stockGap = a.target[i] ? unit(1 - a.stock[i] / a.target[i]) : 0
    const gap = demand > 0 ? unit(1 - room / demand) : 0
    const imports = f.duties?.dependency[i] ?? 0
    pressure[i] = a.jobs[i] ? unit(a.cuts[i] / a.jobs[i]) : 0
    spare[i] = room > 0 ? unit(1 - demand / room) : 0
    need[i] = unit(0.65 * gap + 0.2 * stockGap + 0.15 * imports)
    price[i] = a.weight[i]
      ? a.quotes[i] / a.weight[i]
      : demand
        ? a.bids[i] / demand
        : item.price
    cost[i] = a.weight[i] ? a.costs[i] / a.weight[i] : price[i]
    if (!room) continue
    // Compare one nation against the other producing nations in one pass,
    // including raw commodities. The catalogue anchors monopoly markets.
    const foreign = world.weight[i] - a.exportWeight[i]
    const priceRef =
      foreign > 0 ? (world.quotes[i] - a.exportPrice[i]) / foreign : item.price
    const costRef =
      foreign > 0 ? (world.costs[i] - a.exportCost[i]) / foreign : item.price
    const advantage =
      0.45 * relative(price[i], priceRef) + 0.55 * relative(cost[i], costRef)
    competitive[i] = unit(
      (advantage * (0.45 + 0.55 * spare[i]) * (1 - stockGap) * a.tradable[i]) /
        room,
    )
    // Avoid restricting essential imports in a shortage, or protecting
    // a non-existent line. An unfilled vacancy alone never triggers a duty.
    const atRisk = pressure[i] >= 0.15 || unemployment >= 0.08
    const exposed = advantage < 0.47 || imports > 0.15
    const essential = i === 0 || i === 3 || i === 5 || i === 28
    protect[i] =
      !!a.jobs[i] &&
      atRisk &&
      exposed &&
      gap < 0.35 &&
      stockGap < 0.65 &&
      (!essential || (!gap && stockGap < 0.2))
  }
  return {
    unemployment,
    competitive,
    protect,
    need,
    pressure,
    spare,
    price,
    cost,
  }
}

function relative(home: number, foreign: number) {
  if (!(foreign > 0)) return 0.5
  const ratio = home / foreign
  return 1 / (1 + ratio * ratio)
}

/** Pure quarterly snapshot. No quotes, hiring decisions or RNG are advanced. */
export function tradeProfiles(w: World): Record<string, TradeProfile> {
  const ledgers: Record<string, Ledger> = {},
    global = ledger()
  for (const id in w.factions)
    if (!w.factions[id].mergedInto) ledgers[id] = ledger()
  for (const id in w.bases) {
    const b = w.bases[id],
      a = ledgers[b.ownerId]
    if (!a || b.status === 'abandoned') continue
    accumulate(w, b, w.factions[b.ownerId], a, global)
  }
  const profiles: Record<string, TradeProfile> = {}
  for (const id in ledgers)
    profiles[id] = profile(w.factions[id], ledgers[id], global)
  return profiles
}
