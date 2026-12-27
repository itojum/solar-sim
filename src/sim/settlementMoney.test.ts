import { housingOutput } from './housing'
import { closeBudget } from './budget'
import { it, expect } from 'vitest'
import { coldWorld, createWorld, step } from './index'
import { settleCash } from './business'
import { tradeSnapshot, bookSale, closeAccounts } from './accounts'
import { YEAR, relationKey } from './core'
import { incomeRate } from './tax'
import { recruit } from './labor'

it('withholds only on disbursement and pays arrears from after-tax earnings once', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const x = b.businesses!.浄水施設
  const due = x.payroll!,
    total = b.labor!.payroll
  x.reserves = due / 4
  x.capacity = 4 * due
  x.profit = -due
  settleCash(b, x)
  expect(x.disbursed).toBeCloseTo(due / 4)
  expect(x.arrears).toBeCloseTo(0.75 * due)
  expect(x.reserves).toBe(0)
  expect(b.labor!.incomeTax).toBeCloseTo((total - 0.75 * due) * incomeRate)
  x.profit = due
  b.labor!.payroll = total
  settleCash(b, x)
  expect(x.arrears).toBe(0)
  expect(x.reserves).toBeCloseTo(0.05 * due)
  expect(x.disbursed).toBeCloseTo(1.75 * due)
  expect(b.labor!.incomeTax).toBeCloseTo((total + 0.75 * due) * incomeRate)
})
it('does not inflate the cost of living with unavailable processed food', () => {
  const b = createWorld(2026).bases.b0,
    p = b.plant!
  p.stock[31] = 0
  p.price[31] = 100
  // Recruiting changes the employment mix used by the next wage review.
  const expensive = structuredClone(b)
  expensive.plant!.price[31] = 10000
  recruit(b, 1)
  recruit(expensive, 1)
  expect(expensive.labor!.reference).toBe(b.labor!.reference)
})
it('uses matching periods for the trade series, population, production and government income', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const f = w.factions.f0
  const homes = Object.values(w.bases).filter((b) => b.ownerId === f.id)
  const pop = homes.reduce((sum, b) => sum + b.accounts!.residents!, 0)
  expect(f.accounts!.residents).toBeCloseTo(pop)
  expect(f.budget!.income).toBeCloseTo(
    (homes.reduce(
      (n, b) =>
        n +
        Object.values(b.businesses!).reduce(
          (v, x) => v + (x.disbursed ?? 0),
          0,
        ),
      0,
    ) *
      incomeRate *
      YEAR) /
      30,
  )
  w.bases.b0.population *= 0.2
  expect(f.accounts!.residents).toBeCloseTo(pop)
  w.relations[relationKey('f0', 'f1')] = 80
  closeAccounts(w) // Start a fresh period with no physical shipments.
  const prior = tradeSnapshot(w)!
  bookSale(w, w.bases.b0, w.bases.b1, 3, 100, 2, 10)
  closeAccounts(w)
  const snap = tradeSnapshot(w)!
  // Remote service sales also enter the ledger, independently of this shipment.
  for (const id in snap) for (let i = 0; i < 2; i++) snap[id][i] -= prior[id][i]
  expect(snap.f0[0]).toBeCloseTo((200 * YEAR) / 30)
  expect(snap.f0[0]).toBeCloseTo(snap.b0[0], 8)
  expect(snap.f1[1]).toBeCloseTo(snap.earth[1])
  expect(snap.f0[0]).toBeCloseTo(snap.f1[1])
})
it('taxes delivered household goods independently of investment, unconsumed inventory and GDP', () => {
  const w = createWorld(2026)
  for (let d = 0; d < 30; d++) step(w)
  const f = w.factions.f1,
    b = w.bases.b1
  const sites = Object.values(w.bases).filter((site) => site.ownerId === f.id)
  const value = sites.reduce((sum, site) => sum + site.plant!.household!, 0)
  expect(value).toBeGreaterThan(0)
  const rent = sites.reduce((s, b) => s + housingOutput(b), 0)
  expect(f.accounts!.household).toBeCloseTo(((value + rent) * YEAR) / 30)
  expect(f.budget!.consumption).toBeCloseTo(((value * YEAR) / 30) * 0.065)
  const p = b.plant!
  for (const site of sites) site.plant!.household = 0
  p.made[35] += 1000
  closeAccounts(w)
  closeBudget(w)
  expect(f.accounts!.gdp).toBeGreaterThan(0)
  expect(f.budget!.consumption).toBeCloseTo(0, 6)
})

it('reserves the next payroll and idle employees’ claims before paying dividends', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const x = b.businesses!.採掘場
  Object.assign(x, { reserves: 50, capacity: 5, payroll: 20, profit: 0 })
  settleCash(b, x)
  expect(x.reserves).toBe(20)
  x.payroll = 0
  x.arrears = 12
  settleCash(b, x)
  expect(x.reserves).toBe(12)
  expect(x.arrears).toBe(12)
})

it('keeps hiring frozen during shortages and inquiries until payroll is settled', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const mine = b.businesses!.採掘場
  const yard = b.businesses!.造船所
  for (const shop of [mine, yard])
    Object.assign(shop, { workers: 0, delinquent: 3, arrears: 10 })
  b.stock.metal = b.reserves.metal
  recruit(b, 1)
  expect(mine.hired).toBe(0)
  expect(yard.hired).toBe(0)
  b.stock.metal *= 0.5
  b.yardActivity = { cost: 0, sales: 0, recruiting: 10 }
  recruit(b, 1)
  expect(mine.hired).toBe(0)
  expect(yard.hired).toBe(0)
  for (const shop of [mine, yard])
    Object.assign(shop, { delinquent: 0, arrears: 0 })
  recruit(b, 1)
  expect(mine.hired).toBeGreaterThan(0)
  expect(yard.hired).toBeGreaterThan(0)
})

it('shares reduced shifts among protected mine workers without compounding hours', () => {
  const b = coldWorld(2026).bases.b0
  recruit(b, 1)
  const x = b.businesses!.採掘場
  Object.assign(x, { losses: 3, state: '休止', rate: 0 })
  for (let i = 0; i < 2; i++) {
    recruit(b, 1)
    expect(x.workers).toBeGreaterThan(0)
    expect(x.hours).toBe(b.businesses!.浄水施設.hours! / 2)
    expect(x.payroll).toBeCloseTo(x.workers! * x.wage!)
  }
})
