import { expect, it, vi } from 'vitest'
import { createWorld, step } from '../sim'
import * as market from '../sim/market'
import * as politics from '../sim/politics'
import * as trade from '../sim/commerce'
import { testEngine } from '../test/wasm'
import { setEngine } from './engine'

// Measure the real close, excluding arrivals and the national AI on the
// same day. Only the generic rule and ledger calls are counted here.
// The dedicated all-region production pass is checked separately.
it('bounds Wasm calls inside the first monthly close and its trading phase', ({
  onTestFinished,
}) => {
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => {
    vi.restoreAllMocks()
    setEngine(undefined)
  })
  const w = createWorld(2026)
  for (let day = 0; day < 29; day++) step(w)
  const live = e.world!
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
    })
  const production = e.production.runs
  step(w)
  expect(opening).toHaveBeenCalledTimes(1)
  expect(auction).toHaveBeenCalledTimes(1)
  expect(closing).toHaveBeenCalledTimes(1)
  expect(e.production.runs - production).toBe(1)
  expect(end - start).toBeGreaterThanOrEqual(trading)
  expect.soft(trading).toBeLessThanOrEqual(360)
  expect.soft(end - start).toBeLessThanOrEqual(684)
})
