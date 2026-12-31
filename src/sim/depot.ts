import { removeShip, setShipNumber, shipNumber } from './shipColumns'
import type { Base, TechSource, Ship, World } from './types'
import { START_DAY, record } from './core'
import type { Route } from '../orbit'
import { engines } from '../data/economy.json'
import { marketPrices } from './market'

export type FuelDepot = {
  posted?: number
  free: number
  capacity: number
  reserved: number
  intake: number
  delivered: number
  lost: number
  calls: number
  unitCost: number
}
export type Booking = {
  port: string
  gross: number
  net: number
  day: number
  price: number
  // Extra short leg from the buyer to a nearby refuelling port.
  hop?: Route
  loaded?: boolean
}
export const engineLimit = (engine: number) => engines[engine - 1]
export function onboard(f: TechSource, engine?: number) {
  return !engine || engine === f.tech.propulsion
    ? f
    : { tech: { ...f.tech, propulsion: engine } }
}

export function migrateDocks(w: World) {
  for (const b of Object.values(w.bases)) {
    const level = w.factions[b.ownerId].tech.propulsion
    for (const h of b.parked ?? []) h.engine ??= level
    for (const o of b.shipOrders ?? []) o.hull.engine ??= level
  }
  for (const s of Object.values(w.ships)) {
    const engine = shipNumber(s, 'engine') ?? setShipNumber(
      s, 'engine', s.freighter?.engine ??
        s.delivery?.hull.engine ??
        w.factions[s.ownerId].tech.propulsion,
    )
    if (s.freighter) s.freighter.engine ??= engine
    if (s.delivery) s.delivery.hull.engine ??= engine
  }
}
export function fuelPort(b: Base) {
  return (
    !b.blockade &&
    b.status !== 'abandoned' &&
    b.status !== 'evacuating' &&
    b.damage < 0.55 &&
    b.stock.energy > 0 &&
    (b.facilities[4]?.level ?? 0) > 0
  )
}
const remaining = (days: number) => 0.998 ** (Math.max(0, days) / 30)
export const retainedFuel = (x: Booking, day: number) =>
  x.gross * remaining(day - x.day)
export function fillDepot(w: World, b: Base) {
  if (
    b.depot?.posted === w.day ||
    w.day === START_DAY ||
    (w.day - START_DAY) % 30 !== 0
  )
    return
  // A segregated tank. Reserved propellant evaporates in escrow and is
  // reconciled at handover or cancellation. It never re-enters the market.
  const running = fuelPort(b)
  const level = b.facilities[4]?.level ?? 0
  if (
    !b.depot &&
    (!running ||
      b.stock.fuel <= 0.7 * b.reserves.fuel ||
      b.status === 'settling')
  )
    return
  const d = (b.depot ??= {
    free: 0,
    capacity: 0,
    reserved: 0,
    intake: 0,
    delivered: 0,
    lost: 0,
    calls: 0,
    unitCost: 0,
  })
  d.posted = w.day
  const loss = d.free * (running ? 0.002 : 0.04)
  d.lost += loss
  d.free -= loss
  if (!running) return
  d.capacity = Math.min(level * 100, b.reserves.fuel * 0.08)
  const take = Math.min(
    d.capacity - d.free - d.reserved,
    b.stock.fuel - b.reserves.fuel * 0.7,
  )
  if (!(take > 0)) return
  const price = b.plant?.unitCost?.[4] ?? marketPrices(w, b.bodyId).fuel
  d.unitCost = (d.unitCost * d.free + price * take) / (d.free + take)
  d.free += take
  d.intake += take
  b.stock.fuel -= take
  if (b.plant) b.plant.stock[4] = b.stock.fuel
}
export function quoteFuel(
  w: World,
  b: Base,
  need: number,
  arrival: number,
  hop?: Route,
): Booking | undefined {
  const d = b.depot
  const gross = need / remaining(arrival - w.day)
  if (!d || !(need > 0) || d.free < gross || !fuelPort(b)) return
  return {
    port: b.id,
    net: need,
    gross,
    day: w.day,
    price: gross * d.unitCost * 1.025,
    hop,
  }
}
export function reserveFuel(w: World, booking?: Booking) {
  if (!booking) return
  const d = w.bases[booking.port].depot!
  if (d.free < booking.gross)
    throw new Error('燃料デポの予約在庫が不足しています')
  d.free -= booking.gross
  d.reserved += booking.gross
}
export function releaseFuel(w: World, s: Ship, collect = false) {
  const h = s.freighter,
    x = h?.refuel
  if (!x || x.loaded) return
  const d = w.bases[x.port]?.depot
  if (d) {
    const after = retainedFuel(x, w.day)
    d.reserved = Math.max(0, d.reserved - x.gross)
    d.lost += x.gross - after
    if (collect) {
      d.delivered += after
      d.calls++
      x.loaded = true
      return after
    }
    if (after > 0)
      d.unitCost =
        (d.unitCost * d.free + (after * x.price) / x.gross / 1.025) /
        (d.free + after)
    d.free += after
  }
  delete h.refuel
}

export function hold(b: Base, day: number, reason: string): false {
  if (b.dispatchHold?.day !== day) b.dispatchHold = { day, reason }
  return false
}
export function rescueFailed(w: World, s: Ship) {
  releaseFuel(w, s)
  removeShip(w.ships, s.id)
  record(
    w,
    'crisis',
    s.name + 'は給油できず救援期限を超過、現地で退役',
    [s.ownerId, s.id],
    s.bodyId,
  )
}
