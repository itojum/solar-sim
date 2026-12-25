import { build, operateFacilities } from './facilities'
import { buildFactory } from './industrialPolicy'
import { material } from './materialId'
import type { Base, Faction, World } from './types'

// Test fixture: a site whose market is full of building material and whose
// public works appropriation covers every bill.
export function supplySite(b: Base) {
  const p = b.plant!
  p.stock[material] = 1e12
  p.buildGrant = 1e15
  p.warrant = { owner: b.ownerId, arms: 0, works: 1e15 }
}
// One month of upkeep, planning and construction, without the market between.
export function buildMonth(w: World, b: Base, f: Faction) {
  operateFacilities(w, b, f)
  buildFactory(w, b, f)
  build(w, b, f)
}
// A treasury and a port that can pay for and equip any expedition.
export function fundSettlers(f: Faction, b: Base) {
  f.budget = { ...f.budget, reserves: 1e18 } as NonNullable<Faction['budget']>
  b.plant!.stock[material] = 1e12
}
