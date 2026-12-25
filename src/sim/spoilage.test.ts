import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { economy, refresh } from './economy'
import { products } from './products'
import { foodDays, foodDecay, foodOutlook, storageDecay } from './spoilage'

const month = (daily: number) => 1 - (1 - daily) ** 30

it('spreads the monthly spoilage over the days, with the storage conditions', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  expect(month(foodDecay(b, f))).toBeCloseTo(
    products[3].spoilage * storageDecay(b, f),
  )
  const cold = foodDecay(b, f)
  b.damage = 0.3
  expect(foodDecay(b, f)).toBeGreaterThan(cold)
  b.damage = 0
  b.stock.energy = 0
  expect(foodDecay(b, f)).toBeGreaterThan(2 * cold)
  // A blackout does not change how much a city wants to hold.
  const goal = foodDays(b, f)
  b.stock.energy = 1
  expect(foodDays(b, f)).toBe(goal)
  expect(goal).toBeLessThan(270)
  b.unmanned = true
  expect(foodDecay(b, f)).toBe(0)
})

it('books decayed food as a loss, apart from what residents ate', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    m = b.meter!
  m.made[3] = m.used[3] = m.spoiled = 0
  const before = b.stock.food
  economy(b, w.day)
  const eaten = b.normalFood - b.balance.food
  expect(m.spoiled).toBeGreaterThan(0)
  expect(m.used[3]).toBeCloseTo(eaten + m.spoiled!)
  expect(b.stock.food - before).toBeCloseTo(m.made[3] - m.used[3])
  for (let i = 0; i < 60; i++) step(w)
  const p = b.plant!
  expect(p.spoiled![3]).toBeGreaterThan(0)
  // Households pay for meals, never for what rotted in the store.
  expect(p.unpaid![3]).toBeLessThanOrEqual(p.used[3] - p.spoiled![3] + 1e-6)
})

it('lets an oversized store decay instead of vanishing', () => {
  const w = createWorld(2026),
    b = w.bases.b0
  const held = (b.stock.food = 3 * b.reserves.food)
  economy(b, w.day)
  const left = b.stock.food / held
  expect(left).toBeGreaterThan(0.99)
  expect(left).toBeLessThan(1)
})

it('estimates how long a store lasts when the oldest food is eaten first', () => {
  const { days, lost } = foodOutlook(1000, 2, 0.0025)
  // Same rules, day by day.
  let stock = 1000,
    n = 0,
    rotten = 0
  while (stock > 0) {
    const bad = stock * 0.0025
    rotten += bad
    stock -= bad + 2
    n++
  }
  expect(Math.abs(days - n)).toBeLessThan(2)
  expect(Math.abs(lost - rotten)).toBeLessThan(5)
  expect(foodOutlook(1000, 2, 0)).toEqual({ days: 500, lost: 0 })
  expect(foodOutlook(0, 2, 0.0025).days).toBe(0)
  expect(foodOutlook(1000, 0, 0.0025)).toEqual({ days: Infinity, lost: 1000 })
})

it('plans the food store for the residents present, not for empty seats', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  refresh(b, f)
  const full = b.reserves.food
  b.population /= 2
  refresh(b, f)
  expect(b.reserves.food).toBeCloseTo(full / 2, -3)
})
