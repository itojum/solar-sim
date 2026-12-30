import { marketEngine, testEngine, traceExports } from '../test/wasm'
import { expect, it } from 'vitest'
import { operatingAnchor, stockPressure } from '../sim/products'
import { createEngine } from './engine'

it('matches the TS formulas just below, at and above both limits', () => {
  const { production } = testEngine()
  production.begin(1, 1)
  const rows = [0, 1].flatMap((shortage) => {
    const limit = shortage ? 5 : 0.38
    const ratio = 1.82 / (limit - 1.5 * shortage) - 0.4
    return [-1e-10, 0, 1e-10].map((delta) => [ratio + delta, shortage])
  })
  const { prices: c, production: p } = production.area(0)
  for (const [j, [ratio, shortage]] of rows.entries()) {
    const i = j + 5
    c.base[i] = i * 0.19
    p.previousCost[i] = 0.001 + i
    p.unitCost[i] = 15.25
    p.floor[i] = 1
    p.stock[i] = p.reserved[i] = ratio
    p.exports[i] = 0.2
    p.orders[i] = shortage
  }
  production.run()
  for (const [j, [ratio, shortage]] of rows.entries()) {
    const i = j + 5
    expect(c.anchor[i]).toBe(
      operatingAnchor(c.base[i], p.previousCost[i], 15.25),
    )
    expect(c.pressure[i]).toBe(stockPressure(ratio, shortage))
    expect(c.ownPressure[i]).toBe(stockPressure(ratio / 0.8, shortage))
  }
})

it('rejects invalid counts and non-finite prices', () => {
  const { production } = testEngine()
  for (const n of [-1, 1.5, NaN, 2 ** 32])
    expect(() => production.begin(n, n)).toThrow(RangeError)
  production.begin(1, 1)
  production.area(0).production.previousCost[39] = NaN
  expect(() => production.run()).toThrow()
  expect(production.runs).toBe(0)
  expect(() => createEngine(new Uint8Array())).toThrow()
})

it('grows the monthly workspace, rejects incomplete batches and reuses it after failure', () => {
  const { production, memory } = testEngine()
  const bytes = memory.buffer.byteLength
  production.begin(0, 0)
  production.run()
  expect(production.runs).toBe(0)
  expect(() => production.begin(2, 1)).toThrow(RangeError)
  production.begin(100, 125)
  expect(memory.buffer.byteLength).toBeGreaterThan(bytes)
  expect(() => production.area(100)).toThrow(RangeError)
  const first = production.area(0)
  const last = production.area(99)
  first.demand.baseline[2] = 12
  last.demand.baseline[2] = 3
  last.demand.observed[2] = NaN
  expect(() => production.run()).toThrow()
  expect(production.runs).toBe(0)
  last.demand.observed[2] = 3
  production.run()
  expect(first.demand.trend[2]).toBe(12 + 0.32 * (0 - 12))
  expect(last.demand.trend[2]).toBe(3)
  expect(production.runs).toBe(1)
  expect(production.processed).toBe(100)
  memory.grow(1)
  production.begin(1, 1)
  expect(production.area(0)).not.toBe(first)
})

it('reserves transient accounting ledgers without detaching live production rows', () => {
  const { production, world, memory } = testEngine()
  expect(() => production.begin(1, 1, 2 ** 32)).toThrow(RangeError)
  production.begin(1, 1, 25000)
  const prices = production.area(0).prices
  const buffer = memory.buffer
  world!.ledger(122, 14 * 1700, (data) => data.fill(0))
  expect(memory.buffer).toBe(buffer)
  expect(prices.base.length).toBe(40)
})

it('uses one monthly entry for both the reference and market layouts', () => {
  const { calls, restore } = traceExports()
  try {
    for (const e of [testEngine(undefined, false), marketEngine()]) {
      calls.length = 0
      e.production.begin(1, 1)
      e.production.run()
      expect(calls).toEqual(['closeMarkets'])
    }
  } finally {
    restore()
  }
})

it('rejects partial and overlapping monthly sections and discards failed rows', () => {
  const { production } = marketEngine()
  for (const length of [NaN, -1, 0.5, 1, 3]) {
    production.begin(1, 1, 2)
    for (const n of [-1, 1.5, NaN, 3]) expect(() => production.allocate(n)).toThrow(RangeError)
    const row = production.area(0)
    row.clearing!.values[0] = 1
    row.prices.base.fill(1)
    row.clearing!.sections.set([length, 0, 0])
    production.allocate(2)
    expect(() => production.allocate(1)).toThrow(RangeError)
    expect(() => production.run()).toThrow()
  }
  expect(production.runs).toBe(0)
  production.begin(1, 1)
  production.area(0).clearing!.values[0] = 0
  production.run()
  expect(production.runs).toBe(1)
})
