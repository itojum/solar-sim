import { expect, it } from 'vitest'
import { createWorld, step } from './index'
import { ordersFor, prepareHouseholds, settleHouseholds } from './households'
import { domestic, manufacture } from './products'
import { consumptionRate } from './tax'

function fixture() {
  const w = createWorld(2026)
  for (let i = 0; i < 30; i++) step(w)
  const b = w.bases.b0
  for (const g of b.households!.groups) {
    g.savings = g.population * 0.3
    g.wages = g.population * 0.1
    g.support = g.dividends = g.benefits = 0
  }
  return { b, f: w.factions[b.ownerId] }
}

it('moves owned household goods across employment strata without recording a new sale', () => {
  const { b } = fixture()
  const h = b.households!
  const stock = () => h.groups.reduce((s, g) => s + g.durables!, 0)
  const before = stock()
  b.labor!.employed = Math.floor(b.labor!.employed / 2)
  prepareHouseholds(b, domestic)
  expect(stock()).toBeCloseTo((before * 95) / 96, 5)
  expect(h.durableBought).toBe(0)
  expect(h.groups[2].durables).toBeGreaterThan(0)
})

it('raises precautionary buffers with unemployment and insurance gaps, subject to cash', () => {
  const { b } = fixture()
  const safe = structuredClone(b)
  safe.labor!.unemployment = 0
  safe.insurance!.benefit = safe.insurance!.coverage = 1
  b.labor!.unemployment = 0.3
  b.insurance!.coverage = 0
  for (const x of [b, safe]) {
    for (const g of x.households!.groups) g.savings = g.population * 0.12
    ordersFor(x, domestic, x.population / 1000)
    for (const g of x.households!.groups)
      expect(
        (g.essential + g.optional) * (1 + consumptionRate),
      ).toBeLessThanOrEqual(g.savings + 1e-5)
  }
  expect(b.households!.groups[0].reserveTarget!).toBeGreaterThan(
    safe.households!.groups[0].reserveTarget!,
  )
  expect(b.serviceDemand).toBeLessThan(safe.serviceDemand!)
})

it('replaces depleted stock, charging only the household goods actually delivered', () => {
  const { b, f } = fixture()
  const h = b.households!
  const p = b.plant!
  for (const g of h.groups) g.durables = g.population
  ordersFor(b, domestic, b.population / 1000)
  expect(h.durableOrder).toBe(0)
  for (const g of h.groups) g.durables = 0
  ordersFor(b, domestic, b.population / 1000)
  expect(h.durableOrder).toBeGreaterThan(0)
  p.stock[32] = h.durableOrder! + 100
  manufacture(b, f, p, false)
  expect(h.durableBought!).toBeGreaterThan(0)
  expect(h.durableBought!).toBeLessThanOrEqual(h.durableOrder!)
  b.serviceSales = 0
  settleHouseholds(b)
  expect(h.groups.reduce((n, g) => n + g.durables!, 0)).toBeCloseTo(
    h.durableBought!,
    5,
  )
  expect(h.groups.reduce((n, g) => n + g.spent, 0)).toBeCloseTo(
    p.household! * (1 + consumptionRate),
    4,
  )
})

it('releases leisure demand when working hours fall at the same income', () => {
  const { b } = fixture()
  function preference(hours: number) {
    for (const shop of Object.values(b.businesses!)) shop.hours = hours
    ordersFor(b, domestic, b.population / 1000)
    return b.households!.leisure!
  }
  expect(preference(32)).toBeGreaterThan(preference(44))
})

it('closes the stock gap gradually, without immediate repurchase or a replacement wave', () => {
  const { b } = fixture()
  const h = b.households!
  for (const g of h.groups) {
    g.savings = g.population * 100
    g.wages = g.population
    g.durables = 0
  }
  ordersFor(b, domestic, b.population / 1000)
  const first = h.groups.map((g) => g.durableOrder!)
  // Even a stratum owning nothing and holding ample cash orders a fraction.
  for (const g of h.groups) g.durables = 1e12
  ordersFor(b, domestic, b.population / 1000)
  expect(h.durableOrder).toBe(0)
  // Deliver every order; the next one must be smaller for every stratum.
  h.groups.forEach((g, i) => (g.durables = first[i]))
  ordersFor(b, domestic, b.population / 1000)
  h.groups.forEach((g, i) => {
    expect(first[i]).toBeGreaterThan(0)
    expect(g.durableOrder! / first[i]).toBeCloseTo(0.89, 6)
  })
})

it('offers only balances above the reserve for new services, and only while orders are filled', () => {
  const { b } = fixture()
  const h = b.households!
  b.equipment!.情報通信.procedures = 2
  const orders = (delivered: number) => {
    ordersFor(b, domestic, b.population / 1000, undefined, delivered)
    return h.groups.map((g) => g.serviceOrder!)
  }
  for (const g of h.groups) g.savings = g.population * 3
  const plain = orders(0.8),
    half = orders(0.9),
    full = orders(1)
  expect(orders(0.3)).toEqual(plain)
  h.groups.forEach((g, i) => {
    expect(full[i]).toBeGreaterThan(plain[i])
    expect(half[i] - plain[i]).toBeCloseTo((full[i] - plain[i]) / 2, 4)
    expect(g.savings - (g.essential + g.optional) * (1 + consumptionRate))
      .toBeGreaterThan(g.reserveTarget!)
  })
  // No adopted procedures, no new services.
  b.equipment!.情報通信.procedures = 1
  expect(orders(1)).toEqual(orders(0.8))
  b.equipment!.情報通信.procedures = 2
  // Poor households keep to the ordinary budget.
  for (const g of h.groups) g.savings = g.population * 0.03
  expect(orders(1)).toEqual(orders(0.8))
  for (const g of h.groups)
    expect((g.essential + g.optional) * (1 + consumptionRate))
      .toBeLessThanOrEqual(g.savings + 1e-5)
})

it('keeps the cash of an unfilled service order in savings', () => {
  const { b } = fixture()
  b.equipment!.情報通信.procedures = 2
  const close = (delivered: number) => {
    const x = structuredClone(b)
    for (const g of x.households!.groups) g.savings = g.population * 3
    ordersFor(x, domestic, x.population / 1000, undefined, delivered)
    x.plant!.household = x.plant!.essentialPaid = x.serviceSales = 0
    settleHouseholds(x)
    return x.households!.groups
  }
  const small = close(0.8),
    large = close(1)
  large.forEach((g, i) => {
    expect(g.serviceOrder!).toBeGreaterThan(small[i].serviceOrder!)
    expect(g.spent).toBe(0)
    expect(g.savings).toBe(small[i].savings)
  })
})
