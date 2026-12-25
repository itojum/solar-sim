import { expect, it } from 'vitest'
import { coldWorld, resources, step } from './index'
import { basicItems, basicRate } from './basicCatalog'
import { reviewBasics } from './basicFacilities'
import { economy, found, refresh } from './economy'
import { industrySummary } from './industry'
import { monthlyMaintenance } from './facilities'
import { manufacture, productionRestriction } from './products'
import { corporateTax } from './tax'

function city() {
  const w = coldWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  return { w, b, f, p: b.plant! }
}

it('assigns actual 30-day deliveries of each utility and extractive line to exactly one ledger', () => {
  const { w, b, p } = city()
  for (let d = 0; d < 30; d++) step(w)
  const sorted = b.facilities
    .slice(0, 5)
    .flatMap((site) => basicItems(site.type))
    .sort((a, b) => a - b)
  expect(sorted).toEqual(Array.from({ length: 15 }, (_, i) => i))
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
  b.facilities[0].level = 0
  const plant = b.businesses!.採掘場
  plant.state = '休止'
  plant.rate = 0
  b.stock = { ...b.reserves }
  refresh(b, f)
  expect(productionRestriction(b, f, 5)).toContain('浄水施設')
  expect(productionRestriction(b, f, 7)).toContain('休止')
  expect(industrySummary(b, f).output.water).toBe(0)
  expect(industrySummary(b, f).output.metal).toBe(0)
  for (let d = 0; d < 8; d++) economy(b, w.day + d)
  expect(b.meter!.made[0]).toBe(0)
  expect(b.meter!.made[1]).toBe(0)
  p.stock.fill(0)
  manufacture(b, f, p, false)
  for (let i = 5; i <= 13; i++) expect(p.made[i]).toBe(0)
  b.damage = 1
  refresh(b, f)
  expect(b.production).toBe(0)
  for (const r of resources)
    expect(industrySummary(b, f).output[r]).toBeCloseTo(0)
})

it('reduces shifts in a glut, keeps life support running and resumes when supplies run low', () => {
  const { w, b, f, p } = city()
  b.stock = { ...b.reserves }
  b.maintenance = monthlyMaintenance(b, f)
  p.price.fill(0.01)
  p.productionCost!.fill(100)
  p.made.fill(3_000_000)
  for (let m = 0; m < 12; m++) reviewBasics(w, b, f)
  for (const i of [0, 2, 3]) expect(basicRate(b, i)).toBeGreaterThanOrEqual(0.9)
  expect(basicRate(b, 1)).toBe(0)
  expect(basicRate(b, 7)).toBe(0)
  for (const r of resources) b.stock[r] *= 0.55
  reviewBasics(w, b, f)
  for (let i = 0; i < 15; i++) expect(basicRate(b, i)).toBe(1)
  expect(industrySummary(b, f).output.metal).toBeGreaterThan(0)
})

it('retains after-tax profit only and books common infrastructure upkeep without charging stocks again', () => {
  const { w, b, f, p } = city()
  b.facilities.push({ type: '軌道エレベーター', level: 1 })
  b.maintenance = monthlyMaintenance(b, f)
  const before = { ...b.stock }
  reviewBasics(w, b, f)
  const x = b.businesses!.浄水施設
  const saved = x.reserves
  p.made[5] = x.cost! * 2
  p.used[5] = p.made[5]
  p.price[5] = 2
  p.productionCost![5] = 1
  reviewBasics(w, b, f)
  expect(x.profit).toBeGreaterThan(0)
  expect(x.reserves).toBeCloseTo(saved + x.profit - corporateTax(x.profit))
  const lift = b.businesses!.軌道エレベーター
  expect(lift.cost).toBeGreaterThan(0)
  expect(lift.revenue).toBe(0)
  expect(lift.profit).toBe(-lift.cost!)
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
