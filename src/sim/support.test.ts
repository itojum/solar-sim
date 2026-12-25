import { it, expect } from 'vitest'
import { createWorld, intervene, resources } from './index'
import { YEAR, techs } from './core'
import { economy, found, refresh } from './economy'
import { habitatLimit } from './habitat'
import { migrateSettlements } from './migrate'
import { supportLimits } from './support'
import { updateColony } from './stability'
import { operateFacilities } from './facilities'

function colony() {
  const w = createWorld(2026)
  const f = w.factions.f0
  for (const k of techs) f.tech[k] = 5
  const b = found(w, f, 'colony', 'mars', '孤立試験区', 200000)
  for (const l of b.facilities) l.level = 5
  Object.assign(b.local!.levels, f.tech)
  for (const x of Object.values(b.equipment!)) Object.assign(x.levels, f.tech)
  b.stability = 100
  b.status = 'stable'
  b.industry = 300
  b.capacity = 260000
  refresh(b, f)
  for (const r of resources) b.stock[r] = b.reserves[r]
  return { w, b, f }
}
it('does not turn an oversized legacy population or factory into new farmland, water or power', () => {
  const { w, b, f } = colony()
  const limits = supportLimits(b, f)
  const people = 3e12
  b.population = people
  b.capacity = people * 1.5
  b.industry = people / 100
  delete b.localLimits
  migrateSettlements(w)
  expect(b.population).toBe(people)
  expect(supportLimits(b, f)).toEqual(limits)
  for (const r of resources) b.stock[r] = b.reserves[r]
  refresh(b, f)
  expect(b.growth).toBeLessThan(0)
  for (const r of ['food', 'water', 'energy'] as const)
    expect(b.balance[r]).toBeLessThan(0)
  intervene(w, { kind: 'migration', target: b.id })
  expect(b.population).toBe(people)
  const start = b.stock.food
  for (let i = 0; i < 120; i++) {
    w.day++
    economy(b, w.day)
    if (i % 30 === 29) {
      updateColony(w, b)
      operateFacilities(w, b, f)
      refresh(b, f)
    }
  }
  expect(b.stock.food).toBeLessThan(start)
  expect(b.population).toBeLessThan(people)
  expect(b.population).toBeGreaterThan(people * 0.95)
})
it('keeps an isolated mature Mars colony within its region over 1100 years', () => {
  const { w, b, f } = colony()
  const limit = habitatLimit(b, f)
  for (let i = 1; i <= Math.round(YEAR * 1100); i++) {
    economy(b, ++w.day)
    if (i % 30 === 0) {
      updateColony(w, b)
      operateFacilities(w, b, f)
      refresh(b, f)
      if (b.population > limit || !Number.isFinite(b.population))
        throw new Error('地域上限を超過')
    }
  }
  expect(b.population).toBeGreaterThan(0)
  expect(b.population).toBeLessThan(limit)
  expect(b.capacity).toBeLessThanOrEqual(limit)
}, 15000)
