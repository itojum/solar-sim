import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { corporateTax } from './tax'
import { reviewClosures } from './business'
import { prepareRegionalFirms, reviewRegionalFirms } from './regionalFirms'
import { openDistrict } from './regionalProduction'
import { allocateSubsidies } from './subsidies'
import { borrower } from './firmBranches'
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
