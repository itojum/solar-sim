import { clearShipNumber, setShipNumber } from './shipColumns'
import { isLocal, type Route } from '../orbit'
import { resources } from './core'
import { onboard, engineLimit } from './depot'
import { completedUsage, loadRatio, productSize, wearForLeg } from './freighter'
import { localFaction } from './localTech'
import { transfer } from './logistics'
import { marketPrices } from './market'
import { combine, costForLeg } from './shipCosts'
import type { Base, Ship, World } from './types'
import type { Parcel } from './commerce'

const orbital = (b: Base) => b.kind === 'station' || !!b.ring

// Compare like-for-like hulls. The first booking is firm: no credit for
// unused supplies, no change to its departure, invoice or arrival.
export function quoteStop(
  w: World,
  ship: Ship,
  from: Base,
  to: Base,
  direct: Route,
  item: number,
  quantity: number,
) {
  const h = ship.freighter,
    first = ship.route,
    old = ship.returnRoute
  if (
    !h ||
    h.leg !== 'outbound' ||
    h.refuel ||
    !first ||
    !old ||
    !ship.contract ||
    ship.contract.loadedDay != null ||
    !ship.cost ||
    ship.ownerId !== from.ownerId ||
    ship.originId !== from.id ||
    first.depart < w.day ||
    first.from !== from.bodyId ||
    first.to === first.from ||
    ship.targetId === to.id ||
    !isLocal(first.to, to.bodyId) ||
    to.bodyId === from.bodyId ||
    ship.parcels?.some((p) => p.stop)
  )
    return
  const a = w.bases[ship.targetId!]
  if (!a || a.blockade || a.status === 'abandoned') return
  const size = productSize(item, quantity)
  const mass = h.mass + size.mass,
    volume = h.volume + size.volume
  if (loadRatio({ mass, volume }, h) > 1) return
  const f = onboard(localFaction(from, w.factions[from.ownerId]), h.engine)
  const hop = transfer({ day: first.arrive + 1 }, first.to, to.bodyId, f)
  if (!hop || hop.arrive > direct.arrive + 30) return
  const back = transfer({ day: hop.arrive + 1 }, to.bodyId, first.from, f)
  if (!back) return
  const wear =
    (h.usage?.wear ?? 0) +
    [first, hop, back].reduce(
      (n, r) => n + wearForLeg(r, h.service?.wearRate ?? 1),
      0,
    )
  if (wear >= 1) return
  if (!direct.cruise && direct.dv > engineLimit(f.tech.propulsion)) return
  const home = transfer({ day: direct.arrive + 1 }, to.bodyId, first.from, f)
  if (!home) return
  const hull = { hullMass: h.hullMass, upkeep: h.service?.factor }
  const reserveFor = (r: Route) =>
    costForLeg(f, r, 'cargo', { ...hull, returning: true, orbit: orbital(to) })
  const burn = (
    r: Route,
    b: Base,
    payloadMass: number,
    reserve: typeof h.reserve,
  ) =>
    costForLeg(f, r, 'cargo', {
      ...hull,
      reused: true,
      orbit: orbital(b),
      payloadMass,
      reserve,
    })
  const reserve = reserveFor(back)
  const carried = combine(reserve, burn(hop, a, size.mass, reserve))
  const total = combine(carried, burn(first, from, mass, carried))
  const single = reserveFor(home)
  const cost = { ...total }
  for (const key of resources)
    cost[key] = Math.max(0, total[key] - ship.cost[key])
  const saving =
    single.fuel + burn(direct, from, size.mass, single).fuel - cost.fuel
  if (!(saving > 0)) return
  const crew = 0.03 * Math.max(0, back.arrive - old.arrive)
  return { ship, hop, back, reserve, cost, mass, volume, saving, crew }
}

export function reserveStop(
  w: World,
  plan: NonNullable<ReturnType<typeof quoteStop>>,
  parcel: Parcel,
  to: Base,
) {
  const { ship, hop, back, reserve } = plan
  const h = ship.freighter!
  const price = marketPrices(w, ship.route!.from)
  parcel.stop = { targetId: to.id, route: hop }
  parcel.contract.loadedDay = ship.route!.depart
  ship.returnRoute = back
  ship.returnCost = h.reserve = reserve
  h.returnCr = resources.reduce((n, r) => n + reserve[r] * price[r], 0)
  const maintenance = plan.cost.metal * price.metal
  if (h.usage) h.usage.maintenanceCr += maintenance
  if (h.service) h.service.materialsCr += maintenance
}

// Keep originId as the seller's port even while flying between buyers.
export function continueDelivery(w: World, s: Ship, parcel: Parcel) {
  const stop = parcel.stop!,
    h = s.freighter!
  h.usage = completedUsage(h, s.route!)
  const size = productSize(parcel.contract.item, parcel.contract.quantity)
  h.mass = size.mass
  h.volume = size.volume
  s.route = stop.route
  setShipNumber(s, 'dvLeft', engineLimit(h.engine ?? w.factions[s.ownerId].tech.propulsion) -
    stop.route.dv)
  s.targetId = stop.targetId
  s.contract = parcel.contract
  s.agreement = parcel.agreement
  s.purpose = '2港目へ配送'
  delete s.checkedLeg
  clearShipNumber(s, 'failureDay')
  clearShipNumber(s, 'risk')
}
