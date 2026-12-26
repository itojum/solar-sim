import { it, expect } from 'vitest'
import { coldWorld } from './index'
import { closeBudget, mergeBudget, fiscalSnapshot } from './budget'
import { YEAR } from './core'
import { captureClosing, summarize, averagedWorld } from '../worker/periods'
const dt = 30 / YEAR
function fixture() {
  const w = coldWorld(19)
  const { f0: p, f1: s, f2: o } = w.factions
  for (const f of Object.values(w.factions)) {
    f.accounts!.gdp = f.accounts!.real = 1000
    f.accounts!.customs = 100
    f.accounts!.household = 0
  }
  s.overlordId = p.id
  return { w, p, s, o }
}
it('posts matching transfers and immediately installs paid works once, stopping at independence', () => {
  const { w, p, s } = fixture()
  closeBudget(w)
  const a = p.budget!,
    b = s.budget!
  expect(b.tribute).toBeGreaterThan(0)
  expect(a.tributeIncome).toBe(b.tribute)
  expect(a.foreignInvestment).toBeGreaterThan(0)
  expect(a.foreignInvestment).toBe(b.investmentIncome)
  expect(b.externalWorks).toBe(b.investmentIncome)
  const sites = Object.values(w.bases).filter((site) => site.ownerId === s.id)
  expect(
    sites.reduce((sum, site) => sum + (site.externalInvestment ?? 0), 0),
  ).toBeCloseTo(dt * b.externalWorks!)
  for (const site of sites)
    expect(site.externalCapital).toBe(site.externalInvestment)
  for (const t of [a, b]) {
    expect(t.balance).toBeCloseTo(t.revenue - t.spending)
    expect(t.reserves - t.debt).toBeCloseTo(t.balance * dt)
    expect(t.spending).toBeCloseTo(
      t.social +
        t.defense +
        t.infrastructure +
        t.research +
        t.interest +
        t.subsidy! +
        t.tribute! +
        t.grants! +
        t.foreignInvestment! +
        t.externalWorks!,
    )
  }
  expect(fiscalSnapshot(w)!.f1[16]).toBe(b.tribute)
  const old = captureClosing(w)
  delete s.overlordId
  w.day += 30
  closeBudget(w)
  expect(w.bases.b1.externalInvestment).toBe(0)
  const avg = averagedWorld(w, summarize([old, captureClosing(w)]))
  expect(avg.factions.f1.budget!.tribute).toBeCloseTo(b.tribute! / 2)
})
it('shares constrained funding across subjects while prioritizing damage', () => {
  const { w, p, s, o } = fixture()
  o.overlordId = p.id
  p.accounts!.customs = 1
  s.accounts!.customs = o.accounts!.customs = 0
  w.bases.b3.ownerId = s.id
  w.bases.b3.damage = 0.7
  closeBudget(w)
  expect(p.budget!.grants).toBeGreaterThan(0)
  expect(s.budget!.tribute).toBe(0)
  expect(p.budget!.grants! + p.budget!.foreignInvestment!).toBeCloseTo(0.12)
  expect(p.budget!.grants!).toBeCloseTo(
    s.budget!.grantIncome! + o.budget!.grantIncome!,
  )
  expect(w.bases.b3.externalInvestment!).toBeGreaterThan(
    w.bases.b1.externalInvestment!,
  )
  expect(
    w.bases.b3.externalInvestment! + w.bases.b1.externalInvestment!,
  ).toBeCloseTo(s.budget!.investmentIncome! * dt)
})
it('consolidates internal transfers while preserving installed works and net balance', () => {
  const { w, p, s } = fixture()
  closeBudget(w)
  const a = p.budget!,
    b = s.budget!
  const total = a.balance + b.balance
  const investment = a.foreignInvestment!
  const local = a.infrastructure + b.infrastructure
  mergeBudget(a, b, w.day)
  expect(a.tribute).toBe(0)
  expect(a.tributeIncome).toBe(0)
  expect(a.foreignInvestment).toBe(0)
  expect(a.externalWorks).toBe(0)
  expect(a.infrastructure).toBeCloseTo(local + investment)
  expect(a.revenue - a.spending).toBeCloseTo(total)
})
it('excludes real arrears from donor funding but tolerates settlement rounding', () => {
  const { w, p, s } = fixture()
  closeBudget(w)
  p.budget!.finance!.missed = 1e-14
  w.day += 30
  closeBudget(w)
  expect(p.budget!.foreignInvestment).toBeGreaterThan(0)
  const installed = w.bases.b1.externalCapital
  p.budget!.finance!.missed = 1
  w.day += 30
  closeBudget(w)
  expect(p.budget!.foreignInvestment).toBe(0)
  expect(p.budget!.grants).toBe(0)
  expect(s.budget!.investmentIncome).toBe(0)
  expect(w.bases.b1.externalCapital).toBe(installed)
})
it('scales a small colony by its own economy and population', () => {
  const { w, p, s } = fixture()
  p.accounts!.gdp = 1e10
  p.accounts!.residents = 1e9
  s.accounts!.residents = 100
  closeBudget(w)
  expect(s.budget!.tribute).toBeGreaterThan(0)
  expect(s.budget!.investmentIncome).toBeCloseTo(4)
  const legacy = captureClosing(w)
  delete legacy.transfersf1
  const avg = averagedWorld(w, summarize([legacy, captureClosing(w)]))
  expect(avg.factions.f1.budget!.investmentIncome).toBeCloseTo(2)
})
it('keeps projects funded when creditors can roll the maturing debt', () => {
  const { w, p } = fixture()
  closeBudget(w)
  const b = p.budget!
  b.reserves = 0
  b.debt = 800
  b.finance!.principal = [0, 0, 800]
  b.finance!.lots = [
    { due: w.day + 30, rate: 0.015, claims: { bank: 25 } },
    { due: w.day + 900, rate: 0.015, claims: { bank: 775 } },
  ]
  w.day += 30
  closeBudget(w)
  expect(p.budget!.foreignInvestment).toBeGreaterThan(0)
})
