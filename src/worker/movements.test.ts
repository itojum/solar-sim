import { expect, it } from 'vitest'
import { createWorld, relationKey, type World } from '../sim'
import { move } from '../sim/migration'
import {
  beginMovements,
  boardMigrants,
  calendarYear,
} from '../sim/movementHistory'
import { bookTrip, advanceTravel } from '../sim/travel'
import { checkVoyages } from '../sim/voyage'
import { arrivals, launch, transfer } from '../sim/logistics'
import { appendSnapshot, cursor, incremental } from './live'
import { movementReport } from './movements'

const station = (w: World) =>
  Object.values(w.bases).find((b) => b.kind === 'station')!
const snapshot = (world: World) => ({
  world: structuredClone(world),
  version: 1 as const,
  series: [],
})

it('tracks an orbital boarding once across a year, a save, a live update and a change of ownership', () => {
  const w = createWorld(2026)
  const a = w.bases.b0,
    b = station(w)
  move(w, a, w.bases.b1, 42)
  move(w, a, w.bases.b1, 8)
  const y = calendarYear(w.day)
  while (calendarYear(w.day + 1) === y) w.day++
  b.capacity = b.population + 4
  const s = bookTrip(w, a, b, 'migration')!
  const before = snapshot(w)
  const saved: World = JSON.parse(JSON.stringify(w))
  for (const world of [w, saved]) {
    world.day++
    advanceTravel(world)
    expect(world.ships[s.id]).toBeUndefined()
    const dep = movementReport(world, 'base', a.id, y, y)
    expect(dep.ships).toMatchObject({ people: 4, trips: 1, 航行中: 4, 到着: 0 })
    expect(dep.ground.outgoing).toBe(50)
    expect(dep.routes.filter((r) => r.mode === '地上')).toHaveLength(1)
    const owner = world.bases[b.id].ownerId
    world.bases[b.id].ownerId = 'f9'
    const land = movementReport(world, 'nation', owner, y + 1, y + 1)
    expect(land.space).toEqual({ incoming: 4, outgoing: 0 })
    expect(land.ships.people).toBe(0)
    expect(movementReport(world, 'body', 'earth', y, y + 1).ships.到着).toBe(4)
  }
  expect(saved.movementHistory).toEqual(w.movementHistory)
  const next = snapshot(w)
  const packet = incremental(next, cursor(before))
  expect(
    appendSnapshot(before, packet.save, packet.keep)?.world.movementHistory,
  ).toEqual(w.movementHistory)
  w.day += 366
  expect(
    incremental(snapshot(w), cursor(next)).save.world.movementHistory?.years[y],
  ).toBeUndefined()
})

it('counts denied entry as a return to the origin, preserving the intended host, and excludes tourists', () => {
  const w = createWorld(2026),
    a = w.bases.b0,
    b = w.bases.b1
  const y = calendarYear(w.day)
  const key = relationKey(a.ownerId, b.ownerId)
  w.relations[key] = 90
  const s = bookTrip(w, a, b, 'migration')!
  w.relations[key] = -90
  for (let i = 0; i < 4; i++) {
    w.day++
    advanceTravel(w)
  }
  expect(bookTrip(w, a, station(w), 'tour')).toBeDefined()
  const r = movementReport(w, 'base', a.id, y, y)
  expect(r.space).toEqual({ incoming: s.passengers, outgoing: s.passengers })
  expect(r.routes).toMatchObject([
    { to: b.id, host: b.ownerId, 帰還: s.passengers },
  ])
  expect(r.ships.trips).toBe(1)
})

it('counts losses and landing failure without counting an arrival', () => {
  const w = createWorld(2026),
    a = w.bases.b0,
    f = w.factions[a.ownerId]
  const r = transfer(w, 'earth', 'moon', f)!
  for (const kind of ['cargo', 'colony'] as const) {
    const s = launch(w, kind, f, a, { ...r })
    if (kind === 'cargo') {
      s.travel = 'migration'
      s.evacuation = true
    }
    s.passengers = 12
    s.colonyChance = 0
    boardMigrants(w, s)
    w.day = r.arrive
    if (kind === 'cargo') {
      s.checkedLeg = r.from + '/' + r.to + '/' + r.depart
      s.failureDay = w.day
      checkVoyages(w)
    } else arrivals(w)
    expect(w.ships[s.id]).toBeUndefined()
  }
  const report = movementReport(w, 'world', '', 2026, 2030)
  expect(report.ships).toMatchObject({ people: 24, 遭難: 24, 航行中: 0 })
  expect(report.space.incoming).toBe(0)
  expect(report.routes.map((r) => r.mode).sort()).toEqual(['入植', '避難'])
})

it('handles a legacy manifest without making up a boarding date', () => {
  const w = createWorld(2026),
    host = station(w)
  w.day += 400
  const s = bookTrip(w, w.bases.b0, host, 'migration')!
  delete w.movementHistory
  beginMovements(w)
  expect(w.movementHistory!.since).toBe(w.day)
  w.day++
  advanceTravel(w)
  const r = movementReport(w, 'world', '', 2026, 2030)
  expect(r.space).toEqual({ incoming: s.passengers, outgoing: 0 })
  expect(r.ships.people).toBe(0)
})
