import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { install, depreciate, buildHomes } from './capital'
import { creditMonth, openBank } from './credit'
import { START_DAY } from './core'
import { material } from './materialId'

function site() {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  return { w, b: w.bases.b0, f: w.factions.f0 }
}

it('tracks equipment wear and incremental damage without booking new investment', () => {
  const { b } = site()
  const x = b.businesses!.医療
  // Isolate this purchase from the opening stock of machinery.
  b.businesses = { 医療: x }
  delete b.capital
  delete x.expansion
  delete x.capital
  install(b, x, 100, 0.04, true)
  expect(x.capital!.digital).toBeCloseTo(40)
  b.damage = 0.5
  depreciate(b)
  const c = b.capital!
  expect(c.stock + c.depreciation).toBeCloseTo(100)
  expect(c.stock).toBeLessThan(50)
  const previous = c.stock
  depreciate(b)
  expect(c.stock).toBeGreaterThan(previous * 0.95)
  expect(c.pending).toBe(100)
  expect(x.expansion).toBeCloseTo(c.stock * 0.0004, 8)
  x.state = '閉鎖'
  depreciate(b)
  expect(c.stock).toBe(0)
  expect(x.expansion).toBe(0)
})

it('finances housing from actual surplus within the existing land limit', () => {
  const { b, f } = site()
  const groups = b.households!.groups
  const cash = () => groups.reduce((a, g) => a + g.savings, 0)
  b.capacity = b.population
  const initial = b.capacity
  groups[0].savings = 1e9
  b.plant!.stock[material] = 0
  buildHomes(b, f)
  expect(b.capacity).toBe(initial)
  b.plant!.stock[material] = 1e12
  const before = cash()
  buildHomes(b, f)
  expect(b.capacity).toBeGreaterThan(initial)
  expect(before - cash()).toBeCloseTo(b.capital!.housing, 4)
})

it('allows a service to compete for domestic savings and checks physical delivery', () => {
  const { w, b, f } = site()
  w.factions = { [f.id]: f }
  w.bases = { [b.id]: b }
  const g = b.households!.groups[0]
  g.savings = 1e7
  g.reserveTarget = 0
  g.spent = 0
  const x = b.businesses!.医療
  b.businesses = { 医療: x }
  Object.assign(x, {
    capacity: 100,
    profit: 20,
    reserves: 100,
    rate: 1,
    state: '稼働',
    arrears: 0,
    subsidy: 0,
  })
  Object.assign(b.serviceMarket!.医療, { orders: 100, served: 80, price: 1 })
  b.stock.metal = b.stock.energy = 1e12
  f.bank = openBank()
  w.day = START_DAY + 90
  creditMonth(w)
  expect(f.bank.loans).toBeCloseTo(18.75 * 0.45)
  expect(x.expansion).toBeCloseTo(0.05)
  expect(b.capital!.pending).toBeCloseTo(18.75)
  expect(g.savings).toBeLessThan(1e7)
})

it.each([0, 1000])(
  'only covers an expansion gap out of available institutional cash (%i)',
  (idle) => {
    const { w, b, f } = site()
    w.factions = { [f.id]: f }
    w.bases = { [b.id]: b }
    const x = b.businesses!.医療
    b.businesses = { 医療: x }
    Object.assign(x, {
      capacity: 100,
      profit: 20,
      earningsTrend: 20,
      reserves: 28,
      rate: 1,
      state: '稼働',
      arrears: 0,
      subsidy: 0,
      expansion: 0,
      outside: undefined,
    })
    Object.assign(b.serviceMarket!.医療, { orders: 100, served: 80, price: 1 })
    b.plant!.stock[material] = 1e12
    f.bank = { ...openBank(), equity: 1000, cash: 1000 }
    const funds = f.budget!.finance!
    const start = (funds.cash = 0.15 * f.budget!.trend + idle)
    w.day = START_DAY + 90
    creditMonth(w)
    const price = 18.75
    const stake = idle ? price * 0.55 - 8 : 0
    expect(start - funds.cash).toBeCloseTo(stake, 5)
    expect(x.outside?.[f.id] ?? 0).toBeCloseTo(stake)
    expect(x.reserves).toBeCloseTo(idle ? 20 : 28)
    expect(f.bank.loans + stake + (28 - x.reserves)).toBeCloseTo(
      idle ? price : 0,
    )
  },
)
