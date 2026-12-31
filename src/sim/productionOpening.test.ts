import { flows } from './merchantOffice'
import { layOutBusiness } from './shapes'
import { expect, it, vi } from 'vitest'
import { testEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { createWorld, step } from './index'
import { openProductionMonth, updateMarkets } from './market'
import { fundAcademies } from './labs'
import { basicPrices } from './closingWasm'

it('keeps local prices through scratch reuse and accounts for a departing clerk', ({
  onTestFinished,
}) => {
  const w = createWorld(2026)
  const b = w.bases.b0
  b.plant!.lastBasicCost = Array.from(b.plant!.price)
  b.plant!.lastBasicCost[0] = 2.3
  b.stock.water = 123
  b.businesses!.商社 ??= layOutBusiness()
  b.businesses!.商社.state = '稼働'
  b.businesses!.商社.specialists = 19
  b.office = { current: flows(), posts: 0, idle: 5 }
  const expected = structuredClone(w)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const live = e.world!
  updateMarkets(expected, true)
  fundAcademies(expected)
  basicPrices(
    live,
    expected,
    Object.values(expected.bases).filter(
      (b) => b.plant && b.status !== 'abandoned',
    ),
  )
  const opened = openProductionMonth(w)
  live.ledger(99, 2, (row) => row.fill(0))
  expect(opened.prices!()).toEqual([])
  expect(live.counts[241]).toBe(1)
  expect(live.counts[244]).toBe(1)
  expect(b.office).toBeUndefined()
  expect(b.businesses!.商社.specialists).toBe(0)
  expect(live.counts[122]).toBe(1)
  expect(w.markets).toEqual(expected.markets)
  for (const b of Object.values(w.bases)) {
    const target = expected.bases[b.id]
    expect(b.academy).toEqual(target.academy)
    expect(b.plant?.price).toEqual(target.plant?.price)
    expect(b.plant?.target).toEqual(target.plant?.target)
    expect(b.plant?.freight).toEqual(target.plant?.freight)
    expect(b.plant?.stock).toEqual(target.plant?.stock)
  }
})

it('acquires fresh production views after training grows Wasm memory', ({
  onTestFinished,
}) => {
  const w = createWorld(2026)
  const initial = structuredClone(w)
  const reference = testEngine()
  setEngine(reference)
  onTestFinished(() => setEngine(undefined))
  for (let i = 0; i < 30; i++) step(w)
  const e = testEngine()
  const live = e.world!
  const ledger = live.ledger
  let grew = false
  const spy = vi
    .spyOn(live, 'ledger')
    .mockImplementation((kind, words, write) => {
      if (kind === 242) {
        e.memory.grow(1)
        grew = true
      }
      return ledger(kind, words, write)
    })
  onTestFinished(() => spy.mockRestore())
  setEngine(e)
  for (let i = 0; i < 30; i++) step(initial)
  expect(grew).toBe(true)
  expect(live.counts[122]).toBe(0)
  expect(live.counts[245]).toBe(1)
  expect(live.counts[246]).toBe(1)
  expect(JSON.stringify(initial) === JSON.stringify(w)).toBe(true)
})
