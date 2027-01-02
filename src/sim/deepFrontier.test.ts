import { rations } from './materialId'
import { fundSettlers } from './siteFixture'
import { expect, it } from 'vitest'
import { coldWorld, createWorld, stats, START_DAY } from './index'
import { bodySummary } from './bodyStats'
import { arrivals, buildRing } from './logistics'
import {
  spinGravity,
  newRing,
  serviceRing,
  ringSeats,
  reviewFrontier,
  prospect,
  extractionPlan,
  gravityPenalty,
} from './frontier'
import { migrateSettlements } from './migrate'
import { settlement } from './environment'
import { found, refresh } from './economy'
import { habitatLimit } from './habitat'
import { mine, miningDemand } from './mining'
import { elementsAt, position } from '../orbit/kepler'
import { spendNational } from './national'
import { shipParts } from './industry'
import { asteroids } from '../data/asteroids'

it('propagates the three SBDB osculating elements through their published epoch', () => {
  const phases: Record<string, number> = {
    eros: 62.51145501986792,
    vesta: 81.19015607686903,
    psyche: 79.76939505329617,
  }
  for (const id in asteroids) {
    expect((elementsAt(id, 9655.5).mean + 360) % 360).toBeCloseTo(phases[id], 6)
    expect(position(id, START_DAY).every(Number.isFinite)).toBe(true)
  }
})
it('distinguishes local refining, towing, mining and freight losses at high grade', () => {
  expect(extractionPlan(0.8, 2, 0.01, 1, 5).method).toBe('鉱石曳航')
  expect(extractionPlan(0.4, 3, 0.7, 0.15, 5).method).toBe('現地精錬')
  expect(extractionPlan(0.4, 3, 0.7, 0.15, 3).method).toBe('採掘')
  expect(extractionPlan(0.95, 2, 4, 0.1, 5).method).toBe('撤退')
})
it('pays for exploration and uses actual transfer conditions to reject poor sites', () => {
  const w = createWorld(77),
    p = w.bases.b0,
    f = w.factions[p.ownerId]
  const metal = p.stock.metal
  f.tech.mining = 4
  f.tech.automation = 4
  f.tech.energy = 3
  f.tech.propulsion = 4
  expect(settlement('psyche', f)).toBe('mine')
  f.tech.life = 5
  expect(settlement('eros', f)).toBe('mine')
  for (let i = 0; i < 8; i++) {
    reviewFrontier(w, f, [p])
    w.day += 180
  }
  expect(f.prospects!.psyche).toBe(1)
  expect(p.stock.metal).toBeLessThan(metal)
  const close = prospect(w, f, p, 'psyche', 5, 80)
  expect(close.margin).toBeGreaterThan(
    prospect(w, f, p, 'psyche', 40, 1500).margin,
  )
})
it('only extracts what fits in a real store and abandons exhausted ore', () => {
  const w = createWorld(77),
    p = w.bases.b0,
    f = w.factions[p.ownerId]
  const b = found(w, f, 'colony', 'eros', '鉱区', 0)
  b.balance.metal = 250
  b.stock.metal = b.reserves.metal
  b.deposit!.remaining = 130
  mine(b)
  expect(b.deposit!.remaining).toBe(10)
  b.stock.metal = 0
  expect(mine(b)).toBe(10)
  expect(b.stock.metal).toBe(0)
  expect(b.deposit!.remaining).toBe(0)
  expect(mine(b)).toBe(0)
  reviewFrontier(w, f, [p, b])
  expect(b.status).toBe('abandoned')
  expect(b.population).toBe(0)
  expect(miningDemand.metal).toBeGreaterThan(0)
})
it('pays for an actual transfer to a separate orbital settlement without duplicating residents', () => {
  const w = coldWorld(2026),
    p = w.bases.b0,
    f = w.factions[p.ownerId]
  fundSettlers(f, p)
  const originPopulation = p.population
  const before = stats(w, f.id)[0],
    earth = bodySummary(w, 'earth').residents
  expect(buildRing(w, f, [p])).toBe(false)
  f.tech.life = f.tech.shipbuilding = f.tech.energy = 4
  for (const i of shipParts) p.plant!.stock[i] = 1e6
  const metal = p.stock.metal
  expect(buildRing(w, f, [p])).toBe(true)
  const s = Object.values(w.ships)[0]
  expect(s.ring).toBeDefined()
  expect(p.stock.metal).toBeLessThan(metal)
  expect(s.passengers + p.population).toBe(originPopulation)
  w.day = s.route!.arrive
  s.colonyChance = 1
  arrivals(w)
  const b = Object.values(w.bases).find((b) => b.ring)!
  expect(b.population).toBe(s.passengers)
  expect(stats(w, f.id)[0]).toBe(before)
  expect(bodySummary(w, 'earth').residents).toBe(earth)
  expect(b.id).not.toBe(p.id)
  expect(b.balance.metal).toBe(0) // No household metal use. Construction is metered separately.
  expect(b.balance.water).toBeLessThan(0)
  expect(spendNational(w, f.id, { metal: 2 * p.stock.metal }, b)).toBe(false)
})
it('pays for expansion near a working dock and loses usable capacity under outages', () => {
  const w = coldWorld(2026),
    p = w.bases.b0,
    f = w.factions[p.ownerId]
  const r = newRing(500, p.id, 4)
  const b = found(w, f, 'colony', 'earth', '軌道区', 420, 1, r)
  b.status = 'stable'
  b.plant!.stock[rations] = b.plant!.target[rations]
  const start = b.capacity
  serviceRing(b, [b])
  expect(b.capacity).toBe(start)
  const metal = b.stock.metal
  serviceRing(b, [p, b])
  expect(b.capacity).toBeGreaterThan(start)
  expect(b.stock.metal).toBeLessThan(metal)
  expect(gravityPenalty(b)).toBe(0)
  expect(spinGravity(100, 2)).toBeCloseTo(0.447, 2)
  expect(ringSeats({ ...r, rpm: 5 })).toBeLessThan(ringSeats(r))
  expect(ringSeats({ ...r, shielding: 0 })).toBe(0)
  b.stock.energy = 0
  for (let i = 0; i < 10; i++) serviceRing(b, [p, b])
  expect(habitatLimit(b, f)).toBeLessThan(start / 2)
  expect(gravityPenalty(b)).toBeGreaterThan(0)
  refresh(b, f)
  expect(b.population).toBe(420)
})

it('leaves a habitat in orbit around a giant where it is when a save is loaded', () => {
  const w = coldWorld(2026),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'jupiter', '木星軌道居住区', 1000)
  b.ring = newRing(2000, w.bases.b0.id, 4)
  const saved = JSON.stringify(w)
  const copy = JSON.parse(saved) as typeof w
  migrateSettlements(copy)
  expect(copy.bases[b.id].bodyId).toBe('jupiter')
  expect(copy.bases[b.id].name).toBe(b.name)
  // A claim on the planet itself dates from an early version and moves.
  delete copy.bases[b.id].ring
  migrateSettlements(copy)
  expect(copy.bases[b.id].bodyId).toBe('ganymede')
})
