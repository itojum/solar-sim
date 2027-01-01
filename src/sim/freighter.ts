import type { Route } from '../orbit'
import { empty, resources } from './core'
import { products } from './products'
import type { Faction, TechSource, Goods } from './types'

export type Usage = {
  days: number
  dv: number
  wear: number
  buildTech: number
  maintenanceCr: number
}
export type Servicing = {
  // The yard's paid upkeep determines the share of planned maintenance
  // actually bought. Coefficients are fixed for both legs at dispatch.
  paid: number
  factor: number
  wearRate: number
  materialsCr: number
}
type Size = { mass: number; volume: number }
type Provenance = {
  engine?: number
  originYard?: string
  builder?: string
  acquisition?: 'initial' | 'built' | 'purchase' | 'transfer'
}
export type Freighter = Size &
  Provenance & {
    refuel?: import('./depot').Booking
    usage?: Usage
    service?: Servicing
    hullId?: string
    voyage?: number
    built?: number
    className: string
    maxMass: number
    maxVolume: number
    hullMass: number
    leg: 'outbound' | 'backhaul' | 'empty'
    home: string
    reserve: Goods
    returnCr: number
    assetCr: number
  }

// Store only physical attributes and ownership while berthed. Routes,
// manifests and prepaid propellant belong to the completed voyage.
export type ParkedHull = Required<
  Pick<
    Freighter,
    | 'className'
    | 'hullId'
    | 'hullMass'
    | 'maxMass'
    | 'maxVolume'
    | 'home'
    | 'built'
    | 'voyage'
    | 'assetCr'
  >
> &
  Provenance & { ownerId: string; bodyId: string; usage?: Usage }

// All dimensions are in the same relative units as the product recipes.
// Hull cost is fixed for a class, including on partly loaded and empty runs.
export const hulls = [
  { className: '小型輸送船', level: 1, maxMass: 64, maxVolume: 92, dry: 4 },
  { className: '中型貨物船', level: 1, maxMass: 480, maxVolume: 660, dry: 22 },
  {
    className: '大型貨物船',
    level: 2,
    maxMass: 3600,
    maxVolume: 4600,
    dry: 146,
  },
  {
    className: '超大型貨物船',
    level: 4,
    maxMass: 24000,
    maxVolume: 30000,
    dry: 840,
  },
] as const
export function linerHold(passengers: number) {
  return { maxMass: passengers * 0.04, maxVolume: passengers * 0.06 }
}
type Hold = Pick<Freighter, 'maxMass' | 'maxVolume'>
function largest(f: Faction) {
  const level = f.tech.shipbuilding ?? 1
  return hulls[level >= 4 ? 3 : level >= 2 ? 2 : 1]
}
export function productSize(i: number, qty: number): Size {
  const p = products[i]
  return { mass: p.mass * qty, volume: p.volume * qty }
}
export function cargoSize(cargo: Goods): Size {
  let mass = 0,
    volume = 0
  for (let i = 0; i < resources.length; i++) {
    const qty = cargo[resources[i]]
    mass += products[i].mass * qty
    volume += products[i].volume * qty
  }
  return { mass, volume }
}
export function maxQuantity(f: Faction, i: number, hold: Hold = largest(f)) {
  const p = products[i]
  return Math.min(hold.maxMass / p.mass, hold.maxVolume / p.volume)
}
export function loadRatio(size: Size, hold: Hold) {
  return Math.max(size.mass / hold.maxMass, size.volume / hold.maxVolume)
}
export function fitCargo(
  f: Faction,
  cargo: Goods,
  hold: Hold = largest(f),
): Goods {
  const scale = Math.max(1, loadRatio(cargoSize(cargo), hold))
  const fitted = empty()
  for (const r of resources) fitted[r] = cargo[r] / scale
  return fitted
}
export function newFreighter(
  f: TechSource,
  home: string,
  size: Size,
): Freighter {
  const level = f.tech.shipbuilding ?? 1
  const hull = hulls.find(
    (h) => h.level <= level && loadRatio(size, h) <= 1 + 1e-10,
  )
  if (!hull) throw new RangeError('貨物が最大積載量を超えています')
  const { className, maxMass, maxVolume, dry } = hull
  return {
    engine: f.tech.propulsion,
    mass: size.mass,
    volume: size.volume,
    className,
    maxMass,
    maxVolume,
    hullMass: dry * (1 - 0.1 * (level - 1)),
    leg: 'outbound',
    home,
    reserve: empty(),
    returnCr: 0,
    assetCr: 0,
  }
}

// Service wear is accumulated over flown legs, not elapsed calendar time.
// A launch/landing cycle stresses seals even on short, low-Δv shuttles.
// Long exposure and engine burns add independent structural fatigue.
export function wearForLeg(
  route: Pick<Route, 'depart' | 'arrive' | 'dv'>,
  rate: number,
) {
  return (0.011 + (route.arrive - route.depart) / 12000 + route.dv / 390) * rate
}

export function servicePlan(
  buildTech: number,
  wear: number,
  paid: number,
  navigation: number,
): Servicing {
  const coverage = Math.max(0, Math.min(1, paid))
  const protection = 1 + 0.11 * (buildTech - 1) + 0.045 * (navigation - 1)
  return {
    paid: coverage,
    factor: coverage * (1 + 3 * wear ** 2),
    wearRate: (1 - 0.42 * coverage) / protection,
    materialsCr: 0,
  }
}

export function completedUsage(h: Freighter, r: Route): Usage {
  const prior = h.usage
  return {
    days: (prior?.days ?? 0) + r.arrive - r.depart,
    dv: (prior?.dv ?? 0) + r.dv,
    buildTech: prior?.buildTech ?? 1,
    maintenanceCr: prior?.maintenanceCr ?? 0,
    wear: Math.min(
      1,
      (prior?.wear ?? 0) + wearForLeg(r, h.service?.wearRate ?? 1),
    ),
  }
}
