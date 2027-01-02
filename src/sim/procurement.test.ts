import { expect, it } from 'vitest'
import { award, governmentBids, releaseWarrants } from './procurement'
import { createWorld, step } from './index'
import { manufacture } from './products'

it('limits public purchases to the correct appropriation, with no orders without a buyer', () => {
  const w = createWorld(77)
  const b = w.bases.b0,
    p = b.plant!
  delete p.warrant
  const demand = new Float64Array(40)
  demand[33] = demand[37] = 1000
  governmentBids(p, demand)
  expect(demand[33] + demand[37]).toBe(0)
  award(b, 50, 120)
  demand[33] = demand[37] = 1000
  governmentBids(p, demand)
  // Construction takes at most three quarters of the civil appropriation.
  expect(demand[33] * p.price[33]).toBeCloseTo(63)
  expect(demand[37] * p.price[37]).toBeCloseTo(35)
})
it('records only actual deliveries, separates capital goods and releases unspent funds', () => {
  const w = createWorld(77)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0,
    p = b.plant!,
    f = w.factions[b.ownerId]
  f.budget!.reserves += 200
  const before = f.budget!.reserves
  award(b, 50, 120)
  manufacture(b, f, p, false)
  const paid = p.publicOrders!
  expect(paid).toBeGreaterThan(0)
  expect(paid).toBeLessThanOrEqual(119.00001)
  expect((p.warrant!.civil ?? 0) + (p.warrant!.delivered ?? 0)).toBeCloseTo(
    paid,
  )
  expect(p.privateOrders!).toBeGreaterThanOrEqual(0)
  releaseWarrants(w)
  expect(f.budget!.reserves).toBeCloseTo(before - paid)
  releaseWarrants(w)
  expect(f.budget!.reserves).toBeCloseTo(before - paid)
})
