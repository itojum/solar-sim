import type { Base } from './types'
import { reactorFuel } from './grid'

// A block fixes daily dispatch rates, never inventory. The first shift must
// have run at full load and ended at the same battery charge it started with.
export type OperationBatch = {
  next: number
  until: number
  daylight?: number
  light: number
  energy: number
  food: number
  waterDemand: number
  powerDemand: number
  foodDemand: number
  fuelDemand: number
  water: number
  power: number
  fuel: number
  meals: number
  population: number
}

export function batchDays(b: Base, day: number) {
  if (
    b.orbitalLink?.crew ||
    !b.grid ||
    b.blockade ||
    b.damage > 0 ||
    day - (b.settledAt ?? b.founded) < 360 ||
    (b.kind === 'colony' && b.status !== 'stable') ||
    (b.cycles?.oxygenCoverage ?? 1) < 1 ||
    (b.basicCoverage ?? 1) < 0.99 ||
    b.stock.water < b.reserves.water * 0.35 ||
    b.stock.energy < b.reserves.energy * 0.35 ||
    b.stock.fuel < b.reserves.fuel * 0.35 ||
    (!b.unmanned && b.stock.food < b.reserves.food * 0.35)
  )
    return 1
  return b.unmanned ? 10 : b.population >= 1000000 ? 7 : 3
}

export function resumeBatch(b: Base, day: number, plan: OperationBatch) {
  const g = b.grid,
    s = b.stock
  if (
    b.orbitalLink?.crew ||
    !g ||
    day !== plan.next ||
    day > plan.until ||
    b.blockade ||
    b.damage > 0 ||
    (b.kind === 'colony' && b.status !== 'stable') ||
    (b.cycles?.oxygenCoverage ?? 1) < 1 ||
    s.water !== plan.water ||
    s.energy !== plan.power ||
    s.fuel !== plan.fuel ||
    s.food !== plan.meals ||
    b.population !== plan.population ||
    b.weather.daylight !== plan.daylight ||
    day - g.lastDistance >= 30 ||
    Math.abs(b.energyDelta - plan.light) > b.normalEnergy * 0.08 ||
    Math.abs(b.foodDelta - plan.food) > b.normalFood * 0.08 ||
    s.water < g.feed + 0.04 * b.reserves.water ||
    s.fuel < g.fuel + 0.1 * b.reserves.fuel
  )
    return false
  const rods = reactorFuel(b, g)
  if (g.nuclear < rods) return false
  s.water -= g.feed
  s.fuel -= g.fuel
  g.nuclear -= rods
  const c = b.cycles
  if (c) {
    s.energy -= c.powerInput
    s.water += c.recycled - c.waterInput
  }
  b.energyDelta = plan.energy
  b.foodDelta = plan.food
  b.production = Math.max(0, b.normalProduction + plan.energy + plan.food)
  return true
}
