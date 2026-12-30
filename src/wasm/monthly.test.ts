import { relationKey } from '../sim/core'
import { afterEach, expect, it } from 'vitest'
import { coldWorld, createWorld, step } from '../sim'
import { bookSale } from '../sim/accounts'
import { closeCycles, newCycle } from '../sim/cycle'
import { updateBilateralTrade } from '../sim/sovereignty'
import { auditBudgets } from '../sim/nationalAccounts'
import { closeIncomeAccounts } from '../sim/incomeAssets'
import { growCompanies } from '../sim/companyGrowth'
import type { Company } from '../sim/companies'
import { testEngine } from '../test/wasm'
import { setEngine } from './engine'

afterEach(() => setEngine(undefined))

it('posts bilateral sales, budget audits and full rolling windows in national order', () => {
  const w = createWorld(0)
  for (let day = 0; day < 30; day++) step(w)
  const a = w.factions.f0,
    b = w.factions.f1
  a.bilateral = { f1: 4, f2: 1e-7 }
  bookSale(w, w.bases[a.capitalId], w.bases[b.capitalId], 14, 8, 2, 1)
  a.cycle = {
    ...newCycle(),
    flows: Array(12).fill(50),
    averages: Array(60).fill(100),
  }
  a.accounts!.real = 40
  expect(a.accounts?.audit).toBeDefined()
  function close(state: typeof w) {
    updateBilateralTrade(state)
    auditBudgets(state)
    closeCycles(state)
    closeCycles(state)
  }
  const reference = structuredClone(w)
  close(reference)
  const e = testEngine()
  setEngine(e)
  close(w)
  expect(w.factions.f0.cycle?.level).toBe(2)
  expect(w.chronicle).toEqual(reference.chronicle)
  for (const id in w.factions) {
    const f = w.factions[id],
      r = reference.factions[id]
    expect(f.cycle).toEqual(r.cycle)
    expect(f.bilateral).toEqual(r.bilateral)
    expect(f.accounts?.audit).toEqual(r.accounts?.audit)
  }
  expect([...e.world!.counts.slice(70, 73)]).toEqual([1, 1, 1])
})

it('keeps income totals and claims through a quarter, including empty households', () => {
  const w = createWorld(3)
  const h = w.bases.b0.households!
  h.groups[0].fundUnits = { f0: 30, f1: 9 }
  h.groups[1].companyTransfer = 23
  h.groups[2].population = 0
  const reference = structuredClone(w)
  const e = testEngine()
  for (let j = 0; j < 3; j++) {
    reference.day = w.day += 30
    setEngine(undefined)
    closeIncomeAccounts(reference)
    setEngine(e)
    closeIncomeAccounts(w)
    for (const [i, g] of h.groups.entries()) {
      const r = reference.bases.b0.households!.groups[i].incomeRecord!
      const actual = g.incomeRecord!
      expect({ ...actual, cutoffs: [] }).toEqual({ ...r, cutoffs: [] })
      for (const [n, x] of r.cutoffs.entries())
        expect(actual.cutoffs[n]).toBeCloseTo(x, 13)
    }
  }
  expect(e.world!.counts[73]).toBe(3)
})

it('rates all peers and forwards dividends within one variable-size ledger', () => {
  const w = coldWorld(0)
  w.day += 30
  const firms = Array.from({ length: 110 }, (_, i): Company => ({
    id: 'company' + i,
    home: 'b0',
    country: w.bases.b0.ownerId,
    specialty: '製鋼所',
    branches: [],
    capital: 100,
    cash: i === 0 ? 500 : 25,
    received: 0,
    lastIncome: 200,
    invested: 0,
    fees: 0,
    purchases: 0,
    history: [],
    stake:
      i < 109
        ? { holder: 'company' + (i + 1), paid: 1, dividends: 0 }
        : undefined,
    samples: Array.from({ length: 12 }, () => [0, 1, 1, i / 110]),
  }))
  w.companies = Object.fromEntries(firms.map((f) => [f.id, f]))
  const ref = structuredClone(w)
  growCompanies(ref, Object.values(ref.companies!))
  const e = testEngine()
  setEngine(e)
  growCompanies(w, firms)
  expect(w.companies).toEqual(ref.companies)
  expect(firms[109].received).toBe(20)
  expect(e.world!.counts[56]).toBe(1)
  expect(e.world!.counts[57]).toBe(0)
  // A reordered book and a correction to a previous month must override
  // the retained slots, even if the engine instance itself did not change.
  for (let i = 0; i < 2; i++) {
    const baseline = Object.values(ref.companies!)
    if (i) {
      firms.reverse()
      baseline.reverse()
      firms[0].samples![3][2] = baseline[0].samples![3][2] = 0.25
      e.production.begin(50, 50)
    }
    setEngine(undefined)
    growCompanies(ref, baseline)
    setEngine(e)
    growCompanies(w, firms)
    expect(w.companies).toEqual(ref.companies)
  }
  expect(e.world!.counts[56]).toBe(3)
})

it('rejects bad ledger sizes and restores views after independent memory growth', () => {
  const e = testEngine()
  const live = e.world!
  expect(() => live.ledger(70, -1, () => {})).toThrow(RangeError)
  expect(() =>
    live.ledger(56, 1, (x) => {
      x[0] = 2
    }),
  ).toThrow()
  e.production.begin(1, 1)
  e.production.area(0)
  e.production.run()
  e.memory.grow(1)
  live.ledger(70, 80, (x) => x.fill(0))
  e.production.begin(1, 1)
  e.production.area(0)
  e.production.run()
  expect(e.production.runs).toBe(2)
})

it('preserves the random stream, retirements and regional names through generations', async () => {
  const { generations } = await import('../sim/politics')
  const { roll } = await import('../sim/core')
  const w = coldWorld(2026)
  const ref = structuredClone(w)
  const e = testEngine()
  for (let month = 0; month < 180; month++) {
    ref.day = w.day += 30
    setEngine(undefined)
    generations(ref)
    const next = roll(ref)
    setEngine(e)
    generations(w)
    expect(roll(w)).toBe(next)
  }
  expect(w.people).toEqual(ref.people)
  expect(w.activePeople).toEqual(ref.activePeople)
  expect(w.chronicle).toEqual(ref.chronicle)
  expect(e.world!.counts[98]).toBe(180)
})

it('reopens staffed merchant offices and closes idle offices with a single call', async () => {
  const { merchantFlow } = await import('../sim/merchantOffice')
  const w = coldWorld(3)
  const bases = Object.values(w.bases).slice(0, 4)
  for (const b of bases) merchantFlow(b)
  bases[0].office!.idle = 5
  bases[1].office!.current.imports = 500
  bases[2].office!.posts = 3
  const { updateMarkets } = await import('../sim/market')
  const ref = structuredClone(w)
  updateMarkets(ref, true)
  const e = testEngine()
  setEngine(e)
  updateMarkets(w, true)
  expect(w.markets).toEqual(ref.markets)
  for (const b of bases) expect(b.office).toEqual(ref.bases[b.id].office)
  expect(e.world!.counts[99]).toBe(1)
})

it('distributes empty portfolios without losing bank claims', async () => {
  const { distributeBalances } = await import('../sim/incomeWasm')
  const { redistributeEmptyGroups } = await import('../sim/households')
  const w = createWorld(0)
  const h = w.bases.b0.households!
  for (const [i, g] of h.groups.entries()) {
    g.population = i < 2 ? 0 : i * 100
    g.fundUnits = { f0: i + 4, ['f' + (i + 1)]: 100 }
    g.savings = g.spent = g.capitalIncome = g.serviceOrder = 27
  }
  const ref = structuredClone(h)
  redistributeEmptyGroups(ref, true)
  distributeBalances(testEngine().world!, [w.bases.b0])
  expect(h).toEqual(ref)
})

it('rates only complete peer groups and applies sanctions, missing owners and prior dividend totals', () => {
  const w = coldWorld(0)
  w.day += 30
  const home = w.bases.b0.ownerId
  const foreign = Object.keys(w.factions).find((id) => id !== home)!
  w.relations[relationKey(home, foreign)] = -16
  delete w.factions[foreign].overlordId
  delete w.factions[home].overlordId
  const firms = Array.from({ length: 8 }, (_, i): Company => ({
    id: 'co' + i, home: 'b0', country: i === 5 ? foreign : home,
    specialty: i % 2 ? '研究所' : '製鋼所',
    branches: [], capital: 100, cash: 150, received: 3,
    lastIncome: 100, invested: 0, fees: 0, purchases: 0, history: [],
    samples: Array.from({ length: i === 3 ? 10 : 11 }, () => [i / 10, 1, 1, 1]),
  }))
  firms[0].stake = { holder: 'co5', paid: 10, dividends: 2 }
  firms[1].stake = { holder: 'co7', paid: 10, dividends: 5 }
  firms[2].stake = { holder: 'gone', paid: 10, dividends: 4 }
  firms[3].stake = { holder: 'co6', paid: 10, dividends: 4 }
  firms[6].closed = w.day
  w.companies = Object.fromEntries(firms.map(f => [f.id, f]))
  const active = firms.slice(0, 6)
  const ref = structuredClone(w)
  growCompanies(ref, active.map(f => ref.companies![f.id]))
  const e = testEngine()
  setEngine(e)
  growCompanies(w, active)
  expect(w.companies).toEqual(ref.companies)
  expect(firms[0].score).toBeDefined()
  expect(firms[1].score).toBeUndefined()
  expect(firms[0].stake?.dividends).toBe(2)
  expect(firms[1].stake?.dividends).toBe(15)
  expect(firms[7].received).toBe(13)
  expect(firms[2].stake).toBeUndefined()
  expect(firms[3].stake).toBeUndefined()
  expect(e.world!.counts[56]).toBe(1)
})
