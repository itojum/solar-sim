import {
  createWorld,
  step,
  stats,
  resources,
  START_DAY,
  type World,
} from './index'
import { beforeAll, it, expect } from 'vitest'
import { moons } from '../data/moons'
// All checks below study the same deterministic history. Simulate it once.
let w: World,
  initial = 0,
  residents = 0,
  earlyGDP = 0
let colonies: string[] = []
const seen = new Set<string>()
const legs: Record<string, number> = {}
const abroad: Record<string, number> = {}
const pairs = new Set<string>()
let peak = 0,
  reports = 0,
  peakDebt = 0
beforeAll(() => {
  w = createWorld(2026)
  initial = w.bodyAccounts!.earth.gdp
  for (let day = 0; day < 73049; day++) {
    step(w)
    if (day + 1 === 8640) {
      residents = Object.values(w.bases).reduce((n, b) => n + b.population, 0)
      earlyGDP = w.bodyAccounts!.earth.gdp
    }
    if (w.accountsDay === w.day)
      for (const f of Object.values(w.factions)) {
        const b = f.budget
        if (!b || f.mergedInto) continue
        reports++
        if (b.trend > 0) peakDebt = Math.max(peakDebt, b.debt / b.trend)
      }
    let active = 0
    for (const id in w.ships) {
      const s = w.ships[id],
        r = s.route
      if (!r || w.day < r.depart || r.from === r.to) continue
      active++
      const key = id + '-' + r.depart
      if (seen.has(key)) continue
      seen.add(key)
      const type =
        s.travel ??
        (s.returning ? 'militaryReturn' : s.trade ? 'trade' : s.kind)
      legs[type] = (legs[type] ?? 0) + 1
      if (r.from !== 'earth' && r.to !== 'earth')
        abroad[type] = (abroad[type] ?? 0) + 1
      pairs.add(r.from + '-' + r.to)
    }
    peak = Math.max(active, peak)
  }
  colonies = [...new Set(Object.values(w.bases).map((b) => b.bodyId))].filter(
    (id) => moons[id],
  )
}, 720000)
it('runs traffic beyond Earth with both passenger and military return legs', () => {
  console.log({
    legs,
    abroad,
    colonies,
    peak,
    pairs: pairs.size,
    events: w.chronicle.length,
  })
  expect(colonies.length).toBeGreaterThan(0)
  expect(legs.return).toBeGreaterThan(0)
  expect(legs.migration).toBeGreaterThan(0)
  expect(legs.militaryReturn).toBeGreaterThan(0)
  expect(abroad.trade).toBeGreaterThan(0)
})
it('maintains resource and event invariants for two centuries', () => {
  expect(residents).toBeGreaterThan(8e9)
  expect(earlyGDP / initial).toBeLessThan(1.8)
  expect(earlyGDP / initial).toBeGreaterThan(0.65)
  expect(w.day).toBe(START_DAY + 73049)
  const population = Object.values(w.bases).reduce(
    (n, b) => n + b.population,
    0,
  )
  expect(population).toBeGreaterThan(4e9)
  expect(population).toBeLessThan(16e9)
  for (const b of Object.values(w.bases)) {
    if (b.unmanned || b.status === 'abandoned') {
      expect(b.identity).toBe(0)
      expect(b.population).toBe(0)
    } else expect(b.population).toBeGreaterThan(0)
    if (b.bodyId === 'io') expect(b.unmanned).toBe(true)
    expect(['jupiter', 'saturn', 'uranus', 'neptune']).not.toContain(b.bodyId)
    expect(b.population).toBeLessThan(5e9)
    expect(b.damage).toBeGreaterThanOrEqual(0)
    expect(b.damage).toBeLessThanOrEqual(1)
    expect(Number.isFinite(b.weather.temp)).toBe(true)
    for (const r of resources) {
      expect(b.stock[r]).toBeGreaterThanOrEqual(0)
      expect(b.stock[r]).toBeLessThanOrEqual(b.reserves[r] * 1.01)
    }
  }
  for (const id in w.factions)
    expect(stats(w, id).every(Number.isFinite)).toBe(true)
  expect(Object.keys(w.flows).length).toBeGreaterThan(3)
  const events = w.chronicle.map((e) => e.kind)
  for (const kind of [
    'colony',
    'independence',
    'war',
    'blockade',
    'peace',
  ] as const)
    expect(events).toContain(kind)
  expect(
    events.filter((k) => k === 'war').length -
      events.filter((k) => k === 'peace').length,
  ).toBe(w.wars.length)
})
it('reconciles debt and investors after two centuries', () => {
  expect(reports).toBeGreaterThan(0)
  expect(Number.isFinite(peakDebt)).toBe(true)
  for (const f of Object.values(w.factions)) {
    const b = f.budget
    if (!b?.finance || f.mergedInto) continue
    const owned = b.finance.principal.reduce((s, v) => s + v, 0)
    expect(Math.abs(owned - b.debt)).toBeLessThan(1e-8 * Math.max(1, b.debt))
    expect(b.reserves).toBeGreaterThanOrEqual(0)
  }
})
