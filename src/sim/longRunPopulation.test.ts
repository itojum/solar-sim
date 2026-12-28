import { expect, it } from 'vitest'
import { coldWorld, createWorld, relationKey } from './index'
import { found } from './economy'
import { populationSnapshot } from './longRun'
import { orbitFixture } from './orbitalFixture'
import { staffOrbit } from './orbitalHabitat'
import { advanceTravel, bookTrip, evacuate } from './travel'

it('preserves total population from evacuation booking through a long voyage to arrival', () => {
  const w = coldWorld(168)
  const f = w.factions.f0
  f.tech.propulsion = 5
  for (const hull of w.bases.b0.parked!) hull.engine = 5
  const mars = found(w, f, 'colony', 'mars', '避難元', 10000)
  mars.status = 'evacuating'
  const before = populationSnapshot(w)
  const ship = evacuate(w, mars)!
  expect(mars.status).toBe('abandoned')
  expect(ship.passengers).toBe(10000)
  const booked = populationSnapshot(w)
  expect(booked).toEqual({
    ...before,
    population: before.population - 10000,
    manifestPopulation: before.manifestPopulation + 10000,
  })
  // 出生・死亡などを切り離して輸送だけを進める。
  const route = ship.route!
  route.arrive += 900
  w.day = route.depart + 800
  advanceTravel(w)
  expect(populationSnapshot(w)).toEqual(booked)
  w.day = route.arrive
  advanceTravel(w)
  expect(populationSnapshot(w)).toEqual(before)
})

it('counts rejected migrants once through repatriation', () => {
  const w = createWorld(2026)
  const home = w.bases.b0
  const host = w.bases.b1
  const key = relationKey(home.ownerId, host.ownerId)
  w.relations[key] = 90
  const before = populationSnapshot(w)
  const ship = bookTrip(w, home, host, 'migration')!
  w.relations[key] = -90
  w.day++
  advanceTravel(w)
  expect(ship.travel).toBe('return')
  expect(populationSnapshot(w)).toEqual({
    ...before,
    population: before.population - ship.passengers,
    manifestPopulation: before.manifestPopulation + ship.passengers,
  })
  w.day++
  advanceTravel(w)
  expect(populationSnapshot(w)).toEqual(before)
})

it('does not count visitors again at the destination', () => {
  const w = createWorld(2026)
  const host = Object.values(w.bases).find((b) => b.kind === 'station')!
  const before = populationSnapshot(w)
  const ship = bookTrip(w, w.bases.b0, host, 'tour')!
  w.day++
  advanceTravel(w)
  expect(host.visitors).toBe(ship.passengers)
  expect(populationSnapshot(w).totalPopulation).toBe(before.totalPopulation)
})

it('includes orbital depot staff separately from their former home', () => {
  const { w, p } = orbitFixture()
  const before = populationSnapshot(w)
  expect(staffOrbit(w, p, { jobs: 10, wage: 1, rent: 0.2 })).toBe(true)
  expect(populationSnapshot(w)).toEqual({
    ...before,
    population: before.population - 10,
    orbitalResidents: before.orbitalResidents + 10,
  })
})
