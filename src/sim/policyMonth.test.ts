import { expect, it } from 'vitest'
import { coldWorld, START_DAY } from './index'
import { reviewDelay } from './safeguard'
import { products } from './products'
import { reviewPolicies, tradeCalendar } from './tariff'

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

it('does not run a daily ledger on idle days or tax a gapped history', () => {
  const w = hearingWorld()
  const f = w.factions.f1
  f.tradeWindow![1].day--
  reviewPolicies(w)
  w.day += reviewDelay(w, f)
  tradeCalendar(w)
  expect(f.safeguards).toBeUndefined()
  for (let i = 30; i < 90; i++) {
    w.day = START_DAY + 360 + i
    tradeCalendar(w)
  }
  expect(f.safeguards).toBeUndefined()
})
