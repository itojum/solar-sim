import { axisKeys } from '../data/values'
import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { closeBudget, mergeBudget, fiscalSnapshot } from './budget'
import { budgetDesk, openAuction, term } from './bonds'
import { prepareHouseholds } from './households'
import { YEAR } from './core'

const dt = 30 / YEAR
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0)

// Isolate financing from unrelated daily changes in output and settlement.
function country() {
  const w = coldWorld(19),
    f = w.factions.f0,
    b = w.bases.b0
  w.bases = { b0: b }
  w.factions = { f0: f }
  const a = f.accounts!
  a.gdp = a.real = 1000
  a.customs = 100
  a.household = 0
  prepareHouseholds(b, new Float64Array(40))
  const groups = b.households!.groups
  for (const g of groups) g.savings = 50
  b.businesses = {
    製造業: {
      rate: 1,
      state: '稼働',
      profit: 0.5,
      reserves: 100,
      losses: 0,
      reason: '',
    },
  }
  const shop = b.businesses.製造業
  for (const k of axisKeys) f.values[k] = 50
  function close() {
    w.day += 30
    // No plant tick here. Settle each previous award in full so unfilled
    // orders do not silently turn the deficit scenario into a surplus.
    const warrant = b.plant?.warrant
    if (warrant) {
      warrant.delivered = warrant.arms
      warrant.civil = warrant.works
    }
    closeBudget(w)
    return f.budget!
  }
  return { w, f, b, a, shop, groups, close }
}

it('pays every investor from the same ledger that funds the auction and keeps reserves separate', () => {
  const { w, close, b, shop, groups } = country()
  const prior = [sum(groups.map((g) => g.savings)), shop.reserves, 950]
  b.subsidy = 1
  const first = close()
  const t = first.finance!
  expect(t.purchases.every((x) => x > 0)).toBe(true)
  expect(sum(groups.map(g => g.bonds ?? 0))).toBeCloseTo(t.principal[0])
  expect(first.reserves).toBeGreaterThan(0)
  expect(first.debt).toBeCloseTo(t.issued)
  expect(first.reserves - first.debt).toBeCloseTo(first.balance * dt)
  expect(sum(t.principal)).toBeCloseTo(first.debt)
  expect(first.subsidy! * dt).toBeCloseTo(1)
  expect(b.transfer).toBeCloseTo(first.social * dt)
  const balances = [sum(groups.map((g) => g.savings)), shop.reserves, t.cash]
  expect(b.pension).toBeGreaterThan(0)
  prior.forEach((n, i) =>
    expect(n - balances[i]).toBeCloseTo(
      t.purchases[i] + (i === 2 ? b.pension! : 0),
    ),
  )
  const second = close(),
    next = second.finance!
  expect(second.interest).toBeCloseTo(first.debt * t.rate)
  expect(sum(next.coupons)).toBeCloseTo(second.interest * dt)
  ;[sum(groups.map((g) => g.savings)), shop.reserves, next.cash].forEach(
    (n, i) => {
      expect(n - balances[i]).toBeCloseTo(
        next.coupons[i] - next.purchases[i] - (i === 2 ? b.pension! : 0),
      )
    },
  )
  expect(fiscalSnapshot(w)!.f0[11]).toBeCloseTo(next.rate * 100)
})

it('pays principal or rolls it into a new fixed-rate instrument only at maturity', () => {
  const { close } = country()
  const original = close().debt
  for (let day = 30; day < term; day += 30)
    expect(close().finance!.maturity).toBe(0)
  const b = close(),
    t = b.finance!
  expect(t.maturity).toBeCloseTo(original)
  expect(t.refinanced).toBeGreaterThan(0)
  expect(sum(t.redeemed) + t.refinanced).toBeCloseTo(original)
  expect(sum(t.principal)).toBeCloseTo(b.debt)
  expect(sum(t.purchases)).toBeCloseTo(t.issued)
  expect(t.lots.length).toBeLessThanOrEqual(term / 30)
})
it('conserves net treasury funds and individual outstanding claims through a merger', () => {
  const first = country(),
    second = country()
  second.a.customs = 120
  const a = first.close(),
    b = second.close()
  const debt = a.debt + b.debt,
    cash = a.reserves + b.reserves
  const expected = a.finance!.cash + b.finance!.cash
  mergeBudget(a, b, first.w.day)
  expect(a.finance!.lots).toHaveLength(2)
  expect(a.finance!.cash).toBeCloseTo(expected)
  expect(sum(a.finance!.principal)).toBeCloseTo(debt)
  const next = first.close()
  expect(next.reserves - next.debt).toBeCloseTo(cash - debt + next.balance * dt)
})
it('prices a loss of credit, reports missed payments and charges losses to the holders without recognizing revenue', () => {
  const { w, f, a, shop, groups, close } = country()
  a.gdp = a.real = 100
  a.customs = shop.profit = 0
  const first = close()
  Object.assign(f.budget!, { debt: 1000, reserves: 0 })
  let next = close()
  expect(next.finance!.premium).toBeGreaterThan(first.finance!.premium)
  expect(next.finance!.shortfall).toBeGreaterThan(0)
  expect(next.finance!.missed).toBeGreaterThan(0)
  expect(w.chronicle.at(-1)?.text).toContain('引受不足')
  for (let i = 1; i < 12; i++) {
    // The production tick normally opens a fresh household ledger.
    for (const g of groups) g.bonds = 0
    next = close()
  }
  expect(next.revenue).toBe(0)
  expect(next.writeOff).toBeGreaterThan(880)
  expect(sum(next.finance!.losses)).toBeCloseTo(next.writeOff)
  expect(next.finance!.scar).toBeGreaterThan(0)
  expect(next.nextIncomeRate!).toBeGreaterThan(0.2)
  expect(f.budget!.debt).toBeCloseTo(120)
  expect(sum(groups.map(g => g.bonds ?? 0))).toBeCloseTo(next.finance!.principal[0])
  expect(w.chronicle.at(-1)?.text).toContain('債務を再編')
})
it('responds to a downturn and converges to different peacetime debt burdens at stable revenues', () => {
  const low = country(),
    high = country()
  low.close()
  low.a.gdp = 800
  expect(low.close().finance!.stimulus).toBeGreaterThan(0)
  low.a.gdp = 1000
  high.f.values.military = 80
  for (let i = 0; i < 1200; i++) {
    low.close()
    high.close()
  }
  const lowDebt = low.f.budget!.debt / 1000,
    highDebt = high.f.budget!.debt / 1000
  expect(lowDebt).toBeGreaterThan(0.5)
  expect(highDebt).toBeGreaterThan(lowDebt)
  expect(highDebt).toBeLessThan(1.1)
  expect(low.f.budget!.stress + high.f.budget!.stress).toBe(0)
})

it('rebuilds payment addresses on load and follows the current subscription order', () => {
  const a = country()
  for (let i = 0; i < 5; i++) a.close()
  const restored = JSON.parse(JSON.stringify(a.w)) as typeof a.w
  for (const w of [a.w, restored]) {
    const lots = w.factions.f0.budget!.finance!.lots
    // An existing cohort now leads the book, and a former business
    // creditor must receive no payout at its old site.
    lots.reverse()
    w.bases.b0.businesses!.製造業.state = '閉鎖'
    w.day += 30
    closeBudget(w)
  }
  expect(JSON.stringify(a.w.factions.f0.budget)).toBe(
    JSON.stringify(restored.factions.f0.budget),
  )
  expect(a.w.bases.b0.businesses!.製造業.reserves).toBe(
    restored.bases.b0.businesses!.製造業.reserves,
  )
})

it('keeps issue order and per-holder totals when registry order differs after loading', () => {
  const { w, f, b, close } = country()
  const budget = close()
  const book = budget.finance!
  budget.debt = 27
  book.principal = [7, 9, 11]
  book.lots = [
    { due: w.day, rate: 0.02, claims: { 'H/b0/0': 3, bank: 11 } },
    { due: w.day + 30, rate: 0.03, claims: { 'C/b0/製造業': 9, 'H/b0/0': 4 } },
  ]
  const inspect = (world: typeof w) =>
    openAuction(
      world,
      world.factions[f.id],
      [world.bases[b.id]],
      1000,
      100,
      0,
      false,
      0.1,
    ).investors.map(({ owner, held, maturing, coupon, bid }) => [
      owner.key,
      held,
      maturing,
      coupon,
      bid,
    ])
  const first = inspect(w)
  expect(first.slice(0, 3).map((row) => row.slice(0, 3))).toEqual([
    ['H/b0/0', 7, 3],
    ['bank', 11, 11],
    ['C/b0/製造業', 9, 0],
  ])
  expect(inspect(w)).toEqual(first)
  // Keep the same households and firms but change the issuer's registry.
  // The new issue order must not inherit the former slot numbers.
  expect(inspect({ ...w, factions: { [f.id]: structuredClone(f) } })).toEqual(first)
  expect(inspect(structuredClone(w))).toEqual(first)
})

it('rebuilds the budget bid book when investors leave and return in another order', () => {
  const { w, f, b, shop, groups } = country()
  const bid = (monthly: boolean) => openAuction(
    w, f, [b], 1000, 100, 0, false, 0.1, monthly ? budgetDesk(f) : undefined,
  )
  const independent = bid(false)
  const original = structuredClone(independent.investors)
  expect(bid(true)).toEqual(independent)
  for (const group of groups) group.savings = 0
  shop.profit = 0
  expect(bid(true)).toEqual(bid(false))
  shop.profit = 1
  expect(bid(true)).toEqual(bid(false))
  groups[0].savings = 11
  expect(bid(true)).toEqual(bid(false))
  expect(independent.investors).toEqual(original)
})

it('matches each investor across issuance, interest, maturity and a revenue shock in Zig', async ({
  onTestFinished,
}) => {
  const { testEngine } = await import('../test/wasm')
  const { setEngine } = await import('../wasm/engine')
  const sample = country()
  const ref = structuredClone(sample.w)
  const e = testEngine()
  onTestFinished(() => setEngine(undefined))
  for (let month = 0; month < 60; month++) {
    for (const w of [ref, sample.w]) {
      setEngine(w === ref ? undefined : e)
      w.day += 30
      if (month === 39) w.factions.f0.accounts!.customs = 0
      closeBudget(w)
    }
    const actual = sample.w.factions.f0.budget!
    expect(actual).toEqual(ref.factions.f0.budget)
    expect(sample.w.bases.b0.households).toEqual(ref.bases.b0.households)
  }
  expect(e.world!.counts[114]).toBe(60)
})
