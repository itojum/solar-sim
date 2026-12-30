import { raw } from './ore'
import { exportStore } from './exports'
import { resources } from './core'
import { products } from './products'
import type { Base } from './types'
export type Port = Base & { plant: NonNullable<Base['plant']> }

// An order aggregated over several cities only needs these balances.
type Store = Pick<Port, 'stock' | 'reserves' | 'plant'>

// Shared by monthly matching and read-only, current-market diagnostics.
export function open(b: Base): b is Port {
  return (
    !!b.plant &&
    b.kind !== 'station' &&
    !b.blockade &&
    b.status !== 'abandoned' &&
    b.status !== 'evacuating'
  )
}

export function stock(b: Store, i: number) {
  if (i >= 5) return b.plant.stock[i]
  // Utility meters are live between closings, unlike the plant's copy.
  const live = b.stock
  switch (i) {
    case 0: return live.water
    case 1: return live.metal
    case 2: return live.energy
    case 3: return live.food
    case 4: return live.fuel
    default: return live[resources[i]]
  }
}
const machinery = (i: number) => i === 25 || i === 26

// Keep enough stock for security needs and the next production cycle.
export function surplus(b: Port, i: number, held?: number, cargo = exportStore(b, i)) {
  // What merchants asked for is theirs to take.
  // The five basic stores are not enlarged for them.
  const goal = b.plant.target[i] - (i < 5 ? 0 : cargo)
  if (!(goal + cargo > 0)) return 0
  const strategic = i === 13 || i >= 37
  // Precision machinery and robots have a four-period local target.
  // Keep one period at home and offer up to one per clearing.
  const parts = i >= 34 && i <= 36
  const floor = goal * (machinery(i) ? 0.25 : strategic ? 0.95 : parts ? 0.4 : 0.7)
  const planned = Math.max(0, b.plant.used[i] - b.plant.made[i])
  const lot = (machinery(i) ? 0.25 : 0.18) * goal + cargo
  return Math.min((held ?? stock(b, i)) - Math.max(floor, planned), lot)
}
// An interplanetary inquiry can justify releasing industrial reserves.
// Retain a full period of local use and contracted deliveries even if
// production stops. Recompute from physical stock before each loading.
export function shippingSurplus(b: Port, i: number, regular: number) {
  if (i < 7 || i > 19 || i === 13) return regular
  const p = b.plant
  const orders = p.inquiries?.[i] ?? 0
  if (!(orders > 0 && orders > regular && p.made[i] > 0)) return regular
  const net = p.netback?.[i] ?? 0
  const ask = askPrice(b, i)
  if (!(net > ask && ask > 0)) return regular
  const premium = Math.min(1, (net - ask) / ask)
  const floor = 0.7 * storeGoal(b, i)
  const reserve = Math.max(0, p.used[i]) + Math.max(0, b.supplyOrders?.[i] ?? 0)
  if (reserve >= floor) return regular
  const free = p.stock[i] - (floor - premium * (floor - reserve))
  return Math.max(regular, Math.min(free, orders, p.made[i]))
}

// Replace consumption before a warehouse is depleted, but never speculate
// on idle stock. An expected incoming shipment covers the same order.
export function shortage(
  b: Store, i: number, pending = 0, held = stock(b, i), cargo?: number,
) {
  const goal = storeGoal(b, i, cargo)
  return shortageAt(b, i, pending, goal, held, displaced(b, i, held))
}

// Voyage sizing already has these three balances for its capacity check.
export function shortageAt(
  b: Store, i: number, pending: number, goal: number, held: number, own: number,
) {
  const replenish = Math.min(goal + own - held, b.plant.used[i])
  const limit = (machinery(i) ? 0.25 : 0.22) * goal
  return Math.min(limit, Math.max(safe * goal - held, replenish)) - pending
}
// Industrial supplies including robots, consumer staples and ship parts.
// Life support, weapons and reactor fuel use ordinary shortage orders.
export function processedInput(i: number) {
  return (i >= 15 && i <= 26) || (i >= 28 && i <= 36)
}

// Optional imports only displace production used at home. Scrapped goods,
// unpaid withdrawals and production for other ports do not warrant a bid.
// Basic stores are normally full, above their target. They take a month more.
export function displaced(b: Store, i: number, held = stock(b, i)) {
  const { made, target } = b.plant
  if (!(made[i] > 0) || held < safe * target[i]) return 0
  if (processedInput(i)) {
    const p = b.plant
    if (!((p.productionCost?.[i] ?? 0) > 0)) return 0
    const used = p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0)
    return Math.max(0, Math.min(made[i], used))
  }
  if (i >= 5 && !raw.includes(i)) return 0
  return (
    made[i] + (i < 5 ? Math.max(0, b.reserves[resources[i]] - target[i]) : 0)
  )
}
// Share of the wanted store below which a port pays the market price.
const safe = 0.68
export function storeGoal(b: Store, i: number, cargo?: number) {
  return i < 5
    ? Math.min(b.reserves[resources[i]], b.plant.target[i])
    : b.plant.target[i] - (cargo ?? exportStore(b, i))
}
// What a store lacks to be safe. Unlike the replenishment of current use,
// this shrinks with every delivery, so it cannot be ordered twice.
export function depletion(b: Store, i: number, goal = storeGoal(b, i)) {
  return safe * goal - stock(b, i)
}

// Set the invoice between delivered cost and the buyer's local replacement
// price. Procurement reflects the opportunity cost of drawing down inventory.
// City quotes already reflect reserve pressure.
// Draw the local bid from available inventory to expose intra-body deficits.
export function price(b: Store, i: number, held?: number) {
  const price = b.plant.price[i]
  if (i >= 5 || b.plant.lastBasicCost?.[i]) return price
  const quantity = held ?? stock(b, i)
  if (b.plant.deliveries?.[i]?.share && quantity > 0) return price
  const fill = quantity / Math.max(1, b.plant.target[i])
  return price * (1 + Math.max(-0.25, Math.min(0.4, 0.8 - fill)))
}
export function askPrice(b: Port, i: number, held?: number) {
  // Do not plan a loss even when production costs exceed the local auction price.
  return Math.max(price(b, i, held), b.plant.unitCost?.[i] ?? b.plant.price[i])
}
// Industrial replacement bids change with stock only when a working
// production line crosses the safety target. Utility prices also track fill.
export function sameBid(b: Port, i: number, previous: number, held: number) {
  if (i < 5) return false
  if (!(b.plant.made[i] > 0)) return true
  const threshold = safe * b.plant.target[i]
  return (previous >= threshold) === (held >= threshold)
}

export function bidPrice(b: Store, i: number, held = stock(b, i)) {
  const bid = Math.min(
    price(b, i, held),
    i === 26 ? (b.plant.robotBid ?? Infinity) : Infinity,
  )
  // A replenishment order is optional. Prefer a working local line when
  // delivered imports would cost more than replacing consumption ourselves.
  if (held >= safe * b.plant.target[i] && b.plant.made[i] > 0) {
    const cost = b.plant.productionCost?.[i]
    // Switching suppliers of everyday goods needs a delivered cost
    // advantage. Emergency orders still pay the market bid.
    if (cost && i >= 28 && i <= 32) return Math.min(bid, cost * 0.9)
    return Math.min(bid, cost ?? bid)
  }
  return bid
}
// Keep only the spherical distance between this pair of weather records.
// Coordinates can change in place, and restored worlds have new objects.
// Access, ownership, prices and cargo mass are live for every quote.
type Point = Base['weather']
type Route = { lat: number; lon: number; distance: number }
type Origin = { lat: number; lon: number; routes: WeakMap<Point, Route> }
const surface = new WeakMap<Point, Origin>()
function surfaceDistance(a: Point, b: Point) {
  let origin = surface.get(a)
  if (!origin || origin.lat !== a.lat || origin.lon !== a.lon) {
    origin = { lat: a.lat, lon: a.lon, routes: new WeakMap() }
    surface.set(a, origin)
  }
  const known = origin.routes.get(b)
  if (known && known.lat === b.lat && known.lon === b.lon) return known.distance
  const rad = Math.PI / 180
  const chord =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((a.lon - b.lon) * rad) / 2) ** 2
  const distance =
    (2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, chord))))) / Math.PI
  origin.routes.set(b, { lat: b.lat, lon: b.lon, distance })
  return distance
}

export function localFreight(from: Base, to: Base, i: number, ask: number) {
  let haul = 1
  if (i < 5) {
    const distance = surfaceDistance(from.weather, to.weather)
    const access =
      i === 2
        ? 1
        : Math.min(
            from.infrastructure?.coverage ?? 1,
            to.infrastructure?.coverage ?? 1,
          )
    haul += (4 * distance) / (0.5 + 0.5 * access)
  }
  return (
    0.008 * products[i].mass * haul +
    ask * (from.ownerId === to.ownerId ? 0.008 : 0.025)
  )
}

// Rank comparable lots by usable quality. The invoice must still fit the
// unadjusted cash bid. Extra performance has diminishing value for users.
export function relativeGrade(from: Port, to: Port, i: number) {
  const ratio =
    (from.plant.quality?.[i] ?? 1) / Math.max(1, to.plant.quality?.[i] ?? 1)
  if (ratio <= 1 || i < 15 || i === 33 || i === 39) return Math.min(1, ratio)
  return Math.min(1.5, Math.sqrt(ratio))
}
