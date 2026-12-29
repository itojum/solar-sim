import { it, expect } from 'vitest'
import { coldWorld, intervene, resources } from './index'
import { economy, found, refresh } from './economy'
import {
  canGrow,
  canExport,
  canTour,
  updateColony,
  readiness,
} from './stability'
import { advanceTravel, bookTrip, evacuate } from './travel'
import { matchExchange } from './trade'
import { resupply } from './logistics'
import { migrateSettlements } from './migrate'
import { spendNational } from './national'

function mars() {
  const w = coldWorld(2026),
    f = w.factions.f0,
    earth = w.bases.b0
  f.tech.propulsion = 5
  // The colony was founded with an already upgraded relief fleet.
  for (const h of earth.parked!) h.engine = 5
  const b = found(w, f, 'colony', 'mars', '新基地', 10000)
  const review = (months: number) => {
    for (let i = 0; i < months; i++) {
      w.day += 30
      updateColony(w, b)
      refresh(b, f)
    }
  }
  return { w, b, earth, f, review }
}
it('protects a young outpost from exports, national procurement, births and tourism while permitting relief', () => {
  const { w, b, earth, f } = mars()
  for (const port of Object.values(w.bases))
    if (port !== b && port !== earth) port.blockade = 'f1'
  expect(canGrow(b)).toBe(false)
  expect(bookTrip(w, earth, b, 'tour')).toBeUndefined()
  expect(bookTrip(w, b, earth, 'tour')).toBeUndefined()
  expect(matchExchange(w, b)).toBeUndefined()
  earth.stock.metal = 0
  resupply(w, earth)
  expect(Object.keys(w.ships)).toHaveLength(0)
  expect(spendNational(w, f.id, { metal: 1 }, earth)).toBe(false)
  for (let i = 0; i < 720; i++) {
    economy(b, ++w.day)
    if (i % 30 === 29) {
      updateColony(w, b)
      refresh(b, f)
    }
  }
  expect(b.population).toBeLessThan(10000)
  expect(b.growth).toBeLessThanOrEqual(0)
  b.stock.food = 0
  earth.stock.metal = earth.reserves.metal
  resupply(w, b)
  expect(Object.values(w.ships)[0].cargo.food).toBeGreaterThan(0)
})
it('looks at current facilities and supply instead of elapsed years', () => {
  const { w, b, earth, f, review } = mars()
  review(240)
  expect(canGrow(b)).toBe(false)
  expect(canExport(w, b)).toBe(false)
  expect(canTour(w, b)).toBe(false)
  b.founded = w.day
  b.secureMonths = 0
  b.facilities[2].level = b.facilities[3].level = b.habitat!.level = 2
  updateColony(w, b)
  refresh(b, f)
  expect(canGrow(b)).toBe(true)
  expect(b.growth).toBeGreaterThan(0)
  expect(canExport(w, b)).toBe(false)
  b.facilities[1].level = 2
  expect(canExport(w, b)).toBe(true)
  expect(canTour(w, b)).toBe(false)
  b.habitat!.level = 3
  b.facilities[0].level = 2
  b.stability = 90
  expect(canTour(w, b)).toBe(true)
  expect(readiness(b)).toEqual({ birth: [], export: [], tourism: [] })
  expect(bookTrip(w, earth, b, 'tour')).toBeDefined()
  b.population = 75
  expect(canGrow(b)).toBe(false)
  expect(canTour(w, b)).toBe(false)
  expect(canExport(w, b)).toBe(false)
  b.population = 10000
  b.maintenancePaid = 0.7
  expect(canGrow(b)).toBe(false)
  expect(canTour(w, b)).toBe(false)
  expect(canExport(w, b)).toBe(false)
  b.maintenancePaid = 1
  for (const r of resources) b.balance[r] = -100
  expect(canExport(w, b)).toBe(false)
  expect(readiness(b).export.join('')).toContain('生産余剰')
  b.stock.energy = 0
  expect(canTour(w, b)).toBe(false)
  expect(canGrow(b)).toBe(false)
  expect(canExport(w, b)).toBe(false)
  b.damage = 0.8
  review(5)
  expect(b.status).toBe('declining')
  expect(b.growth).toBeLessThan(0)
  b.stock.energy = b.reserves.energy
  b.damage = 0.1
  review(3)
  expect(b.status).toBe('recovering')
  expect(canExport(w, b)).toBe(false)
  review(22)
  expect(b.status).toBe('stable')
})
it('transports evacuees to a refuge rather than adding them immediately', () => {
  const { w, b, earth, review } = mars()
  b.stock.food = 0
  b.damage = 0.9
  review(8)
  expect(b.status).toBe('evacuating')
  const before = earth.population
  const ship = evacuate(w, b)!
  expect(ship.evacuation).toBe(true)
  expect(ship.passengers).toBe(10000)
  expect(b.status).toBe('abandoned')
  expect(b.population).toBe(0)
  expect(b.lastAbandonment).toMatchObject({
    before: 10000,
    evacuated: 10000,
    confirmedDead: 0,
    missing: 0,
  })
  expect(earth.population).toBe(before)
  w.day = ship.route!.arrive
  advanceTravel(w)
  expect(earth.population).toBe(before + 10000)
  expect(w.ships[ship.id]).toBeUndefined()
})
it('preserves abandoned sites and restarts the settlement period on intervention', () => {
  const { w, b, review } = mars()
  b.blockade = 'f1'
  b.damage = 1
  for (const r of resources) b.stock[r] = 0
  review(20)
  expect(b.status).toBe('abandoned')
  for (let i = 0; i < 300; i++) economy(b, ++w.day)
  expect(b.population).toBe(0)
  expect(b.production).toBe(0)
  expect(w.bases[b.id]).toBe(b)
  delete b.blockade
  intervene(w, { kind: 'migration', target: b.id })
  expect(b.status).toBe('recovering')
  expect(b.population).toBeGreaterThan(0)
  expect(b.damage).toBe(1)
  // Damage now persists until crews perform daily repairs.
  for (let i = 0; i < 12; i++) {
    for (let day = 1; day <= 30; day++) economy(b, w.day + day)
    review(1)
  }
  expect(b.damage).toBeLessThan(1)
  expect(b.damage).toBeGreaterThan(0)
  expect(canGrow(b)).toBe(false)
  b.facilities[2].level = b.facilities[3].level = b.habitat!.level = 2
  for (let i = 0; i < 26; i++) {
    // The monthly upgrade review, not called here, starts a new count.
    b.shortages = 0
    for (let day = 1; day <= 30; day++) economy(b, w.day + day)
    review(1)
  }
  expect(canGrow(b)).toBe(true)
})
it('migrates a pre-stability save once, retaining settlement age and RNG', () => {
  const { w, b } = mars()
  delete b.status
  delete b.stability
  b.founded -= 3000
  b.facilities[2].level = b.facilities[3].level = b.habitat!.level = 2
  const state = w.rngState
  migrateSettlements(w)
  expect(b.status).toBe('stable')
  const first = structuredClone(w)
  migrateSettlements(w)
  expect(w).toEqual(first)
  expect(w.rngState).toBe(state)
})
it('keeps an unrounded loss record after collapse, reload and revival', () => {
  const { w, b, f } = mars()
  f.tech.life = 4
  b.population = 78000
  b.damage = 1
  b.stability = 0
  b.criticalMonths = 17
  b.evacuationBoardings = 123
  updateColony(w, b)
  expect(b.status).toBe('evacuating')
  b.population = 19999.7
  updateColony(w, b)
  expect(b.status).toBe('abandoned')
  const summary = b.lastAbandonment!
  expect(summary).toMatchObject({
    before: 19999.7,
    evacuated: 0,
    confirmedDead: 0,
    missing: 19999.7,
    earlierBoardings: 123,
  })
  expect(summary.before).toBe(
    summary.evacuated + summary.confirmedDead + summary.missing,
  )
  expect(w.chronicle.at(-1)?.text).toContain('安否不明20000人')
  const saved = JSON.parse(JSON.stringify(w))
  intervene(saved, { kind: 'migration', target: b.id })
  expect(saved.bases[b.id].lastAbandonment).toEqual(summary)
  expect(saved.bases[b.id].evacuationBoardings).toBeUndefined()
})
