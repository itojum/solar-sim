import { automationRate } from './automation'
import { expect, it } from 'vitest'
import { coldWorld, createWorld } from './index'
import { recruit, laborEfficiency } from './labor'
import { basicRate } from './basicCatalog'
import { reviewBasics } from './basicFacilities'
import { refresh, found } from './economy'
import { industrySummary, shipyardLevel, yardPotential } from './industry'
import { reviewFactories } from './industrialPolicy'
import { manufacture } from './products'
import { costBreakdown, payrollVariance, updateProductionCost } from './costing'
import { factoryItems } from './factories'
import { quoteYard, reviewYard, yardWork } from './yardBusiness'
import { yardDays } from './shipyard'

function city() {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  recruit(b, f.tech.automation)
  return { w, b, f, p: b.plant! }
}

it('recovers only vacant work using the installed automation rate', () => {
  const { b, f } = city()
  const shop = b.businesses!.浄水施設
  // Make the line capacity-constrained even with full staffing.
  b.plant!.forecast![0] = 1e12
  shop.openings = 100
  shop.workers = 100
  refresh(b, f)
  const full = industrySummary(b, f).output
  shop.workers = 50
  refresh(b, f)
  expect(basicRate(b, 0)).toBeCloseTo(0.5)
  const partial = industrySummary(b, f).output
  expect(partial.water).toBeCloseTo(full.water / 2)
  expect(partial.food).toBeCloseTo(full.food)
  b.labor!.automation = 5
  b.equipment!.浄水施設.levels.automation = 5
  refresh(b, f)
  expect(industrySummary(b, f).output.water).toBeCloseTo(
    partial.water * (1 + automationRate('浄水施設', 5)),
  )
  shop.workers = 100
  expect(basicRate(b, 0)).toBeCloseTo(1)
  shop.trainedLimit = 5
  expect(basicRate(b, 0)).toBeLessThanOrEqual(0.1)
  shop.trainedLimit = 0
  expect(basicRate(b, 0)).toBe(0)
  shop.trainedLimit = 100
  shop.workers = 0
  refresh(b, f)
  expect(industrySummary(b, f).output.water).toBe(0)
})

it('limits physical factory output even with plentiful inputs and restored inventory space', () => {
  const { b, f, p } = city()
  b.stock = { ...b.reserves }
  p.stock[28] = 0
  p.stock[19] = 1e9
  p.price[28] = p.productionCost![28] * 1.2
  const shop = b.businesses!.医薬品工場
  shop.openings = 100
  function volume(workers: number) {
    shop.workers = workers
    const c = structuredClone(b)
    manufacture(c, f, c.plant!, false)
    return c.plant!.made[28]
  }
  const full = volume(100)
  expect(full).toBeGreaterThan(0)
  expect(volume(50)).toBeCloseTo(full / 2)
  expect(volume(0)).toBe(0)
})

it('reconciles all allocated wages to actual gross payroll, also for idle and multi-product firms', () => {
  const { w, b, p, f } = city()
  p.made.fill(0)
  p.made[0] = 600
  p.made[5] = 200
  p.made[15] = 400
  p.made[16] = 20
  const names = ['浄水施設', '製鋼所', '医薬品工場']
  const free = structuredClone(b)
  for (const name of names) {
    const shop = b.businesses![name]
    shop.payroll = 2600
    free.businesses![name].payroll = 0
    let allocated = 0
    for (const i of factoryItems(name)) {
      const quote = costBreakdown(b, f, i),
        other = costBreakdown(free, f, i)
      expect(quote.labor).toBeGreaterThan(0)
      expect(other.labor).toBe(0)
      expect(quote.total - other.total).toBeCloseTo(quote.labor, 10)
      updateProductionCost(b, f, i)
      updateProductionCost(free, f, i)
      allocated += quote.labor * p.made[i]
    }
    expect(allocated + payrollVariance(b, name)).toBeCloseTo(shop.payroll)
  }
  for (const c of [b, free]) {
    reviewBasics(w, c, f)
    reviewFactories(w, c, f)
  }
  for (const name of names) {
    const x = b.businesses![name],
      y = free.businesses![name]
    // Unsold output carries its labor cost until delivery.
    const tiedUp = x.stockChange! - y.stockChange!
    expect(x.cost! - y.cost! + tiedUp).toBeCloseTo(x.payroll!)
    expect(x.profit - y.profit - tiedUp).toBeCloseTo(-x.payroll!)
    expect(x.newHire).toBeUndefined()
  }
})

it('delays a recalled dock until workers arrive and pays assembly wages exactly once', () => {
  const { w, b, f } = city()
  const shop = b.businesses!.造船所
  Object.assign(shop, {
    rate: 0,
    state: '休止',
    workers: 0,
    openings: 0,
    losses: 12,
    reserves: 0,
    newHire: false,
  })
  expect(quoteYard(w, b)).toBe(0)
  expect(shop.state).toBe('減産')
  expect(yardPotential(b)).toBeGreaterThan(0)
  w.day += 30
  recruit(b, 1)
  expect(shop.workers).toBeGreaterThan(0)
  reviewYard(w, b, f)
  expect(shipyardLevel(b)).toBeGreaterThan(0)
  shop.workers = shop.openings = 20
  const initial = yardDays(b, 20)
  shop.workers = 10
  expect(yardDays(b, 20)).toBeGreaterThan(initial)
  yardWork(b, 250)
  const other = structuredClone(b)
  other.businesses!.造船所.payroll = 0
  reviewYard(w, b, f)
  reviewYard(w, other, f)
  expect(shop.cost! - other.businesses!.造船所.cost!).toBeCloseTo(shop.payroll!)
})

it('keeps automatic mines running without inventing local residents or wages', () => {
  const { w, f } = city()
  const mine = found(w, f, 'colony', 'io', 'イオ採掘基地', 0)
  recruit(mine, 5)
  expect(mine.labor!.payroll).toBe(0)
  expect(laborEfficiency(mine, '無人採掘場')).toBe(1)
  expect(costBreakdown(mine, f, 1).labor).toBe(0)
  refresh(mine, f)
  expect(industrySummary(mine, f).output.metal).toBeGreaterThan(0)
})

it('requires real cash for past wages before a crewless open dock can recruit again', () => {
  const w = createWorld(2026),
    b = w.bases.b0,
    p = b.plant!
  const shop = b.businesses!.造船所
  Object.assign(shop, {
    workers: 0,
    openings: 10,
    rate: 1,
    state: '稼働',
    reserves: 0,
    arrears: 10,
    delinquent: 12,
    capacity: 100,
  })
  const fund = b.businesses!.採掘場
  b.businesses = { 造船所: shop, 採掘場: fund }
  Object.assign(fund, {
    profit: 1,
    capacity: 100,
    reserves: 0,
    state: '稼働',
    subsidy: 0,
    arrears: 0,
  })
  p.stock.fill(1000)
  const savings = () => b.households!.groups.reduce((v, g) => v + g.savings, 0)
  const before = savings()
  expect(quoteYard(w, b)).toBe(0)
  expect(shop.arrears).toBe(10)
  expect(b.yardActivity?.recruiting).toBeUndefined()
  fund.reserves = 200
  expect(quoteYard(w, b)).toBe(0)
  expect(shop.delinquent).toBe(0)
  expect(savings() - before).toBeCloseTo(10)
  expect(fund.reserves + shop.reserves).toBe(190)
  expect(b.yardActivity?.recruiting).toBe(w.day)
  expect(shop.workers).toBe(0)
})

it('shares crews across expanded lines while counting a pooled pit once', () => {
  const { b, f } = city()
  const other = structuredClone(b)
  const shop = other.businesses!.医薬品工場
  shop.expansion = 3
  shop.pit = { units: other.industry!, value: 1, pooled: true }
  recruit(b, f.tech.automation)
  recruit(other, f.tech.automation)
  const original = b.businesses!.医薬品工場
  expect(original.jobs).toBeGreaterThan(1)
  expect(Math.abs(shop.jobs! - 2 * original.jobs!)).toBeLessThanOrEqual(1)
  for (const x of [shop, original]) {
    x.openings = x.workers = x.trainedLimit = 100
    x.capitalBase = x.originalBase = 100
  }
  expect(laborEfficiency(other, '医薬品工場')).toBeCloseTo(
    4 * laborEfficiency(b, '医薬品工場'),
  )
})

it('lets installed robots cover part of a vacancy but never run an empty shop', () => {
  const { b } = city()
  const x = b.businesses!.浄水施設
  b.equipment!.浄水施設.levels.automation = 5
  x.openings = x.trainedLimit = x.workers = 100
  const full = laborEfficiency(b, '浄水施設')
  x.robots = { share: 0.1, units: 2, value: 100 }
  expect(laborEfficiency(b, '浄水施設')).toBe(full)
  x.workers = 80
  expect(laborEfficiency(b, '浄水施設')).toBeCloseTo(
    full * (0.8 + 0.2 * automationRate('浄水施設', 5, 0.1)),
  )
  x.workers = 0
  expect(laborEfficiency(b, '浄水施設')).toBe(0)
})
