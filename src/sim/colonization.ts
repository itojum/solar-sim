import { shipNumber } from './shipColumns'
import { nutrientItem, seedCargo } from './nutrients'
import { landingStores } from './landingStores'
import { reopening } from './reopening'
import { region } from './returnStudy'
import { canBuild } from './shipyard'
import { pantry } from './spoilage'
import { localTech } from './localTech'
import { outline } from './economy'
import { jobUnits } from './building'
import {
  monthlyMaintenance,
  monthlyRepairBill,
  nextInvestment,
} from './facilities'
import { basicServices } from './stability'
import { reactorCore, usesRods } from './grid'
import { colonyYard, commission } from './missionYard'
import { satelliteHazards } from './satellites'
import { settlement } from './environment'
import { miningDemand } from './mining'
import data from '../data/economy.json'
import type { Route } from '../orbit'
import { bodyNames, clamp, empty, record, resources, roll, YEAR } from './core'
import type { Base, Faction, Ship, World } from './types'
import { costForLeg, combine } from './shipCosts'
import { buyExpedition } from './national'
import { missionPrice } from './yardBusiness'
import { payload } from './shipCosts'
import { products } from './products'
import { material } from './materialId'
import { kiln, plantSize } from './factories'

// Building material carried by the settlers, enough to put up a kiln with a
// small margin: for a plant of size 1, 9.2 units per thousand residents, or
// 1072 at a robotic mine. A kit that falls short leaves the site stranded.
export const settlerKit = (passengers: number) =>
  plantSize(kiln) * (passengers ? 0.0095 * passengers : 1100)

// A reactor is loaded once for the working life of the buildings around it.
// Nobody would send a freighter for the few rods it burns in a year.
const coreLife = 40 * YEAR
const rods = 39
// What a robotic mine on this body would run on. Power cannot be shipped in, so
// a site is only worth a mission if it can power itself and digs up more metal
// than its machines wear out. Coolant and fuel can follow by freighter.
export function mineOutlook(
  w: World,
  f: Faction,
  bodyId: string,
  tech: Faction['tech'],
) {
  const { b } = outline(w, f, 'colony', bodyId, '', 0, 0, undefined, tech)
  const viable = b.balance.energy >= 0 && b.balance.metal >= 0
  const core = usesRods(localTech(b, f).energy)
    ? reactorCore(b.normalEnergy, coreLife)
    : 0
  // Material to bring the plant up to the level at which it can export.
  let works = 0
  while (!basicServices(b)) {
    const project = nextInvestment(b, f)!
    works += jobUnits(project)
    b.facilities[project.target].level++
  }
  return { viable, core, works }
}

// The expedition is committed at authorization, before a ship may have to wait for
// a launch window. Transit supplies and the ship's own hardware are not unloaded.
export function fundExpedition(
  w: World,
  f: Faction,
  origin: Base,
  route: Route,
  passengers: number,
  ringMass = 0,
  destination?: Base,
  minDays = 360,
) {
  const booking = colonyYard(w, origin, f)
  if (!booking || route.depart < booking.ready) return null
  let { yard, ready } = booking
  let retried = false
  const robotic = passengers === 0
  const units = passengers / 1000
  const outlook = robotic
    ? mineOutlook(w, f, route.to, localTech(origin, f))
    : undefined
  if (outlook && !outlook.viable) return null
  const core = outlook?.core || undefined
  const kit = settlerKit(passengers) + (outlook?.works ?? 0)
  const plan =
    destination?.status === 'abandoned' &&
    !robotic &&
    !destination.ring &&
    !w.returnStudy
      ? reopening(destination, f, route.arrive - w.day, passengers)
      : undefined
  if (plan) minDays = Math.max(minDays, plan.minDays)
  const repairCargo =
    plan?.material ??
    (destination && destination.damage >= 0.62
      ? 7 * monthlyRepairBill(destination, f)
      : 0)
  const equipment: [number, number][] = [[material, kit + repairCargo]]
  if (core) equipment.push([rods, core])
  let nutrientCargo = seedCargo(origin, passengers)
  if (nutrientCargo) equipment.push([nutrientItem, nutrientCargo])

  const flight = route.arrive - route.depart
  const preview =
    (!destination || plan) && !robotic && !ringMass && flight > 360
      ? outline(
          w,
          f,
          'colony',
          route.to,
          '',
          passengers,
          flight,
          undefined,
          localTech(origin, f),
        ).b
      : undefined
  const tanks = destination?.reserves ?? preview?.reserves
  const estimate = (quantity: number) =>
    preview &&
    landingStores(
      preview,
      flight,
      quantity,
      monthlyMaintenance(preview, f),
      plan ? 30 * plan.months : 0,
    )
  const required = estimate(0)
  const provisioned = nutrientCargo ? estimate(nutrientCargo) : required
  for (const days of [840, 600, 360]) {
    if (days < minDays) break
    const cargo = empty()
    for (const r of resources)
      cargo[r] =
        days * (robotic ? miningDemand[r] : units * data.resources[r].demand)
    if (plan)
      for (const r of resources) cargo[r] += plan.months * plan.upkeep[r]
    // Keep the longest provisions possible. If the extra load cannot
    // be financed or launched, retender without it before cutting food.
    for (;;) {
      const floor = nutrientCargo ? provisioned : required
      if (floor && tanks) {
        // Food over the fresh store limit is preserved on landing. Other
        // supplies cannot exceed the port's actual tank capacity.
        if (
          floor.energy > tanks.energy ||
          floor.water > tanks.water ||
          floor.fuel > tanks.fuel
        ) {
          if (!nutrientCargo) return null
          nutrientCargo = 0
          equipment.pop()
          continue
        }
        for (const r of resources)
          cargo[r] = Math.max(
            days * units * data.resources[r].demand +
              (plan ? plan.months * plan.upkeep[r] : 0),
            floor[r],
          )
      }
      const freight = equipment.reduce(
        (n, [i, x]) => n + x * products[i].mass,
        0,
      )
      const quote = (yard: Base) =>
        costForLeg(f, route, 'colony', {
          cargo,
          payloadMass: payload(cargo) + freight,
          passengers,
          port: origin,
          yard,
          orbit: !!origin.ring || origin.kind === 'station',
          hullMass: ringMass ? ringMass + 480 + passengers : undefined,
        })
      let cost = quote(yard)
      // A standard hull can fit where the actual mission cannot. Requote
      // once, with each yard's own assembly efficiency, before spending.
      if (!retried && !canBuild(yard, cost.metal)) {
        retried = true
        const next = colonyYard(w, origin, f, {
          skip: yard,
          latest: route.depart,
          mass: (y) => quote(y).metal,
        })
        if (next) {
          yard = next.yard
          ready = next.ready
          cost = quote(yard)
        }
      }
      const total = combine(cargo, cost)
      // A smaller country can finance a mission, but must not spend the
      // origin's own life support or the last materials needed for repairs.
      const unsafe =
        origin.kind === 'colony' &&
        resources.some(
          (r) =>
            origin.stock[r] + (r === 'food' ? pantry(origin) : 0) - total[r] <
            origin.reserves[r] * (r === 'metal' || r === 'fuel' ? 0.15 : 0.25),
        )
      if (
        unsafe ||
        !commission(yard, cost.metal, ready, () =>
          buyExpedition(
            w,
            f.id,
            total,
            cost.metal,
            missionPrice(yard, cost.metal),
            equipment,
            origin,
            yard,
          ),
        )
      ) {
        if (!nutrientCargo) break
        equipment.pop()
        nutrientCargo = 0
        retried = false
        continue
      }
      return {
        ready,
        cargo,
        cost,
        kit,
        repairCargo,
        nutrientCargo,
        core,
        colonyChance: successProbability(f, origin, route, days),
      }
    }
  }
  return null
}

// All inputs are evaluated once. A mid-flight discovery cannot change an
// already launched ship's hardware or the forecast displayed in its log.
export function successProbability(
  f: Faction,
  origin: Base,
  route: Route,
  days: number,
) {
  const surfaceRisk = hazards[route.to]?.risk ?? 0.25
  const travelRisk = Math.min(
    0.21,
    Math.log1p((route.arrive - route.depart) / YEAR) * 0.073,
  )
  const storesRisk = clamp((840 - days) / 2000, 0.24)
  const supplyRisk =
    0.06 * (1 - clamp(origin.stock.energy / origin.reserves.energy, 1)) +
    0.18 * origin.damage
  const mitigation =
    settlement(route.to, f) === 'mine'
      ? 0.035 * (localTech(origin, f).mining - 1) +
        0.018 * (localTech(origin, f).propulsion - 1)
      : 0.027 * (localTech(origin, f).life - 1) +
        0.018 * (localTech(origin, f).terraform - 1) +
        0.009 * (localTech(origin, f).mining - 1)
  return clamp(
    1 - surfaceRisk - travelRisk - storesRisk - supplyRisk + mitigation,
    0.98,
    0.15,
  )
}

const hazards: Record<string, { risk: number; reason: string }> = {
  moon: { risk: 0.14, reason: '月の微細な砂で気密装置が故障' },
  mars: { risk: 0.19, reason: '砂嵐で着陸船が遭難' },
  venus: { risk: 0.29, reason: '硫酸の雲で浮遊施設の外壁が腐食' },
  mercury: { risk: 0.31, reason: '太陽熱で遮熱板が損壊' },
  ...satelliteHazards,
  pluto: { risk: 0.39, reason: '極寒で発電設備が停止' },
}

export function landingFailed(w: World, s: Ship, route: Route) {
  // Flights in pre-risk saves have already been funded under the old rules.
  const chance = shipNumber(s, 'colonyChance')
  if (chance === undefined || roll(w) < chance) return false
  if (w.returnStudy && !s.unmanned && !s.ring) {
    const stats = region(w.returnStudy, s.ownerId, route.to)
    stats.failed++
    stats.lost += shipNumber(s, 'passengers')
  }
  const foodDays =
    shipNumber(s, 'passengers') > 0
      ? (s.cargo.food * 1000) / (shipNumber(s, 'passengers') * data.resources.food.demand)
      : 0
  const reason = s.unmanned
    ? (hazards[route.to]?.reason ?? '無人建設システムが停止')
    : foodDays < 700
      ? '補給不足で生命維持設備が停止'
      : route.arrive - route.depart > YEAR && roll(w) < 0.35
        ? '長期航行で酸素再生装置が故障'
        : (hazards[route.to]?.reason ?? '着陸装置が故障')
  const f = w.factions[s.ownerId]
  const capital = w.bases[f.capitalId]
  capital.unrest = clamp(capital.unrest + 6)
  // After investigating a failed landing, review viability once. A new
  // expedition still needs a free slot, a solvent yard, crews and supplies.
  f.landingReview = w.day + 90
  record(
    w,
    'crisis',
    f.name +
      'の' +
      bodyNames[route.to] +
      '開拓が失敗。' +
      reason +
      (s.unmanned ? 'し、無人建設船と資材を喪失' : 'し、移民船と物資を喪失'),
    [f.id, s.id],
    route.to,
  )
  return true
}
