import { expect, it, vi } from 'vitest'
import { createWorld, step } from '../sim'
import * as market from '../sim/market'
import * as politics from '../sim/politics'
import * as trade from '../sim/commerce'
import { marketEngine, testEngine, traceExports } from '../test/wasm'
import { engine, setEngine, withDailyTS, withMonthlyEngine } from './engine'

// Measure the real close, excluding arrivals and the national AI on the
// same day. Only the generic rule and ledger calls are counted here.
// The dedicated all-region production pass is checked separately.
it('bounds Wasm calls inside the first monthly close and its trading phase', ({
  onTestFinished,
}) => {
  const { calls: exports, restore } = traceExports()
  onTestFinished(restore)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => {
    vi.restoreAllMocks()
    setEngine(undefined)
  })
  const w = createWorld(2026)
  expect(exports).not.toContain('utilities')
  exports.length = 0
  const first = w.day
  for (let day = 0; day < 29; day++) step(w)
  expect(w.day).toBe(first + 29)
  expect(exports).toEqual([])
  const live = e.world!
  let finalCalls = 0
  const bind = live.state.bind
  vi.spyOn(live.state, 'bind').mockImplementation((...args) => {
    expect(exports).toEqual([])
    return bind(...args)
  })
  let calls = 0,
    start = -1,
    end = -1,
    trading = 0
  const { ledger, run } = live
  live.ledger = (...args) => {
    calls++
    return ledger(...args)
  }
  live.run = (...args) => {
    calls++
    return run(...args)
  }
  const { openProductionMonth } = market
  const { commerce } = trade
  const { generations } = politics
  const opening = vi
    .spyOn(market, 'openProductionMonth')
    .mockImplementation((...args) => {
      start = calls
      return openProductionMonth(...args)
    })
  const auction = vi.spyOn(trade, 'commerce').mockImplementation((...args) => {
    const before = calls
    const orders = commerce(...args)
    trading += calls - before
    return orders
  })
  const closing = vi
    .spyOn(politics, 'generations')
    .mockImplementation((...args) => {
      generations(...args)
      end = calls
      finalCalls = exports.length
    })
  const production = e.production.runs
  step(w)
  expect(live.state.bind).toHaveBeenCalledTimes(1)
  expect(exports.length).toBeGreaterThan(0)
  expect(exports.length).toBe(finalCalls)
  expect(exports).not.toContain('utilities')
  expect(opening).toHaveBeenCalledTimes(1)
  expect(auction).toHaveBeenCalledTimes(1)
  expect(closing).toHaveBeenCalledTimes(1)
  expect(e.production.runs - production).toBe(1)
  expect(end - start).toBeGreaterThanOrEqual(trading)
  expect.soft(trading).toBeLessThanOrEqual(360)
  expect.soft(end - start).toBeLessThanOrEqual(684)
  exports.length = 0
  step(w)
  expect(w.day).toBe(first + 31)
  expect(exports).toEqual([])
  expect(engine).toBe(e)
})

it('uses only the monthly call across 61 days in the market engine', ({ onTestFinished }) => {
  const { calls, restore } = traceExports()
  onTestFinished(() => {
    restore()
    setEngine(undefined)
  })
  setEngine(marketEngine())
  const w = createWorld(2026)
  calls.length = 0
  const first = w.day
  for (let day = 1; day <= 61; day++) {
    step(w)
    expect(w.day).toBe(first + day)
    expect(calls).toEqual(day % 30 ? [] : ['closeMarkets'])
    calls.length = 0
  }
})

it('restores the selected engine after an interrupted closing', ({ onTestFinished }) => {
  const w = createWorld(0)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  expect(() => withDailyTS(w, () => {
    expect(engine).toBeUndefined()
    try {
      withMonthlyEngine(w, 1, () => {
        expect(engine).toBe(e)
        throw Error('interrupt')
      })
    } finally {
      expect(engine).toBeUndefined()
    }
  })).toThrow('interrupt')
  expect(engine).toBe(e)
})
