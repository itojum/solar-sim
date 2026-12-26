import { foodCover } from './spoilage'
import { installedTech } from './methods'
import type { Base, Faction } from './types'
import { bodies, clamp } from './core'
import { habitatLimit } from './habitat'
import { resources } from '../data/economy.json'

// Regional production envelopes in units/day. A new parallel factory does
// not create more catchment area, greenhouse space or heat rejection area.
// These are gameplay assumptions, distinct from astronomical measurements.
export function supportLimits(b: Base, f: Faction) {
  if (b.unmanned || b.kind === 'station')
    return { water: Infinity, food: Infinity, energy: Infinity }
  const area = habitatLimit(b, f) / 1000
  const city = b.kind === 'city'
  const terrain = bodies[b.bodyId].yield
  const works = (i: number) =>
    0.45 + 0.11 * Math.min(5, b.facilities[i]?.level ?? 0)
  const water =
    area *
    works(0) *
    (city
      ? 1.9
      : 0.18 + 0.67 * terrain[0] + 0.045 * installedTech(b, 0, f).life)
  const power =
    area *
    works(2) *
    (city
      ? 2.25
      : 0.36 + 0.72 * terrain[2] + 0.085 * (installedTech(b, 2, f).energy ?? 1))
  const farms =
    area *
    works(3) *
    (city
      ? 1.8
      : 0.1 + terrain[3] * (0.72 + 0.08 * installedTech(b, 3, f).terraform))
  return {
    water: water * resources.water.demand,
    energy: power * resources.energy.demand,
    food: farms * resources.food.demand,
  }
}

// Larger settlements approach replacement fertility. A dwindling buffer
// discourages new births before the settlement has to ration daily supplies.
export function familyFormation(b: Base, limit: number) {
  const pressure = b.population / Math.max(1, limit)
  const reserve = Math.min(
    foodCover(b),
    b.stock.water / b.reserves.water,
    b.stock.energy / b.reserves.energy,
  )
  return (
    clamp((reserve - 0.2) / 0.2, 1) /
    (1 + 1.4 * Math.sqrt(pressure) + 0.38 * Math.sqrt(b.population / 1e6))
  )
}
