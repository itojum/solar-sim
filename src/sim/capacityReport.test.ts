import { expect, it } from 'vitest'
import { createWorld } from './index'
import { refresh } from './economy'
import { recruit } from './labor'
import { manufacture } from './products'
import { resources } from './core'

function city() {
  const w = createWorld(2026),
    b = w.bases.b0,
    f = w.factions[b.ownerId]
  // Enough engineers, so that no plant goes without specialists.
  b.academy!.engineers *= 2
  recruit(b, f.tech.automation)
  return { b, f, p: b.plant! }
}
it('measures available production at founding before any period is metered', () => {
  const { p } = city()
  expect(p.available).toHaveLength(40)
  expect(p.available!.every((n) => Number.isFinite(n) && n >= 0)).toBe(true)
  expect(p.available![0]).toBeGreaterThan(0)
  expect(p.available!.slice(5).some((n) => n > 0)).toBe(true)
  expect(p.made.every((n) => n === 0)).toBe(true)
})
it('does not count missing labor, shutdowns, damage, or unavailable refinery inputs as usable equipment', () => {
  const { b, f, p } = city()
  const works = b.businesses!.浄水施設
  works.openings = works.workers = 100
  refresh(b, f)
  const full = p.available![0]
  works.workers = 50
  refresh(b, f)
  expect(p.available![0]).toBeCloseTo(full / 2)
  b.damage = 0.5
  refresh(b, f)
  expect(p.available![0]).toBeCloseTo(full / 4)
  works.state = '休止'
  b.stock.energy = 0
  b.facilities[2].level = 0
  refresh(b, f)
  expect(p.available![0]).toBe(0)
  expect(p.available![1]).toBe(0)
})
it('estimates useful throughput even with full warehouses and limits it by real ingredients', () => {
  const { b, f, p } = city()
  b.stock = { ...b.reserves }
  // The local forecast can differ from its share of the opening market.
  p.stock[28] = 1e9
  p.stock[19] = 1e9
  p.price[28] = p.productionCost![28] * 1.2
  const shop = b.businesses!.医薬品工場
  // The opening market can leave the local line idle. Test an operating line.
  shop.state = '稼働'
  shop.rate = 1
  shop.openings = shop.workers = 100
  function capacity() {
    const c = structuredClone(b)
    manufacture(c, f, c.plant!, false)
    return c.plant!
  }
  const full = capacity()
  expect(full.plan![28]).toBe(0)
  expect(full.made[28]).toBe(0)
  expect(full.available![28]).toBeGreaterThan(0)
  shop.workers = 50
  expect(capacity().available![28]).toBeCloseTo(full.available![28] / 2)
  for (const r of resources) b.stock[r] = b.reserves[r] * 0.3
  p.stock.fill(0)
  expect(capacity().available![28]).toBe(0)
})
