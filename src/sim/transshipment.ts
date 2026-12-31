import { removeShip } from './shipColumns'
import { isLocal, type Route } from '../orbit'
import { baseIndex, onSurface } from './baseIndex'
import { empty, resources, YEAR } from './core'
import { productSize } from './freighter'
import {
  roundTrip,
  outboundLabor,
  type FreightPlan,
  berth,
  hullAtRest,
  assignFreighter,
} from './haul'
import { handlingRoom, reserveHandling } from './lines'
import { localFaction } from './localTech'
import { launch, transfer } from './logistics'
import { canTrade } from './national'
import { localFreight, open, type Port } from './portQuotes'
import { retention } from './products'
import { canLoad, load } from './shipCosts'
import { trackHull, type IncomingHulls } from './shipyard'
import { releaseFuel } from './depot'
import { voyageRisk } from './voyage'
import { settleContract, type Contract } from './commerce'
import type { World, Ship, Base } from './types'

type Leg = {
  arrival: number
  departure: number
  cost: number
  materials: number
  risk: number
  flight?: { route: Route; plan: FreightPlan }
}
export type Connection = {
  hub: string
  owner: string
  ready: number
  confirmed: boolean
  cost: number
  materials: number
}
export type Relay = {
  hub: string
  owner: string
  arrival: number
  kind: '地上→船' | '船→地上' | '船→船'
}
export type RoadDelivery = Pick<
  Ship,
  'ownerId' | 'originId' | 'targetId' | 'agreement' | 'contract' | 'route'
>
export function relayTotals(w: World) {
  return (w.transshipments ??= {
    started: 0,
    ships: 0,
    roadFirst: 0,
    delivered: 0,
    lost: 0,
    profit: 0,
    days: 0,
  })
}
const road = (a: Base, b: Base) =>
  a.bodyId === b.bodyId && onSurface(a) && onSurface(b)

function quote(
  w: World,
  a: Port,
  b: Port,
  c: Contract,
  start: number,
  latest: number,
  route?: Route,
): Leg | undefined {
  const q = c.quantity,
    i = c.item
  if (road(a, b)) {
    const service = Math.min(
      1,
      ...[a, b].map((p) => (1 - p.damage) * (p.maintenancePaid ?? 1)),
    )
    if (!(service > 0)) return
    const days = Math.ceil((a.ownerId === b.ownerId ? 3 : 8) / service)
    return {
      departure: start,
      arrival: start + days,
      materials: 0,
      risk: 0,
      cost: q * localFreight(a, b, i, c.procurement! / q),
    }
  }
  if (!a.parked?.length) return
  const f = w.factions[a.ownerId]
  const r =
    route ?? transfer({ day: start }, a.bodyId, b.bodyId, localFaction(a, f))
  if (!r || r.arrive > latest) return
  const p = roundTrip(w, a, b, r, productSize(i, q))
  if (!p || !canLoad(a, empty(), p.cost, 0.22)) return
  let expenses = p.crewCr + p.depotCr,
    materials = p.depotCr
  for (const [j, key] of resources.entries()) {
    if (p.cost[key] > 0 && a.stock[key] - p.cost[key] < 0.22 * a.reserves[key])
      return
    expenses += p.cost[key] * (a.plant.unitCost?.[j] ?? a.plant.price[j])
    materials += p.cost[key] * a.plant.price[j]
  }
  const risk = voyageRisk(w, {
    kind: 'cargo',
    ownerId: a.ownerId,
    originId: a.id,
    route: r,
    engine: p.freighter.engine,
    freighter: p.freighter,
    id: '',
    name: '',
    bodyId: a.bodyId,
    cargo: empty(),
    passengers: 0,
    strength: 0,
    dvLeft: 0,
  })
  return {
    departure: r.depart,
    arrival: r.arrive,
    materials,
    risk,
    cost: expenses + outboundLabor(a, f, r, q),
    flight: { route: r, plan: p },
  }
}

type Alternative = {
  hub: Port
  first: Leg
  second: Leg
  cost: number
  gain: number
  fee: number
}
function competing(w: World, port: string, until: number, dest?: string) {
  let best = 0
  for (const key in w.lines) {
    const l = w.lines[key]
    if (
      l.from === port &&
      l.cycle &&
      l.next <= until &&
      (!dest || l.to === dest)
    )
      best = Math.max(best, l.profit / (1 + l.misses))
  }
  return best
}

// Only compare a firm, independently viable direct booking. No change
// to the agreed unit price, order volume or buyer's collateral.
export function connection(
  w: World,
  a: Port,
  b: Port,
  c: Contract,
  direct: Route,
  plan: FreightPlan,
  risk: number,
  accepts?: (arrival: number) => boolean,
) {
  // Basic stores have their own trade path and cannot be debited as
  // plant stock independently of the fuel and supplies loaded below.
  if (
    c.item < resources.length ||
    c.resale ||
    c.procurement == null ||
    a.bodyId === b.bodyId
  )
    return
  const daily = b.plant.used[c.item] / 30
  const due =
    daily > 0
      ? Math.max(direct.arrive, w.day + b.plant.stock[c.item] / daily)
      : direct.arrive
  const accepted = retention(c.item, direct.arrive - direct.depart)
  const invoice = c.quantity * c.unitPrice
  let backhaul: number | undefined
  const candidates: { hub: Port; room: number }[] = []
  for (const h of baseIndex(w).all) {
    if (h === a || h === b || !open(h) || (!road(h, b) && !h.parked?.length))
      continue
    if (!isLocal(a.bodyId, h.bodyId) && !isLocal(h.bodyId, b.bodyId)) continue
    const room = handlingRoom(w, h)
    if (room < 2) continue
    if (
      !canTrade(w, a.ownerId, h.ownerId) ||
      !canTrade(w, h.ownerId, b.ownerId)
    )
      continue
    candidates.push({ hub: h, room })
  }
  candidates.sort((x, y) => y.room - x.room)
  let best: Alternative | undefined
  for (const { hub: h } of candidates.slice(0, 6)) {
    const finalRoad = road(h, b)
    // The same surface destination has the same orbital transfer. Switching
    // to a faster drive only for transshipment creates a fictitious saving.
    // A loaded flight needs a day to turn around and at least one to return.
    const latest = finalRoad ? due : Math.min(due, w.day + 28)
    const first = quote(
      w,
      a,
      h,
      c,
      w.day,
      latest - 2,
      finalRoad ? direct : undefined,
    )
    if (!first || first.arrival + 2 > latest) continue
    if (
      first.flight &&
      first.flight.plan.returnRoute.arrive > plan.returnRoute.arrive
    )
      continue
    const second = quote(w, h, b, c, first.arrival + 1, latest)
    if (!second || second.arrival > due) continue
    const ship = second.flight?.plan
    if (ship && ship.returnRoute.arrive > w.day + 30) continue
    if (
      ship?.freighter.refuel &&
      first.flight?.plan.freighter.refuel?.port === ship.freighter.refuel.port
    )
      continue
    const yieldRate = retention(c.item, second.arrival - first.departure)
    if (yieldRate < accepted) continue
    const storage =
      (c.procurement * 0.002 * (second.departure - first.arrival)) / 30
    const fee = (second.cost + storage) * 0.02
    const cost =
      c.procurement +
      first.cost +
      second.cost +
      storage +
      fee +
      ((c.goodsCr ?? c.procurement) * 0.06 * (second.arrival - w.day)) / YEAR
    if (cost >= c.cost) continue
    if (accepts && !accepts(second.arrival)) continue
    backhaul ??= competing(w, b.id, plan.returnRoute.depart, a.id)
    const opportunity =
      backhaul + (ship ? competing(w, h.id, ship.returnRoute.arrive) : 0)
    const gain =
      c.cost -
      cost +
      invoice *
        (yieldRate * (1 - first.risk) * (1 - second.risk) -
          accepted * (1 - risk)) -
      opportunity
    if (gain > (best?.gain ?? 0))
      best = { hub: h, first, second, cost, gain, fee }
  }
  return best
}

// Both vehicles and supplies are committed only after buyer financing.
// One contract, on the last ship, owns the goods throughout the journey.
export function dispatchConnection(
  w: World,
  a: Port,
  b: Port,
  c: Contract,
  v: Alternative,
  incoming: IncomingHulls,
) {
  const { hub, first, second } = v
  reserveHandling(w, hub)
  reserveHandling(w, hub)
  function sail(port: Port, target: Port, leg: Leg) {
    if (!leg.flight) return
    const { route, plan } = leg.flight
    load(port, empty(), plan.cost)
    for (const [i, key] of resources.entries())
      port.plant.stock[i] = port.stock[key]
    const s = launch(
      w,
      'cargo',
      w.factions[port.ownerId],
      port,
      route,
      target.id,
      plan.cost,
    )
    s.trade = true
    assignFreighter(s, plan, w)
    trackHull(incoming, s, w.day)
    return s
  }
  const feeder = sail(a, hub, first),
    final = sail(hub, b, second)
  const s = final ?? feeder!
  if (final) {
    final.connection = {
      hub: hub.id,
      owner: hub.ownerId,
      ready: first.arrival,
      confirmed: !feeder,
      cost: second.cost,
      materials: second.materials,
    }
    if (feeder) {
      feeder.connects = final.id
      feeder.purpose = hub.name + 'で積み替え'
    }
  }
  s.originId = a.id
  s.targetId = b.id
  c.loadedDay = first.departure
  c.cost = v.cost
  c.materialsCr = first.materials + second.materials
  c.sharedCr = v.fee
  c.relay = {
    hub: hub.id,
    owner: hub.ownerId,
    arrival: second.arrival,
    kind: !feeder ? '地上→船' : final ? '船→船' : '船→地上',
  }
  s.contract = c
  const totals = relayTotals(w)
  totals.started++
  if (feeder && final) totals.ships++
  if (!feeder) totals.roadFirst++
  return s
}
function accessible(
  w: World,
  hub: Base | undefined,
  owner: string,
  s: RoadDelivery,
) {
  return (
    hub &&
    open(hub) &&
    hub.ownerId === owner &&
    canTrade(w, s.contract!.seller ?? s.ownerId, owner) &&
    canTrade(w, owner, s.contract!.buyer)
  )
}

export function departConnection(w: World, s: Ship) {
  const x = s.connection!
  if (w.day < s.route!.depart) return true
  delete s.connection
  const h = w.bases[x.hub]
  if (x.confirmed && x.ready < w.day && accessible(w, h, x.owner, s))
    return true
  // A missed connection cannot sell or put the original lot back in stock.
  releaseFuel(w, s)
  if (h && h.ownerId === s.ownerId && h.status !== 'abandoned') {
    for (const [i, key] of resources.entries()) {
      h.stock[key] += s.cost?.[key] ?? 0
      if (h.plant) h.plant.stock[i] = h.stock[key]
    }
    s.contract!.cost -= x.cost
    s.contract!.materialsCr = Math.max(
      0,
      (s.contract!.materialsCr ?? 0) - x.materials,
    )
    berth(w, h, hullAtRest(s, h, s.freighter!.usage))
  }
  settleContract(w, s, false)
  removeShip(w.ships, s.id)
  return false
}

export function handoff(w: World, s: Ship) {
  const next = w.ships[s.connects!]
  if (
    next?.connection &&
    next.connection.hub === s.targetId &&
    accessible(w, w.bases[s.targetId!], next.connection.owner, next)
  ) {
    next.connection.confirmed = true
  }
}
export function sendByRoad(w: World, s: Ship) {
  const x = s.contract!.relay!
  const hub = w.bases[x.hub]
  if (!accessible(w, hub, x.owner, s)) settleContract(w, s, false)
  else {
    ;(w.lastMile ??= []).push({
      originId: s.originId,
      targetId: s.targetId,
      ownerId: s.ownerId,
      contract: s.contract,
      agreement: s.agreement,
      route: { ...s.route!, arrive: x.arrival },
    })
    delete s.contract
    delete s.agreement
  }
  s.targetId = hub.id
}
export function receiveByRoad(w: World) {
  if (!w.lastMile) return
  w.lastMile = w.lastMile.filter((s) => {
    if (w.day < s.route!.arrive) return true
    settleContract(w, s, true)
    return false
  })
  if (!w.lastMile.length) w.lastMile = undefined
}
