import { prepareServices, services } from './services'
import { expect, it } from 'vitest'
import type { Base } from './types'
import { coldWorld } from './index'
import { newHouseholds, type Household } from './households'
import { openDistrict } from './regionalProduction'
import { consumptionRate } from './tax'
import {
  prepareRegionalHouseholds,
  settleRegionalHouseholds,
} from './regionalHouseholds'

function fixture() {
  const w = coldWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b19
  const sites = [a, b]
  for (const city of sites) {
    city.households = newHouseholds()
    city.labor = {
      employed: 400,
      force: 500,
      unemployed: 100,
      unemployment: 0.2,
      reference: 1,
      automation: 1,
      payroll: 50,
      incomeTax: 5,
    }
    city.population = 1000
    city.plant!.household = 0
    city.plant!.used.fill(0)
    city.plant!.inputs.fill(0)
    city.plant!.rations = 0
  }
  // One city is temporarily out of cash.
  for (const g of a.households!.groups) {
    g.savings = 1000
    g.wages = 100
  }
  const { market } = openDistrict(sites)
  const prepare = () =>
    prepareRegionalHouseholds(market, sites, w.factions[a.ownerId])
  return { a, b, sites, market, prepare }
}

const sum = (
  b: Base,
  name: keyof Omit<Household, 'fundUnits' | 'incomeRecord'>,
) => b.households!.groups.reduce((total, g) => total + (g[name] ?? 0), 0)

it('pools purchasing power but retains each city’s deposits and public entitlements', () => {
  const { a, b, market, prepare } = fixture()
  a.transfer = 100
  a.publicPay = 20
  a.pension = 50
  prepare()
  expect(sum(market, 'population')).toBe(2000)
  expect(sum(market, 'savings')).toBeCloseTo(4170)
  expect(sum(a, 'savings')).toBeCloseTo(4170)
  expect(sum(b, 'savings')).toBe(0)
  expect(sum(a, 'benefits')).toBeCloseTo(170)
  expect(sum(b, 'benefits')).toBe(0)
  expect(a.transfer! + a.publicPay! + a.pension!).toBe(0)
  expect(b.serviceDemand).toBeGreaterThan(0)
  expect(b.serviceDemand! + a.serviceDemand!).toBeCloseTo(market.serviceDemand!)
  expect(a.households!.durableOrder! + b.households!.durableOrder!).toBeCloseTo(
    market.households!.durableOrder!,
  )
})

it.for([false, true])(
  'settles deposits, wages, insurance and delivered purchases once across members (Zig %s)',
  async (zig, { onTestFinished }) => {
    const { a, b, market, sites, prepare } = fixture()
    prepare()
    // Repairs and wage repayments happen between the order and settlement.
    a.households!.groups[0].savings -= 25
    b.households!.groups[2].savings += 7
    b.labor!.payroll = 30
    b.dividends = 15
    a.serviceSales = 4
    a.insurance!.payouts = 4
    b.serviceSales = b.serviceDemand! / 2
    const delivered = market.households!.durableOrder! / 2
    market.households!.durableBought = delivered
    const goods = delivered * market.plant!.price[32]
    market.plant!.household = goods
    market.plant!.essentialPaid = 0
    b.plant!.household = goods
    const stock = sum(a, 'durables') + sum(b, 'durables')
    if (zig) {
      const { testEngine } = await import('../test/wasm')
      const { setEngine } = await import('../wasm/engine')
      const e = testEngine()
      setEngine(e)
      onTestFinished(() => {
        setEngine(undefined)
        expect(e.world!.counts[31]).toBe(1)
      })
    }
    settleRegionalHouseholds(market, sites)
    const spent = (goods + b.serviceSales) * (1 + consumptionRate)
    const net = 70 - a.insurance!.premiums - b.insurance!.premiums
    expect(sum(a, 'spent')).toBeCloseTo(0)
    expect(sum(b, 'spent')).toBeCloseTo(spent)
    expect(sum(a, 'wages')).toBeCloseTo(45 - a.insurance!.premiums)
    expect(sum(b, 'wages')).toBeCloseTo(25 - b.insurance!.premiums)
    expect(sum(a, 'savings') + sum(b, 'savings')).toBeCloseTo(
      4000 - 25 + 7 + net + 15 - spent,
    )
    expect(sum(a, 'durables') + sum(b, 'durables')).toBeCloseTo(
      stock + delivered,
    )
    for (const key of [
      'savings',
      'durables',
      'wages',
      'spent',
      'dividends',
    ] as const)
      expect(sum(a, key) + sum(b, key)).toBeCloseTo(sum(market, key))
  },
)

it('keeps local care shortfalls visible within a shared budget', () => {
  const { a, b, sites, market, prepare } = fixture()
  prepare()
  for (const site of sites) {
    prepareServices(site)
    for (const key of services) {
      const m = site.serviceMarket![key]
      m.served = m.need
    }
  }
  b.serviceMarket!.医療.served = 0
  // Keep essentials funded so a zero household budget cannot mask care.
  market.plant!.essentialPaid = market.plant!.household = sum(
    market,
    'essential',
  )
  a.plant!.household = b.plant!.household = market.plant!.household / 2
  settleRegionalHouseholds(market, sites)
  expect(a.households!.serviceCoverage).toBe(1)
  expect(b.households!.serviceCoverage).toBeLessThan(1)
  expect(b.households!.amenities!.care).toBe(0)
  expect(a.households!.amenities!.care).toBeGreaterThan(0)
  expect(a.households!.groups[0].standard).toBeGreaterThan(
    b.households!.groups[0].standard,
  )
})
