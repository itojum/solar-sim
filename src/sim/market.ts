import { fundAcademies } from './labs'
import { planOffice } from './merchantOffice'
import { settleSlot, type Ticket } from './freightSlots'
import { exportLimit } from './exportFunds'
import { release } from './importFunds'
import { departureMix, type Mix } from './origins'
import { baseIndex } from './baseIndex'
import { efficiencyGrade } from '../data/efficiency'
import { localTech } from './localTech'
import { localQuote } from './planning'
import { acceptOrder } from './agreements'
import { bookSale } from './accounts'
import { tariff } from './tariff'
import type { Route } from '../orbit'
import { cruiseLimit } from '../orbit/drive'
import { bodies, clamp, dvLimit, empty, resources, YEAR } from './core'
import { surplusRate } from './strategy'
import type { Base, Goods, Resource, Ship, World } from './types'

export interface Market {
  // Fixed reference for same-day recalculation (save reloads, manual refresh).
  previousLocal?: Goods
  referenceValue?: Goods
  demandValue?: Goods
  unitCost?: Goods
  sellers?: Goods
  freight?: Goods
  day: number
  prices: Goods
  supply: Goods
  demand: Goods
}
export interface TradeQuote {
  ticket?: Ticket
  escrow?: number
  buyer?: string
  origins?: Mix
  upstreamFreightCr?: number
  resource: Resource
  quantity: number
  buyPrice: number
  // Posted price at the port on departure. Absent in old saves.
  localPrice?: number
  sellPrice: number
  procurement: number
  revenue: number
  fuel: number
  depreciation: number
  wages: number
  insurance: number
  operations: number
  cost: number
  net: number
}

// All quotes are credits per game unit. Thin markets retain a finite price
// even when a station exhausts its last unit. No cash is created by quoting.
const reference: Goods = {
  water: 1,
  metal: 2.1,
  energy: 0.55,
  food: 1.6,
  fuel: 2.2,
}
function blank(day: number): Market {
  return {
    day,
    prices: { ...reference },
    supply: empty(),
    demand: empty(),
    freight: empty(),
    unitCost: empty(),
    sellers: empty(),
  }
}

function aggregate(m: Market, b: Base, index: number) {
  const plant = b.plant
  const references = b.blockade ? undefined : (m.referenceValue ??= empty())
  const demandValue = (m.demandValue ??= empty())
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    if (b.unmanned && r === 'food') continue
    const rate = surplusRate(b, r)
    if (references) {
      const planned = 90 * Math.max(0, rate)
      const supply = b.stock[r] + planned
      m.supply[r] += supply
      references[r] += supply * index
      const unit = plant?.stockFreight?.[i] ?? 0
      if (unit) (m.freight ??= empty())[r] += unit * b.stock[r]
      // Accumulate net of freight already scheduled for a separate posting.
      const included = Math.min(unit, plant?.embeddedFreight?.[i] ?? 0)
      m.unitCost![r] +=
        b.stock[r] *
          Math.max(0, (plant?.unitCost?.[i] ?? reference[r]) - included) +
        planned * (plant?.productionCost?.[i] ?? reference[r])
      if (b.stock[r] > 0 || planned > 0) m.sellers![r]++
    }
    const orders = b.supplyOrders?.[i] ?? 0
    const demand = 0.75 * b.reserves[r] + 90 * Math.max(0, -rate) + orders
    m.demand[r] += demand
    demandValue[r] += demand * index
  }
}

function price(m: Market, id: string, previous?: Market) {
  if (previous && previous.day < m.day) {
    const local = (m.previousLocal = empty())
    for (const r of resources)
      local[r] = previous.prices[r] - (previous.freight?.[r] ?? 0)
  } else if (previous?.previousLocal) m.previousLocal = previous.previousLocal
  const yields = bodies[id]?.yield
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i]
    if (!m.demand[r]) {
      if (m.freight) m.freight[r] = 0
      continue
    }
    const availability = clamp(yields?.[i] ?? 1, 2, 0.25)
    const ratio = (m.demand[r] + 1) / (m.supply[r] + 1)
    if (m.freight)
      m.freight[r] = m.supply[r] > 0 ? m.freight[r] / m.supply[r] : 0
    // With no stock or planned surplus, value replacement at buyers' local
    // terms. Falling back to opening-year costs would reward stockouts.
    const index =
      m.supply[r] > 0
        ? m.referenceValue![r] / m.supply[r]
        : m.demandValue![r] / m.demand[r]
    const base = reference[r] * index
    const clean = m.supply[r] > 0 ? m.unitCost![r] / m.supply[r] : base
    const leg = m.freight?.[r] ?? 0
    m.unitCost![r] = clean + leg
    const competition = 1 + 0.015 * clamp(m.sellers![r] - 1, 10)
    const anchor = base * 0.65 + clean * 0.35
    const scarcity = clamp(
      0.55 + (0.75 * ratio) / Math.sqrt(availability),
      8,
      0.28,
    )
    const quote = clamp(
      (anchor * scarcity) / competition,
      base * 16,
      base * 0.1,
    )
    m.prices[r] = localQuote(m.previousLocal?.[r], quote, ratio > 2.5) + leg
  }
  return m.prices
}

// Post a single clearing price per body every 30 days. Each base contributes
// its reserve target and its projected operating shortfall or surplus.
export function updateMarkets(w: World, offices = false): void {
  const markets: Record<string, Market> = {}
  for (const b of baseIndex(w).all) {
    if (b.status === 'abandoned') continue
    aggregate(
      (markets[b.bodyId] ??= blank(w.day)),
      b,
      w.factions[b.ownerId].priceTerms?.index ?? 1,
    )
  }
  for (const id in markets) price(markets[id], id, w.markets?.[id])
  w.markets = markets
  if (offices) for (const b of baseIndex(w).all) planOffice(b, w.day)
}
export function marketPrices(w: World, bodyId: string): Goods {
  const current = w.markets?.[bodyId]
  if (current) return current.prices
  // A new settlement may open between two postings. Querying it from the UI
  // must never mutate the simulation or change the clearing date.
  const m = blank(w.day)
  for (const b of baseIndex(w).byBody.get(bodyId) ?? [])
    if (b.status !== 'abandoned')
      aggregate(m, b, w.factions[b.ownerId].priceTerms?.index ?? 1)
  return price(m, bodyId)
}

export function tradeQuote(
  w: World,
  origin: Base,
  route: Route,
  resource: Resource,
  quantity: number,
  consumed: Goods,
  includeOrigins = true,
): TradeQuote {
  const local = marketPrices(w, origin.bodyId)
  const item = resources.indexOf(resource)
  const buyPrice = origin.plant?.unitCost?.[item] ?? local[resource]
  const sellPrice = marketPrices(w, route.to)[resource]
  const procurement = quantity * buyPrice
  const revenue = quantity * sellPrice
  const { fuel, depreciation, operations, wages, insurance } = freightExpenses(
    w,
    origin,
    route,
    quantity,
    quantity * local[resource],
    local,
    consumed,
  )
  const cost =
    procurement + fuel + depreciation + operations + wages + insurance
  return {
    upstreamFreightCr: (origin.plant?.embeddedFreight?.[item] ?? 0) * quantity,
    resource,
    origins: includeOrigins ? departureMix(origin, item) : undefined,
    quantity,
    buyPrice,
    localPrice: local[resource],
    sellPrice,
    procurement,
    revenue,
    fuel,
    depreciation,
    wages,
    insurance,
    operations,
    cost,
    net: revenue - cost,
  }
}

// Fix the arrival price before moving stock. Inventory costing and cash
// settlement must use exactly the same accepted quantity.
export function inspectTrade(w: World, ship: Ship, received: number) {
  const q = ship.quote!
  const from = w.bases[ship.originId!],
    to = w.bases[ship.targetId!]
  const item = resources.indexOf(q.resource)
  const rate = to ? tariff(w, ship.ownerId, to.ownerId, item) : 0
  const price =
    ship.agreement && Number.isFinite(rate)
      ? q.sellPrice
      : Math.min(
          q.sellPrice,
          marketPrices(w, ship.route!.to)[q.resource] / (1 + rate),
        )
  const sold = Math.min(
    from ? exportLimit(from, item, price) : Infinity,
    Number.isFinite(rate) ? q.quantity : 0,
    ship.cargo[q.resource],
    Math.max(0, received),
  )
  return { sold, price }
}

// Settlement happens once, just before removing the ship. Only received
// quantities sell, at the arrival market. A lost order incurs all its costs.
export function settleTrade(
  w: World,
  ship: Ship,
  received: number | ReturnType<typeof inspectTrade> = 0,
) {
  const q = ship.quote
  if (!q || !ship.route) return
  const f = w.factions[ship.ownerId]
  const from = w.bases[ship.originId!],
    to = w.bases[ship.targetId!]
  if (to) release(to, q)
  const item = resources.indexOf(q.resource)
  const { sold, price } =
    typeof received === 'number' ? inspectTrade(w, ship, received) : received
  if (q.ticket) settleSlot(w, q, to?.id === q.ticket.to ? sold : 0)
  acceptOrder(w, ship, sold)
  const revenue = sold * price
  const net = revenue - q.cost
  if (from && to)
    bookSale(
      w,
      from,
      to,
      item,
      sold,
      price,
      q.cost,
      f.id,
      q.cost - q.procurement,
      q.upstreamFreightCr,
      undefined,
      undefined,
      q.quantity * (q.localPrice ?? q.buyPrice),
      q.fuel + q.depreciation + q.operations,
      q.quantity,
      q.origins,
    )
  else f.tradeProfit = (f.tradeProfit ?? 0) + net
  const transactions = (w.transactions ??= [])
  transactions.push({
    day: w.day,
    owner: f.id,
    from: ship.route.from,
    to: ship.route.to,
    resource: q.resource,
    quantity: sold,
    net,
    forecast: q.net,
  })
  if (transactions.length > 40) transactions.splice(0, transactions.length - 40)
  delete ship.quote
}

export function freightExpenses(
  w: World,
  origin: Base,
  route: Route,
  quantity: number,
  procurement: number,
  local: Goods,
  consumed: Goods,
) {
  const f = w.factions[origin.ownerId]
  const days = route.arrive - route.depart
  const wait = Math.max(0, route.depart - w.day)
  const exposure = days / YEAR
  const fuel = local.fuel * consumed.fuel
  // An expendable hull is fully written down; launch inventory was already
  // removed by load(). Wages and premiums are operating expenses in credits.
  const depreciation = local.metal * consumed.metal
  const operations =
    local.energy * consumed.energy +
    local.water * consumed.water +
    local.food * consumed.food
  const wages =
    ((days + wait * 0.15) * (0.03 + 0.0002 * quantity)) /
    efficiencyGrade(localTech(origin, f).automation ?? 1)
  const premium =
    0.006 +
    0.012 *
      (route.dv /
        (route.cruise ? cruiseLimit(route.cruise.level) : dvLimit(f))) **
        2 +
    0.024 * Math.log1p(exposure) +
    0.04 * origin.damage
  const insurance = (procurement + depreciation) * premium
  return { fuel, depreciation, operations, wages, insurance }
}

export function openProductionMonth(w: World, offices = true) {
  updateMarkets(w, offices)
  fundAcademies(w)
  return true
}
