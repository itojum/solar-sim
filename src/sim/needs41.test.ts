import { it, expect } from 'vitest'
import { relationKey } from './core'
import { diffuse, ordersFor } from './households'
import { createWorld, step } from './index'
import { domestic } from './products'
import { networkServices, serviceOutput } from './services'

function fixture() {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  return w
}

it('settles foreign service sales exactly once and stops under embargo', () => {
  const w = fixture()
  const a = w.bases.b0,
    b = w.bases.b1
  const key = relationKey(a.ownerId, b.ownerId)
  w.relations[key] = 80
  a.businesses!.情報通信.workers = a.population
  a.businesses!.情報通信.trainedLimit = a.population
  a.businesses!.情報通信.payroll = 0
  b.businesses!.情報通信.workers = 0
  const x = a.serviceMarket!.情報通信,
    y = b.serviceMarket!.情報通信
  // Isolate household exports from the previous month's settled business orders.
  for (const base of [a, b])
    for (const market of Object.values(base.serviceMarket!))
      delete market.clients
  x.price = y.price
  networkServices([a, b], w)
  expect(x.exports).toBeGreaterThan(0)
  expect(x.exports).toBe(y.imports)
  expect(x.remoteOut).toBeLessThanOrEqual(x.capacity - x.served)
  expect(serviceOutput(a) + serviceOutput(b)).toBeCloseTo(
    a.serviceSales! + b.serviceSales!,
    4,
  )
  w.relations[key] = -100
  networkServices([a, b], w)
  expect(x.exports).toBe(0)
  expect(y.imports).toBe(0)
})

it('diffuses installed automation gradually and loses expertise without communication', () => {
  const a = fixture().bases.b0
  const h = a.households!
  h.spillover = 0
  for (const x of Object.values(a.equipment!)) x.levels.automation = 5
  for (const m of Object.values(a.serviceMarket!)) m.served = m.need
  diffuse(a, h)
  const first = h.spillover
  expect(first).toBeGreaterThan(0)
  expect(first).toBeLessThan(1)
  a.serviceMarket!.情報通信.served = 0
  diffuse(a, h)
  expect(h.spillover).toBeLessThan(first)
})

it('substitutes discretionary demand with rising relative clothing prices', () => {
  const b = fixture().bases.b0
  for (const g of b.households!.groups) {
    g.savings = g.population * 0.5
    g.wages = g.population * 0.12
  }
  const ratio = () => {
    ordersFor(b, domestic, b.population / 1000)
    return b.households!.clothingOrder! / b.households!.preparedOrder!
  }
  const initial = ratio()
  b.plant!.price[30] *= 2
  expect(ratio()).toBeLessThan(initial)
})
