import { expect, it } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { closeBudget } from './budget'
import { coldWorld } from './index'
import { careers } from './pension'

it('既発債の元利金、現住地の年金、所得補償を同時に計算し、取引後の入札を照合する', ({
  onTestFinished,
}) => {
  const w = coldWorld(2026)
  for (const b of Object.values(w.bases)) if (b.demography) careers(b.demography)
  const b = w.bases.b0, f = w.factions[b.ownerId]
  closeBudget(w)
  const budget = f.budget!, book = budget.finance!
  budget.debt = 27
  book.principal = [7, 9, 11]
  book.lots = [
    { due: w.day, rate: 0.02, claims: { 'H/b0/0': 3, bank: 11 } },
    { due: w.day + 30, rate: 0.03, claims: { 'C/b0/未登録': 9, 'H/b0/0': 4 } },
  ]
  b.demography!.pensionOrigins = { [f.id]: 0.6, f1: 0.4 }
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const plan = productionMonth(w)!.finance!
  // Settlement after the production pass can independently change the tax
  // return and new bids. Existing bond holders keep their opening claims.
  b.labor!.payroll += 1
  b.households!.groups[0].savings += 10
  const ref = structuredClone(w)
  const consume = plan.consume
  let support = 0, debt = false, pensions = false
  plan.consume = (world) => {
    const forecast = consume(world)!
    const { country } = forecast
    const claims = forecast.pensions?.()
    pensions = !!claims?.size
    return {
      pensions: () => claims,
      country(issuer, sites) {
        const row = country(issuer, sites)
        if (row?.support) support++
        if (issuer === f) {
          debt = row?.debt?.maturity === 14
          expect(row?.wages).toBeUndefined()
        }
        return row
      },
    }
  }
  closeBudget(w, true, plan)
  closeBudget(ref)
  expect(consume(w)).toBeUndefined()
  expect(e.production.runs).toBe(1)
  expect(support).toBeGreaterThan(0)
  expect(debt).toBe(true)
  expect(pensions).toBe(true)
  for (const id in w.factions)
    expect(w.factions[id].budget, id).toEqual(ref.factions[id].budget)
  for (const id in w.bases) {
    const site = w.bases[id], before = ref.bases[id]
    expect(site.transfer, id).toBe(before.transfer)
    expect(site.pension, id).toBe(before.pension)
    expect(site.households?.groups, id).toEqual(before.households?.groups)
  }
})

it('財政の事前計算は翌回の市場処理や別世界に持ち越さない', ({ onTestFinished }) => {
  const w = coldWorld(2026)
  const other = structuredClone(w)
  setEngine(marketEngine())
  onTestFinished(() => setEngine(undefined))
  const first = productionMonth(w)!.finance!
  const second = productionMonth(w)!.finance!
  expect(first.consume(w)).toBeUndefined()
  expect(second.consume(other)).toBeUndefined()
  expect(second.consume(w)).toBeUndefined()
})
