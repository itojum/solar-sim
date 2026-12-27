import { expect, it } from 'vitest'
import { coldWorld, createWorld } from './index'
import { productionMonth } from './accounts'
import { updateMarkets } from './market'
import { products } from './products'
import { surfaceStores } from './region'
import { localQuote } from './planning'

function region(w: ReturnType<typeof createWorld>) {
  const b = w.bases.b0
  return surfaceStores(w, b.ownerId, b.bodyId)
}

function forecast(w: ReturnType<typeof createWorld>, i: number) {
  return region(w).reduce((n, b) => n + b.plant!.forecast![i], 0)
}

it('plans against one month of contracted shipments and the inputs of local stages', () => {
  const w = coldWorld(51),
    ordered = structuredClone(w)
  const b = ordered.bases.b0,
    i = 28
  b.supplyOrders = Array(40).fill(0)
  b.supplyOrders![i] = 1000
  b.supplyOrders![0] = 2500
  productionMonth(w)
  productionMonth(ordered)
  const p = b.plant!
  expect(forecast(ordered, i) - forecast(w, i)).toBeCloseTo(1000)
  expect(forecast(ordered, 0) - forecast(w, 0)).toBeGreaterThanOrEqual(
    2500 - 1e-5,
  )
  for (const [input, n] of products[i].recipe)
    expect(
      forecast(ordered, input) - forecast(w, input),
    ).toBeGreaterThanOrEqual(1000 * n - 1e-5)
  for (let j = 0; j < 40; j++) {
    expect(p.plan![j]).toBeGreaterThanOrEqual(0)
    if (j >= 5) expect(p.made[j]).toBeLessThanOrEqual(p.plan![j] + 1e-8)
  }
  const without = structuredClone(ordered)
  delete without.bases.b0.supplyOrders
  productionMonth(ordered)
  productionMonth(without)
  expect(forecast(ordered, i) - forecast(without, i)).toBeCloseTo(1000)
})

it('retains consumption trends, responds to inventory and cannot produce from empty inputs', () => {
  const w = createWorld(51),
    high = structuredClone(w),
    fail = structuredClone(w)
  const i = 28
  // A shortage in one city can be filled by another member of the market.
  for (const b of region(fail)) {
    b.supplyOrders = Array(40).fill(1000)
    b.plant!.stock.fill(0)
    for (const r of ['water', 'metal', 'energy', 'food', 'fuel'] as const)
      b.stock[r] = 0
  }
  for (const b of region(w)) {
    const p = b.plant!,
      q = high.bases[b.id].plant!
    q.made[i] = p.made[i] = p.target[i]
    q.stock[i] = 0
  }
  productionMonth(w)
  const before = forecast(w, i)
  high.bases.b0.plant!.used[i] = before * 2
  productionMonth(high)
  productionMonth(fail)
  expect(forecast(high, i)).toBeGreaterThan(before)
  expect(forecast(high, i)).toBeLessThan(before * 2)
  const plan = (world: typeof w) =>
    region(world).reduce((n, b) => n + b.plant!.plan![i], 0)
  expect(plan(high)).toBeGreaterThanOrEqual(plan(w))
  for (const b of region(fail))
    expect(b.plant!.made.every((n) => n === 0)).toBe(true)
})

it('limits monthly supplier price changes, keeps actual freight and same-day repricing idempotent', () => {
  expect(localQuote(10, 100, false)).toBe(12)
  expect(localQuote(10, 100, true)).toBeCloseTo(13.8)
  expect(localQuote(10, 0.01, false)).toBeCloseTo(8.4)
  const w = createWorld(52)
  const old = w.markets!.earth.prices.water
  for (const b of Object.values(w.bases)) {
    b.stock.water *= 0.05
    b.plant!.stockFreight![0] = 17
  }
  w.day += 30
  updateMarkets(w)
  const posted = structuredClone(w.markets!.earth)
  const local = posted.prices.water - posted.freight!.water
  expect(posted.freight!.water).toBeGreaterThan(0)
  expect(local).toBeGreaterThan(old)
  expect(local).toBeLessThanOrEqual(1.38 * old + 1e-8)
  updateMarkets(w)
  expect(w.markets!.earth).toEqual(posted)
})
