import { expect, it } from 'vitest'
import { coldWorld } from './index'
import { found } from './economy'
import {
  autonomyAdjustment,
  observeLocal,
  type AutonomyStudy,
} from './autonomyStudy'
import { impediment } from './independence'
import { layOutWorld } from './shapes'
import { census } from './demography'

it('compares local memories without changing identity or current grievances', () => {
  const w = coldWorld(168),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'moon', '甲', 100000),
    other = found(w, f, 'colony', 'mars', '乙', 100000)
  const study: AutonomyStudy = { sites: {}, active: false }
  w.autonomyStudy = study
  Object.assign(b, {
    status: 'stable',
    identity: 68,
    unrest: 57,
    maintenancePaid: 1,
    blockade: 'f1',
    basicCoverage: 0,
  })
  other.basicCoverage = 1
  for (let i = 0; i < 120; i++) {
    observeLocal(study, b)
    observeLocal(study, other)
  }
  b.blockade = undefined
  expect(impediment(w, b, f)).toBeTruthy()
  study.active = true
  expect(impediment(w, b, f)).toBeUndefined()
  expect(autonomyAdjustment(w, other)).toBe(0)
  const initial = autonomyAdjustment(w, b)
  b.basicCoverage = 1
  observeLocal(study, b)
  expect(autonomyAdjustment(w, b)).toBeLessThan(initial)
  expect(autonomyAdjustment(w, b)).toBeGreaterThan(0)
  census(b).incoming = b.population * 0.7
  observeLocal(study, b)
  expect(autonomyAdjustment(w, b)).toBeLessThan(0)
  expect(impediment(w, b, f)).toBeTruthy()
  expect(b.identity).toBe(68)
  expect(b.unrest).toBe(57)
  const copy = JSON.parse(JSON.stringify(w))
  layOutWorld(copy)
  expect(autonomyAdjustment(copy, copy.bases[b.id])).toBe(
    autonomyAdjustment(w, b),
  )
  b.settledAt = w.day + 1
  expect(autonomyAdjustment(w, b)).toBe(0)
})
