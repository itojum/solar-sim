import { WorkplaceColumns, setState } from './workplaceColumns'
import { withWorkplaces } from './workplaces'
import type { Base, Business } from './types'
import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { install, depreciate, buildHomes } from './capital'
import { creditMonth, homeLoan, openBank } from './credit'
import { START_DAY, relationKey } from './core'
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
  expect(b.capacity).toBe(initial)
  expect(b.housing!.pending).toBeGreaterThan(0)
  expect(before - cash()).toBeCloseTo(b.capital!.housing, 4)
})

it('allows a service to compete for domestic savings and checks physical delivery', () => {
  const { w, b, f } = site()
  // Isolate the first equipment loan from concurrent housing investment.
  b.capacity = b.population * 2
  b.plant!.stock[material] = 1e12
  w.factions = { [f.id]: f }
  w.bases = { [b.id]: b }
  const g = b.households!.groups[0]
  g.savings = 1e7
  g.reserveTarget = 0
  g.spent = 0
  const x = b.businesses!.医療
  x.earningsTrend = 20
  b.businesses = { 医療: x }
  Object.assign(x, {
    capacity: 100,
    expansion: 0,
    profit: 20,
    reserves: 100,
    rate: 1,
    state: '稼働',
    arrears: 0,
    subsidy: 0,
  })
  Object.assign(b.serviceMarket!.医療, { orders: 100, served: 80, price: 1 })
  b.plant!.stock[material] = 1e12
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
    // Isolate the institutional fallback from domestic household bids.
    delete b.households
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

function competition() {
  const { w, b, f } = site()
  const other = w.bases.b1,
    host = w.factions[other.ownerId]
  w.factions = { [f.id]: f, [host.id]: host }
  w.bases = { [b.id]: b, [other.id]: other }
  const key = relationKey(f.id, host.id)
  w.relations[key] = 100
  w.wars = []
  f.values.trade = 90
  other.bodyId = 'moon'
  for (const base of [b, other]) {
    const owner = w.factions[base.ownerId]
    owner.bank = { ...openBank(), cash: 1000, equity: 1000 }
    owner.budget!.finance!.cash = 0
    owner.budget!.finance!.rate = 0.02
    for (const g of base.households!.groups) g.savings = 0
    base.unrest = base.damage = 0
    base.capacity = base.population * 2
    base.plant!.stock[material] = 1e6
    const profit = base === b ? 11 : 20
    base.businesses = {
      医療: {
        state: '稼働',
        reason: '',
        losses: 0,
        rate: 1,
        capacity: 100,
        profit,
        earningsTrend: profit,
        reserves: 28,
      },
    }
    Object.assign(base.serviceMarket!.医療, {
      orders: 100,
      served: 80,
      price: 1,
    })
  }
  const investor = b.households!.groups[0]
  investor.savings = 400
  investor.spent = investor.reserveTarget = 0
  w.day = START_DAY + 90
  return { w, b, f, other, host, investor, key }
}

it.each(['high yield', 'distrust', 'war', 'no materials'])(
  'compares a domestic and interplanetary stake under %s',
  (mode) => {
    const { w, b, f, other, host, investor, key } = competition()
    if (mode === 'distrust') w.relations[key] = 25
    if (mode === 'war')
      w.wars.push({
        attacker: f.id,
        defender: host.id,
      } as (typeof w.wars)[number])
    if (mode === 'no materials') other.plant!.stock[material] = 0
    creditMonth(w)
    const abroad = mode === 'high yield'
    const winner = abroad ? host : f,
      loser = abroad ? f : host
    expect(winner.bank!.book).toHaveLength(1)
    expect(loser.bank!.book).toHaveLength(0)
    expect(winner.bank!.book[0]).toMatchObject({
      site: b.id,
      group: 0,
      stake: 3.75,
      foreign: f.id,
    })
    expect(investor.savings).toBeCloseTo(396.25)
    expect(f.bank!.foreign).toBeCloseTo(abroad ? 3.75 : 0)
    const shop = (abroad ? other : b).businesses!.医療
    expect(shop.outside).toBeUndefined()
    expect(28 - shop.reserves + winner.bank!.loans + 3.75).toBeCloseTo(18.75)
    const saved = JSON.parse(JSON.stringify(w)) as typeof w
    saved.day += 90
    creditMonth(saved)
    expect(saved.factions[f.id].bank!.returns).toBeGreaterThan(0)
  },
)

it('preserves the emergency buffer when neither expansion can raise a full stake', () => {
  const { w, f, host, investor } = competition()
  investor.reserveTarget = 398
  creditMonth(w)
  expect(investor.savings).toBe(400)
  expect(f.bank!.investment + host.bank!.investment).toBe(0)
})

it('does not pledge a neighbour’s surplus to service a local mortgage', () => {
  const { w, b, f, investor } = competition()
  const other = structuredClone(b)
  other.id = 'neighbour'
  w.bases = { [b.id]: b, [other.id]: other }
  w.factions = { [f.id]: f }
  b.businesses = other.businesses = {}
  // The debtor has exactly two periods of spending left. The other town's
  // households have ample free cash and belong to the same regional market.
  investor.spent = 200
  const bank = f.bank!
  bank.cash -= 10
  bank.loans = 10
  bank.book.push({
    name: homeLoan,
    home: true,
    base: b.id,
    balance: 10,
    principal: 10,
    rate: 0.05,
    stake: 0,
    age: 1,
    missed: 0,
  })
  creditMonth(w)
  expect(bank.book[0]).toMatchObject({ base: b.id, balance: 10, missed: 1 })
  expect(investor.savings).toBe(400)
  expect(other.households!.groups[0].savings).toBe(400)
})

it.each(['connected', 'other body', 'blockade', 'reserve', 'living costs'])(
  'pools one regional bid per income group and preserves local claims (%s)',
  (mode) => {
    const { w, b, f, host, investor } = competition()
    const second = structuredClone(b)
    second.id = 'second'
    second.businesses = {}
    w.bases = { ...w.bases, [second.id]: second }
    const partner = second.households!.groups[0]
    // No member can put up the 3.75 stake alone. Together their quarterly
    // limit is 4, so they still cannot fund the second opportunity.
    investor.savings = 250
    partner.savings = 150
    if (mode === 'other body') second.bodyId = 'moon'
    if (mode === 'blockade') second.blockade = host.id
    if (mode === 'reserve') partner.reserveTarget = 149
    if (mode === 'living costs') partner.spent = 74.5
    creditMonth(w)
    expect(f.bank!.book).toHaveLength(0)
    if (mode !== 'connected') {
      expect(host.bank!.book).toHaveLength(0)
      expect(investor.savings).toBe(250)
      expect(partner.savings).toBe(150)
      return
    }
    expect(host.bank!.book).toHaveLength(1)
    const loan = host.bank!.book[0]
    expect(loan.participants).toEqual({
      [b.id]: 3.75 * 0.625,
      [second.id]: 3.75 * 0.375,
    })
    expect(investor.savings + partner.savings).toBeCloseTo(400 - 3.75)
    expect(f.bank!.foreign).toBeCloseTo(3.75)
    const saved = JSON.parse(JSON.stringify(w)) as typeof w
    for (const site of Object.values(saved.bases))
      site.plant!.stock[material] = 0
    saved.day += 90
    creditMonth(saved)
    const paid = saved.factions[f.id].bank!.returns
    expect(paid).toBeGreaterThan(0)
    expect(saved.bases[b.id].households!.groups[0].savings).toBeCloseTo(
      investor.savings + paid * 0.625,
    )
    expect(saved.bases[second.id].households!.groups[0].savings).toBeCloseTo(
      partner.savings + paid * 0.375,
    )
  },
)

it('starts construction when usable homes fill before nominal capacity', () => {
  const { b, f } = site()
  b.capacity = Math.ceil(b.population / 0.79)
  b.infrastructure!.coverage = 0
  b.housing!.condition = 1
  b.housing!.expectation = -0.2
  b.households!.groups[0].savings = 1e9
  b.plant!.stock[material] = 1e12
  buildHomes(b, f)
  expect(b.housing!.pending).toBeGreaterThan(0)
})

it('depreciates live equipment across contiguous, rebound and unbound rows', () => {
  const a = { state: '稼働', capitalBase: 100 } as Business
  const b = { state: '閉鎖', capitalBase: 100 } as Business
  const site = { businesses: { a, b }, damage: 0 } as unknown as Base
  const store = new WorkplaceColumns()
  const first = { name: 'a', id: 5, generation: 1, shop: a }
  const second = { name: 'b', id: 6, generation: 2, shop: b }
  store.bind(first)
  store.bind(second)
  withWorkplaces(() => {
    depreciate(site)
    expect(a.capitalBase).toBe(98.5)
    expect(b.capitalBase).toBe(0)
    store.release(first)
    store.bind({ ...first, id: 8, generation: 3 })
    setState(a, '閉鎖')
    setState(b, '稼働')
    b.capitalBase = 100
    depreciate(site)
    expect(a.capitalBase).toBe(0)
    expect(b.capitalBase).toBe(98.5)
    store.release(second)
    b.state = '閉鎖'
    depreciate(site)
    expect(b.capitalBase).toBe(0)
  })
})
