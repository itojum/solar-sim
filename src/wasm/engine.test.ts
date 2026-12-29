import { testEngine } from '../test/wasm'
import { expect, it } from 'vitest'
import { operatingAnchor, stockPressure } from '../sim/products'
import { createEngine } from './engine'

it('matches the TS formulas just below, at and above both limits', () => {
  const { prices } = testEngine()
  const rows = [0, 1].flatMap((shortage) => {
    const limit = shortage ? 5 : 0.38
    const ratio = 1.82 / (limit - 1.5 * shortage) - 0.4
    return [-1e-10, 0, 1e-10].map((delta) => [ratio + delta, shortage])
  })
  const c = prices.columns
  for (const [i, [ratio, shortage]] of rows.entries()) {
    c.base[i] = i * 0.19
    c.cost[i] = 0.001 + i
    c.basis[i] = 15.25
    c.stockRatio[i] = ratio
    c.ownRatio[i] = ratio * 1.25
    c.shortage[i] = shortage
  }
  prices.run(0, rows.length)
  for (const [i, [ratio, shortage]] of rows.entries()) {
    expect(c.anchor[i]).toBe(operatingAnchor(c.base[i], c.cost[i], c.basis[i]))
    expect(c.pressure[i]).toBe(stockPressure(ratio, shortage))
    expect(c.ownPressure[i]).toBe(stockPressure(ratio * 1.25, shortage))
  }
})

it('refreshes detached views and rejects invalid ranges or results', () => {
  const { memory, prices } = testEngine()
  const old = prices.columns
  memory.grow(1)
  expect(prices.columns).not.toBe(old)
  prices.run(0, 40)
  expect(prices.columns.pressure[39]).toBe(stockPressure(0, 0))
  for (const n of [-1, 1.5, NaN, 41, 2 ** 32])
    expect(() => prices.run(0, n)).toThrow(RangeError)
  prices.columns.cost[39] = NaN
  expect(() => prices.run(5, 40)).toThrow()
  expect(prices.runs).toBe(1)
  expect(() => createEngine(new Uint8Array())).toThrow()
})
