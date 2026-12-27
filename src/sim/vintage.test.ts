import { expect, it } from 'vitest'
import { coldWorld, createWorld } from './index'
import { YEAR } from './core'
import { surveyBuildings, upkeepFactor } from './vintage'
import { equipmentUpkeep, monthlyMaintenance, repairUnits } from './facilities'
import { homeRepairs } from './building'
import { material } from './materialId'
import { layOutBase } from './shapes'

it('weights new construction without rejuvenating other facilities or counting additions twice', () => {
  const b = coldWorld(2026).bases.b0
  const day = b.founded + 50 * YEAR
  surveyBuildings(b, day)
  const v = b.vintage!
  expect(upkeepFactor(v, v.housing)).toBeCloseTo(1.4)
  const before = equipmentUpkeep(b, 0)
  b.capacity *= 2
  b.facilities[0].level *= 2
  surveyBuildings(b, day)
  surveyBuildings(b, day)
  expect(v.housing.built).toBe(b.founded + 25 * YEAR)
  expect(v.facilities[1].built).toBe(b.founded)
  expect(equipmentUpkeep(b, 0) / before).toBeCloseTo((2 * 1.15) / 1.4)
  b.capacity /= 2
  surveyBuildings(b, day)
  expect(v.housing.built).toBe(b.founded + 25 * YEAR)
  const saved = layOutBase(JSON.parse(JSON.stringify(b)))
  surveyBuildings(saved, day + YEAR)
  surveyBuildings(b, day + YEAR)
  expect(saved.vintage).toEqual(v)
})
it('charges for vacant housing, caps age costs and starts rebuilt docks fresh', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  const p = b.plant!
  p.productionCost![material] = p.price[material] = 10
  b.capacity = b.population
  const full = homeRepairs(b)
  expect(full).toBeGreaterThan(0)
  b.population /= 2
  expect(homeRepairs(b)).toBeCloseTo(full * 0.6, 5)
  const fresh = monthlyMaintenance(b, f).energy
  const repairs = repairUnits(b, f)
  const day = b.founded + 200 * YEAR
  b.facilities[5].level = 0
  surveyBuildings(b, day)
  b.facilities[5].level = 1
  surveyBuildings(b, day)
  const v = b.vintage!
  expect(upkeepFactor(v, v.facilities[5])).toBe(1)
  expect(homeRepairs(b)).toBeCloseTo(full * 0.9, 5)
  expect(monthlyMaintenance(b, f).energy).toBeGreaterThan(fresh)
  expect(repairUnits(b, f)).toBeGreaterThan(repairs)
})
