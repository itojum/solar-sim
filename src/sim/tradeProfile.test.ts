import { describe, expect, it } from 'vitest'
import { createWorld, step } from './index'
import { recruit } from './labor'
import { tradeProfiles } from './tradeProfile'
import { products } from './products'

function market() {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = w.bases.b1
  for (const c of Object.values(w.bases))
    if (c !== a && c !== b) c.status = 'abandoned'
  const items = [1, 3, 15]
  for (const c of [a, b]) {
    recruit(c, 1)
    c.labor!.unemployed = 0
    // Mines open with spare capacity. Start this market from a healthy one.
    const mine = c.businesses!.採掘場
    Object.assign(mine, {
      losses: 0,
      rate: 1,
      state: '稼働',
      jobs: mine.workers,
      openings: mine.workers,
    })
    const p = c.plant!
    for (const i of items) {
      p.available![i] = 100
      p.made[i] = 50
      p.used[i] = p.forecast![i] = 20
      p.price[i] = 10
      p.productionCost![i] = 8
      p.stock[i] = p.target[i] = 100
    }
    c.stock = { ...c.reserves }
  }
  const score = () => tradeProfiles(w)[a.ownerId]
  return { w, a, b, p: a.plant!, score }
}

describe('quarterly country trade profile', () => {
  it('uses measured production cost, own price and landed raw material cost relative to other suppliers', () => {
    const { score, p, b } = market()
    const i = 15
    const first = score().competitive[i]
    expect(first).toBeGreaterThan(0)
    p.price[i] = 5
    expect(score().competitive[i]).toBeGreaterThan(first)
    p.price[i] = 10
    p.productionCost![i] = 40
    expect(score().competitive[i]).toBeLessThan(first)
    p.productionCost![i] = 8
    p.unitCost![1] = 40
    expect(score().cost[i]).toBeGreaterThan(40)
    expect(score().competitive[i]).toBeLessThan(first)
    b.plant!.price[1] = 20
    expect(score().competitive[1]).toBeGreaterThan(first)
  })
  it('weights unemployment by labor force, and distinguishes reduced hiring from vacancies', () => {
    const { score, a, b, p } = market()
    b.ownerId = a.ownerId
    Object.assign(a.labor!, { force: 300, unemployed: 60 })
    Object.assign(b.labor!, { force: 100, unemployed: 0 })
    expect(score().unemployment).toBeCloseTo(0.15)
    b.status = 'abandoned'
    a.labor!.unemployed = 0
    const shop = a.businesses!.冶金工場
    p.price[15] = 30
    Object.assign(shop, { jobs: 100, workers: 25, openings: 100, rate: 1 })
    expect(score().pressure[15]).toBe(0)
    expect(score().protect[15]).toBe(false)
    shop.openings = 25
    shop.losses = 6
    expect(score().pressure[15]).toBeGreaterThan(0.5)
    expect(score().pressure[1]).toBe(0)
    expect(score().protect[15]).toBe(true)
    p.available![15] = 0
    expect(score().protect[15]).toBe(false)
  })
  it('reserves capacity for demand and avoids protection of scarce food or unavailable imports', () => {
    const { score, a, p } = market()
    const base = score()
    expect(base.spare[1]).toBeCloseTo(0.8)
    a.supplyOrders = Array(products.length).fill(0)
    a.supplyOrders[1] = 65
    expect(score().spare[1]).toBeCloseTo(0.35)
    expect(score().competitive[1]).toBeLessThan(base.competitive[1])
    a.labor!.unemployed = a.labor!.force / 2
    a.stock.food = 0
    p.available![3] = 12
    p.price[3] = 20
    expect(score().need[3]).toBeGreaterThan(0.4)
    expect(score().protect[3]).toBe(false)
    a.blockade = 'f1'
    expect(score().competitive.every((x) => x === 0)).toBe(true)
    expect(score().need[1]).toBeGreaterThan(base.need[1])
  })
  it('does not mutate the world, fabricate a workforce for a mine, or include merged states', () => {
    const { w, a, b } = market()
    b.unmanned = true
    a.labor!.unemployed = a.labor!.force * 0.1
    w.factions.f2.mergedInto = 'f0'
    const before = structuredClone(w)
    const result = tradeProfiles(w)
    expect(result.f2).toBeUndefined()
    expect(result.f0.unemployment).toBeCloseTo(0.1)
    expect(result.f1.unemployment).toBe(0)
    expect(tradeProfiles(w)).toEqual(result)
    expect(w).toEqual(before)
  })
  it('keeps new worlds and the first quarterly review finite', () => {
    const w = createWorld(2026)
    for (const days of [0, 90, 270]) {
      for (let d = 0; d < days; d++) step(w)
      const result = tradeProfiles(w)
      for (const x of Object.values(result)) {
        for (const scores of [x.pressure, x.competitive, x.spare, x.need]) {
          expect(scores.length).toBe(products.length)
          expect(
            scores.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
          ).toBe(true)
        }
      }
    }
  })
})
