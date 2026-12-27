import { expect, it } from 'vitest'
import { coldWorld, resources, step } from './index'
import { basicItems } from './basicCatalog'
import { reviewBasics, settleBasics } from './basicFacilities'
import { economy, found, refresh } from './economy'
import { industrySummary } from './industry'
import { monthlyMaintenance } from './facilities'
import { reviewFactories } from './industrialPolicy'
import { manufacture, productionRestriction } from './products'
import { corporateTax } from './tax'

function city() {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  return { w, b, f, p: b.plant! }
}

it('assigns actual 30-day deliveries of each utility to exactly one ledger', () => {
  const { w, b, p } = city()
  for (let d = 0; d < 30; d++) step(w)
  const sorted = b.facilities
    .slice(0, 5)
    .flatMap((site) => basicItems(site.type))
    .sort((a, b) => a - b)
  expect(sorted).toEqual([0, 1, 2, 3, 4])
  for (const { type } of b.facilities.slice(0, 5)) {
    const ledger = b.businesses![type]
    const expected = basicItems(type).reduce(
      (v, i) =>
        v +
        Math.min(
          p.made[i],
          Math.max(0, p.used[i] - (p.spoiled?.[i] ?? 0) - (p.unpaid?.[i] ?? 0)),
        ) *
          (p.salePrice?.[i] || p.price[i]),
      0,
    )
    expect(ledger.revenue).toBeCloseTo(expected)
    expect(ledger.cost).toBeGreaterThan(0)
    expect(ledger.profit).toBeCloseTo(ledger.revenue! - ledger.cost!)
  }
})

it('never credits production to missing, paused or fully damaged equipment', () => {
  const { w, b, f, p } = city()
  reviewBasics(w, b, f)
  reviewFactories(w, b, f)
  b.facilities[0].level = 0
  const plant = b.businesses!.採掘場
  plant.state = '休止'
  plant.rate = 0
  b.factories = b.factories!.filter((name) => name !== '酸素プラント')
  Object.assign(b.businesses!.炭素鉱山, { state: '休止', rate: 0 })
  b.stock = { ...b.reserves }
  refresh(b, f)
  expect(productionRestriction(b, f, 5)).toContain('酸素プラント')
  expect(productionRestriction(b, f, 7)).toContain('休止')
  expect(industrySummary(b, f).output.water).toBe(0)
  expect(industrySummary(b, f).output.metal).toBe(0)
  for (let d = 0; d < 8; d++) economy(b, w.day + d)
  expect(b.meter!.made[0]).toBe(0)
  expect(b.meter!.made[1]).toBe(0)
  p.stock.fill(0)
  manufacture(b, f, p, false)
  for (const i of [5, 7]) expect(p.made[i]).toBe(0)
  b.damage = 1
  refresh(b, f)
  expect(b.production).toBe(0)
  for (const r of resources)
    expect(industrySummary(b, f).output[r]).toBeCloseTo(0)
})

it('applies the same solvency test even with empty food, water and energy stores', () => {
  const { w, b, f, p } = city()
  reviewBasics(w, b, f)
  for (const r of resources) b.stock[r] = 0
  const firms = b.facilities.slice(0, 5).map(({ type }) => b.businesses![type])
  for (const x of firms)
    Object.assign(x, { losses: 8, profit: -1, reserves: 0, subsidy: 0 })
  settleBasics(b, f)
  for (const x of firms) expect(x.state).toBe('休止')
  p.target.fill(100)
  p.stock.fill(0)
  p.unitCost = p.price.map(() => 1)
  p.price.fill(0.5)
  settleBasics(b, f)
  for (const x of firms) expect(x.rate).toBe(0)
  p.price.fill(2)
  settleBasics(b, f)
  for (const x of firms) expect(x.rate).toBe(0.35)
})

it('retains after-tax profit only without charging stocks again', () => {
  const { w, b, f, p } = city()
  b.maintenance = monthlyMaintenance(b, f)
  const before = { ...b.stock }
  reviewBasics(w, b, f)
  const x = b.businesses!.浄水施設
  const saved = x.reserves
  p.made[0] = x.cost! * 2
  p.used[0] = p.made[0]
  p.price[0] = 2
  p.productionCost![0] = 1
  reviewBasics(w, b, f)
  expect(x.profit).toBeGreaterThan(0)
  expect(x.reserves).toBeCloseTo(saved + x.profit - corporateTax(x.profit))
  expect(b.stock).toEqual(before)
})

it('maps automated extraction and warehouses without inventing food or crews', () => {
  const { w, f } = city()
  const b = found(w, f, 'colony', 'io', '採掘区', 0)
  b.maintenance = monthlyMaintenance(b, f)
  for (let d = 0; d < 30; d++) step(w)
  const books = b.businesses!
  expect(books.自動倉庫.revenue).toBe(0)
  expect(books.自動倉庫.cost).toBeGreaterThan(0)
  expect(books.無人採掘場.revenue).toBeGreaterThan(0)
  expect(books.無人採掘場.workers).toBe(0)
  expect(b.plant!.made[3]).toBe(0)
})

it('responds to actual grants, not shortages alone', () => {
  const { w, b, f, p } = city()
  reviewBasics(w, b, f)
  const x = b.businesses!.採掘場
  Object.assign(x, {
    rate: 1,
    profit: -1,
    losses: 2,
    reserves: 100,
    subsidy: 0,
  })
  b.stock.metal = b.reserves.metal * 0.9
  p.plan![1] = 10
  p.available![1] = 100
  settleBasics(b, f)
  expect(x.rate).toBeCloseTo(0.85)
  b.stock.metal = b.reserves.metal * 0.5
  settleBasics(b, f)
  expect(x.rate).toBeCloseTo(0.7)
  x.subsidy = 1
  settleBasics(b, f)
  expect(x.rate).toBeCloseTo(0.85)
})
