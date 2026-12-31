import { coverInventoryPayroll, openBank } from './credit'
import { decisionRow } from './firmDecisions'
import { RegionalBooks, closeRegions, withRegionalBooks } from './regionalBooks'
import { exportShop } from './branchLedger'
import { WorkplaceColumns, closedState, state, workplaceRow } from './workplaceColumns'
import { setProfit } from './branchFacts'
import { sellOutput } from './sales'
import { factoryItems } from './factories'
import { equipmentUpkeep, factoryUpkeep, maintenanceUnits } from './facilities'
import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { corporateTax } from './tax'
import { reviewClosures } from './business'
import { prepareRegionalFirms, reviewRegionalFirms } from './regionalFirms'
import { openDistrict } from './regionalProduction'
import { allocateSubsidies } from './subsidies'
import { borrower, branchRegister, firmBranches } from './firmBranches'
import { acquire, investor } from './investment'
import { laborEfficiency } from './staffingFactor'
import { replacementDesk } from './process'
import type { Business } from './types'

// Reconstruct only for comparisons to the independent object-based fixture.
function figures(account: Business) {
  const { columns: a, id } = decisionRow(account)!
  return {
    ...account,
    rate: a.rate[id],
    profit: a.profit[id],
    losses: a.losses[id],
    workers: a.workers[id],
    openings: a.openings[id],
    hours: a.hours[id],
    payroll: a.payroll[id],
    expansion: a.expansion[id],
    trainedLimit: a.trainedLimit[id],
    strike: a.strike[id],
    capitalBase: a.capitalBase[id],
    originalBase: a.originalBase[id],
    wage: a.workers[id] ? a.payroll[id] / a.workers[id] : undefined,
  }
}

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

it('refreshes physical rows on reuse while pooled accounts stay independent', () => {
  const { aShop, bShop, name, market, open, review } = pair()
  const jobs = new WorkplaceColumns()
  const books = new RegionalBooks()
  const slot = { id: 3, generation: 1, shop: aShop, name }
  aShop.openings = 4
  bShop.openings = 7
  aShop.trainedLimit = 0
  open()
  const list = firmBranches(market, name)
  jobs.bind(slot)
  jobs.columns.workers[3] = 2
  withRegionalBooks(books, open)
  expect(firmBranches(market, name)).toBe(list)
  const pooled = market.businesses![name]
  expect(workplaceRow(pooled)).toBeUndefined()
  expect(figures(pooled).workers).toBe(3)
  expect(figures(pooled).openings).toBe(11)
  expect(figures(pooled).trainedLimit).toBe(7)
  // The row ID can change owners without changing either shop identity.
  jobs.release(slot)
  jobs.bind({ ...slot, generation: 2, shop: bShop })
  jobs.columns.workers[3] = 5
  withRegionalBooks(books, () => {
    open()
    expect(firmBranches(market, name)).toBe(list)
    expect(figures(market.businesses![name]).workers).toBe(7)
    review()
    expect(state(bShop)).toBe(aShop.state)
    expect(bShop.state).toBeUndefined()
    const restored: Business = JSON.parse(JSON.stringify(exportShop(bShop)))
    expect(restored).toMatchObject({ workers: 5, openings: 7, state: aShop.state })
    expect(restored).not.toHaveProperty('employment')
    expect(workplaceRow(restored)).toBeUndefined()
  })
  jobs.columns.state[3] = closedState
  open()
  expect(firmBranches(market, name)).toHaveLength(1)
  expect(market.businesses![name].workers).toBe(2)
})

it('scans closures in site order after a contiguous row range becomes sparse', () => {
  const { a, name, aShop, bShop, market, open } = pair()
  const jobs = new WorkplaceColumns()
  const second = { ...aShop, workers: 8 }
  a.businesses!.加工所 = second
  const slot = { name: '加工所', id: 8, generation: 1, shop: second }
  jobs.bind({ name, id: 7, generation: 1, shop: aShop })
  jobs.bind(slot)
  jobs.bind({ name, id: 15, generation: 1, shop: bShop })
  open()
  const prior = branchRegister(market)
  jobs.columns.workers[8] = 6
  open()
  expect(branchRegister(market)).toBe(prior)
  expect(market.businesses!.加工所.workers).toBe(6)
  jobs.columns.state[8] = closedState
  open()
  expect(firmBranches(market, '加工所')).toBeUndefined()
  expect(firmBranches(market, name)).toHaveLength(2)

  // The same two shops are now bound to nonconsecutive rows. The old
  // physical slot belongs to an unrelated, active shop.
  jobs.release(slot)
  jobs.bind({ ...slot, generation: 2, shop: { state: '稼働' } as Business })
  jobs.bind({ ...slot, id: 4, generation: 3 })
  const closed = branchRegister(market)
  open()
  expect(branchRegister(market)).toBe(closed)
  expect(firmBranches(market, '加工所')).toBeUndefined()
  jobs.columns.state[4] = jobs.columns.state[7]
  open()
  expect(firmBranches(market, '加工所')?.[0].shop).toBe(second)
  expect(market.businesses!.加工所.workers).toBe(6)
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

it('retains ordered membership until closure, replacement or reordering', () => {
  const { a, b, market, open, name, aShop } = pair()
  open()
  const old = branchRegister(market)!.index
  expect(Array.from(old.member.slice(0, 2))).toEqual([0, 1])
  expect(old.offset[1]).toBe(2)
  open()
  expect(branchRegister(market)!.index).toBe(old)
  aShop.state = '閉鎖'
  open()
  const changed = branchRegister(market)!.index
  expect(changed).not.toBe(old)
  expect(changed.offset[1]).toBe(1)
  expect(changed.member[0]).toBe(1)
  expect(borrower(market, name)).toBe(b)
  a.businesses![name] = { ...aShop, state: '稼働' }
  open()
  expect(borrower(market, name)).toBe(a)
  prepareRegionalFirms(market, [b, a])
  expect(borrower(market, name)).toBe(b)
})

it('sums installed scale in branch order and applies each site’s own payroll', () => {
  const { a, b, market, name, aShop, bShop, open } = pair()
  a.industry = 3.25
  b.industry = 0.5
  aShop.payroll = 120
  bShop.payroll = 7
  for (const site of [a, b]) {
    site.plant!.made[15] = 18
    site.plant!.stock[15] = 8
    site.plant!.used[15] = 10
    site.plant!.productionCost![15] = 12
  }
  open()
  const branches = firmBranches(market, name)!
  const reference = structuredClone(branches)
  // A separately supplied list follows the generic payroll path.
  const expected = sellOutput(market, name, [15], reference)
  const actual = sellOutput(market, name, factoryItems(name), branches, true)
  expect(actual).toEqual({ ...expected, scale: 3.75 })
  expect(branches.map(({ shop }) => shop)).toEqual(
    reference.map(({ shop }) => shop),
  )
})

it('resets every pooled field and replaces the account on membership change', () => {
  const { market, open, name, aShop, bShop } = pair()
  const books = new RegionalBooks()
  const prepare = () => withRegionalBooks(books, open)
  prepare()
  const pooled = market.businesses![name]
  const before = structuredClone(figures(pooled))
  const plans = branchRegister(market)!.decisions!
  const id = plans.ids[name]!
  const priorColumns = plans.columns
  expect(pooled).not.toBe(aShop)
  expect(pooled).not.toBe(bShop)
  for (const key of Object.keys(pooled))
    if (key !== 'regionalRow') Reflect.set(pooled, key, 42)
  priorColumns.profit[id] = 42
  prepare()
  expect(market.businesses![name]).not.toBe(pooled)
  expect(plans.columns).not.toBe(priorColumns)
  expect(figures(market.businesses![name]).profit).toBe(before.profit)
  expect(figures(pooled).profit).toBe(42)
  prepare()
  expect(market.businesses![name]).toBe(pooled)
  expect(plans.columns).toBe(priorColumns)
  expect(figures(pooled)).toStrictEqual(before)
  aShop.state = '閉鎖'
  prepare()
  expect(market.businesses![name]).not.toBe(pooled)
  expect(figures(market.businesses![name]).profit).toBe(bShop.profit)
})

it('uses current columns after an edit and posts through ordered branch IDs', () => {
  const books = new RegionalBooks()
  const active = pair()
  const reference = pair()
  const finish = (s: ReturnType<typeof pair>) => {
    s.open()
    s.review()
  }
  withRegionalBooks(books, () => finish(active))
  finish(reference)
  const page = books.begin()
  closeRegions(page)
  books.complete(page)
  setProfit(active.aShop, 17)
  reference.aShop.profit = 17
  reference.open()
  withRegionalBooks(books, () => active.open())
  expect(books.branchesReused).toBe(0)
  expect(figures(active.market.businesses![active.name])).toStrictEqual(reference.market.businesses![reference.name])
  withRegionalBooks(books, () => active.review())
  reference.review()
  expect(exportShop(active.aShop)).toEqual(reference.aShop)
  expect(exportShop(active.bShop)).toEqual(reference.bShop)
})

it('prevents cash account writes from replacing operating decisions by firm ID', () => {
  const s = pair()
  const books = new RegionalBooks()
  withRegionalBooks(books, () => {
    s.open()
    const plans = branchRegister(s.market)!.decisions!
    const id = plans.ids[s.name]!
    const pending: Array<() => void> = []
    reviewRegionalFirms(s.w, s.market, [s.a, s.b], pending)
    allocateSubsidies(s.w, [s.market])
    const post = pending.pop()!
    for (const finish of pending) finish()
    expect(plans.columns.action[id]).not.toBe(0)
    const pooled = s.market.businesses![s.name]
    expect(Reflect.set(pooled, 'losses', 999)).toBe(false)
    expect(Reflect.set(pooled, 'rate', -1)).toBe(false)
    expect(figures(pooled).losses).toBe(plans.columns.losses[id])
    expect(figures(pooled).rate).toBe(plans.columns.rate[id])
    post()
    for (const shop of [s.aShop, s.bShop]) {
      expect(shop.rate).toBe(plans.columns.rate[id])
      expect(shop.losses).toBe(plans.columns.losses[id])
    }
    s.open()
    expect(branchRegister(s.market)!.decisions).toBe(plans)
    expect(plans.columns.action[id]).toBe(0)
    s.aShop.state = '閉鎖'
    s.open()
    expect(branchRegister(s.market)!.decisions).not.toBe(plans)
  })
})

it('shares current capacity ratios only across firms with all sites active', () => {
  const { a, b, name, aShop, bShop, open, market } = pair()
  a.businesses!.食品工場 = { ...aShop, rate: 0.5 }
  b.businesses!.食品工場 = { ...bShop }
  a.businesses!.銅鉱山 = { ...aShop }
  b.businesses!.銅鉱山 = { ...bShop, state: '閉鎖' }
  const books = new RegionalBooks()
  const weights = (key: string) => firmBranches(market, key)!.map((x) => x.weight)
  withRegionalBooks(books, () => {
    for (const [left, right, ratio] of [[3, 1, 0.75], [0, 0, 0.5], [1, 3, 0.25]]) {
      a.industry = left
      b.industry = right
      open()
      expect(weights(name)).toEqual([ratio, 1 - ratio])
      expect(weights('食品工場')).toEqual([ratio, 1 - ratio])
      expect(weights('銅鉱山')).toEqual([1])
      expect(figures(market.businesses!.食品工場).rate).toBe(1 - ratio / 2)
    }
  })
})

it('prices replacement robots from the firm row and installs them only at real sites', () => {
  const plain = pair()
  const active = pair()
  for (const s of [plain, active]) {
    s.a.industry = 3
    s.b.industry = 1
    for (const shop of [s.aShop, s.bShop]) {
      shop.workers = 80
      shop.openings = 100
      shop.payroll = 80
      shop.reserves = 1000
    }
    s.aShop.hours = 36
    s.bShop.hours = 52
    s.aShop.robots = { units: 1, share: 0.05, value: 10 }
    s.bShop.robots = { units: 2, share: 0.01, value: 20 }
    const gear = structuredClone(s.a.equipment!.製鋼所)
    gear.levels.automation = 4
    s.market.equipment = { [s.name]: gear }
    s.market.plant!.price[26] = 10
    s.market.labor = {
      employed: 160, force: 200, unemployed: 40, unemployment: 0.2,
      reference: 1, automation: 4, payroll: 160, incomeTax: 32,
    }
  }
  plain.open()
  withRegionalBooks(new RegionalBooks(), () => {
    active.open()
    const plans = branchRegister(active.market)!.decisions!
    const id = plans.ids[active.name]!
    const account = active.market.businesses![active.name]
    expect(account.robots).toBeUndefined()
    expect(plans.columns.robotUnits[id]).toBe(3)
    expect(plans.columns.robotShare[id]).toBe(0.05 * 0.75 + 0.01 * 0.25)
    expect(plans.columns.hours[id]).toBe(40)
    const efficiency = laborEfficiency(active.market, active.name)
    expect(efficiency).toBeGreaterThan(0)
    expect(efficiency).toBe(laborEfficiency(plain.market, plain.name))
    for (const site of [active.a, active.b]) {
      const shop = site.businesses![active.name]
      expect(shop.robots).toBeDefined()
      expect(laborEfficiency(site, active.name, { shop, gear: site.equipment?.[active.name] }))
        .toBe(laborEfficiency(site, active.name))
    }
    // Cash and arrears remain live while the shift and wage come from the row.
    expect(Reflect.set(account, 'hours', 0)).toBe(false)
    expect(Reflect.set(account, 'wage', 0)).toBe(false)
    const buy = (s: ReturnType<typeof pair>) => {
      const desk = replacementDesk()
      desk.order(s.market, 0)
      const amount = desk.budget[26]
      desk.delivered[26] = 1
      desk.settle(s.market)
      return amount
    }
    const units = buy(plain)
    expect(units).toBeGreaterThan(0)
    expect(buy(active)).toBe(units)
    expect(active.aShop).toEqual(plain.aShop)
    expect(active.bShop).toEqual(plain.bShop)
    expect(active.aShop.robots!.units).toBe(1 + units * 0.75)
    account.arrears = 1
    expect(buy(active)).toBe(0)
  })
})

it('keeps a single numeric row for each firm across membership rebuilds', () => {
  const s = pair()
  withRegionalBooks(new RegionalBooks(), () => {
    s.aShop.payroll = 2
    s.bShop.payroll = 6
    s.open()
    const first = s.market.businesses![s.name]
    const plans = branchRegister(s.market)!.decisions!
    const id = plans.ids[s.name]!
    expect('wage' in first).toBe(false)
    expect(figures(first).wage).toBe(4)
    for (const key of ['rate', 'profit', 'losses', 'expansion', 'hours', 'payroll', 'workers', 'openings'] as const) {
      plans.columns[key][id] = 3
      expect(key in first).toBe(false)
      expect(figures(first)[key]).toBe(3)
      expect(Reflect.set(first, key, 100)).toBe(false)
    }
    expect(figures(first).wage).toBe(1)
    s.aShop.state = '閉鎖'
    s.open()
    const second = s.market.businesses![s.name]
    expect(figures(second).wage).toBe(6)
    s.open()
    const active = branchRegister(s.market)!.decisions!
    expect(s.market.businesses![s.name]).toBe(first)
    expect(figures(first).wage).toBe(6)
    active.columns.payroll[active.ids[s.name]!] = 10
    expect(figures(first).wage).toBe(10)
    expect(figures(second).wage).toBe(6)
    expect(plans.columns.payroll[id]).toBe(3)
  })
})

it('resets the firm row once when an idle regional factory is acquired', () => {
  const s = pair()
  for (const shop of [s.aShop, s.bShop]) {
    shop.state = '休止'
    shop.rate = 0
    shop.losses = 14
  }
  s.a.businesses!.食品工場 = {
    ...s.aShop, state: '稼働', profit: 5, rate: 1, reserves: 100,
  }
  withRegionalBooks(new RegionalBooks(), s.open)
  const plans = branchRegister(s.market)!.decisions!
  const id = plans.ids[s.name]!
  const account = s.market.businesses![s.name]
  expect(acquire(s.w, s.market, s.name, account)).toBe(true)
  expect(plans.columns.rate[id]).toBe(0.5)
  expect(plans.columns.losses[id]).toBe(0)
  expect(figures(account).rate).toBe(0.5)
  expect(figures(account).losses).toBe(0)
  expect(account.reserves + s.market.businesses!.食品工場.reserves).toBe(100)
})

it('orders equipment and settles joint cash without reading projected decision fields', () => {
  const s = pair()
  s.aShop.reserves = 1000
  s.aShop.revenue = 100
  s.aShop.payroll = 20
  s.bShop.payroll = 10
  s.aShop.expansion = 0.5
  s.bShop.expansion = 0.25
  s.market.plant!.made[15] = 100
  withRegionalBooks(new RegionalBooks(), () => {
    s.open()
    const books = s.market.businesses!
    const account = books[s.name]
    const projected = new Set([
      'profit', 'losses', 'rate', 'payroll', 'workers',
      'openings', 'hours', 'wage', 'expansion',
      'trainedLimit', 'strike', 'capitalBase', 'originalBase',
    ])
    books[s.name] = new Proxy(account, {
      get(target, key) {
        if (typeof key === 'string' && projected.has(key))
          throw new Error('read from pooled account: ' + key)
        return Reflect.get(target, key)
      },
    })
    const desk = replacementDesk()
    desk.order(s.market, 2)
    laborEfficiency(s.market, s.name)
    s.review()
    const plans = branchRegister(s.market)!.decisions!
    const id = plans.ids[s.name]!
    expect(plans.columns.payroll[id]).toBe(30)
    expect(plans.columns.expansion[id]).toBe(0.375)
    expect(s.aShop.rate).toBe(plans.columns.rate[id])
    expect(s.aShop.reserves + s.bShop.reserves).toBeCloseTo(account.reserves)
  })
})

it('checks the pooled profit and loss streak for emergency inventory credit', () => {
  const s = pair()
  const owner = s.w.factions[s.a.ownerId]
  const bank = (owner.bank = openBank())
  bank.crisis = true
  bank.stress = 0.1
  bank.cash = bank.equity = 1000
  withRegionalBooks(new RegionalBooks(), () => {
    s.open()
    const account = s.market.businesses![s.name]
    const { columns, id } = decisionRow(account)!
    account.earningsTrend = 50
    account.turnoverTrend = account.revenue = 100
    account.stockChange = 100
    columns.payroll[id] = 10
    columns.profit[id] = 20
    columns.losses[id] = 1
    coverInventoryPayroll(s.market, owner)
    expect(bank.book).toHaveLength(0)
    columns.losses[id] = 0
    coverInventoryPayroll(s.market, owner)
    expect(bank.book).toHaveLength(1)
    expect(bank.book[0].bridge).toBe(true)
    expect(bank.loans).toBe(10)
  })
})

it('excludes loss-making firms when choosing a regional buyer', () => {
  const s = pair()
  s.aShop.reserves = 1000
  withRegionalBooks(new RegionalBooks(), () => {
    s.open()
    const account = s.market.businesses![s.name]
    const { columns, id } = decisionRow(account)!
    columns.profit[id] = -1
    expect(investor(s.market, 10, '別会社')).toBeUndefined()
    columns.profit[id] = 1
    expect(investor(s.market, 10, '別会社')?.x).toBe(account)
  })
})

it('prices upkeep from the current firm page and preserves a detached quote', () => {
  const { market, name, open } = pair()
  market.facilities = [{ type: name, level: 1 }]
  withRegionalBooks(new RegionalBooks(), () => {
    open()
    const account = market.businesses![name]
    const { columns, id } = decisionRow(account)!
    columns.rate[id] = 0
    columns.expansion[id] = 0.5
    const weights: number[] = []
    maintenanceUnits(market, weights)
    expect(weights).toEqual([equipmentUpkeep(market, 0), factoryUpkeep(market, name)])
    const detached = { ...market, businesses: { [name]: account } }
    open()
    const next = decisionRow(market.businesses![name])!
    next.columns.rate[next.id] = 1
    next.columns.expansion[next.id] = 0
    const revised: number[] = []
    maintenanceUnits(market, revised)
    expect(revised[0] * 0.3).toBeCloseTo(weights[0])
    expect(revised[1] * 1.5 * 0.3).toBeCloseTo(weights[1])
    const old: number[] = []
    maintenanceUnits(detached, old)
    expect(old).toEqual(weights)
  })
})
