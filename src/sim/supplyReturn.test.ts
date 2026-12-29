import { expect, it } from 'vitest'
import { createWorld } from './index'
import { found } from './economy'
import { reviewSupply } from './supplyReturn'

function fixture() {
  const w = createWorld(168)
  const b = found(w, w.factions.f0, 'colony', 'mars', '試験', 10000)
  b.plant = structuredClone(w.bases.b0.plant!)
  const p = b.plant!
  p.used.fill(0)
  p.price.fill(5)
  p.unitCost!.fill(1)
  const c = b.cycles!
  b.reserves.water =
    b.reserves.energy =
    b.reserves.food =
    b.reserves.fuel =
      1000
  b.stock.water = b.stock.food = b.stock.fuel = 1000
  b.stock.energy = 180
  b.normalFood = 10
  c.fuel = 0
  c.farm = '循環型水耕'
  return { b, c }
}
it('can fall back to passive farming and return when water is scarce without spending stores in the quote', () => {
  const { b, c } = fixture()
  reviewSupply(b, c, 4, 0.8, 0.5, true)
  expect(c.farm).toBe('温室栽培')
  expect(c.farmSetup).toBe(true)
  expect(b.stock.energy).toBe(180)
  b.stock.energy = 1000
  b.stock.water = 150
  reviewSupply(b, c, 4, 0.8, 0.5, true)
  expect(c.farm).toBe('循環型水耕')
  reviewSupply(b, c, 4, 0.8, 0.5, true)
  expect(c.farmSetup).toBe(false)
})
it('protects low fuel stores and never assumes a native feedstock where none exists', () => {
  const { b, c } = fixture()
  c.electrolysis = true
  b.normalFood = 0
  c.fuel = 10
  b.stock.fuel = 80
  reviewSupply(b, c, 4, 0.8, 0.5, true)
  expect(c.electrolysis).toBe(true)
  b.stock.fuel = 1000
  reviewSupply(b, c, 4, 0.8, 0.5, true)
  expect(c.electrolysis).toBe(false)
  reviewSupply(b, c, 4, 0.8, 0, true)
  expect(c.electrolysis).toBe(true)
})

it('does not restart lights at the same reserve level where they were stopped', () => {
  const { b, c } = fixture()
  c.farm = '人工光栽培'
  c.farmPower = 0.31
  b.stock.energy = 240
  b.plant!.price[2] = 0.1
  b.plant!.price[0] = 0.1
  b.normalFood = 1
  const review = () => reviewSupply(b, c, 3, 0.4, 0.5, true)
  review()
  expect(c.farm).toBe('人工光栽培')
  b.stock.energy = 190
  review()
  expect(c.farm).toBe('温室栽培')
  b.stock.energy = 260
  review()
  expect(c.farm).toBe('温室栽培')
  b.stock.energy = 310
  review()
  expect(c.farm).toBe('人工光栽培')
})
