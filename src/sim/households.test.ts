import { it, expect } from 'vitest'
import { coldWorld, createWorld, step } from './index'
import {
  prepareHouseholds,
  redistributeEmptyGroups,
  settleHouseholds,
  ordersFor,
  aspirations,
  poorShare,
} from './households'
import { domestic, manufacture } from './products'
import { livingStandard } from './living'
import { techs } from './core'
import { consumptionRate } from './tax'
import { captureClosing, summarize, averagedWorld } from '../worker/periods'
it('balances retail receipts including service purchases, payroll and transfers across four groups', () => {
  const w = createWorld(2026)
  for (let d = 1; d <= 360; d++) {
    step(w)
    if (d % 30) continue
    for (const b of Object.values(w.bases)) {
      const h = b.households
      if (!h) continue
      const sum = (k: 'wages' | 'support' | 'spent') =>
        h.groups.reduce((s, g) => s + g[k], 0)
      expect(sum('spent')).toBeCloseTo(
        b.plant!.household! * (1 + consumptionRate),
        4,
      )
      expect(sum('support')).toBeCloseTo(0, 4)
      expect(sum('wages')).toBeCloseTo(
        b.labor!.payroll - b.labor!.incomeTax - b.insurance!.premiums,
        4,
      )
      expect(
        h.groups.every(
          (g) => g.savings >= 0 && g.standard >= 0 && g.standard <= 100,
        ),
      ).toBe(true)
      expect(h.inequality).toBeGreaterThanOrEqual(0)
      expect(h.inequality).toBeLessThanOrEqual(1)
    }
  }
})
it('respects liquidity and essential priority, credits benefits once, preserves closing balances', () => {
  const w = createWorld(2026),
    b = w.bases.b0
  for (let i = 0; i < 30; i++) step(w)
  const g = b.households!.groups
  for (const x of g) x.savings = 0
  ordersFor(b, domestic, b.population / 1000)
  expect(b.serviceDemand).toBe(0)
  expect(b.households!.extra).toBe(0)
  expect(b.households!.basics).toBe(0)
  b.publicPay = 0
  b.transfer = 100
  b.pension = 20
  prepareHouseholds(b, domestic)
  expect(g.reduce((n, x) => n + x.savings, 0)).toBeCloseTo(120)
  expect(b.pension).toBe(0)
  expect(b.transfer).toBe(0)
  expect(b.households!.extra).toBe(0)
  const first = captureClosing(w)
  b.plant!.household = 0
  b.serviceSales = 0
  settleHouseholds(b)
  const mean = averagedWorld(w, summarize([first, captureClosing(w)])).bases.b0
    .households!
  expect(mean.groups[0].savings).toBe(g[0].savings)
  expect(mean.groups[0].spent).toBeGreaterThan(0)
})

it('raises actual discretionary orders as technology and urbanisation advance, preserving subsistence and liquidity', () => {
  const w = coldWorld(41)
  const start = w.bases.b0
  const owner = w.factions[start.ownerId]
  for (const k of techs) owner.tech[k] = 1
  const frontier = { ...start, population: 1000, housingProjects: 0 }
  expect(aspirations(frontier, owner).factor).toBe(1)
  const city = aspirations(start, owner)
  expect(city.urban).toBeGreaterThan(0)
  const developed = structuredClone(owner)
  for (const k of techs) developed.tech[k] = 5
  const large = { ...start, housingProjects: 8 }
  expect(aspirations(large, developed).factor).toBeCloseTo(1.5)
  const run = (f: typeof owner) => {
    const b = structuredClone(large),
      p = b.plant!
    prepareHouseholds(b, domestic, f)
    // Hold previous income fixed at zero to isolate spending from savings.
    for (const g of b.households!.groups) {
      g.savings = g.population * 10
      g.wages = 0
    }
    ordersFor(b, domestic, b.population / 1000)
    p.stock[30] = b.population
    p.stock[28] = b.population
    manufacture(b, owner, p, false)
    return b
  }
  const low = run(owner),
    high = run(developed)
  expect(high.plant!.used[30]).toBeGreaterThan(low.plant!.used[30])
  expect(high.plant!.used[28]).toBeCloseTo(low.plant!.used[28])
  expect(high.serviceDemand).toBeGreaterThan(low.serviceDemand!)
  for (const g of high.households!.groups) g.savings = 0
  ordersFor(high, domestic, high.population / 1000)
  expect(high.households!.extra).toBe(0)
  expect(high.serviceDemand).toBe(0)
})
it('scores the same income and services against higher expectations without moving the poverty line', () => {
  const w = createWorld(77)
  for (let i = 0; i < 30; i++) step(w)
  const low = w.bases.b0,
    high = structuredClone(low)
  high.households!.aspirations = { urban: 0.18, technology: 0.32, factor: 1.5 }
  for (const b of [low, high]) {
    b.serviceMarket = undefined // Legacy settlement with no visit counts.
    b.serviceDemand = b.serviceSales = b.population * 0.012
    settleHouseholds(b)
  }
  expect(high.households!.poverty).toBe(low.households!.poverty)
  expect(high.households!.serviceCoverage).toBeLessThan(
    low.households!.serviceCoverage!,
  )
  expect(livingStandard([high])!.score).toBeLessThan(
    livingStandard([low])!.score,
  )
})

it('averages only settled service coverage and keeps current requirements', () => {
  const w = createWorld(93)
  for (let d = 0; d < 30; d++) step(w)
  const h = w.bases.b0.households!
  delete h.amenities
  delete h.serviceCoverage
  const old = captureClosing(w)
  h.amenities = { care: 0.3, goods: 0.6, leisure: 0.9 }
  h.serviceCoverage = 0.6
  const first = captureClosing(w)
  h.amenities.care = 0.7
  h.serviceCoverage = 0.8
  const view = averagedWorld(w, summarize([old, first, captureClosing(w)]))
  expect(view.bases.b0.households!.amenities!.care).toBeCloseTo(0.5)
  expect(view.bases.b0.households!.serviceCoverage).toBeCloseTo(0.7)
  expect(view.bases.b0.households!.aspirations).toEqual(h.aspirations)
})

it('counts the poor inside a stratum whose average is above the line', () => {
  expect(poorShare(1, 1)).toBeCloseTo(0.5987, 3)
  expect(poorShare(2, 1)).toBeCloseTo(0.1279, 3)
  expect(poorShare(5, 1)).toBeCloseTo(0.0015, 3)
  expect(poorShare(0, 1)).toBe(1)
  expect(poorShare(1, 0)).toBe(0)
})

it('moves idle deposits and bank shares without letting empty groups place orders', () => {
  const b = createWorld(0).bases.b0
  const h = b.households!
  const empty = h.groups[2]
  empty.population = 0
  empty.savings = 100
  empty.fundUnits = { f0: 47, f1: 53 }
  empty.serviceOrder = empty.optional = 6
  ordersFor(b, domestic, b.population / 1000)
  expect(empty.serviceOrder).toBe(0)
  expect(empty.optional).toBe(0)
  expect(empty.durableOrder).toBe(0)
  const totals = () =>
    ['savings', 'f0', 'f1'].map((key) =>
      h.groups.reduce(
        (total, g) =>
          total + (key === 'savings' ? g.savings : (g.fundUnits?.[key] ?? 0)),
        0,
      ),
    )
  const before = totals()
  redistributeEmptyGroups(h, false)
  expect(empty.savings).toBe(0)
  expect(empty.fundUnits).toBeUndefined()
  totals().forEach((v, i) => expect(v).toBeCloseTo(before[i], 5))
  empty.capitalIncome = empty.savings = 12
  empty.serviceOrder = empty.spent = 4
  const spent = h.groups.reduce((n, g) => n + g.spent, 0)
  redistributeEmptyGroups(h, true)
  expect(empty.spent).toBe(0)
  expect(empty.savings).toBe(0)
  expect(totals()[0]).toBeCloseTo(before[0] + 12, 5)
  expect(h.groups.reduce((n, g) => n + g.spent, 0)).toBeCloseTo(spent)
})

it('keeps unoccupied station groups out of consumption after a reload', () => {
  const w = createWorld(0)
  for (let i = 0; i < 210; i++) step(w)
  const station = Object.values(w.bases).find((b) => b.kind === 'station')!
  // Give the station an empty job-seeker group regardless of the hiring cycle.
  const labor = station.labor!
  labor.force = labor.employed
  labor.unemployed = labor.unemployment = 0
  const copy = JSON.parse(JSON.stringify(w))
  for (let i = 0; i < 30; i++) {
    step(w)
    step(copy)
  }
  const groups = station.households!.groups
  expect(JSON.stringify(copy.bases[station.id].households.groups)).toBe(
    JSON.stringify(groups),
  )
  const vacant = groups.filter((g) => !g.population)
  expect(vacant.length).toBeGreaterThan(0)
  for (const g of vacant) {
    expect(g.savings).toBe(0)
    expect(g.serviceOrder).toBe(0)
    expect(g.spent).toBe(0)
    expect(g.fundUnits).toBeUndefined()
  }
})

it('reconciles all four strata at a live Zig closing, including a cash squeeze', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const w = createWorld(2026)
  const b = w.bases.b0
  const h = b.households!
  h.groups[0].savings = 1
  b.dividends = 37
  b.serviceSales = 47
  b.serviceDemand = 61
  h.groups[0].essential = 123
  h.groups[1].optional = 456
  h.groups[1].serviceOrder = 61
  h.groups[1].durableOrder = h.durableOrder = 3
  h.durableBought = 2
  b.plant!.household = 234
  b.plant!.essentialPaid = 100
  const ref = structuredClone(b)
  settleHouseholds(ref, 500)
  const e = testEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  settleHouseholds(b, 500)
  expect(e.world!.counts[31]).toBe(1)
  const expected = ref.households!
  expect(h.groups).toEqual(expected.groups)
  expect(h.poverty).toBeCloseTo(expected.poverty, 12)
  expect({ ...h, poverty: 0 }).toEqual({ ...expected, poverty: 0 })
})
