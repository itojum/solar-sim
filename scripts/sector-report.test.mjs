import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarize } from './sector-report.mjs'
test('keeps annualized flows comparable and counts supplied service only', () => {
  const period = {
    india: 12,
    world: 12,
    total: [0, 0, 0, 0, 0, 12],
    sectors: [12],
    rate: 1e12,
    metal: 50,
    quality: 9,
    orders: 100,
    served: 3,
    price: 2,
    clients: 2,
    bought: 2,
    expenses: 1,
    household: 1,
    output: 1,
    exports: 0,
    imports: 0,
  }
  const [a, b] = summarize(
    Array.from({ length: 25 }, (_, i) => ({
      ...period,
      year: i < 12 ? 2180 : 2181,
    })),
  )
  assert.equal(a.months, 12)
  assert.equal(b.months, 13)
  assert.equal(a.india, b.india)
  assert.equal(a.world, b.commerce)
  assert.equal(a.services, (9 * 2 * 365.2425) / 30)
  assert.equal(a.services, b.services)
  assert.equal(a.maxGap.gdp, 0)
  assert.equal(a.maxGap.provider, 0)
})
