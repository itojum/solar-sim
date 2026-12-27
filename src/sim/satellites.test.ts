import { fundSettlers } from './siteFixture'
import { retention, manufacture } from './products'
import { shipParts } from './industry'
import { updateColony } from './stability'
import { satelliteHazards } from './satellites'
import { expect, it } from 'vitest'
import { moons } from '../data/moons'
import { solveRoute, propagate, position } from '../orbit'
import { createWorld, intervene, stats, relationKey } from './index'
import { bodies, resources, empty } from './core'
import { conditions, settlement } from './environment'
import { found, economy } from './economy'
import { migrateSettlements } from './migrate'
import { arrivals, launch, expand, resupply } from './logistics'
import { matchExchange } from './trade'
import { conflicts, declareWar } from './politics'

function advanced() {
  const w = createWorld(2026)
  for (const f of Object.values(w.factions))
    f.tech = {
      ...f.tech,
      propulsion: 5,
      life: 5,
      terraform: 5,
      mining: 5,
      weapons: 5,
    }
  return w
}

it('models all satellite climates and never introduces settlers on Io', () => {
  const w = advanced(),
    f = w.factions.f0
  for (const [id, sat] of Object.entries(moons)) {
    if (['jupiter', 'saturn', 'uranus', 'neptune'].includes(sat.parent)) {
      expect(bodies[sat.parent].slots).toBe(0)
      expect(settlement(sat.parent, f)).toBe('blocked')
    }
    expect(bodies[id].slots).toBeGreaterThan(0)
    expect(satelliteHazards[id].reason.length).toBeGreaterThan(0)
    const robotic = id === 'io'
    expect(settlement(id, f)).toBe(robotic ? 'mine' : 'colony')
    const b = found(w, f, 'colony', id, id, robotic ? 0 : 10000)
    if (robotic) {
      intervene(w, { target: b.id, kind: 'migration' })
      intervene(w, { target: b.id, kind: 'plague' })
    }
    for (let i = 0; i < 500; i++) economy(b, w.day + i)
    expect(Math.abs(b.weather.temp - sat.temp)).toBeLessThan(20)
    expect(Number.isFinite(b.production)).toBe(true)
    if (robotic) {
      expect(b.population).toBe(0)
      expect(b.stock.food).toBe(0)
      expect(b.stock.metal).toBeGreaterThan(0)
      expect(w.commands).toHaveLength(0)
    }
  }
  expect(stats(w, f.id).every(Number.isFinite)).toBe(true)
})

it('upgrades legacy bases, shipments, flows and orbital states exactly once', () => {
  const w = advanced(),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'jupiter', '木星第1基地', 32000)
  const route = solveRoute('earth', 'jupiter', w.day, 700)!
  const s = launch(w, 'cargo', f, w.bases.b0, route, b.id)
  w.flows['jupiter|saturn'] = { ...empty(), water: 7 }
  w.day += 80
  migrateSettlements(w)
  expect(b.bodyId).toBe('ganymede')
  expect(b.name).toContain('ガニメデ')
  expect(b.population).toBe(32000)
  expect(w.flows['ganymede|titan'].water).toBe(7)
  const r = s.route!
  expect(r.to).toBe('ganymede')
  const endpoint = propagate(r.r1, r.v1, r.arrive - r.depart)
  const target = position('ganymede', r.arrive)
  expect(Math.hypot(...target.map((x, i) => x - endpoint[i]))).toBeLessThan(
    1e-6,
  )
  const before = structuredClone(w)
  migrateSettlements(w)
  expect(w).toEqual(before)
})

it('ships real goods in both directions between consenting colonies', () => {
  const w = advanced(),
    fa = w.factions.f0,
    fb = w.factions.f1
  for (const b of Object.values(w.bases)) b.blockade = 'f2'
  const a = found(w, fa, 'colony', 'europa', '水の基地', 50000)
  const b = found(w, fb, 'colony', 'io', '採掘場', 0)
  for (const port of [a, b]) {
    // Each base already received a medium ship from its original home fleet.
    const home = w.bases[w.factions[port.ownerId].capitalId]
    port.parked = [
      { ...home.parked!.pop()!, engine: 5, home: port.id, bodyId: port.bodyId },
    ]
    for (const process of port.facilities) process.level = 3
    if (port.habitat) port.habitat.level = 3
  }
  for (let m = 0; m < 84; m++) {
    w.day += 30
    updateColony(w, a)
    updateColony(w, b)
  }
  for (const r of resources) {
    a.stock[r] = 0.5 * a.reserves[r]
    b.stock[r] = 0.5 * b.reserves[r]
  }
  a.stock.water = a.reserves.water
  const material = (a.stock.metal = a.reserves.metal * 0.02)
  b.stock.metal = b.reserves.metal
  const coolant = (b.stock.water = b.reserves.water * 0.32)
  a.merchants = b.merchants = 1e7
  const relation = relationKey(fa.id, fb.id)
  w.relations[relation] = -60
  expect(matchExchange(w, b)).toBeUndefined()
  resupply(w, b)
  expect(Object.keys(w.ships)).toHaveLength(0)
  w.relations[relation] = 70
  const [ore, water] = matchExchange(w, b)!
  expect(ore.cargo.metal).toBeGreaterThan(0)
  expect(water.cargo.water).toBeGreaterThan(0)
  expect(a.stock.water + water.cargo.water + water.cost!.water).toBeCloseTo(
    a.reserves.water,
  )
  expect(b.stock.metal + ore.cargo.metal + ore.cost!.metal).toBeCloseTo(
    b.reserves.metal,
  )
  expect(w.flows).toEqual({})
  w.day = Math.max(ore.route!.arrive, water.route!.arrive)
  arrivals(w)
  expect(a.stock.metal).toBeCloseTo(
    material - water.cost!.metal + ore.cargo.metal,
  )
  const landedWater =
    water.cargo.water * retention(0, water.route!.arrive - water.route!.depart)
  expect(b.stock.water).toBeCloseTo(coolant - ore.cost!.water + landedWater)
  expect(w.flows['io|europa'].metal).toBe(ore.cargo.metal)
  expect(w.flows['europa|io'].water).toBe(landedWater)
})

it('launches settlers and expeditions from a colony and returns survivors after peace', () => {
  const w = advanced(),
    f = w.factions.f0
  const colony = found(w, f, 'colony', 'ganymede', '前線基地', 1000000)
  const target = found(w, w.factions.f1, 'colony', 'callisto', '衛星都市', 5000)
  for (const process of colony.facilities) process.level = 3
  colony.habitat!.level = 3
  for (let m = 0; m < 84; m++) {
    w.day += 30
    updateColony(w, colony)
  }
  f.tech.shipbuilding = 5
  Object.assign(colony.local!.levels, f.tech)
  colony.facilities.push({ type: '造船所', level: 1 })
  manufacture(colony, f, colony.plant!, false)
  for (const i of shipParts)
    colony.plant!.stock[i] = colony.plant!.target[i] * 2
  fundSettlers(f, colony)
  const homes = [w.bases.b0, colony]
  w.bases.b0.blockade = 'f2'
  for (let i = 0; i < 500 && !Object.keys(w.ships).length; i++)
    expand(w, f, homes)
  const pioneer = Object.values(w.ships)[0]
  expect(pioneer.originId).toBe(colony.id)
  expect(pioneer.readyDay).toBeGreaterThan(w.day)
  w.day = pioneer.readyDay!
  declareWar(w, f, homes, target, '航路の支配権')
  const war = w.wars[0],
    ship = w.ships[war.shipId]
  expect(ship.originId).toBe(colony.id)
  w.day = ship.route!.arrive
  arrivals(w)
  expect(target.blockade).toBe(f.id)
  war.siege = 99
  ship.strength = 10000
  conflicts(w)
  expect(w.wars).toHaveLength(0)
  expect(ship.returning).toBe(true)
  expect(ship.route?.to).toBe(colony.bodyId)
  w.day = ship.route!.arrive
  arrivals(w)
  expect(colony.blockade).toBeUndefined()
  expect(w.ships[ship.id]).toBeUndefined()
})

it('reduces available habitat area and raises engineering requirements in microgravity', () => {
  expect(Object.keys(moons).length).toBeGreaterThanOrEqual(24)
  const w = advanced(),
    f = w.factions.f0
  const micro = found(w, f, 'colony', 'deimos', '低重力基地', 1000)
  const large = found(w, f, 'colony', 'ganymede', '氷原都市', 1000)
  expect(micro.capacity).toBeGreaterThanOrEqual(micro.population)
  expect(micro.capacity - micro.population).toBeLessThan(
    (large.capacity - large.population) * 0.1,
  )
  expect(conditions.deimos.capacityRatio).toBeLessThan(
    conditions.phobos.capacityRatio,
  )
  expect(conditions.deimos.life).toBe(5)
  f.tech.life = 3
  expect(settlement('deimos', f)).toBe('mine')
  f.tech.mining = 1
  expect(settlement('deimos', f)).toBe('blocked')
})
