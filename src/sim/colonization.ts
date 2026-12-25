import { localTech } from './localTech'
import { commission, readyDay } from './missionYard'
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

// The expedition is committed at authorization, before a ship may have to wait for
// a launch window. Transit supplies and the ship's own hardware are not unloaded.
export function fundExpedition(
  w: World,
  f: Faction,
  origin: Base,
  route: Route,
  passengers: number,
  ringMass = 0,
) {
  const ready = readyDay(w, origin, f, 'colony')
  if (!ready || route.depart < ready) return null
  const robotic = passengers === 0
  const units = passengers / 1000
  const kit = settlerKit(passengers)
  for (const days of [840, 600, 360]) {
    const cargo = empty()
    for (const r of resources)
      cargo[r] =
        days * (robotic ? miningDemand[r] : units * data.resources[r].demand)
    const cost = costForLeg(f, route, 'colony', {
      cargo,
      payloadMass: payload(cargo) + kit * products[material].mass,
      passengers,
      port: origin,
      orbit: !!origin.ring || origin.kind === 'station',
      hullMass: ringMass ? ringMass + 480 + passengers : undefined,
    })
    const total = combine(cargo, cost)
    // A smaller country can finance a mission, but must not spend the
    // origin's own life support or the last materials needed for repairs.
    if (
      origin.kind === 'colony' &&
      resources.some(
        (r) =>
          origin.stock[r] - total[r] <
          origin.reserves[r] * (r === 'metal' || r === 'fuel' ? 0.15 : 0.25),
      )
    )
      continue
    if (
      !commission(origin, cost.metal, ready, () =>
        buyExpedition(
          w,
          f.id,
          total,
          cost.metal,
          missionPrice(origin, cost.metal),
          kit,
          origin,
        ),
      )
    )
      continue
    return {
      cargo,
      cost,
      kit,
      colonyChance: successProbability(f, origin, route, days),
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
  if (s.colonyChance === undefined || roll(w) < s.colonyChance) return false
  const foodDays =
    s.passengers > 0
      ? (s.cargo.food * 1000) / (s.passengers * data.resources.food.demand)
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
