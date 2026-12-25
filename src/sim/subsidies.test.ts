import { it, expect } from 'vitest'
import { coldWorld, createWorld, step } from './index'
import { allocateSubsidies } from './subsidies'
import { YEAR } from './core'
import { recruit } from './labor'

function fixture() {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  recruit(b, 1)
  b.plant!.made[0] = 1e6
  const x = b.businesses!.浄水施設
  Object.assign(x, { profit: -100, reserves: 0 })
  const c = structuredClone(b)
  c.id = 'other'
  return { w, b, c, f, x, y: c.businesses!.浄水施設 }
}

it('caps the opening pool and apportions claims without first-come priority', () => {
  const { w, b, c, x, y, f } = fixture()
  x.profit = -1e10
  y.profit = -2e10
  allocateSubsidies(w, [b, c])
  const cap = f.subsidyBudget!
  expect(cap.opening).toBe(true)
  expect(cap.limit).toBeGreaterThan(0)
  expect(cap.limit).toBeLessThan(cap.requested)
  expect(cap.paid).toBeCloseTo(cap.limit)
  expect(b.subsidy).toBeCloseTo(cap.limit / 3)
  expect(c.subsidy).toBeCloseTo((2 * cap.limit) / 3)
  allocateSubsidies(w, [c, b])
  expect(b.subsidy).toBeCloseTo(cap.limit / 3)
  expect(c.subsidy).toBeCloseTo((2 * cap.limit) / 3)
  c.stock.water = 0
  allocateSubsidies(w, [b, c])
  expect(b.subsidy).toBe(0)
  expect(c.subsidy).toBeCloseTo(cap.limit)
})
it('reduces chronic support and excludes profitable, self-financed and nonessential firms', () => {
  const { w, b, x } = fixture()
  const grants: number[] = []
  for (const n of [0, 3, 6, 12, 24]) {
    x.losses = n
    allocateSubsidies(w, [b])
    grants.push(x.subsidy!)
  }
  expect(grants[0]).toBeGreaterThan(0)
  for (let n = 1; n < grants.length; n++)
    expect(grants[n]).toBeLessThan(grants[n - 1])
  expect(grants.at(-1)).toBeGreaterThan(0)
  b.stock.water = 0
  allocateSubsidies(w, [b])
  expect(x.subsidy).toBeGreaterThan(0)
  b.labor!.unemployment = 0
  b.businesses!.採掘場.profit = -1e7
  x.reserves = 1e6
  allocateSubsidies(w, [b])
  expect(b.subsidy).toBe(0)
  x.reserves = 0
  x.profit = 1
  allocateSubsidies(w, [b])
  expect(b.subsidy).toBe(0)
})
it('uses one national limit per closing and posts only awarded amounts to the budget', () => {
  const w = createWorld(2026)
  for (let day = 0; day < 60; day++) step(w)
  for (const f of Object.values(w.factions)) {
    const cap = f.subsidyBudget!
    expect(cap.opening).toBe(false)
    expect(cap.paid).toBeLessThanOrEqual(cap.limit)
    expect((f.budget!.subsidy! * 30) / YEAR).toBeCloseTo(cap.paid)
  }
})

it('responds to falling tax receipts, sovereign debt and financial stress', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0,
    f = w.factions[b.ownerId],
    budget = f.budget!
  const water = b.businesses!.浄水施設
  Object.assign(water, { profit: -1e12, reserves: 0 })
  budget.revenue = 1000
  budget.trend = 5000
  budget.debt = 0
  budget.stress = 0
  allocateSubsidies(w, [b])
  expect(f.subsidyBudget!.limit).toBeCloseTo((30 / YEAR) * 60)
  budget.revenue = 400
  allocateSubsidies(w, [b])
  expect(f.subsidyBudget!.limit).toBeCloseTo((30 / YEAR) * 26)
  budget.debt = budget.trend
  budget.stress = 1
  allocateSubsidies(w, [b])
  expect(f.subsidyBudget!.limit).toBeLessThan((30 / YEAR) * 26)
  expect(f.subsidyBudget!.requested).toBeGreaterThan(f.subsidyBudget!.paid)
})
it('chooses one internal mandate per firm, without stacking overlapping claims', () => {
  const { w, b, f, x } = fixture()
  x.profit = 0
  const name = '冶金工場'
  b.factories = [name]
  b.status = 'stable'
  b.labor!.unemployment = 0
  const firm = b.businesses![name]
  Object.assign(firm, {
    profit: -100,
    reserves: 0,
    revenue: 300,
    payroll: 100,
    workers: 100,
    losses: 0,
  })
  const check = (purpose: string, expected: number) => {
    allocateSubsidies(w, [b])
    expect(Object.keys(f.subsidyBudget!.allocations!)).toEqual([purpose])
    expect(b.subsidy).toBeCloseTo(expected)
    expect(f.subsidyBudget!.requested).toBeCloseTo(expected)
  }
  check('recovery', 25)
  firm.losses = 6
  allocateSubsidies(w, [b])
  expect(b.subsidy).toBe(0)
  firm.losses = 0
  b.labor!.unemployment = 0.2
  check('jobs', 65)
  b.labor!.unemployment = 0
  f.duties = {
    day: w.day,
    periods: 12,
    balance: 0,
    gdp: 1,
    capacity: [],
    demand: [],
    adjustment: [],
    dependency: [],
  }
  f.duties.dependency[15] = 1
  b.plant!.made[15] = 10
  check('industry', 65 - 0.3 * f.values.trade)
  delete f.duties
  b.status = 'settling'
  b.stability = 0
  check('frontier', 35 + 0.3 * f.values.expansion)
  b.status = 'stable'
  firm.profit = 0
  const dock = b.businesses!.造船所
  Object.assign(dock, { profit: -100, reserves: 0, revenue: 10, workers: 10 })
  check('strategic', 24 + 0.3 * f.values.military)
  dock.profit = 0
  x.profit = -100
  b.stock.water = 0
  check('public', 100)
})
