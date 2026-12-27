import { expect, it } from 'vitest'
import { createWorld, step, START_DAY } from './index'
import { diplomaticInterval, localClosing, settlementDay } from './calendar'
import { productionSchedule, scheduledDemand } from './planning'
import { reviewPolicies } from './tariff'
import { layOutWorld } from './shapes'

it('gives every site exactly one local closing between successive shared markets', () => {
  const b = createWorld(42).bases.b0
  const seen = new Set<number>()
  for (let i = 0; i < 90; i++) {
    b.id = 'b' + i
    const offset = settlementDay(b)
    seen.add(offset)
    expect(localClosing(b, offset)).toBe(false)
    const dates = Array.from({ length: 90 }, (_, n) => n + 30).filter((d) =>
      localClosing(b, d),
    )
    expect(dates).toEqual([30 + offset, 60 + offset, 90 + offset])
  }
  expect(seen.size).toBe(29)
  expect(seen.has(0)).toBe(false)
})

it('restores the same local closing and production plan between market and payment', () => {
  const w = createWorld(0)
  for (let d = 0; d < 30; d++) step(w)
  const { b0, b1 } = w.bases
  expect(b0.productionSchedule).toBeDefined()
  const saved = JSON.parse(JSON.stringify(w))
  layOutWorld(saved)
  step(w)
  expect(b0.demography?.recent).toHaveLength(1)
  expect(b1.demography?.recent).toHaveLength(0)
  step(saved)
  for (let d = 0; d < 60; d++) {
    step(w)
    step(saved)
  }
  expect(JSON.stringify(w) === JSON.stringify(saved)).toBe(true)
})

it('holds local demand for a quarter, with overrides for a shocked item or changed region', () => {
  const { b0, b1 } = createWorld(0).bases
  b0.founded = START_DAY - 360
  const p = b0.plant!,
    i = 21
  p.price[i] = 10
  p.target[i] = p.stock[i] = 100
  p.halted![i] = false
  const old = productionSchedule([b0], START_DAY)
  expect(scheduledDemand(old, p, i, 10)).toBe(10)
  for (const d of [30, 60]) {
    const current = productionSchedule([b0], START_DAY + d)
    expect(current).toBe(old)
    expect(scheduledDemand(current, p, i, 11)).toBe(10)
  }
  p.price[i] = 13
  expect(scheduledDemand(old, p, i, 11)).toBe(11)
  expect(scheduledDemand(old, p, i, 20)).toBe(20)
  p.stock[i] = 10
  expect(scheduledDemand(old, p, i, 19)).toBe(19)
  p.stock[i] = 220
  expect(scheduledDemand(old, p, i, 18)).toBe(18)
  const next = productionSchedule([b0], START_DAY + 90)
  expect(next).not.toBe(old)
  expect(productionSchedule([b0, b1], START_DAY + 120)).not.toBe(next)
  const single = productionSchedule([b0], START_DAY + 120)
  b0.blockade = 'f1'
  expect(productionSchedule([b0], START_DAY + 150)).not.toBe(single)
})

it('spaces routine diplomacy six months apart while allowing an emergency review', () => {
  const w = createWorld(42)
  const f = w.factions.f1,
    b = w.bases[f.capitalId]
  b.unrest = 0
  const reviews = Array.from({ length: 12 }, (_, i) =>
    diplomaticInterval(START_DAY + 1 + 30 * i, f, [b]),
  )
  expect(reviews.filter(Boolean)).toEqual([6, 6])
  b.unrest = 43
  expect(diplomaticInterval(START_DAY + 1, f, [b])).toBe(1)
  w.day = START_DAY + 90
  reviewPolicies(w)
  expect(w.treatyDay).not.toBe(w.day)
  w.day += 90
  reviewPolicies(w)
  expect(w.treatyDay).toBe(w.day)
})
