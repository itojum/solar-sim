import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { YEAR } from './core'
import { insuredShare, renewInsurance } from './insurance'
import { networkServices, prepareServices } from './services'
import { captureClosing, summarize, averagedWorld } from '../worker/periods'

function monthly() {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  return w
}
it('guarantees a basic package with no cash and never finances undelivered appointments', () => {
  const b = monthly().bases.b0
  b.serviceDemand = 0
  prepareServices(b)
  const m = b.serviceMarket!.医療
  expect(m.orders).toBeCloseTo(m.need * insuredShare(b))
  networkServices([b])
  expect(m.served).toBeGreaterThan(0)
  expect(b.serviceSales).toBeCloseTo(b.insurance!.payouts)
  b.businesses!.医療.workers = 0
  networkServices([b])
  expect(b.insurance!.payouts).toBe(0)
  expect(b.serviceSales).toBe(0)
})
it('posts payroll deductions and earned claims once and preserves fiscal period units', () => {
  const w = monthly(),
    f = w.factions.f0
  const rows = []
  let total = 0
  for (let month = 0; month < 3; month++) {
    let premiums = 0,
      payouts = 0
    for (const b of Object.values(w.bases)) {
      if (b.ownerId !== f.id || !b.insurance) continue
      premiums += b.labor!.payroll * b.insurance.rate
      payouts += b.insurance.payouts
      expect(b.serviceSales! - b.insurance.payouts).toBeLessThanOrEqual(
        b.serviceDemand! + 1e-6,
      )
      expect(b.insurance.payouts).toBeLessThanOrEqual(
        b.businesses!.医療.revenue! + 1e-6,
      )
    }
    expect(f.budget!.premiums).toBeCloseTo((premiums * YEAR) / 30)
    expect(f.budget!.payouts).toBeCloseTo((payouts * YEAR) / 30)
    total += payouts
    rows.push(captureClosing(w))
    if (month < 2) for (let i = 0; i < 30; i++) step(w)
  }
  expect(
    averagedWorld(w, summarize(rows)).factions.f0.budget!.payouts,
  ).toBeCloseTo((total * YEAR) / 90)
})
it('changes terms with ageing and debt stress without repricing paid treatment', () => {
  const f = monthly().factions.f0
  const older = structuredClone(f),
    insolvent = structuredClone(f)
  insolvent.budget!.debt = insolvent.budget!.trend * 3
  renewInsurance(f, 0.2, 100, 5, 7)
  renewInsurance(older, 0.6, 100, 5, 7)
  renewInsurance(insolvent, 0.2, 100, 5, 7)
  expect(older.insurance!.benefit).toBeGreaterThan(f.insurance!.benefit)
  expect(insolvent.insurance!.coverage).toBeLessThan(f.insurance!.coverage)
  expect(insolvent.insurance!.rate).toBeGreaterThan(f.insurance!.rate)
  expect(insolvent.insurance!.payouts).toBe(7)
})

it('restores settlements from before insurance and carries terms through JSON', () => {
  const w = monthly()
  for (const f of Object.values(w.factions)) {
    delete f.insurance
    if (f.budget) {
      delete f.budget.premiums
      delete f.budget.payouts
    }
  }
  for (const b of Object.values(w.bases)) delete b.insurance
  for (let i = 0; i < 30; i++) step(w)
  const copy = JSON.parse(JSON.stringify(w))
  expect(copy.bases.b0.insurance.premiums).toBeGreaterThan(0)
  for (let i = 0; i < 90; i++) {
    step(w)
    step(copy)
  }
  expect(copy.factions.f0.insurance).toEqual(w.factions.f0.insurance)
  expect(copy.bases.b0.demography.hazards).toEqual(
    w.bases.b0.demography!.hazards,
  )
})
