import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { depreciate, replacement } from './capital'
import { coverInventoryPayroll, openBank, workout } from './credit'
import { settleCash } from './business'
import type { Business } from './types'

function fixture() {
  const w = createWorld(42)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0
  const shop: Business = {
    state: '稼働',
    rate: 1,
    profit: 0,
    reason: '',
    losses: 0,
    reserves: 0,
    payroll: 4,
    revenue: 10,
    cost: 10,
    capacity: 25,
  }
  b.businesses = { 試験: shop }
  delete b.capital
  b.factories = ['試験']
  return { w, b, shop }
}

it('values plant once, restores its worn portion and excludes paid replacements from additional investment', () => {
  const { b, shop } = fixture()
  depreciate(b)
  const initial = shop.originalBase!
  expect(initial).toBe(180)
  expect(b.capital!.legacyWear).toBeCloseTo(2.7)
  expect(b.capital!.legacyStock).toBeCloseTo(177.3)
  replacement(b, shop, 5)
  expect(shop.capitalBase).toBeCloseTo(initial)
  expect(b.capital!.stock).toBeCloseTo(2.3)
  expect(b.capital!.pending).toBe(0)
  shop.revenue = 1000
  depreciate(b)
  expect(shop.originalBase).toBe(initial)
})
it('extends a single funded short-term loan and settles the claim at the following closing', () => {
  const { w, b, shop } = fixture()
  const bank = (w.factions[b.ownerId].bank = openBank())
  bank.cash = 40
  bank.equity = 10
  bank.deposits = 30
  shop.profit = -2
  settleCash(b, shop)
  expect(shop.delinquent).toBe(1)
  workout(w, b)
  workout(w, b)
  expect(bank.book).toHaveLength(1)
  expect(bank.cash + bank.loans).toBe(40)
  expect(shop.reserves).toBe(2)
  shop.profit = 0
  settleCash(b, shop)
  expect(shop.disbursed).toBe(6)
  expect(shop.arrears).toBe(0)
  expect(shop.delinquent).toBe(0)
})
it('liquidates a persistently insolvent manufacturer and distinguishes unpaid losses from cash recovery', () => {
  const { w, b, shop } = fixture()
  Object.assign(shop, {
    workers: 10,
    reserves: 2,
    arrears: 12,
    delinquent: 12,
    losses: 12,
  })
  const assets = () => b.households!.groups.reduce((v, g) => v + g.savings, 0)
  const before = assets()
  workout(w, b)
  expect(shop.state).toBe('閉鎖')
  expect(shop.workers).toBe(0)
  expect(shop.writtenOffWages).toBe(10)
  expect(shop.arrears).toBe(0)
  expect(assets() - before).toBeCloseTo(2)
  expect(b.factories).toHaveLength(0)
})

it('finances only a profitable inventory gap before payday, once', () => {
  const { w, b, shop } = fixture()
  const f = w.factions[b.ownerId]
  const bank = (f.bank = openBank())
  Object.assign(bank, { cash: 40, equity: 10, deposits: 30 })
  shop.stockChange = 6
  coverInventoryPayroll(b, f)
  expect(bank.book).toHaveLength(0)
  shop.profit = 5
  shop.subsidy = 2
  coverInventoryPayroll(b, f)
  expect(bank.book).toHaveLength(0)
  shop.subsidy = 0
  coverInventoryPayroll(b, f)
  coverInventoryPayroll(b, f)
  expect(shop.reserves).toBe(2)
  expect(bank.book).toHaveLength(1)
  expect(bank.cash + bank.loans).toBe(40)
  settleCash(b, shop)
  expect(shop.disbursed).toBe(4)
  expect(shop.arrears ?? 0).toBe(0)
})

it('carries outstanding claims through a workout until cash actually reaches households', () => {
  const { w, b, shop } = fixture()
  Object.assign(shop, {
    state: '休止',
    rate: 0,
    reserves: 2,
    arrears: 12,
    delinquent: 12,
    losses: 4,
  })
  const assets = () =>
    b.households!.groups.reduce((sum, g) => sum + g.savings, 0)
  const before = assets()
  workout(w, b)
  workout(w, b)
  expect(shop).toMatchObject({
    state: '休止',
    rate: 0,
    reserves: 0,
    arrears: 10,
    delinquent: 12,
    losses: 4,
  })
  expect(shop.writtenOffWages ?? 0).toBe(0)
  expect(assets() - before).toBeCloseTo(2)
  shop.reserves = 10
  workout(w, b)
  expect(shop.arrears).toBe(0)
  expect(shop.delinquent).toBe(0)
  expect(assets() - before).toBeCloseTo(12)
})

it('clears last month’s subsidy before calculating the inventory bridge', async () => {
  const { testEngine } = await import('../test/wasm')
  const { closeProductionFinance } = await import('./productionFinance')
  const { wearDeposits } = await import('./ore')
  const { climateMonth } = await import('./projects')
  const { allocateSubsidies } = await import('./subsidies')
  const { w, b, shop } = fixture()
  const f = w.factions[b.ownerId]
  f.bank = openBank()
  Object.assign(f.bank, { cash: 40, equity: 10, deposits: 30 })
  Object.assign(shop, { stockChange: 6, profit: 5, subsidy: 2 })
  const expected = structuredClone(w)
  const copy = expected.bases[b.id]
  wearDeposits(expected)
  climateMonth(expected)
  allocateSubsidies(expected, [copy])
  coverInventoryPayroll(copy, expected.factions[b.ownerId])
  const live = testEngine().world!
  closeProductionFinance(live, w, [b])
  expect(live.counts[246]).toBe(1)
  expect(shop.subsidy).toBe(0)
  expect(shop.reserves).toBe(2)
  expect(f.bank).toEqual(expected.factions[b.ownerId].bank)
  expect(b.businesses).toEqual(copy.businesses)
  expect(w.extraction).toEqual(expected.extraction)
  expect(w.oreDistricts).toEqual(expected.oreDistricts)
})
