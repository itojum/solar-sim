import { processReturn } from './processReturn'
import { it, expect } from 'vitest'
import { createWorld } from './index'
import { newHouseholds } from './households'
import { reclaimDurables } from './scrap'
import {
  chooseSubstrate,
  glassSubstrate,
  substrateGrade,
} from './secondaryInputs'
import { produceGrade, grade } from './quality'
import { products } from './products'
import { layOutWorld } from './shapes'

function plant() {
  const w = createWorld(168),
    b = w.bases.b0,
    p = b.plant!
  b.kind = 'colony'
  b.stock.metal = b.reserves.metal
  b.stock.energy = p.stock[2] = b.reserves.energy = 1000
  b.households = newHouseholds()
  b.households.retiredGoods = 100
  b.businesses!.電子部品工場 = {
    ...b.businesses!.採掘場,
    state: '稼働',
    rate: 1,
    wage: 0.1,
    workers: 20,
    trainedLimit: 20,
    arrears: 0,
  }
  b.equipment!.電子部品工場 = {
    ...b.equipment!.採掘場,
    levels: { ...w.factions[b.ownerId].tech, navigation: 3 },
  }
  p.made[24] = p.made[18] = 0
  p.unitCost![2] = 1
  p.price.fill(1)
  p.target[9] = p.target[18] = 100
  p.stock[9] = p.stock[18] = 0
  p.stock[17] = 100
  return { w, b, p }
}
it('chooses a lower grade substrate only for a costly, delayed or missing resin supply', () => {
  const { b, p } = plant()
  const pick = (level = 3) =>
    chooseSubstrate(p, level, products[24].recipe, glassSubstrate)
  expect(pick(2)).toBe(false)
  expect(pick()).toBe(true)
  p.stock[18] = 100
  expect(pick()).toBe(false)
  p.price[18] = 100
  expect(pick()).toBe(true)
  p.price[18] = 2
  p.stock[18] = 1
  p.resinDays = 30
  expect(pick()).toBe(false)
  p.resinDays = 360
  expect(pick()).toBe(true)
  p.glassBoards = true
  p.stock[24] = 0
  produceGrade(b, p, 24, 2)
  expect(p.quality![24]).toBeCloseTo(grade(b, 24) * substrateGrade)
  p.stock[18] = 100
  p.useTrend![18] = 0
  expect(pick()).toBe(false)
})
it('charges idle shifts and power, then consumes the scrapped stock exactly once', () => {
  const { w, b, p } = plant()
  p.price[18] = p.price[9] = 10
  reclaimDurables(b)
  const s = b.households!.secondary!
  expect(s.copper).toBeCloseTo(0.8)
  expect(s.resin).toBeCloseTo(10)
  expect(p.quality![18]).toBeCloseTo(0.82)
  expect(b.stock.energy).toBeCloseTo(990.4)
  expect(s.cost).toBeCloseTo(9.6 + s.shifts * 0.1)
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  reclaimDurables(copy.bases.b0)
  expect(copy.bases.b0.plant.stock[9]).toBe(p.stock[9])
  expect(copy.bases.b0.households.secondary).toEqual(s)
})
it('requires a margin, labor and local power', () => {
  for (const mode of ['cost', 'labor', 'energy']) {
    const { b, p } = plant()
    if (mode !== 'cost') p.price[9] = p.price[18] = 10
    if (mode === 'labor') b.businesses!.電子部品工場.workers = 0
    if (mode === 'energy') b.stock.energy = 100
    reclaimDurables(b)
    expect(p.stock[9] + p.stock[18]).toBe(0)
  }
})

it('values only deliverable boards and charges setup capacity once', () => {
  const { b, p } = plant()
  p.target[24] = 100
  p.useTrend![24] = 100
  p.stock[24] = p.made[24] = p.made[2] = 0
  p.stock[21] = p.stock[9] = p.stock[17] = 1000
  p.price[24] = 10
  const quote = (change: boolean) =>
    processReturn(b, 24, glassSubstrate, change, substrateGrade)
  expect(quote(true)).toBeGreaterThan(0)
  expect(quote(true) / quote(false)).toBeCloseTo(89 / 90)
  b.stock.energy = 0.4 * b.reserves.energy
  expect(quote(true)).toBe(0)
  expect(p.stock[17]).toBe(1000)
})
