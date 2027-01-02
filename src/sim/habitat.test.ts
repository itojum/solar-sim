import { expect, it } from 'vitest'
import { createWorld, resources, techs } from './index'
import { found, refresh } from './economy'
import { nextHomes, nextInvestment, operateFacilities } from './facilities'
import { buildMonth, supplySite } from './siteFixture'
import {
  cityShare,
  habitatLimit,
  housingExpansion,
  usableCapacity,
} from './habitat'

function advanced() {
  const w = createWorld(2026)
  for (const f of Object.values(w.factions))
    for (const t of techs) f.tech[t] = 5
  const f = w.factions.f0
  const b = found(w, f, 'colony', 'mars', '火星都市', 30000)
  b.status = 'stable'
  b.stability = 95
  for (const x of b.facilities) x.level = 5
  b.habitat!.level = 5
  return { w, f, b }
}

it('shares terrestrial land across regions without creating new terrain with each housing project', () => {
  const { w } = advanced()
  const cities = Object.values(w.bases).filter((b) => b.kind === 'city')
  for (const city of cities)
    for (const gear of Object.values(city.equipment!))
      gear.levels = { ...w.factions[city.ownerId].tech }
  const earth = cities.reduce(
    (sum, b) => sum + habitatLimit(b, w.factions[b.ownerId]),
    0,
  )
  expect(earth).toBeLessThanOrEqual(104_000_000 * 161)
  // Room for about twice the opening population.
  expect(earth).toBeGreaterThan(
    2 * cities.reduce((sum, b) => sum + b.population, 0),
  )
  const b = cities[0],
    f = w.factions[b.ownerId]
  const initialShare = cityShare(b)
  const initialLimit = habitatLimit(b, f)
  delete b.earthShare
  for (let i = 0; i < 85; i++)
    b.capacity += Math.ceil((b.capacity * 0.035) / Math.sqrt(1 + 0.14 * i))
  b.housingProjects = 85
  operateFacilities(w, b, f)
  expect(b.earthShare).toBeCloseTo(initialShare, 7)
  expect(habitatLimit(b, f)).toBeCloseTo(initialLimit, -2)
  const restored = habitatLimit(b, f)
  b.capacity *= 100
  b.population *= 100
  expect(habitatLimit(b, f)).toBe(restored)
})

it('accounts for district size, environment and technology, even for very small moons', () => {
  const { w, b, f } = advanced()
  const limit = (bodyId: string) => habitatLimit({ ...b, bodyId }, f)
  expect(limit('mars')).toBeGreaterThan(limit('moon'))
  expect(limit('mars')).toBeGreaterThan(limit('venus'))
  expect(limit('moon')).toBeGreaterThan(limit('phobos'))
  expect(limit('phobos')).toBeGreaterThan(limit('deimos'))
  expect(limit('deimos')).toBeLessThan(10000)
  expect(limit('io')).toBe(0)
  expect(habitatLimit({ ...b, unmanned: true }, f)).toBe(0)
  const station = Object.values(w.bases).find((x) => x.kind === 'station')!
  expect(habitatLimit(station, f)).toBeLessThan(limit('moon'))
  const high = limit('mars')
  f.tech.life = f.tech.terraform = f.tech.energy = 1
  expect(limit('mars')).toBe(high) // installed habitats survive a change in national knowledge
  for (const line of Object.values(b.equipment!)) line.levels = { ...f.tech }
  expect(limit('mars')).toBeLessThan(high)
  expect(limit('mars')).toBeGreaterThan(b.capacity)
})

it('raises the price per additional bed and bounds centuries of repeated investment', () => {
  const { b, f } = advanced()
  const limit = habitatLimit(b, f)
  function metalPerBed(fraction: number) {
    b.population = b.capacity = Math.floor(limit * fraction)
    refresh(b, f)
    for (const r of resources) b.stock[r] = b.reserves[r]
    const quote = nextHomes(b, f)!
    expect(quote.target).toBe(-1)
    return quote.cost.metal / quote.capacityAdded
  }
  const early = metalPerBed(0.05)
  expect(metalPerBed(0.85)).toBeGreaterThan(early * 3)
  for (let i = 0; i < 1000; i++) {
    const expansion = housingExpansion(b, f)
    if (!expansion) break
    b.housingProjects = i + 1
    b.capacity += expansion.added
    expect(b.capacity).toBeLessThanOrEqual(limit)
  }
  expect(b.capacity).toBe(limit)
  b.population = limit
  expect(nextHomes(b, f)).toBeUndefined()
  expect(nextInvestment(b, f)?.target).not.toBe(-1)
})

it('retires only vacant excess capacity from a trillion-person save and stops a stale expansion', () => {
  const { w, b, f } = advanced()
  b.population = b.capacity
  b.construction = nextHomes(b, f)!
  expect(b.construction.target).toBe(-1)
  b.construction.spentMonths = b.construction.months - 1
  b.construction.capacityAdded = 1e11
  b.population = 3e12
  b.visitors = 57
  b.capacity = 4e12
  const limit = habitatLimit(b, f)
  expect(usableCapacity(b, f)).toBe(limit)
  operateFacilities(w, b, f)
  expect(b.population).toBe(3e12)
  expect(b.capacity).toBe(b.population + b.visitors)
  expect(b.construction?.target).not.toBe(-1)
  b.population -= 1e6
  operateFacilities(w, b, f)
  expect(b.capacity).toBe(b.population + b.visitors)
  expect(habitatLimit(b, f)).toBe(limit)
})

it('clips the additional rooms of a partially funded legacy expansion to available land', () => {
  const { w, b, f } = advanced()
  b.population = b.capacity
  b.construction = nextHomes(b, f)!
  b.construction.spentMonths = b.construction.months - 1
  const limit = habitatLimit(b, f)
  b.capacity = limit - 3
  supplySite(b)
  buildMonth(w, b, f)
  expect(b.lastInvestment?.capacityAdded).toBe(3)
  expect(b.capacity).toBe(limit)
})
