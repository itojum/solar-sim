import * as jobFields from './workplaceColumns'
import { retail } from './cpi'
import data from '../data/economy.json'
import type { Base } from './types'

export const nutrientItem = 20
// Existing workshop coefficient, per thousand installed units per closing.
export const nutrientRate = 0.065

export function seedCargo(origin: Base, passengers: number) {
  const p = origin.plant
  if (!p || passengers <= 0) return 0
  // Do not draw down the port's own target. One year bridges the initial
  // ramp up, with subsequent orders still going through the local market.
  return Math.min(
    (12 * nutrientRate * passengers) / 1000,
    Math.max(0, p.stock[nutrientItem] - p.target[nutrientItem]),
  )
}

export function nutrientCoverage(purchased: number, lines: number) {
  return lines > 0 ? Math.min(1, purchased / (nutrientRate * lines)) : 0
}

// Recycle dissolved nutrients in the farm loop rather than creating
// tradable fertilizer. The preceding water run bounds recoverable inflow.
export function recoveredShare(b: Base, life: number) {
  const c = b.cycles
  if (
    !c ||
    b.unmanned ||
    b.kind !== 'colony' ||
    life < 2 ||
    c.fertilizer >= 1 ||
    c.recycled <= 0 ||
    b.stock.energy <= 0.1 * b.reserves.energy
  )
    return 0
  const scale = Math.max(0.02, b.industry ?? b.population / 1000)
  return Math.min(
    1 - c.fertilizer,
    Math.min(0.75, 0.15 * life),
    c.recycled / (scale * data.resources.water.demand * retail[0]),
  )
}

// Unfunded need is a market signal, never a purchase. Let traders and
// pilot factories see one crop cycle without bidding for idle fields.
export function farmInquiry(b: Base, lines: number) {
  const c = b.cycles
  if (
    !c ||
    b.unmanned ||
    b.kind !== 'colony' ||
    b.balance.food >= 0 ||
    !b.facilities[3]?.level ||
    !jobFields.workers(b.businesses?.[b.facilities[3].type])
  )
    return 0
  return (
    nutrientRate *
    Math.min(lines, b.population / 1000) *
    Math.max(0, 1 - (c.recoveredNutrients ?? 0))
  )
}
