import {
  subscribeProject,
  type OrbitFunding,
  orbitAccess,
  distributeOrbit,
  type OrbitRights,
} from './orbitalAccess'
import { reviewInvestment, type OrbitInvestment } from './orbitalInvestment'
import { reviewOrbit, type OrbitHabitat } from './orbitalHabitat'
import { empty, resources } from './core'
import { localFaction } from './localTech'
import { quoteStores, buyExpedition } from './national'
import { orbitalDelivery } from './orbitalSites'
import { combine, costForLeg, payload } from './shipCosts'
import { canExport } from './stability'
import type { Base, Goods, World } from './types'

export type OrbitalDepot = {
  operator?: { reserves: number }
  colony?: import('./orbitalColony').ColonyBook
  project?: {
    construction: number
    reserves: number
    target: number
    payouts: number
  }
  rights?: OrbitRights
  investment?: OrbitInvestment
  habitat?: OrbitHabitat
  retired?: boolean
  builderId: string
  ownerId: string
  governorId: string
  bodyId: string
  ready: number
  stock: Goods
  capacity: number
  serviceUntil?: number
  flight?: { arrival: number; cargo: Goods; direction: 'up' | 'down' }
}

// Match the full birthReserve threshold for ground necessities. Check
// the complete dispatch bill, including the launcher's own stores.
export function leavesGroundReserves(port: Base, bill: Goods) {
  return resources.every((r) => {
    const floor = r === 'fuel' || r === 'metal' ? 0.2 : 0.4
    return port.stock[r] - bill[r] >= floor * port.reserves[r]
  })
}

export function commissioningDepot(
  port: Base,
  quote: NonNullable<ReturnType<typeof orbitalDelivery>>,
): OrbitalDepot {
  return {
    builderId: port.id,
    ownerId: port.ownerId,
    governorId: port.ownerId,
    bodyId: quote.site.bodyId,
    ready: quote.route.arrive,
    stock: empty(),
    capacity: 100,
    flight: {
      arrival: quote.route.arrive,
      cargo: { ...empty(), metal: 2, energy: 4 },
      direction: 'up',
    },
  }
}

// Pilot: one platform per sponsoring port, local shuttles only.
// Construction metal is incorporated into the structure. The rest is
// a commissioning supply for two 30-day service periods.
export function buildOrbitalDepot(
  w: World,
  port: Base,
  funding?: OrbitFunding,
) {
  if (
    w.bases[port.id] !== port ||
    port.ring ||
    port.kind === 'station' ||
    w.orbitalDepots?.[port.id]
  )
    return
  const kit = { ...empty(), metal: 102, energy: 4 }
  const quote = orbitalDelivery(w, port, port.bodyId, kit)
  if (!quote) return
  const depot = commissioningDepot(port, quote)
  if (!purchase(w, port, combine(kit, quote.cost), depot, funding)) return
  const depots: Record<string, OrbitalDepot> = (w.orbitalDepots ??= {})
  depots[port.id] = depot
  return depot
}

function purchase(
  w: World,
  port: Base,
  goods: Goods,
  d: OrbitalDepot,
  funding?: OrbitFunding,
) {
  if (port.kind === 'colony' && !canExport(w, port)) return false
  if (resources.some((r) => goods[r] > port.stock[r])) return false
  if (funding || d.project) {
    const quote = quoteStores(w, port.ownerId, goods, 0, 0, [], port)
    if (!quote) return false
    if (funding) {
      if (!subscribeProject(w, d, quote.bill, funding)) return false
    } else {
      if (!d.project || d.project.reserves < quote.bill) return false
      d.project.reserves -= quote.bill
    }
    quote.take()
    return true
  }
  return buyExpedition(w, port.ownerId, goods, 0, 0, [], port)
}

function accessible(port: Base | undefined, depot: OrbitalDepot) {
  return (
    port &&
    !port.blockade &&
    port.status !== 'abandoned' &&
    port.ownerId === depot.ownerId &&
    port.bodyId === depot.bodyId
  )
}

export function dispatchDepotShuttle(
  w: World,
  port: Base,
  direction: 'up' | 'down',
  cargo: Goods,
) {
  const d = w.orbitalDepots?.[port.id]
  if (
    !d ||
    d.retired ||
    d.flight ||
    w.bases[port.id] !== port ||
    !accessible(port, d) ||
    !orbitAccess(w, d, port.ownerId) ||
    resources.some((r) => !Number.isFinite(cargo[r]) || cargo[r] < 0) ||
    !(payload(cargo) > 0)
  )
    return false
  const up = direction === 'up'
  if (up) {
    // Always leave room for a restart, even after the last service period.
    const full = combine(d.stock, cargo)
    full.metal = Math.max(1, full.metal)
    full.energy = Math.max(2, full.energy)
    if (payload(full) > d.capacity) return false
  } else if (
    !d.serviceUntil ||
    w.day >= d.serviceUntil ||
    resources.some((r) => cargo[r] > d.stock[r])
  )
    return false

  // The port launches a fresh shuttle even for pickup. On return the
  // hull is reused and the leg starts in orbit.
  const outbound = orbitalDelivery(w, port, d.bodyId, up ? cargo : empty())
  if (!outbound) return false
  let bill = outbound.cost
  let arrival = outbound.route.arrive
  if (up) bill = combine(bill, cargo)
  else {
    const duration = arrival - outbound.route.depart
    const back = {
      ...outbound.route,
      depart: arrival,
      arrive: arrival + duration,
    }
    bill = combine(
      bill,
      costForLeg(localFaction(port, w.factions[d.ownerId]), back, 'cargo', {
        cargo,
        orbit: true,
        reused: true,
      }),
    )
    arrival = back.arrive
  }
  if (d.colony && !leavesGroundReserves(port, bill)) return false
  if (!purchase(w, port, bill, d)) return false
  if (!up) for (const r of resources) d.stock[r] -= cargo[r]
  d.flight = { arrival, cargo: { ...cargo }, direction }
  return true
}

export function advanceOrbitalDepots(w: World) {
  for (const d of Object.values(w.orbitalDepots ?? {})) {
    const port = w.bases[d.builderId]
    if (d.rights && Object.keys(d.rights.escrow).length)
      distributeOrbit(w, d, 0)
    const flight = d.flight
    if (
      flight &&
      w.day >= flight.arrival &&
      accessible(port, d) &&
      orbitAccess(w, d, port.ownerId)
    ) {
      const stock = flight.direction === 'up' ? d.stock : port.stock
      for (const r of resources) stock[r] += flight.cargo[r]
      delete d.flight
    }
    // An unpowered depot may receive a restart kit but cannot release goods.
    if (
      w.day >= d.ready &&
      (d.serviceUntil ?? 0) <= w.day &&
      d.stock.metal >= 1 &&
      d.stock.energy >= 2
    ) {
      d.stock.metal--
      d.stock.energy -= 2
      d.serviceUntil = w.day + 30
    }
    if (d.habitat) reviewOrbit(w, d, port)
    // Loss of supply must stop services immediately, even between closings.
    if (
      d.colony &&
      port?.orbitalLink?.crew &&
      ((d.serviceUntil ?? 0) <= w.day ||
        !d.habitat?.people ||
        !orbitAccess(w, d, port.ownerId))
    ) {
      port.orbitalLink.crew = port.orbitalLink.mw = 0
      port.operationBatch = undefined
    }
    if (d.investment) reviewInvestment(w, d, port)
  }
}
