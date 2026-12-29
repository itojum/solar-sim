import { expect, it } from 'vitest'
import { setEngine } from '../wasm/engine'
import { testEngine } from '../test/wasm'
import { coldWorld, START_DAY } from './index'
import { reviewDelay } from './safeguard'
import { products } from './products'
import { reviewPolicies, tradeCalendar } from './tariff'
import type { World } from './types'

function hearingWorld() {
  const w = coldWorld(402)
  w.day = START_DAY + 360
  const f = w.factions.f1,
    b = w.bases[f.capitalId]
  f.policy = '軍事経済'
  f.values.trade = 20
  f.values.military = 95
  f.tradeCabinet = {
    reviews: 1,
    candidate: '自由貿易',
    pressure: 0.3,
    since: START_DAY,
  }
  b.welfare = 0
  b.plant!.available = products.map(() => 100)
  f.tradeWindow = Array.from({ length: 12 }, (_, j) => ({
    day: w.day - 30 * (11 - j),
    balance: 0,
    gdp: 500,
    incoming: products.map((_, i) => (i === 15 ? (j < 9 ? 10 : 60) : 0)),
    made: products.map(() => (j < 9 ? 90 : 40)),
    used: products.map(() => 100),
    suppliers: { f0: { 15: j < 9 ? 0.1 : 0.25 } },
  }))
  delete w.factions.f0.tradeCabinet
  delete w.factions.f0.policy
  return w
}

function advance(w: World) {
  reviewPolicies(w)
  reviewPolicies(w)
  const f = w.factions.f1
  w.day += reviewDelay(w, f)
  tradeCalendar(w)
  expect(f.policy).toBe('自由貿易')
  const measure = f.safeguards![15]
  expect(measure.rate).toBe(0.12)
  const initial = structuredClone(measure)
  w.day = measure.until
  tradeCalendar(w)
  tradeCalendar(w)
  expect(measure.expired).toBe(true)
  w.day = measure.reapplyAfter
  tradeCalendar(w)
  expect(f.safeguards).toEqual({})
  return initial
}

it('matches the quarterly mandate, hearing, safeguard and expiry event order', ({
  onTestFinished,
}) => {
  const w = hearingWorld(),
    other = structuredClone(w)
  const expected = advance(w)
  const engine = testEngine()
  setEngine(engine)
  onTestFinished(() => setEngine(undefined))
  expect(advance(other)).toEqual(expected)
  expect(other.factions).toEqual(w.factions)
  expect(other.treaties).toEqual(w.treaties)
  expect(other.chronicle).toEqual(w.chronicle)
  expect(engine.world!.counts[235]).toBe(2)
  expect(engine.world!.counts[236]).toBe(1)
})

it('does not run a daily ledger on idle days or tax a gapped history', ({
  onTestFinished,
}) => {
  const w = hearingWorld()
  const f = w.factions.f1
  f.tradeWindow![1].day--
  const engine = testEngine()
  setEngine(engine)
  onTestFinished(() => setEngine(undefined))
  reviewPolicies(w)
  w.day += reviewDelay(w, f)
  tradeCalendar(w)
  expect(f.safeguards).toBeUndefined()
  const calls = engine.world!.counts[237]
  for (let i = 30; i < 90; i++) {
    w.day = START_DAY + 360 + i
    tradeCalendar(w)
  }
  expect(engine.world!.counts[237]).toBe(calls)
})
