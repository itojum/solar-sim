import { engine as wasm } from '../wasm/engine'
import { pantry } from './spoilage'
import { environments } from '../data/environments'
import { systemOf, type Route } from '../orbit'
import { orbitalRadius } from '../orbit/kepler'
import { cruiseLimit } from '../orbit/drive'
import { resources, resourceNames, bodies, YEAR, dvLimit } from './core'
import { conditions, settlement } from './environment'
import type { Base, Faction, Resource, Goods } from './types'

export function surplusRate(b: Base, r: Resource, today = true) {
  const weather =
    r === 'food' ? b.foodDelta : r === 'energy' ? b.energyDelta : 0
  return b.balance[r] + (today ? weather : 0) - (b.maintenance?.[r] ?? 0) / 30
}

// Demand rises before stocks hit zero. Shortage covers one year of expected
// losses, capped at a complete store. Avoid treating absent mine food as a need.
export function shortage(b: Base, r: Resource, days = YEAR) {
  if (r === 'food' && b.unmanned) return 0
  const held = b.stock[r] + (r === 'food' ? pantry(b) : 0)
  return Math.min(
    1,
    Math.max(
      0,
      1 -
        (held + Math.min(0, surplusRate(b, r, false)) * days) /
          Math.max(1, b.reserves[r] * (1 + 0.2 * (b.institutions?.risk ?? 0))),
    ),
  )
}

// Cheap screening by minimum radial separation. Lambert windows and actual
// prices determine the final choice, without solving every possible pair.
export function separation(from: string, to: string) {
  return Math.abs(orbitalRadius(from) - orbitalRadius(to))
}

// A small port may equip a compact habitat module rather than a mass
// migration. Leave enough working-age residents at home to maintain it.
export const pioneerCrew = 120
export const emigrationLimit = 0.06
export function canStage(b: Base) {
  return (
    !b.unmanned && !b.blockade && b.population * emigrationLimit >= pioneerCrew
  )
}

export function frontierNeed(homes: Base[], priority?: number[]) {
  const need = resources.map((_, i) => priority?.[i] ?? 0)
  for (const b of homes) {
    if (b.kind === 'station' || b.status === 'abandoned' || b.status === 'evacuating')
      continue
    for (let i = 0; i < resources.length; i++)
      need[i] = Math.max(need[i], shortage(b, resources[i]))
  }
  return need
}

export function rankFrontier(
  f: Faction,
  homes: Base[],
  destinations: string[],
  occupied: Record<string, number>,
  need = frontierNeed(homes),
) {
  const active = homes.filter(
    (b) => b.status !== 'abandoned' && b.status !== 'evacuating',
  )
  const sites = new Set(active.map((b) => systemOf(b.bodyId)))
  const staffed = active.filter(canStage)
  return destinations
    .map((to) => {
      const deposits = bodies[to].yield
      const local = sites.has(systemOf(to))
      const environment = environments[to]
      const reachable = Math.min(
        ...staffed.map((b) => separation(b.bodyId, to)),
      )
      const civilian = settlement(to, f) === 'colony'
      const habitat = conditions[to].capacityRatio
      if (wasm?.world && Number.isFinite(reachable)) {
        const result = wasm.world.run(
          6,
          [
            ...deposits,
            ...need,
            f.tech.energy,
            f.tech.life,
            f.tech.mining,
            f.tech.navigation ?? 1,
            +civilian,
            habitat,
            f.values.expansion,
            environment.radiation,
            environment.activity,
            environment.temp,
            +local,
            f.values.trade,
            occupied[to] ?? 0,
            bodies[to].slots,
            f.values.military,
            reachable,
          ],
          2,
        )
        return {
          to,
          score: result[0],
          purpose:
            (local ? '補給網の拡張' : '新航路の開設') +
            '・' +
            resourceNames[resources[result[1]]] +
            'の確保',
        }
      }
      const output = deposits.map(
        (yieldRatio, i) => Math.max(0, yieldRatio - 0.9) * (0.35 + 2 * need[i]),
      )
      const resource = resources[output.indexOf(Math.max(...output))]
      const extraction =
        Math.max(...output) + 0.22 * output.reduce((sum, x) => sum + x, 0)
      // Evaluate the same power and recycling capabilities the expedition
      // will actually install, especially on cold, dim outer moons.
      const energy = deposits[2] + 0.19 * Math.max(0, f.tech.energy - 2)
      const food =
        deposits[3] + 0.11 * (f.tech.life - 1) * Math.max(0, 1 - deposits[3])
      const settlementValue = civilian
        ? habitat * (0.25 + f.values.expansion / 200) +
          Math.min(deposits[0], energy, food)
        : 0.12 * f.tech.mining
      const supplyBurden =
        Math.max(0, 1 - energy) * 0.6 +
        Math.max(0, 1 - food) * (civilian ? 0.45 : 0)
      const hazards =
        0.1 * environment.radiation +
        0.055 * environment.activity +
        Math.max(0, -environment.temp - 80) / 360
      const support = local ? 0.7 + f.values.trade / 240 : 0
      const rivalry =
        (((occupied[to] ?? 0) / bodies[to].slots) * (f.values.military - 70)) /
        100
      const score =
        1 +
        extraction +
        settlementValue +
        support +
        rivalry -
        supplyBurden -
        hazards -
        0.16 *
          Math.log1p(reachable) *
          (1 - 0.08 * ((f.tech.navigation ?? 1) - 1))
      const purpose =
        (local ? '補給網の拡張' : '新航路の開設') +
        '・' +
        resourceNames[resource] +
        'の確保'
      return { to, score, purpose }
    })
    .sort((a, b) => b.score - a.score)
}

export function deliveryValue(
  target: Base,
  cargo: Goods,
  cost: Goods,
  route: Route,
  f: Faction,
  day: number,
) {
  const lead = route.arrive - day
  let value = 0,
    expense = 0
  for (const r of resources) {
    const deficit = shortage(target, r, lead + 90)
    value += cargo[r] * (0.04 + 2 * deficit + 2 * deficit ** 3)
    expense += cost[r] * (r === 'fuel' ? 1.65 : r === 'energy' ? 0.5 : 1)
  }
  // Capital is committed through launch waiting and flight. Even fully
  // fundable orders are rejected if expected delivered value is negative.
  return (
    value /
      (1 +
        (0.24 * lead) / YEAR +
        (0.18 * route.dv) /
          (route.cruise ? cruiseLimit(route.cruise.level) : dvLimit(f))) -
    expense
  )
}
