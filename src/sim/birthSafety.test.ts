import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { cityBirthFactor, canGrow, readiness } from './stability'
import { refresh } from './economy'

it('smooths thresholds on Earth without weakening colony safeguards', () => {
  const w = coldWorld(168)
  const b = w.bases.b0
  b.stock.water = b.reserves.water
  b.stock.food = b.reserves.food
  b.stock.energy = b.reserves.energy * 0.2
  b.damage = 0.3
  b.maintenancePaid = 0.8
  expect(cityBirthFactor(b)).toBeCloseTo(1)
  for (const lower of [
    () => (b.stock.energy *= 0.99),
    () => (b.damage = 0.31),
    () => (b.maintenancePaid = 0.79),
  ]) {
    lower()
    expect(cityBirthFactor(b)).toBeGreaterThan(0.98)
    expect(cityBirthFactor(b)).toBeLessThan(1)
    b.stock.energy = b.reserves.energy * 0.21
    b.damage = 0.29
    b.maintenancePaid = 0.81
    expect(cityBirthFactor(b)).toBe(1)
  }
  b.stock.energy = 0
  b.unrest = 70
  b.basicCoverage = 0.8
  refresh(b, w.factions[b.ownerId])
  expect(b.demography!.dailyBirth).toBeGreaterThan(0)
  b.basicCoverage = 0
  expect(canGrow(b)).toBe(false)
  expect(readiness(b).birth).toContain('生活物資の供給再開')
  b.basicCoverage = 1
  b.capacity = b.population
  expect(canGrow(b)).toBe(true)
  b.capacity++
  expect(canGrow(b)).toBe(true)
  b.kind = 'colony'
  expect(canGrow(b)).toBe(false)
})

it('allows replacement at capacity without forcing births or net growth', () => {
  const w = coldWorld(168)
  const b = w.bases.b0
  const f = w.factions[b.ownerId]
  b.capacity = b.population
  b.basicCoverage = 1
  for (const r of ['food', 'water', 'energy'] as const) b.stock[r] = b.reserves[r]
  refresh(b, f)
  const d = b.demography!
  expect(d.dailyBirth).toBeGreaterThan(0)
  expect(d.dailyBirth).toBeLessThanOrEqual(d.dailyDeath)
  expect(readiness(b).birth).not.toContain('居住区の空き')
  d.adult = 0
  refresh(b, f)
  expect(d.dailyBirth).toBe(0)
  expect(b.growth).toBeLessThan(0)
})
