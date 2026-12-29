import { expect, it } from 'vitest'
import { createWorld } from './index'
import {
  monthlyMaintenance,
  operateFacilities,
  repairSites,
  repairUnits,
} from './facilities'
import { material } from './materialId'

it('restarts a destroyed grid only with a paid maintenance crew and material', () => {
  const w = createWorld(168),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  b.damage = 1
  b.stock.energy = 0
  b.plant!.stock[material] = 0
  operateFacilities(w, b, f)
  repairSites(b, f)
  expect(b.maintenancePaid).toBe(0)
  expect(b.damage).toBe(1)
  for (const supplied of [false, true]) {
    w.day += 30
    b.stock.energy = monthlyMaintenance(b, f).energy
    b.plant!.stock[material] = supplied ? repairUnits(b, f) : 0
    operateFacilities(w, b, f)
    repairSites(b, f)
    expect(b.stock.energy).toBeCloseTo(0)
    expect(b.plant!.stock[material]).toBeCloseTo(0)
    expect(b.damage).toBeCloseTo(supplied ? 0.97 : 1)
  }
})
