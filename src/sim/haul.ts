import { layOutShip } from './shipIds'
import { engine as wasm } from '../wasm/engine'
import { flightSaving } from './orbitalService'
import { baseIndex } from './baseIndex'
import { staffingRatio } from './automation'
import { efficiencyGrade } from '../data/efficiency'
import { localFaction, localTech } from './localTech'
import { freightRoute, liveCruise, verifyCruise } from '../orbit/lowThrust'
import { cruiseLimit } from '../orbit/drive'
import { isLocal, type Route } from '../orbit'
import {
  engineLimit,
  onboard,
  retainedFuel,
  quoteFuel,
  reserveFuel,
  fuelPort,
  releaseFuel,
  hold,
  rescueFailed,
} from './depot'
import { resources, empty, dvLimit } from './core'
import { receiveCost } from './costing'
import {
  loadRatio,
  completedUsage,
  servicePlan,
  wearForLeg,
  type Freighter,
  type ParkedHull,
} from './freighter'
import { transfer } from './logistics'
import { shipyardLevel } from './industry'
import { berths } from './lines'
import { yardWork } from './yardBusiness'
import { marketPrices } from './market'
import { costForLeg, combine, escapeSpeed } from './shipCosts'
import type { Base, TechSource, Goods, World, Ship } from './types'

// Use the equipment of the actual departure port for each outbound leg.
export function outboundLabor(
  port: Base,
  f: TechSource,
  route: Route,
  quantity: number,
) {
  return (
    ((route.arrive - route.depart) * (0.03 + 0.0002 * quantity)) /
    efficiencyGrade(localTech(port, f).automation ?? 1)
  )
}

export type FreightPlan = {
  savedFuel?: number
  freighter: Freighter
  returnRoute: Route
  cost: Goods
  crewCr: number
  depotCr: number
}
type Load = Pick<Freighter, 'mass' | 'volume'>
function value(goods: Goods, prices: Goods) {
  // Add in catalogue order, as in the ship's manifest.
  return (
    goods.water * prices.water +
    goods.metal * prices.metal +
    goods.energy * prices.energy +
    goods.food * prices.food +
    goods.fuel * prices.fuel
  )
}

// Moorings for hulls between voyages.
export const moorings = (b: Base) => Math.max(8, berths(b))

// Ask for the quickest transfer the local fleet can actually fly. Only
// fall back to the national design envelope for a new construction bid.
function fleetEngine(b: Base, f: TechSource) {
  let top = 0
  for (const h of b.parked ?? []) {
    if (
      h.ownerId === b.ownerId &&
      h.bodyId === b.bodyId &&
      (h.usage?.wear ?? 0) < 0.95
    )
      top = Math.max(top, h.engine ?? f.tech.propulsion)
  }
  return top ? onboard(f, top) : f
}
export function cargoRoute(w: World, a: Base, b: Base, urgent = false) {
  const f = localFaction(a, w.factions[a.ownerId])
  const local = fleetEngine(a, f)
  const r = transfer(w, a.bodyId, b.bodyId, local)
  const fast = !r && local !== f ? transfer(w, a.bodyId, b.bodyId, f) : r
  // Removable electric tug kits use the energy and shipbuilding tracks.
  // Emergency relief always uses the earliest available ballistic transfer.
  const level = Math.min(f.tech.energy, f.tech.shipbuilding)
  if (
    urgent ||
    level < 2 ||
    !a.parked?.length ||
    !a.stock.energy ||
    !a.stock.metal
  )
    return fast
  if (wasm?.world)
    return liveCruise(a.bodyId, b.bodyId, w.day, level, {
      engine: local.tech.propulsion,
      maxDv: cruiseLimit(level),
      lift: a.ring || a.kind === 'station' ? 0 : escapeSpeed(a.bodyId),
      navigation: f.tech.navigation ?? 1,
      fast,
    })
  return freightRoute(
    fast,
    a.bodyId,
    b.bodyId,
    w.day,
    local.tech.propulsion,
    level,
    cruiseLimit(level),
    a.ring || a.kind === 'station' ? 0 : escapeSpeed(a.bodyId),
    f.tech.navigation,
  )
}

export function operating(port: Base) {
  return (
    !port.blockade &&
    port.status !== 'abandoned' &&
    port.status !== 'evacuating'
  )
}

// Retire once even a fully serviced one-day shuttle each way would
// exhaust the remaining structure. Longer missions are checked separately.
const minWearByBuildTech = new Map<number, number>()
export function available(port: Base, h: ParkedHull) {
  const level = h.usage?.buildTech ?? 1
  let minWear = minWearByBuildTech.get(level)
  if (minWear === undefined) {
    minWear =
      2 *
      wearForLeg(
        { depart: 0, arrive: 1, dv: 0.8 },
        servicePlan(level, 0, 1, 5).wearRate,
      )
    minWearByBuildTech.set(level, minWear)
  }
  return (
    h.ownerId === port.ownerId &&
    h.home === port.id &&
    h.bodyId === port.bodyId &&
    (h.usage?.wear ?? 0) + minWear < 1
  )
}

// Only receive scrap where the hull physically is. The yield stays below
// even the most efficient yard's input. Dismantling never generates cash.
export function recycleHull(
  w: World,
  b: Base,
  h: ParkedHull,
  reason: string,
  paidMetal = h.hullMass,
) {
  if (
    !h.hullId ||
    b.status === 'abandoned' ||
    h.home !== b.id ||
    h.bodyId !== b.bodyId ||
    h.ownerId !== b.ownerId
  )
    return
  const yieldMetal = Math.min(h.hullMass, paidMetal) * 0.5
  if (!(yieldMetal > 0) || !Number.isFinite(yieldMetal)) return
  const metal = Math.min(
    yieldMetal,
    Math.max(0, b.reserves.metal - b.stock.metal),
  )
  if (metal > 0) {
    b.stock.metal += metal
    if (b.plant) b.plant.stock[1] = b.stock.metal
    receiveCost(b, 1, metal, 0, 0, 0, false)
  }
  b.recycling = {
    count: (b.recycling?.count ?? 0) + 1,
    metal: (b.recycling?.metal ?? 0) + metal,
    last: w.day,
    reason,
  }
}

export function retireSpent(w: World, b: Base) {
  const pool = b.parked
  if (!pool) return
  for (let i = pool.length - 1; i >= 0; i--) {
    const h = pool[i]
    if (available(b, h)) continue
    pool.splice(i, 1)
    recycleHull(w, b, h, '耐用限界')
  }
  if (!pool.length) b.parked = undefined
}

// Quoting and replacing vessels use the same round-trip fatigue threshold.
export function canServe(
  port: Base,
  f: TechSource,
  h: Pick<ParkedHull, 'usage'>,
  stress: number,
) {
  return !!serviceForTrip(port, f, h, stress)
}

function serviceForTrip(
  port: Base,
  f: TechSource,
  h: Pick<ParkedHull, 'usage'>,
  stress: number,
) {
  const usage = h.usage
  const service = servicePlan(
    usage?.buildTech ?? f.tech.shipbuilding ?? 1,
    usage?.wear ?? 0,
    port.maintenancePaid ?? 1,
    f.tech.navigation ?? 1,
  )
  if ((usage?.wear ?? 0) + stress * service.wearRate < 1) return service
}

export function parkHull(w: World, s: Ship) {
  const h = s.freighter
  if (
    !h ||
    h.leg === 'outbound' ||
    !h.hullId ||
    !h.voyage ||
    h.built === undefined
  )
    return
  const b = w.bases[h.home]
  if (
    !b ||
    !operating(b) ||
    b.ownerId !== s.ownerId ||
    b.id !== s.targetId ||
    b.bodyId !== s.bodyId ||
    !s.route ||
    s.route.arrive > w.day ||
    s.route.to !== b.bodyId
  )
    return
  const hull = hullAtRest(s, b)
  s.freighter = undefined
  berth(w, b, hull)
}

// The hull of a freighter, moored at a port.
export function hullAtRest(
  s: Ship,
  port: Base,
  usage = completedUsage(s.freighter!, s.route!),
): ParkedHull {
  const h = s.freighter!
  return {
    ownerId: s.ownerId,
    bodyId: port.bodyId,
    home: port.id,
    engine: h.engine,
    usage,
    hullId: h.hullId!,
    voyage: h.voyage!,
    built: h.built!,
    originYard: h.originYard,
    builder: h.builder,
    acquisition: h.acquisition,
    assetCr: h.assetCr,
    className: h.className,
    maxMass: h.maxMass,
    maxVolume: h.maxVolume,
    hullMass: h.hullMass,
  }
}

export function berth(w: World, b: Base, incoming: ParkedHull) {
  if (b.parked?.some((h) => h.hullId === incoming.hullId)) return
  retireSpent(w, b)
  if (!available(b, incoming)) {
    recycleHull(w, b, incoming, '耐用限界')
    return
  }
  const pool = (b.parked ??= [])
  pool.push(incoming)
  const limit = moorings(b)
  if (pool.length > limit) {
    pool.sort((a, b) => (a.usage?.wear ?? 0) - (b.usage?.wear ?? 0))
    while (pool.length > limit) recycleHull(w, b, pool.pop()!, '係留枠超過')
  }
}

// Direct empty return, local bunker or a nearby refuelling call. Only
// domestic depots are used: foreign provision must first clear customs.
// One bounded detour search per quote; never look up transfers per hull.
export function roundTrip(
  w: World,
  from: Base,
  to: Base,
  route: Route,
  size: Load,
  previous?: Route,
): FreightPlan | null {
  if (!from.parked?.length || !operating(from) || from.bodyId !== route.from)
    return null
  const f = localFaction(from, w.factions[from.ownerId])
  // Only search for the return and a depot if a ship can carry the load out.
  // Keep the whole fleet for fleetEngine so the route choice stays unchanged.
  const fleet = from.parked
  function fits(h: ParkedHull) {
    return loadRatio(size, h) <= 1 + 1e-10 &&
      (route.cruise || route.dv <= engineLimit(h.engine || f.tech.propulsion)) &&
      available(from, h)
  }
  let first = 0
  while (first < fleet.length && !fits(fleet[first])) first++
  if (first === fleet.length) return null
  const local = fleetEngine(from, f)
  // Recompute from the actual endpoints before loading cargo or reserving fuel.
  if (
    route.cruise &&
    (route.depart < w.day ||
      route.to !== to.bodyId ||
      route.cruise.level > Math.min(f.tech.energy, f.tech.shipbuilding) ||
      !verifyCruise(route) ||
      route.dv > cruiseLimit(route.cruise.level))
  )
    return null
  const date = { day: route.arrive + 1 }
  const back =
    previous ??
    transfer(date, route.to, route.from, local) ??
    (f === local ? null : transfer(date, route.to, route.from, f))
  if (!back) return null
  const price = marketPrices(w, from.bodyId)
  let via: { port: Base; hop: Route; home: Route } | undefined
  if (route.from !== route.to && !isLocal(route.from, route.to)) {
    let best: Base | undefined
    for (const b of baseIndex(w).byOwner.get(from.ownerId) ?? []) {
      if (
        !b.depot?.free ||
        b.bodyId === route.to ||
        !isLocal(route.to, b.bodyId) ||
        !fuelPort(b)
      )
        continue
      if (!best || b.depot.unitCost < best.depot!.unitCost) best = b
    }
    if (best) {
      const hop = transfer(
        { day: route.arrive + 1 },
        route.to,
        best.bodyId,
        local,
      )
      const home =
        hop &&
        transfer({ day: hop.arrive + 1 }, best.bodyId, from.bodyId, local)
      if (hop && home && home.arrive <= back.arrive + 30)
        via = { port: best, hop, home }
    }
  }
  // A given route imposes the same leg stresses on every hull. The
  // service plan and safe remaining range are still hull-specific.
  const outward = wearForLeg(route, 1)
  const directStress = outward + wearForLeg(back, 1)
  const viaStress = via
    ? outward + wearForLeg(via.home, 1) + wearForLeg(via.hop, 1)
    : 0
  const crew = route.from === route.to
    ? 0
    : staffingRatio('貨物輸送', from.equipment?.造船所?.levels.automation ?? 1)
  function quote(
    existing: ParkedHull, home: Route, port?: Base, hop?: Route,
    directReserve?: Goods,
  ) {
    const engine = existing.engine || f.tech.propulsion
    const max = engineLimit(engine)
    if (home.dv > max || (hop?.dv ?? 0) > max) return
    const service = serviceForTrip(from, f, existing, hop ? viaStress : directStress)
    if (!service) return
    const carrier = onboard(f, engine)
    // Refueling at the destination changes the outward payload, but
    // the same ship needs exactly the same supplies to fly home.
    const reserve = directReserve ?? costForLeg(carrier, home, 'cargo', {
      hullMass: existing.hullMass,
      upkeep: service.factor,
      returning: true,
      orbit: (port ?? to).kind === 'station' || !!(port ?? to).ring,
    })
    const usage = existing.usage
      ? { ...existing.usage }
      : {
          days: 0,
          dv: 0,
          wear: 0,
          buildTech: f.tech.shipbuilding ?? 1,
          maintenanceCr: 0,
        }
    const h: Freighter = {
      engine,
      leg: 'outbound',
      home: from.id,
      mass: size.mass,
      volume: size.volume,
      reserve,
      returnCr: 0,
      className: existing.className,
      maxMass: existing.maxMass,
      maxVolume: existing.maxVolume,
      hullMass: existing.hullMass,
      assetCr: existing.assetCr,
      hullId: existing.hullId,
      built: existing.built,
      originYard: existing.originYard,
      builder: existing.builder,
      acquisition: existing.acquisition,
      voyage: existing.voyage + 1,
      usage,
      service,
    }
    let carried = reserve
    if (port) {
      const offer = quoteFuel(
        w,
        port,
        reserve.fuel,
        hop?.arrive ?? route.arrive,
        hop,
      )
      if (!offer) return
      h.refuel = offer
      carried = { ...reserve, fuel: 0 }
      if (hop)
        carried = combine(
          carried,
          costForLeg(carrier, hop, 'cargo', {
            hullMass: h.hullMass,
            reserve: carried,
            upkeep: service.factor,
            returning: true,
            orbit: to.kind === 'station' || !!to.ring,
          }),
        )
    }
    const depotCr = h.refuel?.price ?? 0
    h.returnCr = value(carried, price) + depotCr
    const out = costForLeg(carrier, route, 'cargo', {
      port: from,
      orbit: from.kind === 'station' || !!from.ring,
      hullMass: h.hullMass,
      payloadMass: size.mass,
      reserve: carried,
      reused: true,
      upkeep: service.factor,
    })
    const savedFuel =
      from.orbitalLink && route.from !== route.to
        ? flightSaving(from, out.fuel)
        : 0
    out.fuel -= savedFuel
    service.materialsCr = (out.metal + carried.metal) * price.metal
    usage.maintenanceCr += service.materialsCr
    const flying =
      home.arrive - home.depart + (hop ? hop.arrive - hop.depart : 0)
    const crewCr =
      route.from === route.to
        ? 0
        : (flying + 0.15 * (home.arrive - route.arrive - flying)) *
          0.03 *
          crew
    return {
      freighter: h,
      ...(savedFuel ? { savedFuel } : {}),
      cost: combine(out, carried),
      returnRoute: home,
      crewCr,
      depotCr,
    }
  }
  const live = wasm?.world
  const plans: FreightPlan[] = []
  const costs: number[] = []
  let chosen: FreightPlan | null = null
  function selectPlan() {
    if (!live || !plans.length) return
    const [index, total] = live.run(9, costs, 2)
    if (index >= 0 && total < best) {
      chosen = plans[index]
      best = total
    }
    plans.length = 0
    costs.length = 0
  }
  let best = Infinity
  // A profitable reverse service deserves a berth. A nearer due date
  // raises its option value; the sale is re-quoted at the actual handoff.
  let missedBackhaul = 0, checkedBackhaul = false
  function checkBackhaul() {
    checkedBackhaul = true
    for (const key in w.lines) {
      const l = w.lines[key]
      if (
        l.from !== to.id ||
        l.to !== from.id ||
        l.next > back!.depart ||
        l.misses >= 6
      )
        continue
      missedBackhaul = Math.max(missedBackhaul, l.profit / (1 + l.misses))
    }
  }
  function consider(p: FreightPlan | undefined) {
    if (!p) return
    // A detour foregoes the first destination's backhaul opportunity.
    // Penalize extra delay and wear independently of cash expenses.
    const detour = p.freighter.refuel?.hop
    if (detour && !checkedBackhaul) checkBackhaul()
    if (live) {
      plans.push(p)
      costs.push(
        value(p.cost, price),
        p.crewCr,
        p.depotCr,
        +!!detour,
        missedBackhaul,
        p.freighter.assetCr,
        p.returnRoute.arrive - back!.arrive,
      )
      if (plans.length === 512) selectPlan()
      return
    }
    const risk = detour
      ? missedBackhaul +
        0.01 * p.freighter.assetCr +
        0.03 * Math.max(0, p.returnRoute.arrive - back!.arrive)
      : 0
    const total = value(p.cost, price) + p.crewCr + p.depotCr + risk
    if (total < best) {
      chosen = p
      best = total
    }
  }
  // The incumbent has already tried every return option. For the same
  // engine a lighter, less worn hull consumes no more supplies on any leg.
  // Equal or better build tech also guarantees at least as much remaining
  // range. Detours additionally price the asset at risk. Ties stay first.
  function dominated(h: ParkedHull) {
    const prior = chosen?.freighter
    return (
      prior &&
      prior.engine === (h.engine || f.tech.propulsion) &&
      prior.hullMass <= h.hullMass &&
      prior.usage!.wear <= (h.usage?.wear ?? 0) &&
      prior.usage!.buildTech >=
        (h.usage?.buildTech ?? f.tech.shipbuilding ?? 1) &&
      (!via || prior.assetCr <= h.assetCr)
    )
  }
  const bunker =
    to.depot?.free &&
    to.ownerId === from.ownerId &&
    to.bodyId !== from.bodyId &&
    fuelPort(to)
  for (let k = first; k < fleet.length; k++) {
    const h = fleet[k]
    if (dominated(h) || (k !== first && !fits(h))) continue
    const direct = quote(h, back)
    consider(direct)
    if (bunker && direct) consider(quote(h, back, to, undefined, direct.freighter.reserve))
    if (via) consider(quote(h, via.home, via.port, via.hop))
  }
  selectPlan()
  return chosen
}
export function assignFreighter(ship: Ship, plan: FreightPlan, w: World) {
  const h = plan.freighter
  const port = w.bases[h.home]
  retireSpent(w, port)
  const pool = port.parked
  if (
    !h.hullId ||
    !pool?.some((old) => old.hullId === h.hullId && available(port, old))
  ) {
    throw new Error('指定の貨物船は母港で待機していません')
  }
  const route = ship.route!
  reserveFuel(w, h.refuel)
  if (plan.savedFuel && port.orbitalLink)
    port.orbitalLink.freightFuel += plan.savedFuel
  port.dispatchHold = undefined
  ship.engine = h.engine
  ship.dvLeft =
    (route.cruise
      ? cruiseLimit(route.cruise.level)
      : engineLimit(h.engine ?? w.factions[ship.ownerId].tech.propulsion)) -
    ship.route!.dv
  const left = pool.filter((old) => old.hullId !== h.hullId)
  if (left.length) port.parked = left
  else port.parked = undefined
  if (shipyardLevel(port)) yardWork(port, h.service?.materialsCr ?? 0)
  ship.freighter = { ...h }
  ship.returnRoute = plan.returnRoute
  ship.returnCost = plan.freighter.reserve
}

// Use a fresh manifest with the existing hull, ID and prepaid reserves.
// In particular no extra random draws, new shipyard order or duplicate sale.
export function turnAround(w: World, out: Ship): Ship | undefined {
  const hull = out.freighter,
    back = out.returnRoute
  if (hull?.leg !== 'outbound' || !back || !out.targetId) return
  const ship = layOutShip({
    id: out.id,
    name: out.name,
    ownerId: out.ownerId,
    kind: 'cargo',
    trade: true,
    bodyId: out.route!.to,
    engine: hull.engine,
    route: back,
    originId: out.targetId,
    targetId: hull.home,
    passengers: 0,
    strength: 0,
    dvLeft: dvLimit(onboard(w.factions[out.ownerId], hull.engine)) - back.dv,
    cargo: empty(),
    cost: empty(),
    freightCr: 0,
    purpose: '空荷で帰港',
    freighter: {
      ...hull,
      usage: completedUsage(hull, out.route!),
      leg: 'empty',
      mass: 0,
      volume: 0,
    },
  })
  const x = hull.refuel
  if (x?.hop) {
    ship.returnRoute = back
    ship.route = x.hop
    ship.targetId = x.port
    ship.purpose = 'デポへ給油回航'
    ship.dvLeft += back.dv - x.hop.dv
  } else if (x) tryRefuel(w, ship)
  w.ships[out.id] = ship
  return ship
}

export function marginalCost(w: World, ship: Ship, from: Base, size: Load) {
  const h = ship.freighter!
  const full = costForLeg(
    onboard(w.factions[ship.ownerId], h.engine),
    ship.route!,
    'cargo',
    {
      returning: true,
      orbit: from.kind === 'station' || !!from.ring,
      hullMass: h.hullMass,
      upkeep: h.service?.factor,
      payloadMass: size.mass,
    },
  )
  for (const r of resources) full[r] = Math.max(0, full[r] - h.reserve[r])
  return full
}

// The return can be delayed by a blockade or a damaged fuel plant. Once
// the old window has passed, quote a new route and pay any positive delta.
function tryRefuel(w: World, s: Ship) {
  const h = s.freighter!,
    x = h.refuel!,
    port = w.bases[x.port]
  const carrier = onboard(w.factions[s.ownerId], h.engine)
  const old = s.route ?? s.returnRoute!
  const next =
    old.depart > w.day
      ? old
      : transfer({ day: w.day + 1 }, old.from, old.to, carrier)
  const retained = retainedFuel(x, w.day)
  const need =
    next &&
    costForLeg(carrier, next, 'cargo', {
      hullMass: h.hullMass,
      upkeep: h.service?.factor,
      returning: true,
      orbit: port?.kind === 'station' || !!port?.ring,
    })
  const extra = empty()
  if (need)
    for (const r of resources)
      extra[r] = Math.max(0, need[r] - (r === 'fuel' ? retained : h.reserve[r]))
  const operable = port?.depot && fuelPort(port) && port.ownerId === s.ownerId
  // Local rescue stock may be used after one month. Evaluate a second
  // depot before requesting a rescue and never pull from another body.
  let helper = operable ? port : undefined
  if (!helper || resources.some((r) => extra[r] > helper!.stock[r] * 0.25)) {
    helper = undefined
    if (need && s.waitingFuel != null && w.day - s.waitingFuel >= 30) {
      const rescue = { ...extra, fuel: need.fuel }
      for (const b of baseIndex(w).byBody.get(s.bodyId) ?? []) {
        if (
          b === port ||
          b.ownerId !== s.ownerId ||
          !fuelPort(b) ||
          b.kind !== port.kind
        )
          continue
        if (!resources.every((r) => rescue[r] <= b.stock[r] * 0.25)) continue
        helper = b
        extra.fuel = need.fuel
        break
      }
    }
  }
  if (
    !next ||
    !need ||
    !helper ||
    (h.usage?.wear ?? 0) + wearForLeg(next, h.service?.wearRate ?? 1) >= 1
  ) {
    s.waitingFuel ??= w.day
    s.purpose = '給油待ち'
    s.returnRoute = old
    s.route = undefined
    if (port)
      hold(
        port,
        w.day,
        !next
          ? '帰路の適期待ち'
          : !operable
            ? '給油設備の復旧待ち'
            : '救援燃料待ち',
      )
    if (w.day - s.waitingFuel >= 180) rescueFailed(w, s)
    return
  }
  if (helper === port) releaseFuel(w, s, true)
  else releaseFuel(w, s)
  for (const r of resources) {
    helper.stock[r] -= extra[r]
    if (extra[r] > 0) (s.cost ??= empty())[r] += extra[r]
  }
  if (helper.plant)
    for (let i = 0; i < resources.length; i++)
      helper.plant.stock[i] = helper.stock[resources[i]]
  h.reserve = need
  s.route = next
  s.dvLeft = dvLimit(carrier) - next.dv
  s.originId = helper.id
  s.targetId = h.home
  s.purpose = '給油後に帰港'
  s.returnRoute = undefined
  s.waitingFuel = undefined
}
export function atDepot(w: World, s: Ship) {
  const h = s.freighter!,
    r = s.route!
  if (h.leg !== 'empty' || !h.refuel?.hop || h.refuel.loaded || !s.returnRoute)
    return false
  h.usage = completedUsage(h, r)
  s.originId = h.refuel.port
  s.targetId = h.home
  s.route = s.returnRoute
  tryRefuel(w, s)
  return true
}
export function retryDepot(w: World, s: Ship) {
  if (s.waitingFuel == null) return false
  if ((w.day - s.waitingFuel) % 5 === 0) tryRefuel(w, s)
  return true
}
