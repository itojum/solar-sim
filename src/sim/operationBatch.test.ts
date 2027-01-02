import { it, expect } from 'vitest'
import { createWorld, step } from './index'
import { economy, refresh } from './economy'
import { batchDays } from './operationBatch'

function prepared() {
  const w = createWorld(2026)
  const b = w.bases.b0
  b.founded = w.day - 400
  b.damage = 0
  b.basicCoverage = 1
  Object.assign(b.stock, b.reserves)
  b.grid!.charge = b.grid!.capacity = 0
  b.grid!.inputMW = b.grid!.outputMW = 0
  return { w, b }
}

it('limits planning by settlement size, age and emergency reserves', () => {
  const { w, b } = prepared()
  expect(batchDays(b, w.day)).toBe(7)
  b.population = 20000
  expect(batchDays(b, w.day)).toBe(3)
  b.unmanned = true
  expect(batchDays(b, w.day)).toBe(10)
  b.stock.water = 0
  expect(batchDays(b, w.day)).toBe(1)
  b.stock.water = b.reserves.water
  b.settledAt = w.day
  expect(batchDays(b, w.day)).toBe(1)
})

it('meters each shift once, invalidates on cargo, blockade, combat or refresh', () => {
  const { w, b } = prepared()
  let reused = false
  for (let i = 0; i < 45; i++) {
    const plan = b.operationBatch
    const used = b.meter!.used[3]
    economy(b, ++w.day)
    if (plan && b.operationBatch === plan) {
      expect(b.meter!.used[3]).toBeGreaterThan(used)
      reused = true
      break
    }
  }
  expect(reused).toBe(true)
  const prior = b.operationBatch
  b.stock.water += 1
  economy(b, ++w.day)
  expect(b.operationBatch).not.toBe(prior)
  b.blockade = 'f1'
  economy(b, ++w.day)
  expect(b.operationBatch).toBeUndefined()
  delete b.blockade
  economy(b, ++w.day, true)
  expect(b.operationBatch).toBeUndefined()
  refresh(b, w.factions[b.ownerId])
  expect(b.operationBatch).toBeUndefined()
})

it('continues a partially consumed plan after JSON restore', () => {
  const { w, b } = prepared()
  for (let i = 0; i < 20 && !b.operationBatch; i++) step(w)
  expect(b.operationBatch).toBeDefined()
  const copy = JSON.parse(JSON.stringify(w))
  for (let i = 0; i < 35; i++) {
    step(w)
    step(copy)
  }
  expect(JSON.parse(JSON.stringify(copy))).toEqual(
    JSON.parse(JSON.stringify(w)),
  )
})

it('counts population and daily losses even on a reused dispatch', () => {
  const { w, b } = prepared()
  for (let i = 0; i < 45; i++) {
    const plan = b.operationBatch
    const d = b.demography!
    const births = d.births
    const people = b.population
    const losses = d.deaths + d.war + d.crisis
    economy(b, ++w.day)
    if (!plan || b.operationBatch !== plan) continue
    expect(plan.population).toBe(b.population)
    expect(d.births).toBe(births + d.dailyBirth)
    const expected = Math.max(0, people + d.dailyBirth - b.population)
    expect(d.deaths + d.war + d.crisis - losses).toBeCloseTo(expected, 5)
    return
  }
  throw new Error('No shift reused')
})
