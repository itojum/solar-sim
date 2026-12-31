import { openFleet } from './shipColumns'
import { describe, it, expect } from 'vitest'
import { createWorld, step, relationKey, type World } from './index'
import { found } from './economy'
import { arrivals } from './logistics'
import { advanceTravel, bookTrip } from './travel'

function setup() {
  const w = createWorld(2026)
  const home = w.bases.b0
  const host = Object.values(w.bases).find((b) => b.kind === 'station')!
  return { w, home, host }
}
function count(w: World) {
  return (
    Object.values(w.bases).reduce((n, b) => n + b.population, 0) +
    Object.values(w.ships).reduce((n, s) => n + s.passengers, 0)
  )
}
function fly(w: World, days: number) {
  for (let i = 0; i < days; i++) {
    w.day++
    arrivals(w)
    advanceTravel(w)
  }
}

describe('civilian travel', () => {
  it.each([[196, true], [197, false]] as const)(
    'records a regular migration only at or above 2% after landing (host %i)',
    (residents, news) => {
      const { w, home, host } = setup()
      host.kind = 'city'
      host.earthShare = 1e-6
      host.population = residents
      host.capacity = residents + 4
      const ship = bookTrip(w, home, host, 'migration')!
      ship.berths = 4
      openFleet(w.ships, Object.keys(w.ships))
      const count = w.chronicle.length
      fly(w, 1)
      expect(host.population).toBe(residents + 4)
      expect(w.ships[ship.id]).toBeUndefined()
      expect(w.chronicle.slice(count).some((e) => e.kind === 'migration')).toBe(news)
    },
  )
  it('moves residents to an established base without creating people or overbooking beds', () => {
    const { w, home, host } = setup(),
      initial = count(w),
      before = host.population
    host.capacity = host.population + 4
    const ship = bookTrip(w, home, host, 'migration')!
    expect(ship.passengers).toEqual(4)
    expect(count(w)).toEqual(initial)
    expect(bookTrip(w, home, host, 'tour')).toBeUndefined()
    fly(w, 1)
    expect(host.population).toEqual(before + 4)
    expect(count(w)).toEqual(initial)
    expect(w.ships[ship.id]).toBeUndefined()
    expect(w.chronicle.at(-1)?.kind).toBe('migration')
  })
  it('keeps guests on the manifest during their stay and completes the booked round trip after a reload', () => {
    const { w, home, host } = setup(),
      initial = count(w),
      before = home.population
    const ship = bookTrip(w, home, host, 'tour')!
    fly(w, 1)
    expect(host.visitors).toEqual(ship.passengers)
    expect(host.population).toBe(12)
    expect(count(w)).toBe(initial)
    const saved: World = JSON.parse(JSON.stringify(w))
    for (const world of [w, saved]) {
      fly(world, 14)
      expect(world.ships[ship.id].travel).toBe('return')
      expect(world.bases[host.id].visitors).toEqual(0)
      fly(world, 1)
      expect(world.bases[home.id].population).toBe(before)
      expect(count(world)).toBe(initial)
      expect(Object.keys(world.ships)).toHaveLength(0)
    }
    expect(JSON.stringify(w)).toBe(JSON.stringify(saved))
  })
  it('waits out a blockade and rebooks a missed return without duplicating or losing passengers', () => {
    const { w, home, host } = setup(),
      initial = count(w)
    const s = bookTrip(w, home, host, 'tour')!
    fly(w, 1)
    host.blockade = 'f1'
    fly(w, 40)
    expect(host.visitors).toBe(s.passengers)
    expect(count(w)).toBe(initial)
    delete host.blockade
    fly(w, 45)
    expect(host.visitors).toBe(0)
    expect(w.ships[s.id]).toBeUndefined()
    expect(count(w)).toBe(initial)
  })
  it('rejects hostile or robotic destinations and repatriates people denied entry after departure', () => {
    const { w, home } = setup(),
      host = w.bases.b1
    const key = relationKey(home.ownerId, host.ownerId)
    w.relations[key] = -15
    expect(bookTrip(w, home, host, 'tour')).toBeUndefined()
    const robot = found(w, w.factions.f0, 'colony', 'io', '採掘基地', 0)
    expect(bookTrip(w, home, robot, 'migration')).toBeUndefined()
    w.relations[key] = 90
    const initial = count(w)
    const s = bookTrip(w, home, host, 'migration')!
    w.relations[key] = -90
    fly(w, 1)
    expect(s.travel).toBe('return')
    home.blockade = 'f1'
    fly(w, 2)
    expect(count(w)).toEqual(initial)
    delete home.blockade
    fly(w, 1)
    expect(count(w)).toEqual(initial)
    expect(w.ships[s.id]).toBeUndefined()
  })
  it('automatically schedules early orbital tourism and eventual migration', () => {
    const { w } = setup()
    for (let i = 0; i < 1100; i++) step(w)
    expect(w.chronicle.some((e) => e.kind === 'travel')).toBe(true)
    expect(w.chronicle.some((e) => e.kind === 'migration')).toBe(true)
  })
})
