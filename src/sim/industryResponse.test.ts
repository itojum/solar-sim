import { expect, it } from 'vitest'
import { createWorld } from './index'
import { basicRate } from './basicCatalog'
import { refresh } from './economy'
import { recruit, retrain } from './labor'
import { regionalPrice } from './regionalPrice'

it('rehires miners for a profitable shortage, then binds at the trained crew', () => {
  const w = createWorld(168),
    b = w.bases.b0,
    f = w.factions[b.ownerId],
    p = b.plant!,
    x = b.businesses!.採掘場
  const removed = x.workers!
  b.labor!.employed -= removed
  b.labor!.unemployed += removed
  x.workers = 0
  x.profit = x.reserves = 1e9
  x.revenue = 2e9
  x.rate = 1
  x.state = '稼働'
  b.stock.metal = p.stock[1] = 0
  p.forecast![1] = 1e10
  p.price[1] = 200
  p.productionCost![1] = 2
  refresh(b, f)
  expect(p.plan![1]).toBe(0)
  const engineers = b.academy!.engineers
  retrain(b, 100)
  expect(b.academy!.engineers).toBeGreaterThan(engineers)
  recruit(b, 1)
  refresh(b, f)
  expect(x.hired).toBeGreaterThan(0)
  expect(p.plan![1]).toBeGreaterThan(0)
  const production = basicRate(b, 1)
  x.trainedLimit = 0
  expect(basicRate(b, 1)).toBeLessThan(production)
})
it('uses a bounded upward price revision only when metal is scarce', () => {
  const p = createWorld(168).bases.b0.plant!
  p.target[1] = 10
  p.stock[1] = 10
  p.price[1] = 5
  if (p.freight) p.freight[1] = 0
  const full = regionalPrice(p, 1, 5)
  p.stock[1] = 0
  const empty = regionalPrice(p, 1, 5)
  expect(empty).toBeGreaterThan(full)
  expect(empty).toBeLessThanOrEqual(5 * 1.38 + 1e-9)
})
