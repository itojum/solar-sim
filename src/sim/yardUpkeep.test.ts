import { expect, it } from 'vitest'
import { createWorld } from './index'
import { equipmentUpkeep, maintenanceUnits } from './facilities'

// Upkeep per unit follows the population, so the dock's share has to shrink
// for its bill to stay the same.
it('charges a dry dock the same upkeep in a town of 20,000 and a city of a billion', () => {
  const w = createWorld(2026)
  const b = w.bases.b0
  const bill = (people: number) => {
    b.population = people
    return equipmentUpkeep(b, 5) * people
  }
  expect(bill(1e9)).toBeCloseTo(bill(2e4), 6)
  expect(bill(1000)).toBeLessThan(bill(2000))
  b.population = 1e9
  expect(equipmentUpkeep(b, 5) / maintenanceUnits(b)).toBeLessThan(1e-5)
  // A robotic dock serves itself at full scale whatever the census says.
  b.unmanned = true
  expect(equipmentUpkeep(b, 5)).toBeGreaterThan(1.7)
})
