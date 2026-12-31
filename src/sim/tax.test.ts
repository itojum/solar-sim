import { BranchLedger } from './branchLedger'
import type { Branch } from './firmBranches'
import { expect, it } from 'vitest'
import { YEAR } from './core'
import { coldWorld, createWorld, step } from './index'
import { closeBudget, fiscalSnapshot } from './budget'
import { annualizeTaxes, corporateTax, postWorkplaceAccounts, taxByOwner } from './tax'
import { settleBusiness } from './business'
it('taxes each profitable facility exactly once, ignoring GDP, losses and historical closures', () => {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  const x = settleBusiness(w, b, '製鋼所', 100, 10, false, false)
  expect(x.reserves).toBeCloseTo(120 + 80)
  settleBusiness(w, b, '食品工場', -60, 10, false, false)
  settleBusiness(w, b, '造船所', 25, 10, false, false)
  settleBusiness(w, b, '化学薬品工場', 800, 10, false, false).state = '閉鎖'
  closeBudget(w)
  expect(f.budget!.corporate).toBeCloseTo((25 * YEAR) / 30)
  expect(b.businesses!.食品工場.tax).toBe(0)
  expect(x.tax).toBe(20)
  expect(fiscalSnapshot(w)![f.id][6]).toBe(f.budget!.corporate)
  f.accounts!.gdp *= 10
  expect(taxByOwner(w)[f.id]).toBeCloseTo((25 * YEAR) / 30)
  x.profit = 50
  expect(taxByOwner(w)[f.id]).toBeCloseTo((15 * YEAR) / 30)
  b.ownerId = 'f1'
  expect(taxByOwner(w).f1).toBeCloseTo((15 * YEAR) / 30)
  b.status = 'abandoned'
  expect(taxByOwner(w).f1 ?? 0).toBe(0)
})
it('reconciles the annualized government receipt to the last monthly ledgers', () => {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0
  expect(b.businesses![b.facilities[0].type]).toBeDefined()
  for (const f of Object.values(w.factions)) {
    let sum = 0
    for (const home of Object.values(w.bases))
      if (home.ownerId === f.id)
        for (const x of Object.values(home.businesses ?? {})) {
          expect(x.tax).toBeCloseTo(corporateTax(x.profit))
          sum += x.tax!
        }
    expect((f.budget!.corporate * 30) / YEAR).toBeCloseTo(sum)
  }
})

it('uses the same bound profits for the audit and per-workplace tax', () => {
  const w = coldWorld(2026)
  const b = w.bases.b0
  const shops = [100, -20, 50].map(profit => ({
    profit, payroll: 3, losses: 0, clientCost: 4, state: '稼働' as const,
    reason: '', reserves: 0, rate: 1,
  }))
  b.businesses = { A: shops[0], B: shops[1], C: { ...shops[2], state: '閉鎖' } }
  const ledger = new BranchLedger()
  ledger.record(shops.slice(0, 2).map(shop => ({ shop } as Branch)))
  ledger.begin()
  const audit = { payroll: 0, commercial: 0 }
  const taxes: Record<string, number> = {}
  postWorkplaceAccounts(b, taxes, audit)
  expect(audit.commercial).toBeCloseTo(80 * YEAR / 30)
  expect(audit.payroll).toBeCloseTo(6 * YEAR / 30)
  expect(b.businesses.C.valueAdded).toBe(-4)
  expect(b.businesses.B.tax).toBe(0)
  expect(annualizeTaxes(taxes)[b.ownerId]).toBeCloseTo(20 * YEAR / 30)
})
