import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { found } from './economy'
import {
  farmInquiry,
  seedCargo,
  recoveredShare,
  nutrientCoverage,
} from './nutrients'
import { operateSupply, planSupply } from './localSupply'

it('leaves the port target untouched and bounds the cargo by passengers', () => {
  const b = coldWorld(168).bases.b0,
    p = b.plant!
  p.target[20] = 9
  p.stock[20] = 8
  expect(seedCargo(b, 1000)).toBe(0)
  p.stock[20] = 9.25
  expect(seedCargo(b, 1000)).toBe(0.25)
  expect(seedCargo(b, 100)).toBeCloseTo(0.078)
  expect(seedCargo(b, 0)).toBe(0)
})
it('does not treat an empty order book as full nutrition', () => {
  expect(nutrientCoverage(0, 10)).toBe(0)
  expect(nutrientCoverage(0.325, 10)).toBe(0.5)
  expect(nutrientCoverage(1, 10)).toBe(1)
})
it('uses treated water with a real processing cost only while fertilizer is scarce', () => {
  const w = coldWorld(168),
    f = w.factions.f0,
    b = found(w, f, 'colony', 'callisto', '農場', 10000)
  const c = b.cycles!
  c.fertilizer = 0
  c.recycled = 0
  expect(recoveredShare(b, 4)).toBe(0)
  b.stock.energy = b.reserves.energy
  c.recycled = 10
  expect(recoveredShare(b, 4)).toBeCloseTo(0.6)
  c.fertilizer = 0.95
  expect(recoveredShare(b, 4)).toBeCloseTo(0.05)
  b.stock.energy = 0
  expect(recoveredShare(b, 4)).toBe(0)
  b.stock.energy = b.reserves.energy
  f.tech.life = 4
  b.local!.levels.life = 4
  delete b.equipment
  c.fertilizer = 1
  planSupply(b, f)
  const previous = c.farmPower
  b.normalFood = 10
  b.foodDelta = 0
  c.fertilizer = 0
  planSupply(b, f)
  expect(c.recoveredNutrients).toBeGreaterThan(0)
  c.extracted = c.fuel = 0
  operateSupply(b, c, 0, 0)
  expect(c.powerInput).toBeGreaterThan(10 * previous)
})

it('advertises missing inputs for staffed farms without placing a purchase', () => {
  const w = coldWorld(168),
    b = found(w, w.factions.f0, 'colony', 'callisto', '農場', 10000)
  b.balance.food = -1
  b.businesses = {
    農場: {
      state: '稼働',
      rate: 1,
      profit: 0,
      reserves: 1,
      losses: 0,
      reason: '営農',
    },
  }
  const shop = b.businesses.農場
  const initial = b.plant!.stock[20]
  shop.workers = 10
  expect(farmInquiry(b, 100)).toBeCloseTo(0.65)
  b.cycles!.recoveredNutrients = 0.5
  expect(farmInquiry(b, 100)).toBeCloseTo(0.325)
  shop.workers = 0
  expect(farmInquiry(b, 100)).toBe(0)
  expect(b.plant!.stock[20]).toBe(initial)
})
