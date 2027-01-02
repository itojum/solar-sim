import { launch, transfer } from './logistics'
import { localFaction } from './localTech'
import { canDeploy, canBase } from './armControl'
import type { Ship } from './types'
import type { Route } from '../orbit'
import { baseIndex } from './baseIndex'
import { slipTonnes } from './industry'
import { YEAR, empty, resources } from './core'
import { forces } from './occupationCatalog'
import { commission, readyDay } from './missionYard'
import { quoteStores } from './national'
import { costForLeg, combine } from './shipCosts'
import { missionPrice } from './yardBusiness'
import { yardCapacity } from './shipyard'
import type { Base, Faction, Goods, World } from './types'

type Hull = {
  mission?: string // One reservation, also on the return leg.
  port: string
  strength: number
  crew: number
  ready: number
  next: number
  state: '建造中' | '現役' | '稼働制限' | '予備役'
  upkeep: Goods
  estimate: number
  missed: number
}

export type StandingFleet = {
  summary?: ReturnType<typeof fleetSummary> // Only in live frames.
  hulls: Hull[]
  retired: number
  bill: number // Cash already disbursed since the last budget.
}

export function fleetSummary(fleet: StandingFleet) {
  const counts = { 建造中: 0, 現役: 0, 稼働制限: 0, 予備役: 0 }
  let upkeep = 0
  for (const h of fleet.hulls) {
    counts[h.state]++
    if (h.state !== '建造中')
      upkeep += h.estimate * (h.state === '予備役' ? 0.1 : 1)
  }
  return { counts, upkeep }
}

// A capital grant is not recurring income. Test 12 consecutive closings
// separately, without spending the construction surplus on recurrent costs.
export function fleetConstraint(
  cash: number,
  price: number,
  periods: readonly number[],
  upkeep: number,
) {
  if (!(cash >= price && price >= 0)) return '建造費不足'
  if (
    periods.length < 12 ||
    !(upkeep >= 0) ||
    periods.some((n) => !(n >= upkeep))
  )
    return '維持費不足'
}

// Alongside, no orbital insertion or transfer. Charge one fabrication and
// only the time-dependent part of the warship quote for each month in port.
function requirements(f: Faction, port: Base, strength: number) {
  const route: Route = {
    from: port.bodyId,
    to: port.bodyId,
    dv: 0,
    depart: 0,
    arrive: 0,
    r1: [0, 0, 0],
    v1: [0, 0, 0],
  }
  const manifest = { strength, port, orbit: true }
  const hull = costForLeg(f, route, 'warship', manifest)
  const month = costForLeg(f, route, 'warship', { ...manifest, stayDays: 30 })
  const upkeep = empty()
  for (const r of resources) upkeep[r] = month[r] - hull[r]
  return { hull, upkeep }
}

// The defence payroll already pays the staff. Allocation here prevents
// several orders from relying on the same personnel at one port.
function availableCrew(f: Faction, port: Base) {
  let free = port.occupations?.employed[forces] ?? 0
  for (const h of f.fleet?.hulls ?? [])
    if (h.port === port.id && h.state !== '予備役') free -= h.crew
  return free
}

// Outstanding public orders still sit in reserves pending delivery.
function freeCash(w: World, f: Faction) {
  let free = f.budget!.reserves
  for (const b of baseIndex(w).byOwner.get(f.id) ?? []) {
    const warrant = b.plant?.warrant
    if (warrant?.owner === f.id) free -= warrant.arms + warrant.works
  }
  return free
}

// Fixed demand supplied by the defence planner. No target ship count.
export function orderWarship(w: World, port: Base, strength: number) {
  const f = w.factions[port.ownerId]
  const budget = f?.budget
  if (
    w.scenario !== 'countries' ||
    !budget ||
    f.mergedInto ||
    w.bases[port.id] !== port ||
    !Number.isFinite(strength) ||
    strength <= 0
  )
    return '発注不可'
  if (!canBase(w, f.id, port) || !canDeploy(w, f.id, port, strength))
    return '軍備協定の制限'
  if (
    port.blockade ||
    port.status === 'abandoned' ||
    port.status === 'evacuating' ||
    (port.shipOrders?.length ?? 0) >= yardCapacity(port, w.day)
  )
    return '船台不足'
  const ready = readyDay(w, port, f, 'warship', true)
  if (!ready || !port.plant) return '船台不足'
  const crew = Math.ceil(18 + 0.7 * strength)
  if (availableCrew(f, port) < crew) return '人員不足'
  const { hull, upkeep } = requirements(f, port, strength)
  if (hull.metal > slipTonnes(port)) return '船台不足'
  const monthly = quoteStores(w, f.id, upkeep, 0, 0, [], port, true)
  const quote = quoteStores(
    w,
    f.id,
    combine(hull, upkeep),
    hull.metal,
    missionPrice(port, hull.metal),
    [],
    port,
    true,
  )
  if (!monthly || !quote) return '物資不足'

  // Use last net receipts after ordinary spending and interest. Remove
  // last period's actual fleet payments before reserving them prospectively.
  const net = ((budget.balance + (budget.fleetSpending ?? 0)) * 30) / YEAR
  const periods = Array<number>(12).fill(net)
  for (const h of f.fleet?.hulls ?? []) {
    if (h.state === '稼働制限') return '維持費不足'
    for (let i = 0; i < periods.length; i++)
      if (ready + 30 * (i + 1) >= h.next)
        periods[i] -= h.estimate * (h.state === '予備役' ? 0.1 : 1)
  }
  const reason = fleetConstraint(
    freeCash(w, f),
    quote.bill,
    periods,
    monthly.bill,
  )
  if (reason) return reason
  if (
    !commission(port, hull.metal, ready, () => {
      quote.take()
      budget.reserves -= quote.bill
      return true
    })
  )
    return '物資不足'
  const fleet = (f.fleet ??= { hulls: [], retired: 0, bill: 0 })
  fleet.bill += quote.bill
  fleet.hulls.push({
    port: port.id,
    strength,
    crew,
    ready,
    next: ready + 30,
    state: '建造中',
    upkeep,
    estimate: monthly.bill,
    missed: 0,
  })
  return '発注済み'
}

export function maintainFleet(w: World, f: Faction) {
  const fleet = f.fleet
  if (w.scenario !== 'countries' || !fleet || !f.budget) return
  if (!fleet.hulls.length) return
  let cash = freeCash(w, f)
  let retained = 0
  const seats = new Map<string, number>()
  for (const h of fleet.hulls) {
    if (h.mission && !w.ships[h.mission]) {
      fleet.retired++
      continue
    }
    const port = w.bases[h.port]
    if (!port || port.ownerId !== f.id || port.status === 'abandoned') {
      if (h.mission) fleet.hulls[retained++] = h
      else fleet.retired++
      continue
    }
    if (w.day >= h.ready && h.state === '建造中') h.state = '現役'
    const reserve = h.state === '予備役'
    const crew = reserve ? 0 : h.crew
    const free = seats.get(port.id) ?? port.occupations?.employed[forces] ?? 0
    if (w.day >= h.next) {
      h.next += 30
      const goods = empty()
      for (const r of resources)
        goods[r] = reserve
          ? r === 'energy' || r === 'metal'
            ? h.upkeep[r] * 0.1
            : 0
          : h.upkeep[r]
      const quote =
        free >= crew && port.status !== 'evacuating'
          ? quoteStores(w, f.id, goods, 0, 0, [], port, true)
          : undefined
      if (quote && quote.bill <= cash) {
        quote.take()
        cash -= quote.bill
        f.budget.reserves -= quote.bill
        fleet.bill += quote.bill
        if (!reserve) {
          h.state = '現役'
          h.estimate = quote.bill
        }
        h.missed = 0
      } else if (reserve && ++h.missed >= 3) {
        fleet.retired++
        continue
      } else if (!reserve) {
        h.state = !h.mission && h.state === '稼働制限' ? '予備役' : '稼働制限'
      }
    }
    if (h.state !== '予備役') seats.set(port.id, Math.max(0, free - crew))
    fleet.hulls[retained++] = h
  }
  fleet.hulls.length = retained
}

// A deployed hull remains on the books, but cannot be dispatched again.
// Paid-through day h.next covers the overlap with stores already on board.
export function dispatchStanding(
  w: World,
  f: Faction,
  target: Base,
  cause: string,
): Ship | undefined {
  const fleet = f.fleet
  if (!fleet || !f.budget || !canDeploy(w, f.id, target, 0)) return
  for (const h of fleet.hulls) {
    if (h.mission || h.state !== '現役' || h.ready > w.day) continue
    const port = w.bases[h.port]
    if (
      !port ||
      port.ownerId !== f.id ||
      port.blockade ||
      port.status === 'abandoned' ||
      port.status === 'evacuating'
    )
      continue
    const route = transfer(w, port.bodyId, target.bodyId, localFaction(port, f))
    if (!route) continue
    const cover = route.arrive + 360
    const goods = costForLeg(f, route, 'warship', {
      strength: h.strength,
      reused: true,
      port,
      orbit: true,
      stayDays: Math.max(0, cover - Math.max(route.arrive, h.next)),
    })
    const wait = Math.max(0, route.depart - h.next)
    const overlap = Math.min(
      route.arrive - route.depart,
      Math.max(0, h.next - route.depart),
    )
    for (const r of resources)
      goods[r] = Math.max(0, goods[r] + (h.upkeep[r] * (wait - overlap)) / 30)
    const quote = quoteStores(w, f.id, goods, 0, 0, [], port, true)
    if (!quote || quote.bill > freeCash(w, f)) continue
    quote.take()
    f.budget.reserves -= quote.bill
    fleet.bill += quote.bill
    const ship = launch(w, 'warship', f, port, route, target.id, goods)
    ship.strength = h.strength
    ship.purpose = cause
    h.mission = ship.id
    // Waiting in port and up to 360 days on station are now prepaid.
    h.next = Math.max(h.next, cover)
    return ship
  }
}

export function recoverStanding(w: World, s: Ship) {
  const hull = w.factions[s.ownerId]?.fleet?.hulls.find(
    (h) => h.mission === s.id,
  )
  if (!hull) return
  delete hull.mission
  hull.strength = Math.min(hull.strength, s.strength)
  const port = s.targetId && w.bases[s.targetId]
  if (port && port.ownerId === s.ownerId) hull.port = port.id
}
