import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { auditBudgets, industrySnapshot } from './nationalAccounts'
import { restoreCalibration } from './calibration'
import { closeAccounts } from './accounts'
import { chainOf, realPrices, recordVolumes } from './chain'
import { consumerIndex } from './cpi'

it('posts each good and service exactly once to the chain when closing domestic accounts', () => {
  const w = createWorld(2026)
  w.unposted = []
  w.chain = undefined
  const ref = structuredClone(w)
  const prices = realPrices(ref)
  for (const b of Object.values(ref.bases)) {
    if (!b.plant || b.status === 'abandoned') continue
    const home = b.meter?.homeFood
    if (home) {
      b.plant.made[3] += home
      b.plant.used[3] += home
    }
    recordVolumes(ref, b, consumerIndex(b), prices)
  }
  closeAccounts(w)
  expect(chainOf(w).volume).toEqual(chainOf(ref).volume)
  expect(chainOf(w).value).toEqual(chainOf(ref).value)
})

it.each([2026, 77])(
  'uses facility volumes and reconciles accruals separately from expenditure %i',
  (seed) => {
    const w = createWorld(seed)
    const openingMix = industrySnapshot(w)
    expect(openingMix).toHaveLength(12)
    const basis = w.serviceBasePrices!.slice()
    for (let i = 0; i < 90; i++) step(w)
    expect(w.serviceBasePrices).toEqual(basis)
    expect(industrySnapshot(w)).not.toEqual(openingMix)
    expect(industrySnapshot(w)!.reduce((x, y) => x + y, 0)).toBeCloseTo(100, 0)
    const a = w.factions.f0.accounts!
    for (const b of Object.values(w.bases)) {
      const a = b.accounts!
      if (a.sectors)
        expect(a.sectors.reduce((x, y) => x + y, 0)).toBeCloseTo(a.real, 3)
    }
    const d = a.audit!
    expect(d.income).toBeCloseTo(d.market, 3)
    const { income, expenditure } = d
    const gdp = a.gdp
    d.payroll += 10
    d.inventory -= 10
    auditBudgets(w)
    expect(d.income).toBeCloseTo(income + 10)
    expect(d.expenditure).toBeCloseTo(expenditure - 10)
    expect(a.gdp).toBe(gdp)
    expect(d.expenseGap).toBeCloseTo(d.expenditure - d.market)
    delete w.serviceBasePrices
    restoreCalibration(w, createWorld)
    expect(w.serviceBasePrices).toEqual(basis)
  },
)
