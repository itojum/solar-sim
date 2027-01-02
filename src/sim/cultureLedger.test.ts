import { expect, it } from 'vitest'
import {
  boardCultures,
  cultureLedger,
  landCultures,
  restoreCultures,
  syncCultures,
  transferCultures,
} from './cultureLedger'
import type { Base, Ship, World } from './types'

function fixture() {
  const b = {
    id: 'b',
    ownerId: 'f',
    population: 100,
    cultures: cultureLedger({ german: 90, french: 10 }),
  } as Base
  const w = {
    scenario: 'countries',
    factions: { f: { countryId: 'de' } },
    bases: { b },
    ships: {},
  } as unknown as World
  return { w, b }
}

it('preserves minority passengers across repeated migrations and JSON restore', () => {
  const { w, b } = fixture()
  const target = { cultures: cultureLedger() }
  for (let i = 0; i < 10; i++) {
    if (i === 5) b.cultures = JSON.parse(JSON.stringify(b.cultures))
    const ship = { passengers: 1 } as Ship
    boardCultures(b, ship)
    b.population--
    expect(Object.values(ship.passengerCultures!)).toEqual([1])
    landCultures(target as Base, JSON.parse(JSON.stringify(ship)))
  }
  expect(target.cultures.people).toEqual({ german: 9, french: 1 })
  transferCultures(target, b, 10)
  b.population += 10
  expect(b.cultures!.people).toEqual({ german: 90, french: 10 })
  expect(target.cultures.total).toBe(0)
  expect(w.bases.b.cultures!.total).toBe(100)
})

it('resizes only in the requested direction and recovers from fractional occupancy', () => {
  const { w, b } = fixture()
  for (const n of [99.8, 100, 131, 110, 108, 111, 102, 60, 12, 1, 0.9, 1.1]) {
    const before = { ...b.cultures!.people }
    const sign = Math.sign(Math.floor(n) - b.cultures!.total)
    b.population = n
    syncCultures(w, b)
    const values = b.cultures!.people
    expect(Object.values(values).reduce((sum, v) => sum + v, 0)).toBe(
      Math.floor(n),
    )
    for (const id in before)
      expect(sign * ((values[id] ?? 0) - before[id])).toBeGreaterThanOrEqual(0)
  }
})

it('infers missing culture on old country saves only, preserving existing records and origin', () => {
  const { w, b } = fixture()
  delete b.cultures
  w.ships.x = {
    passengerHomeId: 'b',
    ownerId: 'other',
    passengers: 100,
  } as Ship
  restoreCultures(w)
  expect(b.cultures!.people).toEqual({ german: 85, turkish: 5, european: 10 })
  expect(w.ships.x.passengerCultures).toEqual(b.cultures!.people)
  b.ownerId = 'other'
  restoreCultures(w)
  expect(b.cultures!.people.german).toBe(85)
  delete b.cultures
  delete w.scenario
  restoreCultures(w)
  expect(b.cultures).toBeUndefined()
})

it('reuses scratch across different group counts and breaks equal remainders by ID', () => {
  const { w, b } = fixture()
  for (const size of [40, 1, 3, 18]) {
    const ids = Array.from({ length: size }, (_, i) => 'c' + (size - i))
    b.cultures = cultureLedger(Object.fromEntries(ids.map(id => [id, 10])))
    const ship = { passengers: Math.ceil(size / 2) } as Ship
    boardCultures(b, ship)
    expect(Object.keys(ship.passengerCultures!).sort()).toEqual(
      ids.sort().slice(0, ship.passengers),
    )
    b.population = size * 10
    syncCultures(w, b)
    expect(Object.values(b.cultures.people).reduce((a, n) => a + n, 0)).toBe(b.population)
  }
})
