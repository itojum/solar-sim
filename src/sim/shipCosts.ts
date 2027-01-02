import { efficiencyGrade } from '../data/efficiency'
import { localTech } from './localTech'
import { boost, cruise } from '../orbit/drive'
import { onboard } from './depot'
import { resources as needs } from '../data/economy.json'
import { shipyardLevel } from './industry'
import { moons } from '../data/moons'
import { environments } from '../data/environments'
import type { Route } from '../orbit'
import { empty, resources } from './core'
import type { Base, TechSource, Goods, Ship, World } from './types'
import { payFleet, spendNational } from './national'

type Manifest = {
  hullMass?: number
  payloadMass?: number
  reserve?: Goods
  port?: Base
  // Where the hull is built, if not at the port itself
  yard?: Base
  cargo?: Goods
  passengers?: number
  strength?: number
  returning?: boolean
  reused?: boolean
  upkeep?: number
  orbit?: boolean
  stayDays?: number
}

// Cargo and expenses are always disjoint. Game resource units are converted
// to a mass index (e.g. energy is carried in cells with a smaller dry mass).
export function payload(g: Goods) {
  return (
    g.water + 1.15 * g.metal + 0.28 * g.energy + 0.7 * g.food + 0.8 * g.fuel
  )
}
export function combine(a: Goods, b: Goods) {
  return {
    water: a.water + b.water,
    metal: a.metal + b.metal,
    energy: a.energy + b.energy,
    food: a.food + b.food,
    fuel: a.fuel + b.fuel,
  }
}

const radii: Record<string, number> = {
  earth: 6371,
  moon: 1737,
  mars: 3389,
  venus: 6052,
  mercury: 2439,
  pluto: 1188,
  vesta: 262.7,
  psyche: 111.5,
  eros: 8.42,
}
export function escapeSpeed(body: string) {
  const radius = moons[body]?.radius ?? radii[body] ?? 0
  return Math.sqrt((2 * radius * (environments[body]?.gravity ?? 0)) / 1000)
}

// These are simulation coefficients, not SI prices. Use the rocket equation
// with a staged launch equivalent. Surface lift is billed separately from
// the heliocentric maneuver budget, which starts at the departure orbit.
export function costForLeg(
  f: TechSource,
  r: Route,
  kind: Ship['kind'],
  m: Manifest = {},
): Goods {
  const tech = m.port && kind !== 'cargo' ? localTech(m.port, f) : f.tech
  const build = tech.shipbuilding ?? 1,
    nav = tech.navigation ?? 1
  const life = 1 - 0.135 * (tech.life - 1),
    construction = 1 - 0.1 * (build - 1)
  const automation = 1 - 0.12 * (efficiencyGrade(tech.automation ?? 1) - 1)
  const industrial = 1 - 0.09 * ((tech.energy ?? 1) - 1)
  const mass =
    (m.payloadMass ?? (m.cargo ? payload(m.cargo) : 0)) +
    (m.reserve ? payload(m.reserve) : 0)
  const passengers = m.passengers ?? 0
  const war = kind === 'warship',
    colony = kind === 'colony'
  // Pioneer missions carry a small modular habitat. Bulk passenger
  // vessels share life support, while a robotic mine needs the full rig.
  const hardware = war
    ? 300 + 12 * (m.strength ?? 1)
    : colony
      ? passengers
        ? Math.min(480 + passengers * 2, 5800 + passengers * 0.38)
        : 5800
      : passengers
        ? 12 + passengers * 0.34
        : 2 + mass * 0.065
  // Existing hulls pay refitting and upkeep, never a second fabrication.
  const service = m.returning || m.reused
  // Local prefabrication and recycling reduce the new material bill.
  const yard =
    m.port && m.port.bodyId === r.from && !service
      ? shipyardLevel(m.yard ?? m.port)
      : 0
  const hull = m.hullMass ?? hardware * construction
  const assembly = 1 - yard * (r.from === 'moon' ? 0.065 : 0.045)
  const people =
    (passengers + (war ? (0.7 * (m.strength ?? 1) + 18) * automation : 0)) /
    1000
  const days = r.arrive - r.depart + (m.stayDays ?? 0)
  const operations = people * days
  const water =
    needs.water.demand * operations * life + hull * (0.006 + 0.000018 * days)
  const food = needs.food.demand * operations * (0.82 + 0.18 * life)
  const upkeep = m.upkeep ?? 1
  const energy =
    (2 * operations +
      hull * ((service ? 0.075 * upkeep : 0.6 * assembly) + days * 0.00055)) *
    industrial
  const metal =
    hull * ((service ? 0.012 * upkeep : assembly) + days * 0.000026 * upkeep)
  const surface =
    m.orbit || m.port?.ring || (war && m.returning) ? 0 : escapeSpeed(r.from)
  const lift = r.from === r.to ? 0.55 * surface : surface
  const burn = r.dv * (1 - 0.035 * (nav - 1)) + lift
  const exhaust = boost[tech.propulsion - 1].exhaust
  if (r.cruise) {
    // Rated per tonne, so scale both thruster and radiator to the loaded
    // vehicle including actual return supplies, not to an empty hull.
    const kit = cruise[r.cruise.level - 2]
    const dry = mass + hull + water + food + 0.28 * energy
    const wet = dry / (1 - r.cruise.fuel - kit.mass / 1000)
    const equipment = (wet * kit.mass) / 1000
    // The detachable stage is refurbished between voyages. Surface launch
    // remains a high-thrust maneuver even on an electric cruise.
    return {
      water,
      food,
      metal: metal + 0.014 * equipment,
      energy: energy + equipment * 0.05,
      fuel: 0.032 * wet * (r.cruise.fuel + Math.expm1(lift / exhaust)),
    }
  }
  const ratio = Math.expm1(burn / exhaust)
  const fuel =
    (mass + hull + passengers * 0.14 + water + food + 0.28 * energy) *
    ratio *
    0.032
  return { metal, fuel, water, energy, food }
}

// Local freight cannot spend remote cargo. Check both sides of a reciprocal
// purchase first so a partner's rejection cannot orphan the outbound load.
export function canLoad(b: Base, cargo: Goods, cost: Goods, reserve = 0) {
  const stock = b.stock
  return (
    enough(stock.water, cargo.water, cost.water, 0) &&
    enough(stock.metal, cargo.metal, cost.metal, reserve * b.reserves.metal) &&
    enough(stock.energy, cargo.energy, cost.energy, 0) &&
    enough(stock.food, cargo.food, cost.food, 0) &&
    enough(stock.fuel, cargo.fuel, cost.fuel, reserve * b.reserves.fuel)
  )
}
function enough(stock: number, cargo: number, cost: number, reserve: number) {
  return cargo >= 0 && cost >= 0 && stock >= cargo + cost + reserve
}
export function load(b: Base, cargo: Goods, cost: Goods) {
  for (const r of resources) b.stock[r] -= cargo[r] + cost[r]
}

export function fundReturn(
  w: World,
  s: Ship,
  home: Base,
  route: Route,
  orbit = false,
) {
  const f = w.factions[s.ownerId]
  const quote = costForLeg(onboard(f, s.engine), route, s.kind, {
    passengers: s.passengers,
    strength: s.strength,
    returning: true,
    orbit,
  })
  // A recalled standing ship may still carry supplies bought for its stay.
  // Deduct only overlapping upkeep, never fuel or the fixed refit charge.
  const hull =
    s.kind === 'warship'
      ? f.fleet?.hulls.find((h) => h.mission === s.id)
      : undefined
  if (hull) {
    const wait = Math.max(0, route.depart - hull.next)
    const overlap = Math.min(
      route.arrive - route.depart,
      Math.max(0, hull.next - route.depart),
    )
    for (const r of resources)
      quote[r] = Math.max(
        0,
        quote[r] + (hull.upkeep[r] * (wait - overlap)) / 30,
      )
  }
  const paid = s.returnCost ?? empty(),
    extra = empty()
  let unpaid = false
  for (const r of resources) {
    extra[r] = Math.max(0, quote[r] - paid[r])
    if (extra[r]) unpaid = true
  }
  if (unpaid) {
    const depot =
      home.ownerId === f.id && !home.blockade ? home : w.bases[f.capitalId]
    const funded =
      w.scenario === 'countries' && s.kind === 'warship'
        ? payFleet(w, f, depot, extra)
        : spendNational(w, f.id, extra, depot)
    if (!funded) return false
    s.returnCost = combine(paid, extra)
    s.cost = combine(s.cost ?? empty(), extra)
  }
  if (hull) hull.next = Math.max(hull.next, route.arrive)
  return true
}
