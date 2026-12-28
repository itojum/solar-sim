import { expect, it } from 'vitest'
import { coldWorld, START_DAY, type World } from './index'
import { found } from './economy'
import { beginMovements } from './movementHistory'
import { populationSnapshot } from './longRun'
import { advanceTravel, evacuate, scheduleTravel, vacancies } from './travel'
import { costForLeg } from './shipCosts'

function emergency(seed = 168) {
  const w = coldWorld(seed)
  const f = w.factions.f0
  f.tech.propulsion = 5
  const mars = found(w, f, 'colony', 'mars', '退避元', 10000)
  mars.status = 'evacuating'
  mars.criticalMonths = 7
  const earth = w.bases.b0
  beginMovements(w)
  return { w, f, earth, mars }
}

it('launches a funded evacuation from an empty fleet after the founding seats are exhausted', () => {
  const { w, f, mars } = emergency()
  mars.population = 500000
  mars.escapeSeats = 0
  expect(Object.keys(w.ships)).toHaveLength(0)
  const before = populationSnapshot(w)
  scheduleTravel(w, f, [mars])
  const [s] = Object.values(w.ships)
  expect(s.evacuation).toBe(true)
  expect(s.passengers).toBe(20000 * f.tech.life)
  const quote = costForLeg(f, s.route!, 'cargo', {
    passengers: s.passengers,
    port: mars,
    stayDays: s.route!.depart - w.day,
  })
  expect(s.cost!.metal).toBeCloseTo(quote.metal)
  expect(s.cost!.food).toBeCloseTo(quote.food)
  expect(mars.escapeSeats).toBe(0)
  expect(populationSnapshot(w).totalPopulation).toBe(before.totalPopulation)
  scheduleTravel(w, f, [mars])
  expect(Object.keys(w.ships)).toEqual([s.id])
  w.day = s.route!.arrive
  advanceTravel(w)
  mars.criticalMonths = 10
  scheduleTravel(w, f, [mars])
  const [next] = Object.values(w.ships)
  expect(next.id).not.toBe(s.id)
  expect(next.passengers).toBe(s.passengers)
  expect(populationSnapshot(w).totalPopulation).toBe(before.totalPopulation)
})

it('charges only the additional share of a new hull and books beds before launch', () => {
  const { w, f, mars, earth } = emergency()
  mars.escapeSeats = 5000
  const free = vacancies(w, earth)
  const s = evacuate(w, mars)!
  expect(s.passengers).toBe(10000)
  expect(vacancies(w, earth)).toBe(free - s.passengers)
  const manifest = {
    passengers: s.passengers,
    port: mars,
    stayDays: s.route!.depart - w.day,
  }
  const used = costForLeg(f, s.route!, 'cargo', { ...manifest, reused: true })
  const full = costForLeg(f, s.route!, 'cargo', manifest)
  expect(s.cost!.metal).toBeCloseTo((used.metal + full.metal) / 2)
})

it('leaves the support ports’ fuel buffer and passengers untouched when no dispatch is affordable', () => {
  const { w, f, mars } = emergency()
  for (const b of Object.values(w.bases)) {
    if (b.ownerId === f.id)
      b.stock.fuel = b === mars ? 0 : 0.2 * b.reserves.fuel
  }
  const before = JSON.stringify(w)
  expect(evacuate(w, mars)).toBeUndefined()
  expect(JSON.stringify(w)).toEqual(before)
})

it('diverts a rejected evacuation to an accepting port and records a single landing', () => {
  const { w, mars, earth } = emergency()
  const start = populationSnapshot(w).totalPopulation
  const s = evacuate(w, mars)!
  expect(s.targetId).toBe(earth.id)
  earth.blockade = 'f1'
  w.day = s.route!.arrive
  const oldCost = s.cost!.fuel
  advanceTravel(w)
  expect(s.targetId).not.toBe(earth.id)
  expect(s.route).toMatchObject({
    from: 'earth',
    to: 'earth',
    arrive: w.day + 1,
  })
  expect(s.cost!.fuel).toBeGreaterThan(oldCost)
  expect(mars.status).toBe('abandoned')
  expect(populationSnapshot(w).totalPopulation).toBe(start)
  const alternate = w.bases[s.targetId!]
  const before = alternate.population
  w.day++
  advanceTravel(w)
  expect(alternate.population).toBe(before + 10000)
  expect(w.ships[s.id]).toBeUndefined()
  expect(populationSnapshot(w).totalPopulation).toBe(start)
  const [year] = Object.values(w.movementHistory!.years)
  expect(Object.values(year)).toEqual([[10000, 1]])
  expect(Object.keys(year)[0]).toContain('|避難|到着|' + alternate.id)
})

it('rescues an old unfunded return on a monthly retry after a port reopens, also after reload', () => {
  const { w, mars, earth } = emergency(2026)
  const s = evacuate(w, mars)!
  s.travel = 'return'
  s.bodyId = 'earth'
  s.returnRoute = { ...s.route!, depart: w.day + 400 }
  delete s.route
  for (const b of Object.values(w.bases)) if (b !== mars) b.blockade = 'test'
  w.day = START_DAY + 30
  advanceTravel(w)
  expect(s.route).toBeUndefined()
  expect(s.returnRoute).toBeUndefined()
  const saved: World = JSON.parse(JSON.stringify(w))
  for (const world of [w, saved]) {
    delete world.bases[earth.id].blockade
    world.day++
    advanceTravel(world)
    expect(world.ships[s.id].route).toBeUndefined()
    world.day = START_DAY + 60
    advanceTravel(world)
    expect(world.ships[s.id].targetId).toBe(earth.id)
    world.day++
    advanceTravel(world)
    expect(world.ships[s.id]).toBeUndefined()
    expect(world.bases[mars.id].status).toBe('abandoned')
  }
  expect(JSON.stringify(w)).toEqual(JSON.stringify(saved))
})
