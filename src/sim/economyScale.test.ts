import { expect, it } from 'vitest'
import { economyScale } from './economyScale'
import { found } from './economy'
import { prepareHouseholds, ordersFor } from './households'
import { createWorld, step } from './index'
import { recruit } from './labor'
import { domestic } from './products'
import { prepareServices, services } from './services'
import { consumptionRate } from './tax'

function fixture() {
  const w = createWorld(2026),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'moon', '小港', 30000)
  return { w, f, b }
}

it('changes model at the census boundaries without replacing household accounts', () => {
  const { b, f } = fixture()
  prepareHouseholds(b, domestic, f)
  const h = b.households!
  const capital = h.groups.map((g) => g.savings)
  for (const [pop, scale] of [
    [49999, 'outpost'],
    [50000, 'town'],
    [1000000, 'city'],
    [40000, 'outpost'],
  ] as const) {
    b.population = pop
    expect(economyScale(b)).toBe(scale)
    ordersFor(b, domestic, pop / 1000)
    expect(h.groups.map((g) => g.savings)).toEqual(capital)
    expect(h.clothingOrder === undefined).toBe(scale === 'outpost')
    if (scale === 'outpost') {
      prepareServices(b)
      for (const name of services)
        expect(b.serviceMarket![name].quality).toBe(1)
    }
  }
})
it('settles a small port from paid orders and never spends a different cohort’s cash', () => {
  const { b, w, f } = fixture()
  prepareHouseholds(b, domestic, f)
  const h = b.households!
  for (const g of h.groups) g.savings = 0
  h.groups[3].savings = 1000
  ordersFor(b, domestic, b.population / 1000)
  for (const g of h.groups)
    expect(
      (g.essential + g.optional) * (1 + consumptionRate),
    ).toBeLessThanOrEqual(g.savings + 1e-7)
  for (let day = 1; day <= 90; day++) {
    step(w)
    if (day % 30 === 0) {
      const paid = b.households!.groups.reduce((s, g) => s + g.spent, 0)
      expect(paid).toBeCloseTo(b.plant!.household! * (1 + consumptionRate), 5)
    }
  }
})
it('keeps automatic sites and their capital without bidding for workers', () => {
  const { b } = fixture()
  b.unmanned = true
  b.population = 0
  expect(economyScale(b)).toBe('mine')
  recruit(b, 3)
  expect(b.labor).toMatchObject({ force: 0, employed: 0, payroll: 0 })
  const shops = Object.values(b.businesses!)
  expect(shops.length).toBeGreaterThan(0)
  for (const x of shops) expect(x.workers).toBe(0)
  const bank = (shops[0].reserves = 123)
  recruit(b, 3)
  expect(shops[0].reserves).toBe(bank)
})
