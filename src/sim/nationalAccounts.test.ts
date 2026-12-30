import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { auditBudgets, industrySnapshot } from './nationalAccounts'
import { restoreCalibration } from './calibration'
import { closeAccounts } from './accounts'
import { chainOf, realPrices, recordVolumes } from './chain'
import { consumerIndex } from './cpi'
import { YEAR } from './core'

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

it('separates remote and client sales from service purchases in the same closing', () => {
  const w = createWorld(2026)
  w.unposted = []
  w.chain = undefined
  const b = w.bases.b0
  const service = b.serviceMarket!.情報通信
  b.serviceSales = 0
  Object.assign(service, {
    served: 0, remoteIn: 0, remoteOut: 0, price: 2, quality: 1.5,
    exports: 0, imports: 0, remoteIncome: 0, remoteExpense: 0, clients: undefined,
  })
  const ref = structuredClone(w)
  b.serviceSales = 22
  Object.assign(service, {
    served: 11, remoteIn: 3, remoteOut: 2, remoteIncome: 4, remoteExpense: 7,
    exports: 13, imports: 17,
    clients: { supplied: 6, received: 1, sales: 10, bought: 5, budget: 5 },
  })
  const price = realPrices(w).service[4]
  closeAccounts(w)
  closeAccounts(ref)
  // Eight local and two remote units at quality 1.5. Clients supply six
  // more, of which one is consumed as an intermediate manufacturing input.
  const a = b.accounts!, r = ref.bases.b0.accounts!, annual = YEAR / 30
  expect(a.real - r.real).toBeCloseTo(20 * price * annual, 5)
  expect(a.sectors![6] - r.sectors![6]).toBeCloseTo(21 * price * annual, 5)
  expect(a.sectors![3] - r.sectors![3]).toBeCloseTo(-price * annual, 5)
  expect(a.exports - r.exports).toBeCloseTo(13 * annual)
  expect(a.imports - r.imports).toBeCloseTo(17 * annual)
  // Customer spending and provider income use different remote prices.
  expect(a.gross - r.gross).toBeCloseTo((22 + 10 + 4 - 7) * annual)
  expect(a.intermediate - r.intermediate).toBeCloseTo(5 * annual)
  expect(a.knowledge! - r.knowledge!).toBeCloseTo((8 * 2 + 4 + 10) * annual)
  expect(b.businesses!.情報通信.valueAdded! - ref.bases.b0.businesses!.情報通信.valueAdded!).toBeCloseTo(30)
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
