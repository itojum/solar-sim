import { expect, it } from 'vitest'
import { createWorld, techs } from './index'
import { found } from './economy'
import { localTech, reviewLocal } from './localTech'
import { launch, transfer, arrivals } from './logistics'
import { empty } from './core'
import { migrateSettlements } from './migrate'
import { methodTech } from './methods'

it('freezes landing equipment at departure and separates local proficiency from installed machines', () => {
  const w = createWorld(2026),
    f = w.factions.f0,
    earth = w.bases[f.capitalId]
  for (const t of techs) f.tech[t] = 4
  const r = transfer(w, 'earth', 'moon', f)!
  const s = launch(w, 'colony', f, earth, r, undefined, empty())
  s.passengers = 3000
  s.colonyChance = 1
  earth.population -= s.passengers
  const index = Object.keys(w.bases).length
  for (const t of techs) f.tech[t] = 5
  w.day = r.arrive
  arrivals(w)
  const b = w.bases['b' + index]
  expect(localTech(earth, f)).toEqual(f.tech)
  expect(localTech(b, f)).toMatchObject({
    life: 3,
    shipbuilding: 1,
    automation: 2,
  })
  expect(methodTech(b, '浄水施設', f).life).toBe(3)
  b.local!.levels.life = 4
  expect(methodTech(b, '浄水施設', f).life).toBe(3)
  expect(methodTech(b, '造船所', f).shipbuilding).toBe(1)
})
it('requires staff, power, parts and access, penalizes distance, and resumes deterministically', () => {
  const w = createWorld(2026),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'mars', '移転試験', 18000, 30)
  const near = b.local!
  f.tech.life = 5
  const staff = b.academy!
  b.academy = undefined
  reviewLocal(b, f)
  b.academy = staff
  b.stock.energy = 0
  reviewLocal(b, f)
  b.stock.energy = b.reserves.energy
  b.stock.metal = 0
  reviewLocal(b, f)
  b.stock.metal = b.reserves.metal
  b.blockade = 'f1'
  reviewLocal(b, f)
  expect(near.progress.life).toBe(0)
  delete b.blockade
  const far = structuredClone(b)
  far.distance = 3000
  reviewLocal(b, f)
  reviewLocal(far, f)
  expect(near.progress.life).toBeGreaterThan(far.local!.progress.life)
  expect(near.levels.life).toBe(1)
  const saved = JSON.parse(JSON.stringify(w))
  migrateSettlements(saved)
  const restored = saved.bases[b.id]
  for (let i = 0; i < 64; i++) {
    reviewLocal(b, f)
    reviewLocal(restored, saved.factions[f.id])
  }
  expect(restored.local).toEqual(near)
  expect(near.levels.life).toBeGreaterThan(1)
  expect(near.levels.life).toBeLessThanOrEqual(f.tech.life)
})
