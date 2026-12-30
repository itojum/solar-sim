import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { withWorkplaces, workplaces } from './workplaces'
import { corporateTax } from './tax'
import { reviewClosures } from './business'
import { prepareMonthlyFirms, prepareRegionalFirms, reviewRegionalFirms } from './regionalFirms'
import { openDistrict } from './regionalProduction'
import { cooperative, splitLot } from './plots'
import { allocateSubsidies } from './subsidies'
import { borrower, firmBranches } from './firmBranches'
import { replacementDesk } from './process'
import type { Business } from './types'

function pair() {
  const w = coldWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b19
  const name = '製鋼所'
  const sites = [a, b]
  for (const site of sites) {
    site.industry = 1
    site.facilities = []
    site.factories = [name]
    site.businesses = {
      [name]: {
        reason: '',
        losses: 0,
        state: '稼働',
        profit: 1,
        rate: 1,
        reserves: 0,
        payroll: 0,
        capacity: 10,
        workers: 1,
        revenue: 0,
      },
    }
    site.plant!.made.fill(0)
    site.plant!.used.fill(0)
    site.plant!.inputLots = []
    site.plant!.target.fill(0)
    site.plant!.stock.fill(0)
    site.plant!.price.fill(1)
    site.plant!.productionCost!.fill(1)
    site.maintenance = undefined
  }
  const { market } = openDistrict(sites)
  const open = () => prepareRegionalFirms(market, sites)
  function review() {
    const pending: Array<() => void> = []
    reviewRegionalFirms(w, market, sites, pending)
    allocateSubsidies(w, [market])
    for (const finish of pending) finish()
  }
  return {
    w,
    a,
    b,
    market,
    name,
    open,
    review,
    aShop: a.businesses![name],
    bShop: b.businesses![name],
  }
}

it('combines a split business and pays for delivered capital once, at real sites', () => {
  const { w, a, b, market, name, open, aShop, bShop } = pair()
  aShop.reserves = 1000
  aShop.revenue = 200
  bShop.revenue = 300
  open()
  const joint = market.businesses![name]
  expect(joint.revenue).toBe(500)
  expect(joint.reserves).toBe(1000)
  const purchases = replacementDesk()
  purchases.order(market, 2, Infinity, w.factions[a.ownerId])
  purchases.delivered.fill(1)
  purchases.settle(market, w.factions[a.ownerId])
  const cost = market.plant!.privateOrders!
  expect(cost).toBeGreaterThan(0)
  expect(aShop.reserves + bShop.reserves + cost).toBeCloseTo(1000)
  expect(a.capital!.stock + b.capital!.stock).toBeCloseTo(cost)
  expect(market.capital).toBeUndefined()
})

it('closes one set of accounts, keeps wages local and allocates the subsidy only once', () => {
  const { market, open, review, name, a, b, aShop, bShop } = pair()
  aShop.reserves = 1
  bShop.payroll = 100
  aShop.workers = 0
  bShop.workers = 2
  market.labor = {
    employed: 2,
    force: 4,
    unemployed: 2,
    unemployment: 0.5,
    reference: 1,
    automation: 1,
    payroll: 100,
    incomeTax: 20,
  }
  market.plant!.made[15] = 100
  open()
  review()
  const total = market.businesses![name]
  expect(aShop.rate).toBe(bShop.rate)
  expect(aShop.reserves + bShop.reserves).toBeCloseTo(total.reserves)
  expect(aShop.profit + bShop.profit).toBeCloseTo(total.profit)
  expect(market.subsidy).toBeGreaterThan(0)
  expect(a.subsidy! + b.subsidy!).toBeCloseTo(market.subsidy!)
  expect(aShop.arrears).toBe(0)
  expect(bShop.arrears).toBeGreaterThan(0)
  expect(bShop.arrears! + bShop.disbursed!).toBeCloseTo(100)
  expect([aShop.workers, bShop.workers]).toEqual([0, 2])
})

it('keeps a closed estate separate and registers borrowing against a live site', () => {
  const { aShop, b, market, name, open, bShop } = pair()
  aShop.state = '閉鎖'
  aShop.reserves = 100
  bShop.reserves = 15
  open()
  expect(market.businesses![name].reserves).toBe(15)
  expect(borrower(market, name)).toBe(b)
  expect(aShop.reserves).toBe(100)
})

it('preserves the closing order and isolates forecasts for wholly closed firms', () => {
  const { a, b, market, name, open, aShop, bShop } = pair()
  a.businesses!.食品工場 = { ...aShop }
  a.businesses!.銅鉱山 = { ...aShop, state: '閉鎖', reserves: 9 }
  b.businesses!.銅鉱山 = { ...bShop, state: '閉鎖', reserves: 4 }
  bShop.state = '閉鎖'
  open()
  // The second steelworks is closed. Its place in the closing order is
  // retained even though the first, active steelworks supplies the figures.
  const books = market.businesses!
  expect(Object.keys(books)).toEqual(['銅鉱山', name, '食品工場'])
  expect(books[name].state).toBe('稼働')
  expect(books.銅鉱山.reserves).toBe(9)
  books.銅鉱山.reserves = 0
  expect(a.businesses!.銅鉱山.reserves).toBe(9)
  expect(b.businesses!.銅鉱山.reserves).toBe(4)
})

it('reuses the register but rereads operating capacity, cash and settlements', () => {
  const { a, b, name, aShop, bShop, market, open } = pair()
  open()
  const books = market.businesses!
  const list = firmBranches(market, name)!
  const prior = books[name]
  prior.grant = { reason: '一時支援', rate: 0.5, request: 550 }
  prior.reserves = 2000
  market.businesses = undefined
  expect(firmBranches(market, name)).toBeUndefined()
  a.industry = 1
  b.industry = 3
  aShop.reserves = 15
  bShop.reserves = 22
  bShop.state = '休止'
  bShop.rate = 0
  open()
  expect(market.businesses).toBe(books)
  expect(firmBranches(market, name)).toBe(list)
  expect(list.map((x) => x.weight)).toEqual([0.25, 0.75])
  expect(books[name]).not.toBe(prior)
  expect(books[name].grant).toBeUndefined()
  expect(books[name].reserves).toBe(37)
  expect(books[name].rate).toBe(0.25)
})

it('opens a settled monthly account with the same fields as a new account', () => {
  const { a, b, market, name, aShop, bShop, review } = pair()
  const sites = [a, b]
  aShop.recoveryShares = [{ site: a.id, owner: 0, amount: 100 }]
  aShop.outside = { [a.ownerId]: 20 }
  prepareMonthlyFirms(market, sites)
  const previous = market.businesses![name]
  review()
  const shares = previous.recoveryShares!
  const investors = previous.outside!
  const oldShares = structuredClone(shares)
  const oldInvestors = structuredClone(investors)
  // Expose any field a prior settlement could leave behind, even optional
  // fields absent from this particular closing.
  for (const key of Object.keys(previous))
    if (previous[key as keyof Business] === undefined)
      Object.assign(previous, { [key]: 1 })
  aShop.recoveryShares = undefined
  aShop.outside = bShop.outside = undefined
  aShop.reserves = 17
  bShop.reserves = 22
  const expected = openDistrict(sites).market
  prepareRegionalFirms(expected, sites)
  const before = structuredClone([aShop, bShop])
  prepareMonthlyFirms(market, sites)
  expect(market.businesses![name]).toBe(previous)
  expect(market.businesses).toStrictEqual(expected.businesses)
  expect([aShop, bShop]).toStrictEqual(before)
  expect(shares).toStrictEqual(oldShares)
  expect(investors).toStrictEqual(oldInvestors)
})

it('単独工場の休業中の給与・入金と開設後に分割された工場を個別審査と照合する', () => {
  function run(monthly: boolean) {
    const { a, b, market, name, aShop, bShop, review, open } = pair()
    const sites = [a, b]
    aShop.payroll = 7
    aShop.float = 12
    aShop.reserves = bShop.reserves = 100
    const row = () => Array<number>(40).fill(0)
    const ledger = {
      quantity: row(), value: row(), shipped: row(),
      purchases: { 15: { revenue: 11, cost: 6 } },
    }
    b.enterpriseStock = ledger
    const results = []
    for (const split of [false, true, false]) {
      if (monthly) prepareMonthlyFirms(market, sites)
      else open()
      // Construction follows opening, before invoicing and settlement.
      b.industry = split ? 3 : 1
      const plot = cooperative(15)
      b.plots = { [name]: plot }
      if (split) splitLot(plot, '', 'A', 2)
      b.plant!.made[15] = split ? 10 : 0
      b.plant!.used[15] = split ? 8 : 0
      b.plant!.stock[15] = split ? 2 : 0
      review()
      results.push(structuredClone({
        firm: market.businesses![name], aShop, bShop, plot,
        stock: b.enterpriseStock, labor: a.labor, subsidy: market.subsidy,
      }))
    }
    return results
  }
  const optimized = run(true)
  expect(optimized[0].bShop.revenue).toBe(11)
  expect(optimized[0].aShop.float).toBeCloseTo(11.5)
  expect(optimized[1].plot.accounts?.A).toBeDefined()
  expect(optimized).toStrictEqual(run(false))
})

it('does not recycle a pending account, a standalone opening or an estate', () => {
  const { a, b, market, name, aShop, bShop, open, review } = pair()
  const sites = [a, b]
  prepareMonthlyFirms(market, sites)
  const pending = market.businesses![name]
  prepareMonthlyFirms(market, sites)
  const first = market.businesses![name]
  expect(first).not.toBe(pending)
  review()
  open()
  const direct = market.businesses![name]
  expect(direct).not.toBe(first)
  review()
  const snapshot = structuredClone(direct)
  prepareMonthlyFirms(market, sites)
  expect(market.businesses![name]).not.toBe(direct)
  expect(direct).toStrictEqual(snapshot)
  review()
  aShop.state = bShop.state = '閉鎖'
  aShop.reserves = 600
  prepareMonthlyFirms(market, sites)
  const estate = market.businesses![name]
  expect(estate.reserves).toBe(600)
  expect(estate).not.toBe(aShop)
  bShop.state = '稼働'
  bShop.reserves = 45
  prepareMonthlyFirms(market, sites)
  expect(market.businesses![name]).not.toBe(estate)
  expect(market.businesses![name].reserves).toBe(45)
  expect(estate.reserves).toBe(600)
})

it('matches a fresh register after changes in membership, closing order and estate ownership', () => {
  const { a, b, name, aShop, bShop, market, open } = pair()
  open()
  function compare(sites: (typeof a)[]) {
    const fresh = openDistrict(sites).market
    prepareRegionalFirms(fresh, sites)
    prepareRegionalFirms(market, sites)
    expect(JSON.stringify(market.businesses)).toBe(
      JSON.stringify(fresh.businesses),
    )
    expect(firmBranches(market, name)?.map((x) => x.site.id)).toEqual(
      firmBranches(fresh, name)?.map((x) => x.site.id),
    )
  }
  a.businesses!.食品工場 = { ...aShop, reserves: 1 }
  compare([a, b])
  aShop.state = '閉鎖'
  aShop.reserves = 500
  bShop.reserves = 9
  compare([a, b])
  expect(borrower(market, name)).toBe(b)
  bShop.state = '閉鎖'
  compare([a, b])
  compare([b, a])
  expect(market.businesses![name].reserves).toBe(9)
  b.businesses![name] = { ...bShop, state: '稼働', reserves: 42 }
  compare([b, a])
  expect(market.businesses![name].reserves).toBe(42)
  market.businesses!.発電所 = { ...aShop }
  delete market.businesses![name]
  compare([b, a])
  delete a.businesses!.食品工場
  compare([b])
  expect(Object.keys(market.businesses!)).toEqual([name])
})

it('holds a single insolvency hearing date for all workplaces of the business', () => {
  const { w, open, review, name, a, b, aShop, bShop } = pair()
  function idle(shop: Business) {
    shop.state = '休止'
    shop.rate = 0
    shop.losses = 23
  }
  idle(aShop)
  idle(bShop)
  open()
  review()
  const dates = Object.keys(w.hearings!)
  expect(dates).toHaveLength(1)
  w.day = Number(dates[0])
  reviewClosures(w)
  for (const site of [a, b]) {
    expect(site.businesses![name].state).toBe('閉鎖')
    expect(site.factories).not.toContain(name)
  }
})

it('retains each port’s delivered sales and landed inventory without taxing a joint profit twice', () => {
  const { a, b, open, review, name, market, aShop, bShop } = pair()
  const p = a.plant!
  p.made[15] = 12
  p.used[15] = 9
  p.stock[15] = 3
  p.price[15] = 4
  b.plant!.price[15] = 4
  open()
  review()
  const joint = market.businesses![name]
  expect(aShop.revenue).toBeCloseTo(36)
  expect(bShop.revenue).toBeCloseTo(0)
  expect(a.enterpriseStock!.quantity[15]).toBe(3)
  expect(b.enterpriseStock!.quantity[15]).toBe(0)
  expect(aShop.revenue! + bShop.revenue!).toBeCloseTo(joint.revenue!)
  expect(aShop.inventory! + bShop.inventory!).toBeCloseTo(joint.inventory!)
  expect(aShop.profit + bShop.profit).toBeCloseTo(joint.profit)
  expect(corporateTax(aShop.profit) + corporateTax(bShop.profit)).toBeCloseTo(
    corporateTax(joint.profit),
  )
})

it('matches Wasm district pooling and branch payroll with unpaid wages', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const reference = pair(),
    actual = pair()
  function close(s: ReturnType<typeof pair>) {
    s.aShop.reserves = 1
    s.aShop.workers = 0
    s.bShop.payroll = 100
    s.bShop.workers = 2
    s.bShop.strike = 0.1
    s.market.labor = {
      employed: 2,
      force: 4,
      unemployed: 2,
      unemployment: 0.5,
      reference: 1,
      automation: 1,
      payroll: 100,
      incomeTax: 20,
    }
    s.market.plant!.made[15] = 100
    s.open()
    s.review()
  }
  close(reference)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  close(actual)
  expect(e.world!.counts[124]).toBe(1)
  expect(e.world!.counts[125]).toBe(1)
  expect(e.world!.counts[145]).toBe(1)
  expect(e.world!.counts[149]).toBe(1)
  expect(actual.a.dividends).toEqual(reference.a.dividends)
  expect(actual.market.businesses).toEqual(reference.market.businesses)
  expect(actual.aShop).toEqual(reference.aShop)
  expect(actual.bShop).toEqual(reference.bShop)
  expect(actual.a.subsidy).toBe(reference.a.subsidy)
  expect(actual.b.subsidy).toBe(reference.b.subsidy)
})

it('publishes this closing’s pooled accounts when only a branch identity or status changes', () => {
  const { a, b, name, open, market, aShop, bShop } = pair()
  function check(reserves: number) {
    withWorkplaces(() => {
      open()
      const row = workplaces(market.businesses)[0]
      expect(row.shop).toBe(market.businesses![name])
      expect(row.shop.reserves).toBe(reserves)
    })
  }
  aShop.reserves = 10
  bShop.reserves = 5
  check(15)
  a.businesses![name] = { ...aShop, reserves: 20 }
  check(25)
  b.businesses![name].state = '閉鎖'
  check(20)
  bShop.state = '稼働'
  check(25)
})

it('uses common weights only for firms represented across the whole district', () => {
  const { a, b, name, aShop, open, market } = pair()
  a.businesses!.食品工場 = { ...aShop }
  a.industry = 1
  b.industry = 3
  open()
  expect(firmBranches(market, name)!.map((x) => x.weight)).toEqual([0.25, 0.75])
  expect(firmBranches(market, '食品工場')![0].weight).toBe(1)
  b.industry = 1
  open()
  expect(firmBranches(market, name)!.map((x) => x.weight)).toEqual([0.5, 0.5])
  expect(firmBranches(market, '食品工場')![0].weight).toBe(1)
})

it('同じ総設備量で拠点間の能力が移った月も支店ごとに配分し直す', () => {
  const { a, b, aShop, bShop, name, market, review } = pair()
  const sites = [a, b]
  a.industry = 1
  b.industry = 3
  prepareMonthlyFirms(market, sites)
  const branches = firmBranches(market, name)!
  const pooled = market.businesses![name]
  review()
  for (const [left, right, weight] of [[1, 3, 0.25], [3, 1, 0.75], [0, 0, 0.5]]) {
    a.industry = left
    b.industry = right
    aShop.rate = 1
    bShop.rate = 0
    aShop.robots = { units: left, value: 2 * left, share: 1 }
    bShop.robots = { units: right, value: 3 * right, share: 0 }
    aShop.reserves = left + 5
    bShop.reserves = 20
    prepareMonthlyFirms(market, sites)
    expect(firmBranches(market, name)).toBe(branches)
    expect(market.businesses![name]).toBe(pooled)
    expect(branches.map((part) => part.weight)).toEqual([weight, 1 - weight])
    expect(pooled.rate).toBe(weight)
    expect(pooled.robots).toEqual({
      units: left + right, value: 2 * left + 3 * right, share: weight,
    })
    expect(pooled.reserves).toBe(25 + left)
    if (left) review()
  }
})

it('一部の都市だけで営業する企業の支店比率は他都市の設備量に依存しない', () => {
  const { a, b, aShop, bShop, name, market } = pair()
  const c = structuredClone(a)
  c.id = 'other'
  c.industry = 6
  b.industry = 3
  a.businesses!.食品工場 = { ...aShop }
  b.businesses!.食品工場 = { ...bShop }
  prepareMonthlyFirms(market, [a, b, c])
  const weights = (name: string) => firmBranches(market, name)!.map((part) => part.weight)
  expect(weights(name)).toEqual([0.1, 0.3, 0.6])
  expect(weights('食品工場')).toEqual([0.25, 0.75])
})

it('複数の基金を名簿順で合算し、支店に同じ持分を二重計上しない', () => {
  const { a, b, aShop, bShop, name, market, review } = pair()
  b.industry = 3
  aShop.outside = { f2: 5, f1: 4 }
  bShop.outside = { f0: 8, f2: 7 }
  prepareMonthlyFirms(market, [a, b])
  const first = market.businesses![name].outside!
  expect(Object.entries(first)).toEqual([['f2', 12], ['f1', 4], ['f0', 8]])
  review()
  expect(aShop.outside).toEqual({ f2: 3, f1: 1, f0: 2 })
  expect(bShop.outside).toEqual({ f0: 6, f2: 9, f1: 3 })
  aShop.outside = { f1: 2 }
  bShop.outside = { f1: 8 }
  prepareMonthlyFirms(market, [a, b])
  expect(market.businesses![name].outside).toEqual({ f1: 10 })
  expect(first).toEqual({ f2: 12, f1: 4, f0: 8 })
})

it('支店の増資と同数の名義変更を追い、決算済みの出資順を変えない', () => {
  const { a, b, aShop, bShop, market, name, review } = pair()
  const sites = [a, b]
  const first = { site: a.id, owner: 0, amount: 7 }
  const last = { site: b.id, owner: 1, amount: 12 }
  aShop.recoveryShares = [first]
  bShop.recoveryShares = [last]
  function open() {
    prepareMonthlyFirms(market, sites)
    return market.businesses![name].recoveryShares!
  }
  const initial = open()
  review()
  first.amount += 1
  expect(open()).toBe(initial)
  expect(initial[0].amount).toBe(8)
  review()
  const replacement = { site: b.id, owner: 2, amount: 12 }
  bShop.recoveryShares = [replacement]
  const updated = open()
  expect(updated).toEqual([first, replacement])
  expect(initial).toEqual([first, last])
  review()
  aShop.recoveryShares.push(last)
  expect(open()).toEqual([first, last, replacement])
  expect(updated).toEqual([first, replacement])
})
